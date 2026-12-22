const pool = require("../config/db");

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PRODUCT_CODE_PATTERN = /^[a-z0-9_]{3,30}$/i;
const RESPONSE_STATES = ["EN_REVISION", "APROBADA", "DESCARTADA"];

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function list(req, res, next) {
  if (!["cliente", "administradora", "superadministrador", "asesora", "almacenista"].includes(req.user.rol)) {
    return res.status(403).json({ error: "No tienes permiso para consultar sugerencias." });
  }

  try {
    const userId = ["cliente", "asesora", "almacenista"].includes(req.user.rol) ? req.user.id : null;
    const result = await pool.query(
      `SELECT s.id, s.usuario_id, s.prenda_id, p.codigo AS prenda_codigo,
              p.nombre AS nombre_prenda, p.nombre AS prenda_nombre, s.color_sugerido, s.nota, s.estado,
              s.respuesta_staff, s.respondido_por,
              CASE WHEN r.id_usuario IS NULL THEN NULL
                   ELSE concat_ws(' ', r.nombres, r.apellidos) END AS respondido_por_nombre,
              s.creado_en, s.respondido_en,
              concat_ws(' ', u.nombres, u.apellidos) AS usuario_nombre,
              (SELECT t.telefono FROM usuario_telefonos t
               WHERE t.id_usuario = u.id_usuario
               ORDER BY t.es_principal DESC LIMIT 1) AS usuario_telefono
       FROM sugerencias_color s
       JOIN usuarios u ON u.id_usuario = s.usuario_id
       JOIN prendas p ON p.id_prenda = s.prenda_id
       LEFT JOIN usuarios r ON r.id_usuario = s.respondido_por
       WHERE ($1::uuid IS NULL OR s.usuario_id = $1)
       ORDER BY s.creado_en DESC`,
      [userId],
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
}

async function create(req, res, next) {
  const product = String(req.body?.id_prenda || req.body?.prenda_id || "").trim();
  const color = typeof req.body?.color_propuesto === "string"
    ? req.body.color_propuesto.trim()
    : typeof req.body?.color_sugerido === "string"
    ? req.body.color_sugerido.trim()
    : "";
  const note = typeof req.body?.nota === "string" ? req.body.nota.trim() : "";
  if ((!UUID_PATTERN.test(product) && !PRODUCT_CODE_PATTERN.test(product))
    || color.length < 2 || color.length > 80 || note.length > 1000) {
    return res.status(400).json({ error: "La prenda, el color o la nota no son válidos." });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const productResult = await client.query(
      `SELECT id_prenda, codigo, nombre FROM prendas
       WHERE activa = TRUE AND (id_prenda::text = $1 OR codigo = $1)
       LIMIT 1 FOR SHARE`,
      [product],
    );
    if (!productResult.rowCount) throw httpError(404, "La prenda ya no está disponible.");

    const productId = productResult.rows[0].id_prenda;
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`${req.user.id}:${productId}`],
    );

    const result = await client.query(
      `INSERT INTO sugerencias_color (usuario_id, prenda_id, color_sugerido, nota)
       VALUES ($1, $2, $3, $4)
       RETURNING id, usuario_id, prenda_id, color_sugerido, nota, estado,
                 respuesta_staff, respondido_por, creado_en, respondido_en`,
      [req.user.id, productId, color, note || null],
    );
    await client.query("COMMIT");
    return res.status(201).json({
      ...result.rows[0],
      prenda_codigo: productResult.rows[0].codigo,
      prenda_nombre: productResult.rows[0].nombre,
      nombre_prenda: productResult.rows[0].nombre,
    });
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("No se pudo revertir el envío de sugerencia:", rollbackError);
      }
    }
    if (error.code === "23505" || error.code === "23514") {
      return res.status(409).json({ error: "Ya enviaste una sugerencia para este vestido." });
    }
    return next(error);
  } finally {
    client?.release();
  }
}

async function respond(req, res, next) {
  const id = String(req.params.id || "");
  const status = String(req.body?.estado || "");
  const response = typeof req.body?.respuesta_staff === "string"
    ? req.body.respuesta_staff.trim()
    : "";
  if (!UUID_PATTERN.test(id) || !RESPONSE_STATES.includes(status) || response.length > 1000) {
    return res.status(400).json({ error: "El estado o la respuesta no son válidos." });
  }

  try {
    const result = await pool.query(
      `UPDATE sugerencias_color
       SET estado = $2,
           respuesta_staff = COALESCE($3, respuesta_staff),
           respondido_por = $4,
           respondido_en = NOW()
       WHERE id = $1
       RETURNING id, usuario_id, prenda_id, color_sugerido, nota, estado,
                 respuesta_staff, respondido_por, creado_en, respondido_en`,
      [id, status, response || null, req.user.id],
    );
    if (!result.rowCount) return res.status(404).json({ error: "La sugerencia no existe." });
    return res.json(result.rows[0]);
  } catch (error) {
    return next(error);
  }
}

module.exports = { list, create, respond };
