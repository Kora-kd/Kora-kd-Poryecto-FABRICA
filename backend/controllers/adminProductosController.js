const crypto = require("node:crypto");
const pool = require("../config/db");
const { httpError, transaccion } = require("../config/transaccion");
const almacen = require("../services/almacenamiento");
const composicion = require("../services/composicion");
const procesador = require("../services/procesador");
const trabajos = require("../services/trabajos");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TALLA = /^[A-Z0-9/-]{1,10}$/;
const HEX = /^#[0-9A-F]{6}$/;
const ORIGENES = ["manual", "asistida", "automatica"];
const MAX_FOTOS = 12;
const MAX_CAPAS = 20;
const MAX_VARIANTES = 60;
const MAX_PRECIO = 99_999_999;

// ---------- Validación ----------

function texto(valor, campo, minimo, maximo) {
  const limpio = typeof valor === "string" ? valor.normalize("NFC").replace(/\p{Cc}+/gu, " ").trim() : "";
  if (limpio.length < minimo || limpio.length > maximo) {
    throw httpError(400, `${campo} debe tener entre ${minimo} y ${maximo} caracteres.`);
  }
  return limpio;
}

function uuid(valor, campo = "El identificador") {
  if (typeof valor !== "string" || !UUID.test(valor)) throw httpError(400, `${campo} no es válido.`);
  return valor.toLowerCase();
}

function booleano(valor, campo) {
  if (typeof valor !== "boolean") throw httpError(400, `${campo} no es válido.`);
  return valor;
}

function precio(valor, campo) {
  const numero = typeof valor === "string" && valor.trim() ? Number(valor) : valor;
  if (typeof numero !== "number" || !Number.isFinite(numero) || numero < 0 || numero > MAX_PRECIO) {
    throw httpError(400, `${campo} no es válido.`);
  }
  return Math.round(numero * 100) / 100;
}

function listaTallas(valor) {
  if (!Array.isArray(valor)) throw httpError(400, "Las tallas no son válidas.");
  const tallas = [...new Set(valor.map(t => String(t).trim().toUpperCase()))];
  if (!tallas.length || tallas.length > 15 || tallas.some(t => !TALLA.test(t))) {
    throw httpError(400, "Indica entre 1 y 15 tallas, con letras o números (por ejemplo S, M, 38).");
  }
  return tallas;
}

function crearCodigo(nombre) {
  const base = nombre.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 21) || "prenda";
  return `${base}_${crypto.randomBytes(3).toString("hex")}`;
}

/** Datos de la prenda presentes en el cuerpo, ya validados, por columna. */
function camposPrenda(body) {
  const campos = {};
  if (body.nombre !== undefined) campos.nombre = texto(body.nombre, "El nombre", 2, 120);
  if (body.descripcion !== undefined) {
    campos.descripcion = body.descripcion ? texto(body.descripcion, "La descripción", 1, 2000) : null;
  }
  if (body.categoria !== undefined) campos.categoria = texto(body.categoria, "La categoría", 2, 60).toLowerCase();
  if (body.precio_detal !== undefined) campos.precio_detal = precio(body.precio_detal, "El precio");
  if (body.precio_mayor !== undefined) {
    campos.precio_mayor = body.precio_mayor === null || body.precio_mayor === ""
      ? null : precio(body.precio_mayor, "El precio al mayor");
  }
  if (body.permite_encargo !== undefined) campos.permite_encargo = booleano(body.permite_encargo, "La opción de encargo");
  if (body.tallas !== undefined) campos.tallas = listaTallas(body.tallas);
  return campos;
}

// ---------- Consultas comunes ----------

/** Bloquea la prenda: los cambios de un mismo producto se aplican uno a uno. */
async function bloquearPrenda(client, codigo) {
  const { rows } = await client.query("SELECT * FROM prendas WHERE codigo = $1 FOR UPDATE", [codigo]);
  if (!rows.length) throw httpError(404, "El producto no existe.");
  return rows[0];
}

async function buscarPrenda(codigo) {
  const { rows } = await pool.query("SELECT * FROM prendas WHERE codigo = $1", [codigo]);
  if (!rows.length) throw httpError(404, "El producto no existe.");
  return rows[0];
}

async function buscarFila(db, tabla, columna, id, idPrenda, mensaje) {
  const { rows } = await db.query(
    `SELECT * FROM ${tabla} WHERE ${columna} = $1 AND id_prenda = $2`, [uuid(id), idPrenda],
  );
  if (!rows.length) throw httpError(404, mensaje);
  return rows[0];
}
const buscarFoto = (db, id, prenda) => buscarFila(db, "fotos_prenda", "id_foto", id, prenda, "La fotografía no existe.");
const buscarCapa = (db, id, prenda) => buscarFila(db, "capas_prenda", "id_capa", id, prenda, "La capa no existe.");
const buscarVariante = (db, id, prenda) => buscarFila(db, "variantes_prenda", "id_variante", id, prenda, "La variante no existe.");

/** Todo lo que el panel necesita de un producto, con lo que falta para publicarlo. */
async function cargarProducto(db, prenda) {
  const id = [prenda.id_prenda];
  const [fotos, capas, variantes, planes] = [
    await db.query(
      `SELECT id_foto AS id, ruta_miniatura, formato, bytes, ancho, alto,
              ancho_original AS "anchoOriginal", alto_original AS "altoOriginal"
       FROM fotos_prenda WHERE id_prenda = $1 ORDER BY orden, creado_en`, id),
    await db.query(
      `SELECT c.id_capa AS id, c.nombre, c.orden, c.visible, c.personalizable, c.protegida, c.validacion,
              COALESCE((SELECT jsonb_agg(cc.id_color) FROM capa_colores cc WHERE cc.id_capa = c.id_capa), '[]') AS colores,
              COALESCE((SELECT jsonb_object_agg(m.id_foto, jsonb_build_object(
                          'version', m.version, 'cobertura', m.cobertura, 'origen', m.origen))
                        FROM mascaras_capa m WHERE m.id_capa = c.id_capa AND m.vigente), '{}') AS mascaras
       FROM capas_prenda c WHERE c.id_prenda = $1 ORDER BY c.orden, c.creado_en`, id),
    await db.query(
      `SELECT v.id_variante AS id, v.nombre, v.id_color AS color, v.estado, v.activa, v.predeterminada,
              v.imagen_url AS imagen, v.miniatura_url AS miniatura,
              COALESCE((SELECT jsonb_object_agg(vc.id_capa, vc.id_color) FROM variante_capas vc
                        WHERE vc.id_variante = v.id_variante), '{}') AS capas,
              COALESCE((SELECT jsonb_object_agg(t.talla, t.stock) FROM variante_tallas t
                        WHERE t.id_variante = v.id_variante), '{}') AS existencias,
              COALESCE((SELECT jsonb_agg(jsonb_build_object('foto', i.id_foto, 'clave', i.clave, 'ruta', i.ruta))
                        FROM imagenes_variante i WHERE i.id_variante = v.id_variante), '[]') AS imagenes,
              (SELECT j.error FROM trabajos_imagen j WHERE j.id_variante = v.id_variante
               ORDER BY j.creado_en DESC LIMIT 1) AS error
       FROM variantes_prenda v WHERE v.id_prenda = $1 ORDER BY v.creado_en, v.nombre, v.id_variante`, id),
    await composicion.cargarFotos(db, prenda.id_prenda),
  ];
  const { rows: colores } = await db.query("SELECT id_color, hex FROM colores");
  const hex = Object.fromEntries(colores.map(c => [c.id_color, c.hex]));

  const producto = {
    codigo: prenda.codigo,
    nombre: prenda.nombre,
    descripcion: prenda.descripcion || "",
    categoria: prenda.categoria,
    precio_detal: Number(prenda.precio_detal),
    precio_mayor: prenda.precio_mayor === null ? null : Number(prenda.precio_mayor),
    permite_encargo: prenda.permite_encargo,
    destacada: prenda.destacada,
    tallas: prenda.tallas,
    estado: estadoPublicacion(prenda),
    fotos: fotos.rows.map(({ ruta_miniatura: ruta, ...foto }) => ({ ...foto, miniatura: almacen.urlPublica(ruta) })),
    capas: capas.rows,
    variantes: variantes.rows.map(({ imagenes, error, ...variante }) => {
      const pintura = Object.fromEntries(Object.entries(variante.capas).map(([c, color]) => [c, hex[color]]));
      // Las variantes previas al módulo conservan su imagen y no se comparan.
      const desactualizada = imagenes.length > 0 && (imagenes.length !== planes.length
        || planes.some(foto => imagenes.find(i => i.foto === foto.id_foto)?.clave
          !== composicion.planificar(foto, pintura).clave));
      return {
        ...variante,
        desactualizada,
        error: variante.estado === "error" ? error : null,
        imagenes: imagenes.map(i => ({ foto: i.foto, imagen: almacen.urlPublica(i.ruta) })),
      };
    }),
  };
  producto.pendientes = pendientes(producto);
  producto.avisos = avisos(producto);
  return producto;
}

function estadoPublicacion(prenda) {
  if (prenda.activa) return "publicada";
  return prenda.publicada_en ? "retirada" : "borrador";
}

/** Lista de lo que impide publicar, en palabras de la administradora. */
function pendientes(producto) {
  const faltan = [];
  if (!(producto.precio_detal > 0)) faltan.push("Indica un precio mayor que cero.");
  const enVenta = producto.variantes.filter(v => v.activa && v.estado === "aprobada");
  if (!enVenta.length) faltan.push("Aprueba al menos una variante y déjala disponible.");
  if (enVenta.some(v => v.desactualizada)) {
    faltan.push("Hay variantes aprobadas con la imagen desactualizada: regénéralas o desactívalas.");
  }
  if (enVenta.some(v => !Object.keys(v.existencias).length)) faltan.push("Cada variante necesita al menos una talla.");
  return faltan;
}

/** Lo que conviene revisar sin impedir la publicación: una capa puede no verse en una foto. */
function avisos(producto) {
  const enVenta = producto.variantes.filter(v => v.activa && v.estado === "aprobada");
  const usadas = producto.capas.filter(c => c.visible && enVenta.some(v => c.id in v.capas));
  return producto.fotos.flatMap((foto, i) => {
    const sinMarcar = usadas.filter(c => !(c.mascaras[foto.id]?.cobertura > 0)).map(c => `«${c.nombre}»`);
    return sinMarcar.length && producto.fotos.length > 1
      ? [`En la foto ${i + 1} no está marcada la capa ${sinMarcar.join(", ")}: si se ve, márcala o la foto no tendrá el color anunciado.`]
      : [];
  });
}

async function responder(res, codigo, status = 200) {
  const prenda = await buscarPrenda(codigo);
  return res.status(status).json(await cargarProducto(pool, prenda));
}

// ---------- Producto ----------

async function listar(req, res) {
  const { rows } = await pool.query(
    `SELECT p.codigo, p.nombre, p.categoria, p.precio_detal::float AS precio_detal, p.activa, p.publicada_en,
            p.destacada, p.actualizado_en AS "actualizadoEn",
            COALESCE(
              (SELECT v.miniatura_url FROM variantes_prenda v
               WHERE v.id_prenda = p.id_prenda AND v.miniatura_url IS NOT NULL
               ORDER BY v.predeterminada DESC, v.creado_en LIMIT 1),
              (SELECT '${almacen.PREFIJO_URL}' || f.ruta_miniatura FROM fotos_prenda f
               WHERE f.id_prenda = p.id_prenda ORDER BY f.orden, f.creado_en LIMIT 1)) AS miniatura,
            (SELECT COUNT(*)::int FROM variantes_prenda v WHERE v.id_prenda = p.id_prenda) AS variantes,
            (SELECT COALESCE(SUM(t.stock), 0)::int FROM variantes_prenda v
             JOIN variante_tallas t ON t.id_variante = v.id_variante
             WHERE v.id_prenda = p.id_prenda) AS existencias
     FROM prendas p
     ORDER BY p.creado_en DESC, p.codigo`,
  );
  return res.json(rows.map(({ activa, publicada_en, ...fila }) => ({
    ...fila, estado: estadoPublicacion({ activa, publicada_en }),
  })));
}

async function obtener(req, res) {
  return responder(res, req.params.codigo);
}

async function crear(req, res) {
  const body = req.body || {};
  const campos = camposPrenda({ precio_detal: 0, ...body, nombre: body.nombre ?? "" });
  // Se crea como borrador; el código se genera y no cambia aunque cambie el nombre.
  const columnas = { ...campos, codigo: crearCodigo(campos.nombre), activa: false };
  const nombres = Object.keys(columnas);
  await pool.query(
    `INSERT INTO prendas (${nombres.join(", ")}) VALUES (${nombres.map((_, i) => `$${i + 1}`).join(", ")})`,
    Object.values(columnas),
  );
  return responder(res, columnas.codigo, 201);
}

async function actualizar(req, res) {
  const body = req.body || {};
  const campos = camposPrenda(body);
  await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    if (prenda.activa && campos.precio_detal === 0) {
      throw httpError(409, "Un producto publicado necesita un precio mayor que cero.");
    }
    if (campos.tallas) await ajustarTallas(client, prenda, campos.tallas);
    if (body.destacada !== undefined && booleano(body.destacada, "La opción de destacar")) {
      if (!prenda.activa) throw httpError(409, "Publica el producto antes de destacarlo en la portada.");
      await client.query("UPDATE prendas SET destacada = FALSE WHERE destacada");
      campos.destacada = true;
    }
    const nombres = Object.keys(campos);
    if (nombres.length) {
      await client.query(
        `UPDATE prendas SET ${nombres.map((n, i) => `${n} = $${i + 2}`).join(", ")}, actualizado_en = NOW()
         WHERE id_prenda = $1`,
        [prenda.id_prenda, ...Object.values(campos)],
      );
    }
  });
  return responder(res, req.params.codigo);
}

async function ajustarTallas(client, prenda, tallas) {
  const conStock = await client.query(
    `SELECT DISTINCT t.talla FROM variante_tallas t
     JOIN variantes_prenda v ON v.id_variante = t.id_variante
     WHERE v.id_prenda = $1 AND t.stock > 0 AND t.talla <> ALL($2)`,
    [prenda.id_prenda, tallas],
  );
  if (conStock.rowCount) {
    throw httpError(409, `Aún hay existencias en ${conStock.rows.map(f => f.talla).join(", ")}: ponlas en cero antes de quitar la talla.`);
  }
  await client.query(
    `DELETE FROM variante_tallas t USING variantes_prenda v
     WHERE v.id_variante = t.id_variante AND v.id_prenda = $1 AND t.talla <> ALL($2)`,
    [prenda.id_prenda, tallas],
  );
  await client.query(
    `INSERT INTO variante_tallas (id_variante, talla)
     SELECT v.id_variante, x.talla FROM variantes_prenda v CROSS JOIN unnest($2::text[]) AS x(talla)
     WHERE v.id_prenda = $1
     ON CONFLICT DO NOTHING`,
    [prenda.id_prenda, tallas],
  );
}

async function eliminar(req, res) {
  const id = await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    if (prenda.publicada_en) {
      throw httpError(409, "Un producto que ya se publicó no se elimina: retíralo de la tienda.");
    }
    await client.query("DELETE FROM movimientos_stock WHERE id_prenda = $1", [prenda.id_prenda]);
    // variante_capas restringe el borrado de capas; las variantes van primero.
    await client.query("DELETE FROM variantes_prenda WHERE id_prenda = $1", [prenda.id_prenda]);
    await client.query("DELETE FROM prendas WHERE id_prenda = $1", [prenda.id_prenda]);
    return prenda.id_prenda;
  });
  await almacen.borrarProducto(id);
  return res.status(204).end();
}

async function publicar(req, res) {
  await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    const { pendientes: faltan } = await cargarProducto(client, prenda);
    if (faltan.length) throw httpError(409, faltan.join(" "));
    await client.query(
      `UPDATE prendas SET activa = TRUE, publicada_en = COALESCE(publicada_en, NOW()), actualizado_en = NOW()
       WHERE id_prenda = $1`,
      [prenda.id_prenda],
    );
  });
  return responder(res, req.params.codigo);
}

async function retirar(req, res) {
  await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    if (!prenda.activa) throw httpError(409, "El producto no está publicado.");
    await client.query(
      "UPDATE prendas SET activa = FALSE, destacada = FALSE, actualizado_en = NOW() WHERE id_prenda = $1",
      [prenda.id_prenda],
    );
  });
  return responder(res, req.params.codigo);
}

// ---------- Fotografías ----------

async function subirFoto(req, res) {
  const prenda = await buscarPrenda(req.params.codigo);
  if (!Buffer.isBuffer(req.body) || !req.body.length) {
    throw httpError(400, "Envía una imagen JPG, PNG o WebP.");
  }
  const sha256 = crypto.createHash("sha256").update(req.body).digest("hex");
  const previas = await pool.query("SELECT sha256 FROM fotos_prenda WHERE id_prenda = $1", [prenda.id_prenda]);
  if (previas.rows.some(f => f.sha256 === sha256)) throw httpError(409, "Esa fotografía ya está en el producto.");
  if (previas.rowCount >= MAX_FOTOS) throw httpError(409, `Cada producto admite hasta ${MAX_FOTOS} fotografías.`);

  const idFoto = crypto.randomUUID();
  const rutas = {
    base: almacen.rutaProducto(prenda.id_prenda, "base", `${idFoto}.webp`),
    miniatura: almacen.rutaProducto(prenda.id_prenda, "miniaturas", `${idFoto}.webp`),
  };
  const foto = await almacen.conTemporal(req.body, entrada => procesador.ingresarFoto({
    entrada, original: almacen.rutaProducto(prenda.id_prenda, "originales", idFoto), ...rutas,
  }));
  try {
    await transaccion(async client => {
      await bloquearPrenda(client, req.params.codigo);
      await client.query(
        `INSERT INTO fotos_prenda (id_foto, id_prenda, orden, ruta_original, ruta_base, ruta_miniatura, sha256,
           formato, bytes, ancho_original, alto_original, ancho, alto)
         SELECT $1, $2, COALESCE(MAX(orden) + 1, 0), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
         FROM fotos_prenda WHERE id_prenda = $2`,
        [idFoto, prenda.id_prenda, foto.original, rutas.base, rutas.miniatura, foto.sha256, foto.formato,
          foto.bytes, foto.ancho_original, foto.alto_original, foto.ancho, foto.alto],
      );
      // La primera foto trae ya la capa donde empezar a marcar.
      await client.query(
        `INSERT INTO capas_prenda (id_prenda, nombre, orden)
         SELECT $1, 'Tela principal', 0
         WHERE NOT EXISTS (SELECT 1 FROM capas_prenda WHERE id_prenda = $1)`,
        [prenda.id_prenda],
      );
    });
  } catch (error) {
    await almacen.borrar(foto.original, rutas.base, rutas.miniatura);
    if (error.code === "23505") throw httpError(409, "Esa fotografía ya está en el producto.");
    throw error;
  }
  return responder(res, req.params.codigo, 201);
}

async function hacerPrincipal(req, res) {
  await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    const foto = await buscarFoto(client, req.params.id, prenda.id_prenda);
    await client.query(
      `UPDATE fotos_prenda f SET orden = n.posicion
       FROM (SELECT id_foto, ROW_NUMBER() OVER (ORDER BY (id_foto = $2) DESC, orden, creado_en) - 1 AS posicion
             FROM fotos_prenda WHERE id_prenda = $1) n
       WHERE f.id_foto = n.id_foto`,
      [prenda.id_prenda, foto.id_foto],
    );
    await client.query(
      `UPDATE variantes_prenda v
       SET imagen_url = $2::text || i.ruta, miniatura_url = $2::text || i.ruta_miniatura, actualizado_en = NOW()
       FROM imagenes_variante i WHERE i.id_variante = v.id_variante AND i.id_foto = $1`,
      [foto.id_foto, almacen.PREFIJO_URL],
    );
  });
  return responder(res, req.params.codigo);
}

async function eliminarFoto(req, res) {
  const foto = await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    const fila = await buscarFoto(client, req.params.id, prenda.id_prenda);
    const { rows } = await client.query(
      `SELECT (SELECT COUNT(*) FROM fotos_prenda WHERE id_prenda = $1)::int AS fotos,
              EXISTS (SELECT 1 FROM imagenes_variante i JOIN variantes_prenda v USING (id_variante)
                      WHERE v.id_prenda = $1) AS con_imagenes`,
      [prenda.id_prenda],
    );
    if (rows[0].fotos === 1 && rows[0].con_imagenes) {
      throw httpError(409, "Es la única foto y ya tiene variantes: sube otra o elimina antes las variantes.");
    }
    await client.query("DELETE FROM fotos_prenda WHERE id_foto = $1", [fila.id_foto]);
    await client.query(
      `UPDATE variantes_prenda v
       SET imagen_url = $2::text || i.ruta, miniatura_url = $2::text || i.ruta_miniatura, actualizado_en = NOW()
       FROM (SELECT DISTINCT ON (i.id_variante) i.* FROM imagenes_variante i
             JOIN fotos_prenda f USING (id_foto) WHERE f.id_prenda = $1
             ORDER BY i.id_variante, f.orden, f.creado_en) i
       WHERE i.id_variante = v.id_variante`,
      [prenda.id_prenda, almacen.PREFIJO_URL],
    );
    return fila;
  });
  // Máscaras e imágenes de variantes las retira la limpieza programada.
  await almacen.borrar(foto.ruta_original, foto.ruta_base, foto.ruta_miniatura);
  return responder(res, req.params.codigo);
}

async function verFoto(req, res) {
  const prenda = await buscarPrenda(req.params.codigo);
  const foto = await buscarFoto(pool, req.params.id, prenda.id_prenda);
  res.set("Cache-Control", "private, max-age=3600");
  return almacen.enviar(res, foto.ruta_base);
}

// ---------- Capas y máscaras ----------

function nombreRepetido(error) {
  if (error.code === "23505") throw httpError(409, "Ya existe una capa con ese nombre.");
  throw error;
}

async function guardarPaleta(client, idCapa, colores) {
  if (!Array.isArray(colores) || colores.length > 40) throw httpError(400, "La paleta no es válida.");
  const ids = [...new Set(colores.map(c => uuid(c, "El color")))];
  const existentes = await client.query("SELECT 1 FROM colores WHERE activo AND id_color = ANY($1)", [ids]);
  if (existentes.rowCount !== ids.length) throw httpError(400, "Uno de los colores no existe.");
  const enUso = await client.query(
    `SELECT DISTINCT c.nombre FROM variante_capas vc JOIN colores c ON c.id_color = vc.id_color
     WHERE vc.id_capa = $1 AND vc.id_color <> ALL($2)`, [idCapa, ids]);
  if (enUso.rowCount) {
    throw httpError(409, `Hay variantes que usan ${enUso.rows.map(f => f.nombre).join(", ")}: elimínalas antes de quitar el color.`);
  }
  await client.query("DELETE FROM capa_colores WHERE id_capa = $1", [idCapa]);
  await client.query(
    "INSERT INTO capa_colores (id_capa, id_color) SELECT $1, unnest($2::uuid[])", [idCapa, ids]);
}

async function crearCapa(req, res) {
  const nombre = texto(req.body?.nombre, "El nombre de la capa", 2, 60);
  const protegida = req.body?.protegida === true;
  await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    const { rows } = await client.query(
      "SELECT COUNT(*)::int AS total, COALESCE(MAX(orden) + 1, 0) AS orden FROM capas_prenda WHERE id_prenda = $1",
      [prenda.id_prenda],
    );
    if (rows[0].total >= MAX_CAPAS) throw httpError(409, `Cada producto admite hasta ${MAX_CAPAS} capas.`);
    await client.query(
      `INSERT INTO capas_prenda (id_prenda, nombre, orden, protegida, personalizable)
       VALUES ($1, $2, $3, $4, $5)`,
      [prenda.id_prenda, nombre, rows[0].orden, protegida, !protegida],
    ).catch(nombreRepetido);
  });
  return responder(res, req.params.codigo, 201);
}

async function actualizarCapa(req, res) {
  const body = req.body || {};
  await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    const capa = await buscarCapa(client, req.params.id, prenda.id_prenda);
    const cambios = {};
    if (body.nombre !== undefined) cambios.nombre = texto(body.nombre, "El nombre de la capa", 2, 60);
    for (const campo of ["visible", "personalizable", "protegida"]) {
      if (body[campo] !== undefined) cambios[campo] = booleano(body[campo], "La opción de la capa");
    }
    if (body.validacion !== undefined) {
      if (!["pendiente", "validada"].includes(body.validacion)) throw httpError(400, "El estado de la capa no es válido.");
      if (body.validacion === "validada") {
        const { rowCount } = await client.query(
          "SELECT 1 FROM mascaras_capa WHERE id_capa = $1 AND vigente AND cobertura > 0", [capa.id_capa]);
        if (!rowCount) throw httpError(409, "Marca la región de la capa antes de validarla.");
      }
      cambios.validacion = body.validacion;
    }
    const final = { ...capa, ...cambios };
    if (final.protegida) {
      cambios.personalizable = false;
      const { rowCount } = await client.query("SELECT 1 FROM variante_capas WHERE id_capa = $1", [capa.id_capa]);
      if (rowCount) throw httpError(409, "Hay variantes que colorean esta capa: elimínalas antes de protegerla.");
    } else if (capa.protegida && cambios.personalizable === undefined) {
      cambios.personalizable = true;
    }
    const nombres = Object.keys(cambios);
    if (nombres.length) {
      await client.query(
        `UPDATE capas_prenda SET ${nombres.map((n, i) => `${n} = $${i + 2}`).join(", ")}, actualizado_en = NOW()
         WHERE id_capa = $1`,
        [capa.id_capa, ...Object.values(cambios)],
      ).catch(nombreRepetido);
    }
    if (body.colores !== undefined) await guardarPaleta(client, capa.id_capa, body.colores);
  });
  return responder(res, req.params.codigo);
}

async function ordenarCapas(req, res) {
  const ids = Array.isArray(req.body?.capas) ? req.body.capas.map(id => uuid(id, "La capa")) : [];
  await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    const { rows } = await client.query("SELECT id_capa FROM capas_prenda WHERE id_prenda = $1", [prenda.id_prenda]);
    if (new Set(ids).size !== rows.length || rows.some(f => !ids.includes(f.id_capa))) {
      throw httpError(400, "El orden debe incluir todas las capas una sola vez.");
    }
    await client.query(
      `UPDATE capas_prenda c SET orden = x.posicion - 1, actualizado_en = NOW()
       FROM unnest($1::uuid[]) WITH ORDINALITY AS x(id, posicion) WHERE c.id_capa = x.id`,
      [ids],
    );
  });
  return responder(res, req.params.codigo);
}

async function eliminarCapa(req, res) {
  await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    const capa = await buscarCapa(client, req.params.id, prenda.id_prenda);
    const { rowCount } = await client.query("SELECT 1 FROM variante_capas WHERE id_capa = $1", [capa.id_capa]);
    if (rowCount) throw httpError(409, "Hay variantes que colorean esta capa: elimínalas primero.");
    await client.query("DELETE FROM capas_prenda WHERE id_capa = $1", [capa.id_capa]);
  });
  return responder(res, req.params.codigo);
}

/** Registra una máscara ya guardada en el almacén como nueva versión vigente. */
async function registrarMascara(client, { idPrenda, idCapa, idFoto, ruta, sha256, cobertura, origen, usuario }) {
  const { rows } = await client.query(
    `WITH anterior AS (
       UPDATE mascaras_capa SET vigente = FALSE WHERE id_capa = $1 AND id_foto = $2 AND vigente)
     SELECT COALESCE(MAX(version), 0) + 1 AS version FROM mascaras_capa WHERE id_capa = $1 AND id_foto = $2`,
    [idCapa, idFoto],
  );
  await client.query(
    `INSERT INTO mascaras_capa (id_prenda, id_capa, id_foto, version, ruta, sha256, cobertura, origen, creado_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [idPrenda, idCapa, idFoto, rows[0].version, ruta, sha256, cobertura, origen, usuario],
  );
  await client.query(
    "UPDATE capas_prenda SET validacion = 'pendiente', actualizado_en = NOW() WHERE id_capa = $1", [idCapa]);
}

async function guardarMascara(req, res) {
  const prenda = await buscarPrenda(req.params.codigo);
  const capa = await buscarCapa(pool, req.params.id, prenda.id_prenda);
  const foto = await buscarFoto(pool, req.params.foto, prenda.id_prenda);
  const origen = String(req.query.origen || "manual");
  if (!ORIGENES.includes(origen)) throw httpError(400, "El origen de la máscara no es válido.");
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw httpError(400, "La máscara debe ser un PNG.");
  const ruta = almacen.rutaProducto(prenda.id_prenda, "mascaras", `${crypto.randomUUID()}.png`);
  const datos = await almacen.conTemporal(req.body, entrada => procesador.guardarMascara({
    entrada, base: foto.ruta_base, destino: ruta,
  }));
  const guardada = await transaccion(async client => {
    await bloquearPrenda(client, req.params.codigo);
    const igual = await client.query(
      "SELECT 1 FROM mascaras_capa WHERE id_capa = $1 AND id_foto = $2 AND vigente AND sha256 = $3",
      [capa.id_capa, foto.id_foto, datos.sha256],
    );
    if (igual.rowCount) return false;
    await registrarMascara(client, {
      idPrenda: prenda.id_prenda, idCapa: capa.id_capa, idFoto: foto.id_foto, ruta, ...datos, origen, usuario: req.user.id,
    });
    return true;
  }).catch(async error => {
    await almacen.borrar(ruta);
    throw error;
  });
  if (!guardada) await almacen.borrar(ruta);
  return responder(res, req.params.codigo);
}

async function verMascara(req, res) {
  const prenda = await buscarPrenda(req.params.codigo);
  const { rows } = await pool.query(
    `SELECT ruta FROM mascaras_capa WHERE id_capa = $1 AND id_foto = $2 AND id_prenda = $3 AND vigente`,
    [uuid(req.params.id), uuid(req.params.foto), prenda.id_prenda],
  );
  if (!rows.length) throw httpError(404, "La capa aún no tiene máscara en esta foto.");
  res.set("Cache-Control", "no-store");
  return almacen.enviar(res, rows[0].ruta);
}

async function listarVersiones(req, res) {
  const prenda = await buscarPrenda(req.params.codigo);
  const { rows } = await pool.query(
    `SELECT version, origen, vigente, cobertura::float AS cobertura, creado_en AS "creadoEn"
     FROM mascaras_capa WHERE id_capa = $1 AND id_foto = $2 AND id_prenda = $3 ORDER BY version DESC LIMIT 50`,
    [uuid(req.params.id), uuid(req.params.foto), prenda.id_prenda],
  );
  return res.json(rows);
}

async function restaurarVersion(req, res) {
  const version = Number(req.body?.version);
  if (!Number.isInteger(version) || version < 1) throw httpError(400, "La versión no es válida.");
  await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    const clave = [uuid(req.params.id), uuid(req.params.foto), prenda.id_prenda];
    const { rowCount } = await client.query(
      "SELECT 1 FROM mascaras_capa WHERE id_capa = $1 AND id_foto = $2 AND id_prenda = $3 AND version = $4",
      [...clave, version],
    );
    if (!rowCount) throw httpError(404, "Esa versión no existe.");
    await client.query(
      "UPDATE mascaras_capa SET vigente = FALSE WHERE id_capa = $1 AND id_foto = $2 AND id_prenda = $3 AND vigente", clave);
    await client.query(
      "UPDATE mascaras_capa SET vigente = TRUE WHERE id_capa = $1 AND id_foto = $2 AND id_prenda = $3 AND version = $4",
      [...clave, version]);
    await client.query("UPDATE capas_prenda SET validacion = 'pendiente', actualizado_en = NOW() WHERE id_capa = $1", [clave[0]]);
  });
  return responder(res, req.params.codigo);
}

// ---------- Segmentación ----------

function fraccion(valor) {
  if (typeof valor !== "number" || !(valor >= 0 && valor <= 1)) throw httpError(400, "La selección no es válida.");
  return valor;
}

async function segmentar(req, res) {
  const prenda = await buscarPrenda(req.params.codigo);
  const foto = await buscarFoto(pool, req.params.id, prenda.id_prenda);
  const { modo, puntos = [], caja = null, proveedor = null } = req.body || {};
  if (!["asistida", "automatica"].includes(modo)) throw httpError(400, "El modo de selección no es válido.");
  const datos = {};
  if (modo === "asistida") {
    if (!Array.isArray(puntos) || puntos.length > 60) throw httpError(400, "La selección no es válida.");
    datos.puntos = puntos.map(p => ({ x: fraccion(p?.x), y: fraccion(p?.y), incluir: p.incluir !== false }));
    if (caja) {
      if (!Array.isArray(caja) || caja.length !== 4) throw httpError(400, "La caja no es válida.");
      datos.caja = caja.map(fraccion);
      if (datos.caja[0] >= datos.caja[2] || datos.caja[1] >= datos.caja[3]) throw httpError(400, "La caja no es válida.");
    } else if (!datos.puntos.some(p => p.incluir)) {
      throw httpError(400, "Marca la prenda con un punto o una caja.");
    }
    if (proveedor !== null) {
      if (!["sam2", "grabcut"].includes(proveedor)) throw httpError(400, "El método de selección no es válido.");
      datos.proveedor = proveedor;
    }
  }
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS total FROM trabajos_imagen
     WHERE creado_por = $1 AND tipo <> 'variante' AND estado IN ('pendiente', 'procesando')`, [req.user.id]);
  if (rows[0].total >= 5) throw httpError(429, "Espera a que terminen las selecciones en curso.");
  await procesador.salud(); // Quien selecciona está esperando: mejor avisar ya que dejarlo en cola.
  const trabajo = await trabajos.encolarSegmentacion(pool, modo, prenda.id_prenda, foto.id_foto, datos, req.user.id);
  trabajos.despertar();
  return res.status(202).json(trabajo);
}

async function buscarTrabajo(db, id) {
  const { rows } = await db.query("SELECT * FROM trabajos_imagen WHERE id_trabajo = $1", [uuid(id)]);
  if (!rows.length) throw httpError(404, "El trabajo no existe.");
  return rows[0];
}

async function verTrabajo(req, res) {
  const { id_trabajo: id, tipo, estado, error, resultado } = await buscarTrabajo(pool, req.params.id);
  return res.json({
    id, tipo, estado,
    error: estado === "error" ? error : null,
    proveedor: resultado?.proveedor || null,
    cobertura: resultado?.cobertura ?? null,
  });
}

async function verPropuesta(req, res) {
  const { resultado } = await buscarTrabajo(pool, req.params.id);
  if (!resultado?.ruta) throw httpError(404, "La propuesta aún no está lista.");
  res.set("Cache-Control", "private, no-store");
  return almacen.enviar(res, resultado.ruta);
}

/** Convierte las regiones detectadas en capas; las que ya existen reciben una versión nueva. */
async function aplicarAutomatica(req, res) {
  const trabajo = await buscarTrabajo(pool, req.params.id);
  if (trabajo.tipo !== "automatica" || trabajo.estado !== "listo") throw httpError(409, "La detección aún no terminó.");
  const { rows: [prenda] } = await pool.query("SELECT codigo FROM prendas WHERE id_prenda = $1", [trabajo.id_prenda]);
  await transaccion(async client => {
    await bloquearPrenda(client, prenda.codigo);
    for (const region of trabajo.resultado.regiones) {
      const { rows } = await client.query(
        `INSERT INTO capas_prenda (id_prenda, nombre, orden, protegida, personalizable)
         SELECT $1, $2, COALESCE(MAX(orden) + 1, 0), $3, NOT $3::boolean FROM capas_prenda WHERE id_prenda = $1
         ON CONFLICT (id_prenda, nombre) DO UPDATE SET actualizado_en = NOW()
         RETURNING id_capa`,
        [trabajo.id_prenda, region.nombre, region.protegida],
      );
      await registrarMascara(client, {
        idPrenda: trabajo.id_prenda, idCapa: rows[0].id_capa, idFoto: trabajo.id_foto, ruta: region.ruta,
        sha256: region.sha256, cobertura: region.cobertura, origen: "automatica", usuario: req.user.id,
      });
    }
  });
  return responder(res, prenda.codigo);
}

async function capacidades(req, res) {
  try {
    const { segmentacion } = await procesador.salud();
    return res.json({ disponible: true, segmentacion });
  } catch {
    return res.json({ disponible: false, segmentacion: { asistida: [], automatica: [] } });
  }
}

// ---------- Colores ----------

async function listarColores(req, res) {
  const { rows } = await pool.query("SELECT id_color AS id, codigo, nombre, hex FROM colores WHERE activo ORDER BY nombre");
  return res.json(rows);
}

async function crearColor(req, res) {
  const nombre = texto(req.body?.nombre, "El nombre del color", 2, 60);
  const hex = String(req.body?.hex || "").trim().toUpperCase();
  if (!HEX.test(hex)) throw httpError(400, "El color debe tener el formato #RRGGBB.");
  const base = nombre.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32) || "color";
  const repetido = await pool.query(
    "SELECT nombre, hex FROM colores WHERE upper(hex) = $1 OR lower(nombre) = lower($2)", [hex, nombre]);
  if (repetido.rowCount) {
    const { nombre: otro, hex: otroHex } = repetido.rows[0];
    throw httpError(409, `Ya existe el color ${otro} (${otroHex}). Úsalo o cambia el nombre y el tono.`);
  }
  const { rows } = await pool.query(
    "INSERT INTO colores (codigo, nombre, hex) VALUES ($1, $2, $3) RETURNING id_color AS id, codigo, nombre, hex",
    [`${base}_${hex.slice(1).toLowerCase()}`, nombre, hex],
  );
  return res.status(201).json(rows[0]);
}

// ---------- Variantes ----------

async function crearVariantes(req, res) {
  const pedidas = req.body?.variantes;
  if (!Array.isArray(pedidas) || !pedidas.length || pedidas.length > MAX_VARIANTES) {
    throw httpError(400, "Elige al menos un color para generar variantes.");
  }
  const creadas = await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    const { rows: capas } = await client.query(
      `SELECT c.id_capa, c.nombre, jsonb_object_agg(k.id_color, k.nombre) AS colores
       FROM capas_prenda c
       JOIN capa_colores cc ON cc.id_capa = c.id_capa
       JOIN colores k ON k.id_color = cc.id_color
       WHERE c.id_prenda = $1 AND c.personalizable AND c.visible AND NOT c.protegida
       GROUP BY c.id_capa ORDER BY c.orden, c.creado_en`,
      [prenda.id_prenda],
    );
    const { rows: [{ total }] } = await client.query(
      "SELECT COUNT(*)::int AS total FROM variantes_prenda WHERE id_prenda = $1", [prenda.id_prenda]);
    if (total + pedidas.length > MAX_VARIANTES) throw httpError(409, `Cada producto admite hasta ${MAX_VARIANTES} variantes.`);

    let nuevas = 0;
    for (const pedida of pedidas) {
      const colores = {};
      for (const [idCapa, idColor] of Object.entries(pedida?.capas || {})) {
        const capa = capas.find(c => c.id_capa === idCapa);
        if (!capa || !Object.hasOwn(capa.colores, idColor)) {
          throw httpError(400, "Una capa o un color de la combinación no está en su paleta.");
        }
        colores[idCapa] = idColor;
      }
      const usadas = capas.filter(c => colores[c.id_capa]);
      if (!usadas.length) throw httpError(400, "Cada variante necesita color en al menos una capa.");
      const nombre = pedida.nombre
        ? texto(pedida.nombre, "El nombre de la variante", 2, 60)
        : usadas.map((c, i) => (i ? `${c.nombre.toLowerCase()} ${c.colores[colores[c.id_capa]].toLowerCase()}` : c.colores[colores[c.id_capa]]))
          .join(", ").slice(0, 60);
      const { rows } = await client.query(
        `INSERT INTO variantes_prenda (id_prenda, id_color, nombre, firma) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id_prenda, firma) DO NOTHING RETURNING id_variante`,
        [prenda.id_prenda, colores[usadas[0].id_capa], nombre, composicion.firmar(colores)],
      );
      if (!rows.length) continue; // La combinación ya existe.
      const id = rows[0].id_variante;
      for (const [capa, color] of Object.entries(colores)) {
        await client.query("INSERT INTO variante_capas (id_variante, id_capa, id_color) VALUES ($1, $2, $3)", [id, capa, color]);
      }
      await client.query(
        "INSERT INTO variante_tallas (id_variante, talla) SELECT $1, unnest($2::text[])", [id, prenda.tallas]);
      await trabajos.encolarVariante(client, prenda.id_prenda, id, req.user.id);
      nuevas += 1;
    }
    return nuevas;
  });
  if (!creadas) throw httpError(409, "Esas combinaciones ya existen en el producto.");
  trabajos.despertar();
  return responder(res, req.params.codigo, 202);
}

async function actualizarVariante(req, res) {
  const body = req.body || {};
  await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    const variante = await buscarVariante(client, req.params.id, prenda.id_prenda);
    if (body.nombre !== undefined) {
      await client.query("UPDATE variantes_prenda SET nombre = $2, actualizado_en = NOW() WHERE id_variante = $1",
        [variante.id_variante, texto(body.nombre, "El nombre de la variante", 2, 60)]);
    }
    if (body.activa !== undefined) {
      await client.query("UPDATE variantes_prenda SET activa = $2, actualizado_en = NOW() WHERE id_variante = $1",
        [variante.id_variante, booleano(body.activa, "La disponibilidad")]);
    }
    if (body.predeterminada === true) {
      await client.query("UPDATE variantes_prenda SET predeterminada = FALSE WHERE id_prenda = $1 AND predeterminada", [prenda.id_prenda]);
      await client.query("UPDATE variantes_prenda SET predeterminada = TRUE WHERE id_variante = $1", [variante.id_variante]);
    }
    if (body.existencias !== undefined) {
      await ajustarExistencias(client, variante, body.existencias, req.user.id, "Ajuste desde el panel");
    }
  });
  return responder(res, req.params.codigo);
}

async function ajustarExistencias(client, variante, existencias, idUsuario, motivo) {
  if (!existencias || typeof existencias !== "object" || Array.isArray(existencias)) {
    throw httpError(400, "Las existencias no son válidas.");
  }
  for (const [talla, stock] of Object.entries(existencias)) {
    if (!Number.isInteger(stock) || stock < 0 || stock > 1_000_000) throw httpError(400, "El stock no es válido.");
    const { rows } = await client.query(
      "SELECT stock FROM variante_tallas WHERE id_variante = $1 AND talla = $2 FOR UPDATE", [variante.id_variante, talla]);
    if (!rows.length) throw httpError(400, "La variante no tiene esa talla.");
    if (rows[0].stock === stock) continue;
    await client.query(
      "UPDATE variante_tallas SET stock = $3, actualizado_en = NOW() WHERE id_variante = $1 AND talla = $2",
      [variante.id_variante, talla, stock]);
    await client.query(
      `INSERT INTO movimientos_stock (id_prenda, id_color, id_variante, talla, tipo, cambio, stock_anterior, stock_nuevo, motivo, cambiado_por)
       VALUES ($1, $2, $3, $4, 'ajuste_manual', $5, $6, $7, $8, $9)`,
      [variante.id_prenda, variante.id_color, variante.id_variante, talla,
        stock - rows[0].stock, rows[0].stock, stock, motivo, idUsuario]);
  }
}

/** Acción sobre una variante (`/:id/accion`) o sobre todas las que la admiten. */
async function revisarVariantes(req, res) {
  const { accion } = req.params;
  await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    const { variantes } = await cargarProducto(client, prenda);
    let elegidas = variantes;
    if (req.params.id) {
      elegidas = variantes.filter(v => v.id === uuid(req.params.id));
      if (!elegidas.length) throw httpError(404, "La variante no existe.");
    }
    const enCola = v => ["pendiente", "procesando"].includes(v.estado);
    if (accion === "aprobar") {
      const aptas = elegidas.filter(v => !v.desactualizada && v.imagen
        && (v.estado === "lista" || (req.params.id && v.estado === "rechazada")));
      if (!aptas.length) throw httpError(409, "No hay variantes listas y al día para aprobar.");
      await client.query(
        `UPDATE variantes_prenda SET estado = 'aprobada', aprobada_por = $2, aprobada_en = NOW(), actualizado_en = NOW()
         WHERE id_variante = ANY($1)`, [aptas.map(v => v.id), req.user.id]);
    } else if (accion === "rechazar") {
      if (!["lista", "aprobada"].includes(elegidas[0].estado)) throw httpError(409, "Solo se rechaza una variante ya generada.");
      await client.query(
        `UPDATE variantes_prenda SET estado = 'rechazada', aprobada_por = NULL, aprobada_en = NULL, actualizado_en = NOW()
         WHERE id_variante = $1`, [elegidas[0].id]);
    } else {
      // En bloque solo se rehace lo que cambió o falló; lo rechazado sigue rechazado.
      const aptas = elegidas.filter(v => !enCola(v) && Object.keys(v.capas).length
        && (req.params.id || (v.desactualizada && v.estado !== "rechazada") || v.estado === "error"));
      if (!aptas.length) {
        throw httpError(409, req.params.id
          ? "La variante está en proceso o no tiene capas con color."
          : "Todas las variantes están al día.");
      }
      for (const variante of aptas) await trabajos.encolarVariante(client, prenda.id_prenda, variante.id, req.user.id);
    }
  });
  if (accion === "regenerar") trabajos.despertar();
  return responder(res, req.params.codigo, accion === "regenerar" ? 202 : 200);
}

async function eliminarVariante(req, res) {
  await transaccion(async client => {
    const prenda = await bloquearPrenda(client, req.params.codigo);
    const variante = await buscarVariante(client, req.params.id, prenda.id_prenda);
    const { rows } = await client.query(
      `SELECT EXISTS (SELECT 1 FROM detalle_pedidos WHERE id_variante = $1) AS con_pedidos,
              (SELECT COALESCE(SUM(stock), 0)::int FROM variante_tallas WHERE id_variante = $1) AS stock`,
      [variante.id_variante]);
    if (rows[0].con_pedidos) throw httpError(409, "La variante tiene pedidos: desactívala en lugar de eliminarla.");
    if (rows[0].stock) throw httpError(409, "La variante tiene existencias: ponlas en cero antes de eliminarla.");
    await client.query("DELETE FROM variantes_prenda WHERE id_variante = $1", [variante.id_variante]);
  });
  return responder(res, req.params.codigo);
}

module.exports = {
  listar, obtener, crear, actualizar, eliminar, publicar, retirar,
  subirFoto, hacerPrincipal, eliminarFoto, verFoto,
  crearCapa, actualizarCapa, ordenarCapas, eliminarCapa,
  guardarMascara, verMascara, listarVersiones, restaurarVersion,
  segmentar, verTrabajo, verPropuesta, aplicarAutomatica, capacidades,
  listarColores, crearColor,
  crearVariantes, actualizarVariante, revisarVariantes, eliminarVariante,
  ajustarExistencias,
};
