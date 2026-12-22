const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

const RAIZ = path.resolve(process.env.ALMACEN_DIR || path.join(__dirname, "..", "..", "storage"));
const RUTA_SEGURA = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.(?:png|jpg|webp|bin)$/;
const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
// Lo único que se sirve sin sesión. Originales, bases y máscaras son privados.
const RUTA_PUBLICA = new RegExp(`^productos/${UUID}/(?:variantes|miniaturas|combinaciones)/[A-Za-z0-9_-]+\\.webp$`);
const PREFIJO_URL = "/media/";

function absoluta(relativa) {
  if (!RUTA_SEGURA.test(relativa)) throw new Error(`Ruta de almacén no válida: ${relativa}`);
  return path.join(RAIZ, relativa);
}

/** Ruta dentro de la carpeta de un producto. */
function rutaProducto(idPrenda, carpeta, archivo) {
  return `productos/${idPrenda}/${carpeta}/${archivo}`;
}

function urlPublica(relativa) {
  return PREFIJO_URL + relativa;
}

/** Guarda los bytes recibidos en un temporal, lo entrega a `tarea` y lo borra. */
async function conTemporal(datos, tarea) {
  const relativa = `tmp/${crypto.randomUUID()}.bin`;
  const destino = absoluta(relativa);
  await fs.mkdir(path.dirname(destino), { recursive: true });
  await fs.writeFile(destino, datos, { mode: 0o600, flag: "wx" });
  try {
    return await tarea(relativa);
  } finally {
    await fs.rm(destino, { force: true });
  }
}

async function existe(relativa) {
  return fs.access(absoluta(relativa)).then(() => true, () => false);
}

async function borrar(...relativas) {
  await Promise.all(relativas.map(ruta => fs.rm(absoluta(ruta), { force: true })));
}

async function borrarProducto(idPrenda) {
  if (!new RegExp(`^${UUID}$`).test(idPrenda)) throw new Error("Identificador no válido.");
  await fs.rm(path.join(RAIZ, "productos", idPrenda), { recursive: true, force: true });
}

function enviar(res, relativa, opciones = {}) {
  absoluta(relativa);
  res.set("X-Content-Type-Options", "nosniff");
  return new Promise((resolve, reject) => {
    res.sendFile(relativa, { root: RAIZ, cacheControl: false, ...opciones }, error => {
      if (!error || res.headersSent) return resolve();
      if (error.status !== 404) return reject(error);
      return resolve(res.status(404).json({ error: "El archivo ya no está disponible." }));
    });
  });
}

/** Middleware de /media: solo rutas públicas, con caché permanente. */
function medios(req, res, next) {
  const relativa = req.path.slice(1);
  if (!["GET", "HEAD"].includes(req.method) || !RUTA_PUBLICA.test(relativa)) {
    return res.status(404).send("Archivo no encontrado.");
  }
  // Los nombres dependen del contenido: un archivo nunca cambia.
  res.set("Cache-Control", "public, max-age=31536000, immutable");
  res.set("Cross-Origin-Resource-Policy", "cross-origin");
  return enviar(res, relativa).catch(next);
}

module.exports = {
  RAIZ, PREFIJO_URL, rutaProducto, urlPublica, conTemporal, existe, borrar, borrarProducto, enviar, medios,
};
