const pool = require("../config/db");

const DEFAULT_APIBS_URL = "http://127.0.0.1:8000";
const FUENTE_MANUAL_PREFIX = "manual:";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function getApibsEndpoint() {
  const base = (process.env.APIBS_URL || DEFAULT_APIBS_URL).trim().replace(/\/+$/, "");
  return base.endsWith("/api/v1/rate") ? base : `${base}/api/v1/rate`;
}

function getTimeoutMs() {
  const parsed = Number.parseInt(process.env.APIBS_TIMEOUT_MS || "10000", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 10000;
}

function parseApibsPayload(payload) {
  const rate = Number(payload?.rate);
  const effectiveDate = String(payload?.effective_date || "").trim();
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error("APIBs devolvió una tasa con formato inválido.");
  }
  if (!DATE_PATTERN.test(effectiveDate)) {
    throw new Error("APIBs devolvió una fecha valor inválida.");
  }
  const source = typeof payload?.source === "string" && payload.source.trim()
    ? payload.source.trim()
    : "https://www.bcv.org.ve/";
  const fetchedAt = typeof payload?.fetched_at === "string" && payload.fetched_at.trim()
    ? payload.fetched_at.trim()
    : new Date().toISOString();
  return {
    rate,
    effectiveDate,
    source,
    fetchedAt,
    cached: Boolean(payload?.cached),
  };
}

async function fetchApibsRate() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), getTimeoutMs());
  try {
    const response = await fetch(getApibsEndpoint(), {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "BodyLoveU/1.0 (APIBs BCV lookup)",
      },
    });
    if (!response.ok) {
      throw new Error(`APIBs respondió HTTP ${response.status}.`);
    }
    return parseApibsPayload(await response.json());
  } finally {
    clearTimeout(timeout);
  }
}

async function getManualRateForDate(fechaTasa) {
  const result = await pool.query(
    `SELECT fecha_tasa, tasa, fuente, consultada_en
     FROM tasas_cambio_bcv
     WHERE fecha_tasa = $1::date
       AND estado = 'valida'
       AND fuente LIKE $2
     LIMIT 1`,
    [fechaTasa, `${FUENTE_MANUAL_PREFIX}%`],
  );
  return result.rows[0] || null;
}

async function getLastSavedRate() {
  const cached = await pool.query(
    `SELECT fecha_tasa, tasa, fuente, consultada_en
     FROM tasas_cambio_bcv
     WHERE estado = 'valida'
     ORDER BY fecha_tasa DESC, consultada_en DESC
     LIMIT 1`,
  );
  return cached.rows[0] || null;
}

/**
 * Consulta la tasa USD/VES en modo solo lectura (no muta la BD en GET).
 * Prioridad: tasa manual vigente para esa fecha -> APIBs -> última tasa en BD.
 */
async function getBcvRate() {
  try {
    const { rate, effectiveDate, source, fetchedAt, cached } = await fetchApibsRate();
    const manual = await getManualRateForDate(effectiveDate);
    if (manual) {
      return { ...manual, obsoleta: false, manual: true };
    }
    return {
      fecha_tasa: effectiveDate,
      tasa: rate,
      fuente: source,
      consultada_en: fetchedAt,
      cached,
      obsoleta: false,
      manual: false,
    };
  } catch (error) {
    console.error("No se pudo consultar APIBs para la tasa BCV:", error.message);
    const saved = await getLastSavedRate();
    if (saved) {
      return {
        ...saved,
        obsoleta: true,
        manual: String(saved.fuente || "").startsWith(FUENTE_MANUAL_PREFIX),
      };
    }

    const unavailable = new Error("No se pudo obtener ni recuperar una tasa BCV válida.");
    unavailable.status = 503;
    throw unavailable;
  }
}

async function setManualBcvRate({ tasa, fechaTasa, usuarioId }) {
  const rate = Number(tasa);
  if (!Number.isFinite(rate) || rate <= 0) {
    const error = new Error("La tasa manual debe ser un número mayor que cero.");
    error.status = 400;
    throw error;
  }
  const hasDate = fechaTasa !== undefined && fechaTasa !== null && String(fechaTasa).trim() !== "";
  const dateValue = hasDate ? String(fechaTasa).trim() : null;
  if (dateValue && !DATE_PATTERN.test(dateValue)) {
    const error = new Error("La fecha debe tener el formato YYYY-MM-DD.");
    error.status = 400;
    throw error;
  }

  const fuente = `${FUENTE_MANUAL_PREFIX}${usuarioId || "admin"}`;
  const result = await pool.query(
    `INSERT INTO tasas_cambio_bcv (fecha_tasa, tasa, fuente, estado)
     VALUES (COALESCE($1::date, CURRENT_DATE), $2, $3, 'valida')
     ON CONFLICT (fecha_tasa) DO UPDATE SET
       tasa = EXCLUDED.tasa,
       fuente = EXCLUDED.fuente,
       estado = 'valida',
       consultada_en = NOW()
     RETURNING fecha_tasa, tasa, fuente, consultada_en`,
    [dateValue, rate, fuente],
  );
  return { ...result.rows[0], obsoleta: false, manual: true };
}

module.exports = {
  getBcvRate,
  setManualBcvRate,
  parseApibsPayload,
};
