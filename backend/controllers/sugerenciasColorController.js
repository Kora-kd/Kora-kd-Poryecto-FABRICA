const pool = require("../config/db");
const { httpError, transaccion } = require("../config/transaccion");
const { idDesdeRuta } = require("../services/catalogoService");
const { parsePositiveInt } = require("../services/pedidoService");
const { roleMatches } = require("../services/roleService");

const SUBJECT_PREFIX = "Sugerencia de color";
const SUBJECT_PATTERN = /^Sugerencia de color \[prenda_([1-9]\d*)\]:\s*(.+)$/;
const RESPONSE_STATES = ["EN_REVISION", "APROBADA", "DESCARTADA"];
const STATE_ALIASES = Object.freeze({
  ABIERTA: "PENDIENTE",
  CERRADA: "APROBADA",
  PENDIENTE: "PENDIENTE",
  EN_REVISION: "EN_REVISION",
  APROBADA: "APROBADA",
  DESCARTADA: "DESCARTADA",
});

function buildSubject(idPrenda, colorSugerido) {
  const prefix = `${SUBJECT_PREFIX} [prenda_${idPrenda}]: `;
  return `${prefix}${colorSugerido}`.slice(0, 120);
}

function parseSubject(asunto) {
  const match = String(asunto || "").match(SUBJECT_PATTERN);
  if (!match) {
    return {
      idPrenda: null,
      colorSugerido: String(asunto || "").replace(/^Sugerencia de color[:\s-]*/i, "").trim() || "Color sugerido",
    };
  }
  return {
    idPrenda: Number(match[1]),
    colorSugerido: match[2].trim(),
  };
}

function formatSuggestionRow(row, garmentNames = new Map()) {
  const parsed = parseSubject(row.asunto);
  const prendaCodigo = parsed.idPrenda ? `prenda_${parsed.idPrenda}` : null;
  const prendaNombre = (parsed.idPrenda && garmentNames.get(parsed.idPrenda))
    || prendaCodigo
    || "Prenda";
  const estado = STATE_ALIASES[String(row.estado_consulta || "").toUpperCase()] || row.estado_consulta;

  return {
    id: row.id_consulta,
    id_consulta: row.id_consulta,
    usuario_id: row.id_usuario,
    prenda_id: prendaCodigo,
    prenda_codigo: prendaCodigo,
    prenda_nombre: prendaNombre,
    nombre_prenda: prendaNombre,
    color_sugerido: parsed.colorSugerido,
    nota: row.mensaje || null,
    estado,
    respuesta_staff: row.respuesta_atencion || null,
    respondido_por: row.id_usuario_atencion || null,
    respondido_por_nombre: row.respondido_por_nombre || null,
    creado_en: row.fecha_consulta,
    respondido_en: row.fecha_respuesta || null,
    usuario_nombre: row.usuario_nombre || null,
    usuario_telefono: row.usuario_telefono || null,
  };
}

async function loadGarmentNames(db, ids) {
  const uniqueIds = [...new Set(ids.filter(id => Number.isInteger(id) && id > 0))];
  if (!uniqueIds.length) return new Map();
  const { rows } = await db.query(
    "SELECT id_prenda, nombre_prenda FROM prendas WHERE id_prenda = ANY($1::int[])",
    [uniqueIds],
  );
  return new Map(rows.map(row => [row.id_prenda, row.nombre_prenda]));
}

async function list(req, res, next) {
  if (!roleMatches(req.user, ["usuario_normal", "almacenista", "administrador", "root"])) {
    return res.status(403).json({ error: "No tienes permiso para consultar sugerencias." });
  }

  try {
    const isStaff = roleMatches(req.user, ["administrador", "root"]);
    const result = await pool.query(
      `SELECT c.id_consulta, c.id_usuario, c.id_usuario_atencion,
              c.asunto, c.mensaje, c.respuesta_atencion, c.estado_consulta,
              c.fecha_consulta, c.fecha_respuesta,
              concat_ws(' ', u.primer_nombre, u.segundo_nombre,
                        u.primer_apellido, u.segundo_apellido) AS usuario_nombre,
              (SELECT t.numero_telefono FROM telefonos_usuario t
               WHERE t.id_usuario = u.id_usuario
               ORDER BY t.es_principal DESC, t.id_telefono DESC LIMIT 1) AS usuario_telefono,
              CASE WHEN r.id_usuario IS NULL THEN NULL
                   ELSE concat_ws(' ', r.primer_nombre, r.segundo_nombre,
                                  r.primer_apellido, r.segundo_apellido)
              END AS respondido_por_nombre
       FROM consultas_clientes c
       JOIN usuarios u ON u.id_usuario = c.id_usuario
       LEFT JOIN usuarios r ON r.id_usuario = c.id_usuario_atencion
       WHERE c.asunto LIKE $1
         AND ($2::int IS NULL OR c.id_usuario = $2)
       ORDER BY c.fecha_consulta DESC, c.id_consulta DESC`,
      [`${SUBJECT_PREFIX}%`, isStaff ? null : req.user.id],
    );

    const garmentIds = result.rows.map(row => parseSubject(row.asunto).idPrenda);
    const garmentNames = await loadGarmentNames(pool, garmentIds);
    return res.json(result.rows.map(row => formatSuggestionRow(row, garmentNames)));
  } catch (error) {
    return next(error);
  }
}

async function create(req, res, next) {
  if (!roleMatches(req.user, ["usuario_normal", "almacenista", "administrador", "root"])) {
    return res.status(403).json({ error: "No tienes permiso para enviar sugerencias." });
  }

  const rawProduct = req.body?.id_prenda ?? req.body?.prenda_id;
  let idPrenda;
  try {
    idPrenda = idDesdeRuta(rawProduct);
  } catch {
    return res.status(400).json({ error: "La prenda indicada no es válida." });
  }

  const color = typeof req.body?.color_sugerido === "string"
    ? req.body.color_sugerido.trim()
    : typeof req.body?.color_propuesto === "string"
      ? req.body.color_propuesto.trim()
      : "";
  const note = typeof req.body?.nota === "string" ? req.body.nota.trim() : "";

  if (color.length < 2 || color.length > 80 || note.length > 1000) {
    return res.status(400).json({ error: "El color sugerido (2–80 caracteres) o la nota no son válidos." });
  }

  try {
    const created = await transaccion(async client => {
      const productResult = await client.query(
        `SELECT id_prenda, nombre_prenda
         FROM prendas
         WHERE id_prenda = $1 AND activa = TRUE
         FOR SHARE`,
        [idPrenda],
      );
      if (!productResult.rowCount) {
        throw httpError(404, "La prenda ya no está disponible.");
      }
      const product = productResult.rows[0];

      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`sugerencia_color:${req.user.id}:${product.id_prenda}`],
      );

      const subjectPrefix = `${SUBJECT_PREFIX} [prenda_${product.id_prenda}]:%`;
      const duplicate = await client.query(
        `SELECT id_consulta, fecha_consulta
         FROM consultas_clientes
         WHERE id_usuario = $1 AND asunto LIKE $2
         ORDER BY fecha_consulta DESC
         LIMIT 1`,
        [req.user.id, subjectPrefix],
      );
      if (duplicate.rowCount) {
        const error = httpError(409, "Ya enviaste una sugerencia para este vestido.");
        error.disponibleEn = duplicate.rows[0].fecha_consulta;
        throw error;
      }

      const asunto = buildSubject(product.id_prenda, color);
      const mensaje = note || `Color sugerido para ${product.nombre_prenda}: ${color}`;
      const inserted = await client.query(
        `INSERT INTO consultas_clientes (id_usuario, asunto, mensaje, estado_consulta)
         VALUES ($1, $2, $3, 'PENDIENTE')
         RETURNING id_consulta, id_usuario, id_usuario_atencion, asunto, mensaje,
                   respuesta_atencion, estado_consulta, fecha_consulta, fecha_respuesta`,
        [req.user.id, asunto, mensaje],
      );
      const row = inserted.rows[0];

      await client.query(
        `INSERT INTO bitacora_sistema
           (id_usuario, modulo, accion, entidad_afectada, id_registro_afectado, detalle_cambio)
         VALUES ($1, 'CONSULTAS', 'CREAR SUGERENCIA', 'consultas_clientes', $2, $3)`,
        [
          req.user.id,
          row.id_consulta,
          JSON.stringify({ id_prenda: product.id_prenda, color_sugerido: color }),
        ],
      );

      const garmentNames = new Map([[product.id_prenda, product.nombre_prenda]]);
      return formatSuggestionRow(
        { ...row, usuario_nombre: req.user.nombre, usuario_telefono: null, respondido_por_nombre: null },
        garmentNames,
      );
    });

    res.locals.omitApiAudit = true;
    return res.status(201).json(created);
  } catch (error) {
    if (error.status === 409 && error.disponibleEn) {
      return res.status(409).json({
        error: error.message,
        disponible_en: error.disponibleEn,
      });
    }
    return next(error);
  }
}

async function respond(req, res, next) {
  if (!roleMatches(req.user, ["administrador", "root"])) {
    return res.status(403).json({ error: "No tienes permiso para responder sugerencias." });
  }

  const idConsulta = parsePositiveInt(req.params.id);
  const status = String(req.body?.estado || "").trim().toUpperCase();
  const responseText = typeof req.body?.respuesta_staff === "string"
    ? req.body.respuesta_staff.trim()
    : typeof req.body?.respuesta_atencion === "string"
      ? req.body.respuesta_atencion.trim()
      : "";

  if (!idConsulta || !RESPONSE_STATES.includes(status) || responseText.length > 1000) {
    return res.status(400).json({ error: "El identificador, el estado o la respuesta no son válidos." });
  }

  try {
    const updated = await transaccion(async client => {
      const result = await client.query(
        `UPDATE consultas_clientes
         SET estado_consulta = $2,
             respuesta_atencion = COALESCE($3, respuesta_atencion),
             id_usuario_atencion = $4,
             fecha_respuesta = NOW()
         WHERE id_consulta = $1 AND asunto LIKE $5
         RETURNING id_consulta, id_usuario, id_usuario_atencion, asunto, mensaje,
                   respuesta_atencion, estado_consulta, fecha_consulta, fecha_respuesta`,
        [idConsulta, status, responseText || null, req.user.id, `${SUBJECT_PREFIX}%`],
      );
      if (!result.rowCount) {
        throw httpError(404, "La sugerencia no existe.");
      }
      const row = result.rows[0];

      await client.query(
        `INSERT INTO bitacora_sistema
           (id_usuario, modulo, accion, entidad_afectada, id_registro_afectado, detalle_cambio)
         VALUES ($1, 'CONSULTAS', 'RESPONDER SUGERENCIA', 'consultas_clientes', $2, $3)`,
        [
          req.user.id,
          row.id_consulta,
          JSON.stringify({ estado: status }),
        ],
      );

      const parsed = parseSubject(row.asunto);
      const garmentNames = await loadGarmentNames(client, [parsed.idPrenda]);
      return formatSuggestionRow(
        { ...row, respondido_por_nombre: req.user.nombre },
        garmentNames,
      );
    });

    res.locals.omitApiAudit = true;
    return res.json(updated);
  } catch (error) {
    return next(error);
  }
}

module.exports = { list, create, respond, buildSubject, parseSubject };
