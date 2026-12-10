const pool = require("../config/db");

const BCV_URL = process.env.BCV_URL || "https://www.bcv.org.ve/";

function parseBcvRate(html) {
  const section = html.match(/id=["']dolar["'][\s\S]{0,4000}?<strong[^>]*>\s*([\d.,]+)\s*<\/strong>/i);
  if (!section) throw new Error("No se encontró la tasa USD publicada por el BCV.");

  const normalized = section[1].includes(",")
    ? section[1].replace(/\./g, "").replace(",", ".")
    : section[1];
  const rate = Number(normalized);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error("El BCV devolvió una tasa con formato inválido.");
  }
  return rate;
}

async function fetchBcvRate() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(BCV_URL, {
      signal: controller.signal,
      headers: { "User-Agent": "BodyLoveU/1.0 (BCV rate lookup)" },
    });
    if (!response.ok) {
      throw new Error(`El BCV respondió HTTP ${response.status}.`);
    }
    return parseBcvRate(await response.text());
  } finally {
    clearTimeout(timeout);
  }
}

async function getBcvRate() {
  try {
    const rate = await fetchBcvRate();
    const result = await pool.query(
      `INSERT INTO tasas_cambio_bcv (fecha_tasa, tasa, fuente, estado)
       VALUES (CURRENT_DATE, $1, $2, 'valida')
       ON CONFLICT (fecha_tasa) DO UPDATE SET
         tasa = EXCLUDED.tasa,
         fuente = EXCLUDED.fuente,
         estado = 'valida',
         consultada_en = NOW()
       RETURNING fecha_tasa, tasa, fuente, consultada_en`,
      [rate, BCV_URL],
    );
    return { ...result.rows[0], obsoleta: false };
  } catch (error) {
    console.error("No se pudo consultar la tasa BCV:", error);
    const cached = await pool.query(
      `SELECT fecha_tasa, tasa, fuente, consultada_en
       FROM tasas_cambio_bcv
       WHERE estado = 'valida'
       ORDER BY fecha_tasa DESC, consultada_en DESC
       LIMIT 1`,
    );
    if (cached.rowCount) return { ...cached.rows[0], obsoleta: true };

    const unavailable = new Error("No se pudo obtener ni recuperar una tasa BCV válida.");
    unavailable.status = 503;
    throw unavailable;
  }
}

module.exports = { getBcvRate, parseBcvRate };
