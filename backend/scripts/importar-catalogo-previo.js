/**
 * Lleva las prendas anteriores al panel: registra su recorte y su máscara
 * actuales como fotografía y capa editables. No cambia lo que ve la tienda y
 * se puede repetir: solo procesa prendas sin fotografías.
 *
 *   npm run importar-catalogo   (con el procesador encendido)
 */
require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env") });
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const pool = require("../config/db");
const { transaccion } = require("../config/transaccion");
const almacen = require("../services/almacenamiento");
const composicion = require("../services/composicion");
const procesador = require("../services/procesador");

const FRONTEND = path.resolve(__dirname, "..", "..", "frontend");

async function importar(prenda) {
  // vestido_001 → img/recortes/vestido-001.png y mascaras/mascara-001.png
  const recorte = await fs.readFile(path.join(FRONTEND, "img", "recortes", `${prenda.codigo.replaceAll("_", "-")}.png`)).catch(() => null);
  const mascara = await fs.readFile(path.join(FRONTEND, "mascaras", `mascara-${prenda.codigo.split("_").pop()}.png`)).catch(() => null);
  if (!recorte || !mascara) return false;

  const idFoto = crypto.randomUUID();
  const enPrenda = (carpeta, archivo) => almacen.rutaProducto(prenda.id_prenda, carpeta, archivo);
  const base = enPrenda("base", `${idFoto}.webp`);
  const miniatura = enPrenda("miniaturas", `${idFoto}.webp`);
  const ruta = enPrenda("mascaras", `${crypto.randomUUID()}.png`);
  const foto = await almacen.conTemporal(recorte, entrada =>
    procesador.ingresarFoto({ entrada, original: enPrenda("originales", idFoto), base, miniatura }));
  const datos = await almacen.conTemporal(mascara, entrada =>
    procesador.guardarMascara({ entrada, base, destino: ruta }));

  await transaccion(async client => {
    await client.query(
      `INSERT INTO fotos_prenda (id_foto, id_prenda, ruta_original, ruta_base, ruta_miniatura, sha256,
         formato, bytes, ancho_original, alto_original, ancho, alto)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [idFoto, prenda.id_prenda, foto.original, base, miniatura, foto.sha256, foto.formato, foto.bytes,
        foto.ancho_original, foto.alto_original, foto.ancho, foto.alto]);
    const { rows: [{ id_capa: idCapa }] } = await client.query(
      `INSERT INTO capas_prenda (id_prenda, nombre, validacion) VALUES ($1, 'Tela principal', 'validada')
       ON CONFLICT (id_prenda, nombre) DO UPDATE SET validacion = 'validada' RETURNING id_capa`, [prenda.id_prenda]);
    await client.query(
      `INSERT INTO mascaras_capa (id_prenda, id_capa, id_foto, version, ruta, sha256, cobertura, origen)
       VALUES ($1, $2, $3, 1, $4, $5, $6, 'importada')`,
      [prenda.id_prenda, idCapa, idFoto, ruta, datos.sha256, datos.cobertura]);
    const { rows: variantes } = await client.query(
      "SELECT id_variante, id_color FROM variantes_prenda WHERE id_prenda = $1 AND firma LIKE 'color:%'", [prenda.id_prenda]);
    for (const { id_variante: idVariante, id_color: idColor } of variantes) {
      await client.query("INSERT INTO capa_colores (id_capa, id_color) VALUES ($1, $2) ON CONFLICT DO NOTHING", [idCapa, idColor]);
      await client.query("INSERT INTO variante_capas (id_variante, id_capa, id_color) VALUES ($1, $2, $3)", [idVariante, idCapa, idColor]);
      await client.query("UPDATE variantes_prenda SET firma = $2 WHERE id_variante = $1",
        [idVariante, composicion.firmar({ [idCapa]: idColor })]);
    }
  });
  return true;
}

async function main() {
  const { rows } = await pool.query(
    `SELECT id_prenda, codigo FROM prendas p
     WHERE NOT EXISTS (SELECT 1 FROM fotos_prenda f WHERE f.id_prenda = p.id_prenda) ORDER BY codigo`);
  for (const prenda of rows) {
    console.log(prenda.codigo, await importar(prenda) ? "importada" : "sin recorte o máscara previos, se omite");
  }
  if (!rows.length) console.log("Todas las prendas ya tienen fotografías.");
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => pool.end());
