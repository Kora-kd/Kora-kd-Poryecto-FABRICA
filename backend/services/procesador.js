const { httpError } = require("../config/transaccion");

const URL_BASE = (process.env.PROCESADOR_URL || "http://127.0.0.1:8090").replace(/\/+$/, "");
const ESPERA_MS = 90_000;

async function pedir(ruta, cuerpo, espera = ESPERA_MS) {
  let respuesta;
  try {
    respuesta = await fetch(URL_BASE + ruta, {
      method: cuerpo ? "POST" : "GET",
      headers: {
        "X-Procesador-Token": process.env.PROCESADOR_TOKEN || "",
        ...(cuerpo ? { "Content-Type": "application/json" } : {}),
      },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(espera),
    });
  } catch (error) {
    console.error("El procesador de imágenes no respondió:", error.cause?.code || error.name);
    throw httpError(424, "El procesador de imágenes no está disponible.");
  }
  const datos = await respuesta.json().catch(() => null);
  if (respuesta.ok) return datos;
  if (respuesta.status === 422) {
    // 422 con `detail` es un fallo de contrato entre servicios, no del usuario.
    if (!datos?.error) console.error("Petición rechazada por el procesador:", JSON.stringify(datos));
    const error = httpError(422, datos?.error || "Los datos de la imagen no son válidos.");
    error.definitivo = true;
    throw error;
  }
  console.error(`El procesador respondió ${respuesta.status} en ${ruta}.`);
  throw httpError(424, "El procesador de imágenes no pudo completar la operación.");
}

module.exports = {
  salud: () => pedir("/salud", null, 3_000),
  ingresarFoto: cuerpo => pedir("/fotos", cuerpo),
  guardarMascara: cuerpo => pedir("/mascaras", cuerpo),
  generarVariante: cuerpo => pedir("/variantes", cuerpo),
  segmentarAsistida: cuerpo => pedir("/segmentar/asistida", cuerpo),
  segmentarAutomatica: cuerpo => pedir("/segmentar/automatica", cuerpo),
};
