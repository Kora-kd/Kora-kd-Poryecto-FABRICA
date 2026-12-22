const crypto = require("node:crypto");
const almacen = require("./almacenamiento");
const procesador = require("./procesador");

// Súbela junto con VERSION_MOTOR del procesador si cambia el algoritmo.
const VERSION_MOTOR = "1";

/** Fotos de la prenda con las máscaras vigentes de sus capas. */
async function cargarFotos(db, idPrenda) {
  const { rows } = await db.query(
    `SELECT f.id_foto, f.sha256, f.ruta_base, f.ruta_miniatura, f.ancho, f.alto,
            COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                       'capa', c.id_capa, 'orden', c.orden, 'protegida', c.protegida,
                       'visible', c.visible, 'ruta', m.ruta, 'sha256', m.sha256,
                       'cobertura', m.cobertura) ORDER BY c.orden, c.id_capa)
              FROM mascaras_capa m
              JOIN capas_prenda c ON c.id_capa = m.id_capa
              WHERE m.id_foto = f.id_foto AND m.vigente
            ), '[]'::jsonb) AS mascaras
     FROM fotos_prenda f
     WHERE f.id_prenda = $1
     ORDER BY f.orden, f.creado_en`,
    [idPrenda],
  );
  return rows;
}

/**
 * Qué hay que dibujar para una foto. `colores` es { idCapa: "#RRGGBB" }.
 * La clave resume todo lo que influye en el resultado: misma clave, misma imagen.
 */
function planificar(foto, colores) {
  const capas = foto.mascaras
    .filter(m => Number(m.cobertura) > 0 && (m.protegida || m.visible))
    .map(m => ({
      mascara: m.ruta,
      sha256: m.sha256,
      orden: m.orden,
      protegida: m.protegida,
      color: m.protegida ? null : (colores[m.capa] || null),
    }));
  const clave = crypto.createHash("sha256").update(JSON.stringify([
    VERSION_MOTOR,
    foto.sha256,
    capas.map(c => [c.sha256, c.orden, c.protegida, c.color?.toUpperCase() || null]),
  ])).digest("hex");
  return { clave, capas, colorea: capas.some(c => c.color) };
}

/** Genera la imagen si aún no existe y devuelve sus rutas. */
async function dibujar(idPrenda, foto, plan, carpeta) {
  const ruta = almacen.rutaProducto(idPrenda, carpeta, `${plan.clave}.webp`);
  const miniatura = almacen.rutaProducto(idPrenda, "miniaturas", `v-${plan.clave}.webp`);
  const listas = await Promise.all([almacen.existe(ruta), almacen.existe(miniatura)]);
  if (!listas.every(Boolean)) {
    await procesador.generarVariante({
      base: foto.ruta_base,
      capas: plan.capas.map(({ sha256, ...capa }) => capa),
      destino: ruta,
      miniatura,
    });
  }
  return { ruta, miniatura };
}

/** Identifica una combinación capa:color sin importar el orden recibido. */
function firmar(combinacion) {
  return Object.entries(combinacion).map(([capa, color]) => `${capa}:${color}`).sort().join("|");
}

module.exports = { cargarFotos, planificar, dibujar, firmar };
