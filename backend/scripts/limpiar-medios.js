/**
 * Retira del almacén los archivos que ya no usa ningún registro.
 *
 *   npm run limpiar-medios                 (solo informa)
 *   npm run limpiar-medios -- --aplicar    (borra)
 *
 * Nunca toca archivos de menos de 24 horas ni imágenes que aparecen en pedidos.
 */
require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env") });
const fs = require("node:fs/promises");
const path = require("node:path");
const pool = require("../config/db");
const { RAIZ, PREFIJO_URL } = require("../services/almacenamiento");

const ANTIGUEDAD_MS = Number(process.env.LIMPIEZA_HORAS ?? 24) * 3_600_000;

async function enUso() {
  await pool.query(
    `DELETE FROM trabajos_imagen
     WHERE estado IN ('listo', 'error') AND actualizado_en < NOW() - $1 * INTERVAL '1 millisecond'`, [ANTIGUEDAD_MS]);
  const { rows } = await pool.query(
    `SELECT ruta_original AS ruta FROM fotos_prenda
     UNION SELECT ruta_base FROM fotos_prenda
     UNION SELECT ruta_miniatura FROM fotos_prenda
     UNION SELECT ruta FROM mascaras_capa
     UNION SELECT ruta FROM imagenes_variante
     UNION SELECT ruta_miniatura FROM imagenes_variante
     UNION SELECT ruta FROM combinaciones_visuales
     UNION SELECT resultado->>'ruta' FROM trabajos_imagen WHERE resultado ? 'ruta'
     UNION SELECT r->>'ruta' FROM trabajos_imagen, jsonb_array_elements(resultado->'regiones') r
       WHERE jsonb_typeof(resultado->'regiones') = 'array'
     UNION SELECT substr(imagen_url, length($1) + 1) FROM detalle_pedidos WHERE starts_with(imagen_url, $1)
     UNION SELECT substr(imagen_url, length($1) + 1) FROM variantes_prenda WHERE starts_with(imagen_url, $1)
     UNION SELECT substr(miniatura_url, length($1) + 1) FROM variantes_prenda WHERE starts_with(miniatura_url, $1)`,
    [PREFIJO_URL]);
  return new Set(rows.map(f => f.ruta));
}

async function main() {
  const aplicar = process.argv.includes("--aplicar");
  const usados = await enUso();
  const entradas = await fs.readdir(RAIZ, { recursive: true, withFileTypes: true }).catch(error => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  let archivos = 0;
  let bytes = 0;
  for (const entrada of entradas.filter(e => e.isFile())) {
    const completa = path.join(entrada.parentPath, entrada.name);
    if (usados.has(path.relative(RAIZ, completa).split(path.sep).join("/"))) continue;
    const { mtimeMs, size } = await fs.stat(completa);
    if (Date.now() - mtimeMs < ANTIGUEDAD_MS) continue;
    archivos += 1;
    bytes += size;
    if (aplicar) await fs.rm(completa);
  }
  console.log(`${archivos} archivos sin uso (${(bytes / 1e6).toFixed(1)} MB)${aplicar ? " eliminados." : ". Ejecuta con --aplicar para borrarlos."}`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => pool.end());
