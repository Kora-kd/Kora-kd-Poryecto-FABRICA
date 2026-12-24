const pool = require("../config/db");
const { transaccion, httpError } = require("../config/transaccion");
const almacen = require("./almacenamiento");
const composicion = require("./composicion");
const procesador = require("./procesador");

const RESERVA_SEGUNDOS = 180; // Mayor que la espera máxima al procesador.
const MAX_INTENTOS = 3;
const PAUSA_MS = 1_500;

let activo = false;
let temporizador = null;
let enCurso = null;
let disponibilidadTabla;

async function disponible() {
  if (!disponibilidadTabla) {
    disponibilidadTabla = pool.query(
      "SELECT to_regclass('public.trabajos_imagen') IS NOT NULL AS disponible",
    ).then(result => Boolean(result.rows[0]?.disponible)).catch(error => {
      disponibilidadTabla = null;
      throw error;
    });
  }
  return disponibilidadTabla;
}

async function contarActivos(db, userId) {
  if (!await disponible()) return 0;
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS total FROM trabajos_imagen
     WHERE creado_por = $1 AND tipo <> 'variante' AND estado IN ('pendiente', 'procesando')`,
    [userId],
  );
  return rows[0].total;
}

async function obtener(db, id) {
  if (!await disponible()) return null;
  const { rows } = await db.query("SELECT * FROM trabajos_imagen WHERE id_trabajo = $1", [id]);
  return rows[0] || null;
}

/** Pone una variante en cola; si ya estaba esperando, no la repite. */
async function encolarVariante(db, idPrenda, idVariante, idUsuario) {
  if (!await disponible()) return { id: null, estado: "pendiente", disponible: false };
  await db.query(
    `UPDATE variantes_prenda SET estado = 'pendiente', actualizado_en = NOW() WHERE id_variante = $1`,
    [idVariante],
  );
  await db.query(
    `INSERT INTO trabajos_imagen (tipo, id_prenda, id_variante, creado_por)
     VALUES ('variante', $1, $2, $3)
     ON CONFLICT (id_variante) WHERE estado = 'pendiente' AND tipo = 'variante' DO NOTHING`,
    [idPrenda, idVariante, idUsuario],
  );
}

async function encolarSegmentacion(db, tipo, idPrenda, idFoto, datos, idUsuario) {
  if (!await disponible()) return { id: null, estado: "pendiente", disponible: false };
  const { rows } = await db.query(
    `INSERT INTO trabajos_imagen (tipo, id_prenda, id_foto, datos, creado_por)
     VALUES ($1, $2, $3, $4, $5) RETURNING id_trabajo AS id, estado`,
    [tipo, idPrenda, idFoto, datos, idUsuario],
  );
  return rows[0];
}

async function reservar() {
  // Un trabajo con la reserva vencida es de un proceso que se detuvo: se retoma.
  const { rows } = await pool.query(
    `UPDATE trabajos_imagen
     SET estado = 'procesando', intentos = intentos + 1, actualizado_en = NOW(),
         reservado_hasta = NOW() + $1 * INTERVAL '1 second'
     WHERE id_trabajo = (
       SELECT id_trabajo FROM trabajos_imagen
       WHERE (estado = 'pendiente' AND disponible_en <= NOW())
          OR (estado = 'procesando' AND reservado_hasta < NOW())
       -- La administradora espera las segmentaciones frente a la pantalla.
       ORDER BY (tipo = 'variante'), disponible_en, creado_en
       LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING *`,
    [RESERVA_SEGUNDOS],
  );
  return rows[0];
}

async function procesarVariante(trabajo) {
  const { id_prenda: idPrenda, id_variante: idVariante } = trabajo;
  await pool.query(
    "UPDATE variantes_prenda SET estado = 'procesando', actualizado_en = NOW() WHERE id_variante = $1",
    [idVariante],
  );
  const [fotos, capas] = await Promise.all([
    composicion.cargarFotos(pool, idPrenda),
    pool.query(
      `SELECT vc.id_capa, c.hex FROM variante_capas vc
       JOIN colores c ON c.id_color = vc.id_color WHERE vc.id_variante = $1`,
      [idVariante],
    ),
  ]);
  if (!fotos.length) throw definitivo("El producto no tiene fotografías.");
  const colores = Object.fromEntries(capas.rows.map(fila => [fila.id_capa, fila.hex]));

  const imagenes = [];
  for (const [indice, foto] of fotos.entries()) {
    const plan = composicion.planificar(foto, colores);
    if (!plan.colorea) {
      throw definitivo(`La foto ${indice + 1} no tiene marcada ninguna de las capas con color.`);
    }
    imagenes.push({ foto, plan, ...await composicion.dibujar(idPrenda, foto, plan, "variantes") });
  }

  await transaccion(async client => {
    await client.query("DELETE FROM imagenes_variante WHERE id_variante = $1", [idVariante]);
    for (const { foto, plan, ruta, miniatura } of imagenes) {
      await client.query(
        `INSERT INTO imagenes_variante (id_variante, id_foto, clave, ruta, ruta_miniatura)
         VALUES ($1, $2, $3, $4, $5)`,
        [idVariante, foto.id_foto, plan.clave, ruta, miniatura],
      );
    }
    await client.query(
      `UPDATE variantes_prenda
       SET estado = 'lista', imagen_url = $2, miniatura_url = $3,
           aprobada_por = NULL, aprobada_en = NULL, actualizado_en = NOW()
       WHERE id_variante = $1`,
      [idVariante, almacen.urlPublica(imagenes[0].ruta), almacen.urlPublica(imagenes[0].miniatura)],
    );
  });
  return { imagenes: imagenes.length };
}

async function procesarSegmentacion(trabajo) {
  const { rows } = await pool.query(
    "SELECT ruta_base FROM fotos_prenda WHERE id_foto = $1", [trabajo.id_foto],
  );
  if (!rows.length) throw definitivo("La fotografía ya no existe.");
  const base = rows[0].ruta_base;
  if (trabajo.tipo === "automatica") {
    const resultado = await procesador.segmentarAutomatica({
      base,
      prefijo: `productos/${trabajo.id_prenda}/propuestas/${trabajo.id_trabajo}`,
    });
    if (!resultado.regiones.length) {
      throw definitivo("No se encontró ropa en la foto. Usa la selección asistida o el pincel.");
    }
    return resultado;
  }
  const destino = almacen.rutaProducto(trabajo.id_prenda, "propuestas", `${trabajo.id_trabajo}.png`);
  const resultado = await procesador.segmentarAsistida({ base, destino, ...trabajo.datos });
  return { ...resultado, ruta: destino };
}

function definitivo(mensaje) {
  return Object.assign(httpError(422, mensaje), { definitivo: true });
}

async function ejecutar(trabajo) {
  try {
    // Un trabajo que tumbó el proceso varias veces no se reintenta sin fin.
    if (trabajo.intentos > MAX_INTENTOS) throw definitivo("El proceso se interrumpió varias veces.");
    const resultado = trabajo.tipo === "variante"
      ? await procesarVariante(trabajo)
      : await procesarSegmentacion(trabajo);
    await pool.query(
      `UPDATE trabajos_imagen SET estado = 'listo', resultado = $2, error = NULL,
              reservado_hasta = NULL, actualizado_en = NOW() WHERE id_trabajo = $1`,
      [trabajo.id_trabajo, resultado],
    );
  } catch (error) {
    const rendirse = error.definitivo || trabajo.intentos >= MAX_INTENTOS;
    if (!error.status) console.error(`Falló el trabajo ${trabajo.id_trabajo}:`, error);
    const mensaje = error.status ? error.message : "Error interno al procesar la imagen.";
    await transaccion(async client => {
      // Si mientras tanto se pidió otra generación, esa es la que cuenta.
      const { rows } = await client.query(
        `SELECT 1 FROM trabajos_imagen WHERE id_variante = $1 AND id_trabajo <> $2
           AND estado = 'pendiente' AND tipo = 'variante'`,
        [trabajo.id_variante, trabajo.id_trabajo],
      );
      const cerrar = rendirse || rows.length > 0;
      await client.query(
        `UPDATE trabajos_imagen
         SET estado = $2, error = $3, reservado_hasta = NULL, actualizado_en = NOW(),
             disponible_en = NOW() + (intentos * 5) * INTERVAL '1 second'
         WHERE id_trabajo = $1`,
        [trabajo.id_trabajo, cerrar ? "error" : "pendiente", mensaje],
      );
      if (trabajo.id_variante) {
        await client.query(
          "UPDATE variantes_prenda SET estado = $2, actualizado_en = NOW() WHERE id_variante = $1",
          [trabajo.id_variante, cerrar && !rows.length ? "error" : "pendiente"],
        );
      }
    });
  }
}

async function ciclo() {
  let trabajo = null;
  try {
    trabajo = await reservar();
    if (trabajo) await ejecutar(trabajo);
  } catch (error) {
    console.error("Error en la cola de imágenes:", error.message);
  }
  return Boolean(trabajo);
}

function programar(espera) {
  if (!activo || enCurso) return;
  clearTimeout(temporizador);
  temporizador = setTimeout(async () => {
    enCurso = ciclo();
    const hubo = await enCurso;
    enCurso = null;
    programar(hubo ? 0 : PAUSA_MS);
  }, espera);
}

async function iniciar() {
  if (!await disponible()) return false;
  activo = true;
  programar(0);
  return true;
}

/** Avisa que hay trabajo nuevo, sin esperar al siguiente sondeo. */
function despertar() {
  programar(0);
}

async function detener() {
  activo = false;
  clearTimeout(temporizador);
  await enCurso;
}

module.exports = {
  disponible,
  contarActivos,
  obtener,
  encolarVariante,
  encolarSegmentacion,
  iniciar,
  despertar,
  detener,
};
