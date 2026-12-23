const crypto = require("node:crypto");
const pool = require("../config/db");
const {
  hashPasswordTripleMd5,
  verifyPasswordTripleMd5,
} = require("../services/passwordService");

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function publicUser(user, phone = "") {
  return {
    id: user.id_usuario,
    nombre: `${user.nombres} ${user.apellidos}`.trim(),
    nombres: user.nombres,
    apellidos: user.apellidos,
    correo: user.correo_principal,
    telefono: phone,
    rol: user.rol,
  };
}

function createSession(client, user, req) {
  const token = crypto.randomBytes(32).toString("hex");
  const csrfToken = crypto.randomBytes(24).toString("hex");
  const ttlHours = Number.parseInt(process.env.SESSION_TTL_HOURS || "12", 10);
  const safeTtl = Number.isInteger(ttlHours) && ttlHours > 0 ? ttlHours : 12;

  return client.query(
    `INSERT INTO sesiones_usuario
       (id_sesion, id_usuario, token_csrf, direccion_ip, expira_en)
     VALUES ($1, $2, $3, $4, NOW() + ($5 * INTERVAL '1 hour'))`,
    [token, user.id_usuario, csrfToken, req.ip || null, safeTtl],
  ).then(() => ({ token, usuario: publicUser(user, user.telefono || "") }));
}

async function register(req, res, next) {
  const body = req.body || {};
  const tipoDocumento = String(body.tipo_documento || "").toUpperCase();
  const numeroDocumento = String(body.numero_documento || "").trim();
  const nombres = String(body.nombres || "").trim();
  const apellidos = String(body.apellidos || "").trim();
  const correo = String(body.correo || "").trim().toLowerCase();
  const telefono = String(body.telefono || "").trim();
  const password = String(body.contrasena || "");

  if (
    !["V", "E", "J", "P"].includes(tipoDocumento)
    || !/^[A-Za-z0-9-]{4,15}$/.test(numeroDocumento)
    || !nombres
    || !apellidos
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)
    || !/^[+0-9()\-\s]{7,20}$/.test(telefono)
    || password.length < 8
    || password.length > 128
  ) {
    return res.status(400).json({ error: "Revisa los datos del registro." });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const role = await client.query(
      "SELECT id_rol FROM roles WHERE codigo = 'cliente' AND activo = TRUE",
    );
    if (!role.rowCount) throw httpError(500, "No está configurado el rol cliente.");

    const passwordHash = hashPasswordTripleMd5(password);
    const inserted = await client.query(
      `INSERT INTO usuarios
         (id_rol, tipo_documento, numero_documento, nombres, apellidos,
          correo_principal, password_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id_usuario, nombres, apellidos, correo_principal`,
      [
        role.rows[0].id_rol,
        tipoDocumento,
        numeroDocumento,
        nombres,
        apellidos,
        correo,
        passwordHash,
      ],
    );
    const user = inserted.rows[0];
    user.rol = "cliente";
    user.telefono = telefono;
    await client.query(
      `INSERT INTO usuario_telefonos (id_usuario, telefono, es_principal)
       VALUES ($1, $2, TRUE)`,
      [user.id_usuario, telefono],
    );
    const session = await createSession(client, user, req);
    await client.query("COMMIT");
    return res.status(201).json(session);
  } catch (error) {
    if (client) await client.query("ROLLBACK");
    if (error.code === "23505") {
      return res.status(409).json({ error: "El correo o documento ya está registrado." });
    }
    return next(error);
  } finally {
    if (client) client.release();
  }
}

async function login(req, res, next) {
  const correo = String(req.body?.correo || "").trim().toLowerCase();
  const password = String(req.body?.contrasena || "");
  if (!correo || !password) {
    return res.status(400).json({ error: "Indica el correo y la contraseña." });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const found = await client.query(
      `SELECT u.id_usuario, u.nombres, u.apellidos, u.correo_principal,
              u.password_hash, u.estado, u.bloqueado_hasta,
              r.codigo AS rol,
              (SELECT t.telefono FROM usuario_telefonos t
               WHERE t.id_usuario = u.id_usuario
               ORDER BY t.es_principal DESC LIMIT 1) AS telefono
       FROM usuarios u
       JOIN roles r ON r.id_rol = u.id_rol
       WHERE u.correo_principal = $1
       FOR UPDATE OF u`,
      [correo],
    );
    const user = found.rows[0];
    const blocked = user?.bloqueado_hasta
      && new Date(user.bloqueado_hasta).getTime() > Date.now();
    let valid = false;

    if (user && !blocked && user.estado === "activo") {
      valid = verifyPasswordTripleMd5(password, user.password_hash);
    }

    await client.query(
      `INSERT INTO intentos_login
         (correo_intentado, id_usuario, direccion_ip, exitoso, user_agent)
       VALUES ($1, $2, $3, $4, $5)`,
      [correo, user?.id_usuario || null, req.ip, valid, req.get("user-agent") || null],
    );

    if (!valid) {
      if (user && !blocked) {
        await client.query(
          `UPDATE usuarios
           SET intentos_fallidos = intentos_fallidos + 1,
               bloqueado_hasta = CASE
                 WHEN intentos_fallidos + 1 >= 5
                   THEN NOW() + INTERVAL '15 minutes'
                 ELSE bloqueado_hasta
               END
           WHERE id_usuario = $1`,
          [user.id_usuario],
        );
      }
      await client.query("COMMIT");
      return res.status(401).json({ error: "Correo o contraseña incorrectos." });
    }

    await client.query(
      `UPDATE usuarios
       SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_login = NOW()
       WHERE id_usuario = $1`,
      [user.id_usuario],
    );
    const session = await createSession(client, user, req);
    await client.query("COMMIT");
    return res.json(session);
  } catch (error) {
    if (client) await client.query("ROLLBACK");
    return next(error);
  } finally {
    if (client) client.release();
  }
}

async function me(req, res, next) {
  try {
    const result = await pool.query(
      `SELECT u.id_usuario, u.nombres, u.apellidos, u.correo_principal,
              r.codigo AS rol,
              (SELECT t.telefono FROM usuario_telefonos t
               WHERE t.id_usuario = u.id_usuario
               ORDER BY t.es_principal DESC LIMIT 1) AS telefono
       FROM usuarios u
       JOIN roles r ON r.id_rol = u.id_rol
       WHERE u.id_usuario = $1`,
      [req.user.id],
    );
    if (!result.rowCount) return res.status(401).json({ error: "La cuenta ya no existe." });
    return res.json({ usuario: publicUser(result.rows[0], result.rows[0].telefono || "") });
  } catch (error) {
    return next(error);
  }
}

async function updateMe(req, res, next) {
  const nombre = String(req.body?.nombre || "").trim();
  const telefono = String(req.body?.telefono || "").trim();
  const parts = nombre.split(/\s+/, 2);
  if (
    nombre.length < 2
    || nombre.length > 160
    || parts[0].length > 80
    || (parts[1] || "").length > 80
    || !/^[+0-9()\-\s]{7,20}$/.test(telefono)
  ) {
    return res.status(400).json({ error: "El nombre o el teléfono no son válidos." });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const updated = await client.query(
      `UPDATE usuarios AS u
       SET nombres = $2, apellidos = $3, actualizado_en = NOW()
       FROM roles AS r
       WHERE u.id_usuario = $1 AND r.id_rol = u.id_rol
       RETURNING u.id_usuario, u.nombres, u.apellidos, u.correo_principal,
                 r.codigo AS rol`,
      [req.user.id, parts[0], parts[1] || ""],
    );
    if (!updated.rowCount) throw httpError(404, "La cuenta ya no existe.");
    await client.query(
      `INSERT INTO usuario_telefonos (id_usuario, telefono, es_principal)
       VALUES ($1, $2, TRUE)
       ON CONFLICT (id_usuario, telefono) DO UPDATE SET es_principal = TRUE`,
      [req.user.id, telefono],
    );
    await client.query(
      "UPDATE usuario_telefonos SET es_principal = FALSE WHERE id_usuario = $1 AND telefono <> $2",
      [req.user.id, telefono],
    );
    await client.query("COMMIT");
    return res.json({ usuario: publicUser(updated.rows[0], telefono) });
  } catch (error) {
    if (client) await client.query("ROLLBACK");
    return next(error);
  } finally {
    if (client) client.release();
  }
}

async function logout(req, res, next) {
  try {
    await pool.query("DELETE FROM sesiones_usuario WHERE id_sesion = $1", [req.user.sessionId]);
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
}

module.exports = { register, login, me, updateMe, logout, hashPasswordTripleMd5, verifyPasswordTripleMd5 };
