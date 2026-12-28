const pool = require("../config/db");
const { httpError, transaccion } = require("../config/transaccion");
const { hashPasswordTripleMd5 } = require("./passwordService");
const { parsePositiveInt } = require("./pedidoService");
const { applicationRole, canonicalRole, roleMatches } = require("./roleService");

const CANONICAL_ROLES = Object.freeze([
  "root",
  "administrador",
  "almacenista",
  "usuario_normal",
]);

function splitName(value, field) {
  const parts = String(value || "").trim().split(/\s+/).filter(Boolean);
  const first = parts.shift() || "";
  const rest = parts.join(" ");
  if (!first || first.length > 60 || rest.length > 60) {
    throw httpError(400, `${field} no es válido.`);
  }
  return [first, rest || null];
}

function fullName(first, second) {
  return [first, second].filter(Boolean).join(" ");
}

function formatUserRow(row) {
  const nombres = fullName(row.primer_nombre, row.segundo_nombre);
  const apellidos = fullName(row.primer_apellido, row.segundo_apellido);
  const rolBase = canonicalRole(row.nombre_rol || row.rol);
  const bloqueadoHasta = row.bloqueado_hasta ? new Date(row.bloqueado_hasta) : null;
  const bloqueado = Boolean(bloqueadoHasta && bloqueadoHasta.getTime() > Date.now());

  return {
    id: row.id_usuario,
    id_usuario: row.id_usuario,
    nombre: fullName(nombres, apellidos),
    nombres,
    apellidos,
    correo: row.correo,
    telefono: row.telefono || "",
    id_rol: row.id_rol,
    rol: applicationRole(rolBase),
    rolBase,
    nivel_acceso: row.nivel_acceso ?? null,
    activo: Boolean(row.activo),
    intentos_fallidos: Number(row.intentos_fallidos || 0),
    bloqueado_hasta: bloqueadoHasta ? bloqueadoHasta.toISOString() : null,
    bloqueado,
    creado_en: row.creado_en ? new Date(row.creado_en).toISOString() : null,
  };
}

async function listRoles(actor) {
  if (!roleMatches(actor, ["root", "administrador"])) {
    throw httpError(403, "No tienes permiso para consultar roles.");
  }

  const { rows } = await pool.query(
    `SELECT r.id_rol, r.nombre_rol, r.nivel_acceso, r.descripcion,
            COALESCE(
              json_agg(
                json_build_object(
                  'codigo', p.codigo_permiso,
                  'modulo', p.modulo,
                  'leer', p.puede_leer,
                  'escribir', p.puede_escribir,
                  'borrar', p.puede_borrar
                ) ORDER BY p.id_permiso
              ) FILTER (WHERE p.id_permiso IS NOT NULL),
              '[]'::json
            ) AS permisos
     FROM roles r
     LEFT JOIN rol_permisos rp ON rp.id_rol = r.id_rol
     LEFT JOIN permisos p ON p.id_permiso = rp.id_permiso
     GROUP BY r.id_rol
     ORDER BY r.nivel_acceso ASC, r.id_rol ASC`,
  );

  return rows.map(row => ({
    id_rol: row.id_rol,
    nombre_rol: row.nombre_rol,
    alias: applicationRole(row.nombre_rol),
    nivel_acceso: row.nivel_acceso,
    descripcion: row.descripcion || "",
    permisos: Array.isArray(row.permisos) ? row.permisos : [],
  }));
}

async function listUsers(actor, query = {}) {
  const isRoot = roleMatches(actor, ["root"]);
  const isAdmin = roleMatches(actor, ["administrador"]);
  if (!isRoot && !isAdmin) {
    throw httpError(403, "No tienes permiso para consultar usuarios.");
  }

  const conditions = [];
  const params = [];

  if (!isRoot || String(query.ambito || "").trim().toLowerCase() === "equipo") {
    conditions.push("r.nombre_rol IN ('administrador', 'almacenista')");
  }

  if (query.rol) {
    const targetRole = canonicalRole(query.rol);
    if (!CANONICAL_ROLES.includes(targetRole)) {
      throw httpError(400, "El filtro de rol no es válido.");
    }
    if (!isRoot && !["administrador", "almacenista"].includes(targetRole)) {
      throw httpError(403, "Solo root puede consultar cuentas fuera del equipo operativo.");
    }
    params.push(targetRole);
    conditions.push(`r.nombre_rol = $${params.length}`);
  }

  if (query.activo === "true" || query.activo === "false") {
    params.push(query.activo === "true");
    conditions.push(`u.activo = $${params.length}`);
  }

  if (typeof query.q === "string" && query.q.trim()) {
    params.push(`%${query.q.trim().slice(0, 100)}%`);
    conditions.push(
      `(concat_ws(' ', u.primer_nombre, u.segundo_nombre, u.primer_apellido, u.segundo_apellido) ILIKE $${params.length}
        OR u.correo ILIKE $${params.length})`,
    );
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const { rows } = await pool.query(
    `SELECT u.id_usuario, u.id_rol, u.primer_nombre, u.segundo_nombre,
            u.primer_apellido, u.segundo_apellido, u.correo, u.activo,
            u.intentos_fallidos, u.bloqueado_hasta, u.creado_en,
            r.nombre_rol, r.nivel_acceso,
            (SELECT t.numero_telefono FROM telefonos_usuario t
             WHERE t.id_usuario = u.id_usuario
             ORDER BY t.es_principal DESC, t.id_telefono DESC
             LIMIT 1) AS telefono
     FROM usuarios u
     JOIN roles r ON r.id_rol = u.id_rol
     ${whereClause}
     ORDER BY r.nivel_acceso ASC, u.id_usuario DESC`,
    params,
  );

  return rows.map(formatUserRow);
}

async function resolveRoleRow(client, rawRole) {
  const roleName = canonicalRole(rawRole);
  if (!CANONICAL_ROLES.includes(roleName)) {
    throw httpError(400, "El rol indicado no es válido. Usa: root, administrador, almacenista o usuario_normal.");
  }
  const { rows } = await client.query(
    "SELECT id_rol, nombre_rol, nivel_acceso FROM roles WHERE nombre_rol = $1 LIMIT 1",
    [roleName],
  );
  if (!rows.length) {
    throw httpError(500, `El rol '${roleName}' no está registrado en bodyloveu_db.`);
  }
  return rows[0];
}

async function createUser(body, actor) {
  if (!roleMatches(actor, ["root"])) {
    throw httpError(403, "Solo el super administrador (root) puede crear cuentas desde gestión de usuarios.");
  }

  const nombres = String(body?.nombres || "").trim();
  const apellidos = String(body?.apellidos || "").trim();
  const correo = String(body?.correo || "").trim().toLowerCase();
  const telefono = String(body?.telefono || "").trim();
  const password = String(body?.contrasena || "");
  const rawRole = body?.rol || body?.nombre_rol || "usuario_normal";

  if (
    !nombres || nombres.length > 121
    || !apellidos || apellidos.length > 121
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)
    || correo.length > 120
    || !/^[+0-9()\-\s]{7,20}$/.test(telefono)
    || password.length < 8
    || password.length > 128
  ) {
    throw httpError(400, "Revisa los datos del usuario (nombres, apellidos, correo, teléfono y contraseña mínimo 8 caracteres).");
  }

  const [firstName, secondName] = splitName(nombres, "Los nombres");
  const [firstSurname, secondSurname] = splitName(apellidos, "Los apellidos");
  const passwordHash = hashPasswordTripleMd5(password);

  try {
    return await transaccion(async client => {
      const roleRow = await resolveRoleRow(client, rawRole);

      const inserted = await client.query(
        `INSERT INTO usuarios
           (id_rol, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido,
            correo, contrasena_hash, activo)
         VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
         RETURNING id_usuario, id_rol, primer_nombre, segundo_nombre,
                   primer_apellido, segundo_apellido, correo, activo,
                   intentos_fallidos, bloqueado_hasta, creado_en`,
        [roleRow.id_rol, firstName, secondName, firstSurname, secondSurname, correo, passwordHash],
      );
      const created = inserted.rows[0];

      await client.query(
        `INSERT INTO telefonos_usuario (id_usuario, numero_telefono, tipo_linea, es_principal)
         VALUES ($1, $2, 'MOVIL', TRUE)`,
        [created.id_usuario, telefono],
      );

      await client.query(
        `INSERT INTO bitacora_sistema
           (id_usuario, modulo, accion, entidad_afectada, id_registro_afectado, detalle_cambio)
         VALUES ($1, 'USUARIOS', 'CREAR USUARIO', 'usuarios', $2, $3)`,
        [
          actor.id,
          created.id_usuario,
          JSON.stringify({ correo: created.correo, rol: roleRow.nombre_rol }),
        ],
      );

      return formatUserRow({
        ...created,
        nombre_rol: roleRow.nombre_rol,
        nivel_acceso: roleRow.nivel_acceso,
        telefono,
      });
    });
  } catch (error) {
    if (error.code === "23505") {
      throw httpError(409, "Ya existe una cuenta registrada con ese correo.");
    }
    throw error;
  }
}

async function updateUser(rawId, body, actor) {
  if (!roleMatches(actor, ["root"])) {
    throw httpError(403, "Solo el super administrador (root) puede modificar roles o estados de usuarios.");
  }

  const targetId = parsePositiveInt(rawId);
  if (!targetId) {
    throw httpError(400, "El identificador de usuario no es válido.");
  }

  const hasRole = body?.rol !== undefined || body?.nombre_rol !== undefined;
  const hasActive = body?.activo !== undefined;
  const hasUnlock = body?.desbloquear === true;
  if (!hasRole && !hasActive && !hasUnlock) {
    throw httpError(400, "Indica al menos un cambio válido (rol, activo o desbloquear).");
  }
  if (hasActive && typeof body.activo !== "boolean") {
    throw httpError(400, "El estado activo debe ser verdadero o falso.");
  }

  return transaccion(async client => {
    const existing = await client.query(
      `SELECT u.id_usuario, u.id_rol, u.primer_nombre, u.segundo_nombre,
              u.primer_apellido, u.segundo_apellido, u.correo, u.activo,
              u.intentos_fallidos, u.bloqueado_hasta, u.creado_en,
              r.nombre_rol, r.nivel_acceso
       FROM usuarios u
       JOIN roles r ON r.id_rol = u.id_rol
       WHERE u.id_usuario = $1
       FOR UPDATE OF u`,
      [targetId],
    );
    if (!existing.rowCount) {
      throw httpError(404, "El usuario no existe.");
    }
    const current = existing.rows[0];
    const currentRole = canonicalRole(current.nombre_rol);

    const nextRoleRow = hasRole
      ? await resolveRoleRow(client, body.rol ?? body.nombre_rol)
      : { id_rol: current.id_rol, nombre_rol: currentRole, nivel_acceso: current.nivel_acceso };
    const nextActive = hasActive ? body.activo : Boolean(current.activo);

    const isSelf = Number(actor.id) === Number(targetId);
    if (isSelf && nextRoleRow.nombre_rol !== "root") {
      throw httpError(409, "No puedes quitar tu propio rol root.");
    }
    if (isSelf && !nextActive) {
      throw httpError(409, "No puedes suspender tu propia cuenta root.");
    }

    const leavesRoot = currentRole === "root"
      && Boolean(current.activo)
      && (nextRoleRow.nombre_rol !== "root" || !nextActive);
    if (leavesRoot) {
      const activeRoots = await client.query(
        `SELECT COUNT(*)::int AS total
         FROM usuarios u
         JOIN roles r ON r.id_rol = u.id_rol
         WHERE r.nombre_rol = 'root' AND u.activo = TRUE AND u.id_usuario <> $1`,
        [targetId],
      );
      if (Number(activeRoots.rows[0]?.total || 0) < 1) {
        throw httpError(409, "Debe permanecer al menos una cuenta root activa en el sistema.");
      }
    }

    const updated = await client.query(
      `UPDATE usuarios
       SET id_rol = $2,
           activo = $3,
           intentos_fallidos = CASE WHEN $4 THEN 0 ELSE intentos_fallidos END,
           bloqueado_hasta = CASE WHEN $4 THEN NULL ELSE bloqueado_hasta END
       WHERE id_usuario = $1
       RETURNING id_usuario, id_rol, primer_nombre, segundo_nombre,
                 primer_apellido, segundo_apellido, correo, activo,
                 intentos_fallidos, bloqueado_hasta, creado_en`,
      [targetId, nextRoleRow.id_rol, nextActive, hasUnlock],
    );

    const phoneRow = await client.query(
      `SELECT numero_telefono FROM telefonos_usuario
       WHERE id_usuario = $1
       ORDER BY es_principal DESC, id_telefono DESC
       LIMIT 1`,
      [targetId],
    );

    await client.query(
      `INSERT INTO bitacora_sistema
         (id_usuario, modulo, accion, entidad_afectada, id_registro_afectado, detalle_cambio)
       VALUES ($1, 'USUARIOS', 'ACTUALIZAR USUARIO', 'usuarios', $2, $3)`,
      [
        actor.id,
        targetId,
        JSON.stringify({
          rol_anterior: currentRole,
          rol_nuevo: nextRoleRow.nombre_rol,
          activo: nextActive,
          desbloqueado: hasUnlock,
        }),
      ],
    );

    return formatUserRow({
      ...updated.rows[0],
      nombre_rol: nextRoleRow.nombre_rol,
      nivel_acceso: nextRoleRow.nivel_acceso,
      telefono: phoneRow.rows[0]?.numero_telefono || "",
    });
  });
}

module.exports = {
  CANONICAL_ROLES,
  listRoles,
  listUsers,
  createUser,
  updateUser,
};
