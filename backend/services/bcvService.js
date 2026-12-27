const pool = require("../config/db");

const DEFAULT_APIBS_URL = "http://127.0.0.1:8000";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SOURCE_LENGTH = 30;

function getApibsEndpoint() {
  const base = (process.env.APIBS_URL || DEFAULT_APIBS_URL).trim().replace(/\/+$/, "");
  return base.endsWith("/api/v1/rate") ? base : `${base}/api/v1/rate`;
}

function getTimeoutMs() {
  const parsed = Number.parseInt(process.env.APIBS_TIMEOUT_MS || "10000", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 10000;
}

function normalizeSourceForDb(source) {
  const clean = String(source || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/+$/, "");
  return (clean || "bcv.org.ve").slice(0, MAX_SOURCE_LENGTH);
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

async function saveApibsRate({ rate, effectiveDate, source }, db = pool) {
  const roundedRate = Number(Number(rate).toFixed(4));
  const dbSource = normalizeSourceForDb(source);
  const latest = await db.query(
    `SELECT id_tasa, fecha_vigencia, tasa_bs_por_usd, fuente, creada_en
     FROM tasas_cambio_bcv
     WHERE activa = TRUE
     ORDER BY fecha_vigencia DESC, creada_en DESC, id_tasa DESC
     LIMIT 1`,
  );
  const current = latest.rows[0];
  if (
    current
    && Number(Number(current.tasa_bs_por_usd).toFixed(4)) === roundedRate
    && new Date(current.fecha_vigencia).toISOString().slice(0, 10) === effectiveDate
  ) {
    return current;
  }

  const inserted = await db.query(
    `INSERT INTO tasas_cambio_bcv (tasa_bs_por_usd, fecha_vigencia, fuente, activa)
     VALUES ($1, $2::date, $3, TRUE)
     RETURNING id_tasa, fecha_vigencia, tasa_bs_por_usd, fuente, creada_en`,
    [roundedRate, effectiveDate, dbSource],
  );
  return inserted.rows[0];
}

async function getLastSavedRate(db = pool) {
  const cached = await db.query(
    `SELECT id_tasa, fecha_vigencia, tasa_bs_por_usd, fuente, creada_en
     FROM tasas_cambio_bcv
     WHERE activa = TRUE
     ORDER BY fecha_vigencia DESC, creada_en DESC, id_tasa DESC
     LIMIT 1`,
  );
  const row = cached.rows[0];
  if (!row) return null;
  return {
    id_tasa: row.id_tasa,
    fecha_tasa: new Date(row.fecha_vigencia).toISOString().slice(0, 10),
    tasa: Number(row.tasa_bs_por_usd),
    fuente: row.fuente,
    consultada_en: new Date(row.creada_en).toISOString(),
    cached: true,
    obsoleta: true,
  };
}

/**
 * Consulta la tasa oficial USD/VES desde APIBs y sincroniza el respaldo en BD.
 * Si APIBs falla, devuelve la última tasa válida guardada en BD (obsoleta: true).
 * No existe ajuste manual.
 */
async function getBcvRate({
  fetcher = fetchApibsRate,
  saver = saveApibsRate,
  fallback = getLastSavedRate,
} = {}) {
  try {
    const parsed = await fetcher();
    let persisted = null;
    try {
      persisted = await saver(parsed);
    } catch (saveError) {
      console.error("No se pudo respaldar la tasa BCV en BD:", saveError.message);
    }
    return {
      id_tasa: persisted?.id_tasa ?? null,
      fecha_tasa: parsed.effectiveDate,
      tasa: parsed.rate,
      fuente: parsed.source,
      consultada_en: parsed.fetchedAt,
      cached: parsed.cached,
      obsoleta: false,
    };
  } catch (error) {
    console.error("No se pudo consultar APIBs para la tasa BCV:", error.message);
    const saved = await fallback();
    if (saved) {
      return saved;
    }

    const unavailable = new Error("No se pudo obtener ni recuperar una tasa BCV válida.");
    unavailable.status = 503;
    throw unavailable;
  }
}

module.exports = {
  getBcvRate,
  parseApibsPayload,
  normalizeSourceForDb,
  saveApibsRate,
  getLastSavedRate,
};
