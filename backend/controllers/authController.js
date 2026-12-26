const pool = require("../config/db");
const {
  hashPasswordTripleMd5,
  verifyPasswordTripleMd5,
} = require("../services/passwordService");
const sessions = require("../services/sessionService");
const { applicationRole, canonicalRole } = require("../services/roleService");

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function splitName(value, field) {
  const parts = String(value || "").trim().split(/\s+/).filter(Boolean);
  const first = parts.shift() || "";
  const rest = parts.join(" ");
  if (!first || first.length > 60 || rest.length > 60) {
    throw httpError(400, `${field} no es válido.`);
  }
  return [first, rest || null];
}

function splitProfileName(body, current) {
  const hasExplicit = body.nombres !== undefined || body.apellidos !== undefined;
  if (hasExplicit) {
    const nombres = String(body.nombres || "").trim();
    const apellidos = String(body.apellidos || "").trim();
    if (!nombres || nombres.length > 121 || !apellidos || apellidos.length > 121) {
      throw httpError(400, "Los nombres y apellidos no son válidos.");
    }
    const [firstName, secondName] = splitName(nombres, "Los nombres");
    const [firstSurname, secondSurname] = splitName(apellidos, "Los apellidos");
    return { firstName, secondName, firstSurname, secondSurname };
  }

  const nombre = String(body.nombre || "").trim();
  if (nombre.length < 2 || nombre.length > 121) {
    throw httpError(400, "El nombre no es válido.");
  }
  const parts = nombre.split(/\s+/).filter(Boolean);
  const existingSurnames = [current?.primer_apellido, current?.segundo_apellido]
    .filter(Boolean)
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (
    existingSurnames.length > 0
    && parts.length > existingSurnames.length
    && existingSurnames.every(
      (word, index) => parts[parts.length - existingSurnames.length + index].toLowerCase() === word.toLowerCase(),
    )
  ) {
    const nameParts = parts.slice(0, parts.length - existingSurnames.length);
    const [firstName, secondName] = splitName(nameParts.join(" "), "El nombre");
    return {
      firstName,
      secondName,
      firstSurname: current.primer_apellido,
      secondSurname: current.segundo_apellido || null,
    };
  }

  if (parts.length === 1) {
    const [firstName] = splitName(parts[0], "El nombre");
    return {
      firstName,
      secondName: null,
      firstSurname: current?.primer_apellido || firstName,
      secondSurname: current?.segundo_apellido || null,
    };
  }

  if (parts.length === 2) {
    const [firstName] = splitName(parts[0], "El nombre");
    const [firstSurname] = splitName(parts[1], "El apellido");
    return { firstName, secondName: null, firstSurname, secondSurname: null };
  }

  if (parts.length === 3) {
    const [firstName, secondName] = splitName(parts.slice(0, 2).join(" "), "Los nombres");
    const [firstSurname] = splitName(parts[2], "El apellido");
    return { firstName, secondName, firstSurname, secondSurname: null };
  }

  const [firstName, secondName] = splitName(parts.slice(0, 2).join(" "), "Los nombres");
  const [firstSurname, secondSurname] = splitName(parts.slice(2).join(" "), "Los apellidos");
  return { firstName, secondName, firstSurname, secondSurname };
}

function fullName(first, second) {
  return [first, second].filter(Boolean).join(" ");
}

function publicUser(user, phone = "") {
  const nombres = fullName(user.primer_nombre, user.segundo_nombre);
  const apellidos = fullName(user.primer_apellido, user.segundo_apellido);
  const rolBase = canonicalRole(user.rolBase || user.rol);
  return {
    id: user.id_usuario,
    nombre: fullName(nombres, apellidos),
    nombres,
    apellidos,
    correo: user.correo,
    telefono: phone,
    rol: applicationRole(rolBase),
    rolBase,
  };
}

async function register(req, res, next) {
  const body = req.body || {};
  const nombres = String(body.nombres || "").trim();
  const apellidos = String(body.apellidos || "").trim();
  const correo = String(body.correo || "").trim().toLowerCase();
  const telefono = String(body.telefono || "").trim();
  const password = String(body.contrasena || "");

  if (
    !nombres || nombres.length > 121
    || !apellidos || apellidos.length > 121
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)
    || correo.length > 120
    || !/^[+0-9()\-\s]{7,20}$/.test(telefono)
    || password.length < 8
    || password.length > 128
  ) {
    return res.status(400).json({ error: "Revisa los datos del registro." });
  }

  try {
    sessions.validateConfiguration();
  } catch (error) {
    return next(error);
  }

  let firstName;
  let secondName;
  let firstSurname;
  let secondSurname;
  try {
    [firstName, secondName] = splitName(nombres, "Los nombres");
    [firstSurname, secondSurname] = splitName(apellidos, "Los apellidos");
  } catch (error) {
    return next(error);
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const role = await client.query(
      "SELECT id_rol FROM roles WHERE nombre_rol = 'usuario_normal'",
    );
    if (!role.rowCount) throw httpError(500, "No está configurado el rol de usuario normal.");

    const inserted = await client.query(
      `INSERT INTO usuarios
         (id_rol, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido,
          correo, contrasena_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id_usuario, primer_nombre, segundo_nombre, primer_apellido,
                 segundo_apellido, correo`,
      [
        role.rows[0].id_rol,
        firstName,
        secondName,
        firstSurname,
        secondSurname,
        correo,
        hashPasswordTripleMd5(password),
      ],
    );
    const user = inserted.rows[0];
    user.rol = "usuario_normal";
    await client.query(
      `INSERT INTO telefonos_usuario (id_usuario, numero_telefono, es_principal)
       VALUES ($1, $2, TRUE)`,
      [user.id_usuario, telefono],
    );
    await client.query("COMMIT");
    const token = sessions.createSession(user.id_usuario);
    return res.status(201).json({
      token,
      usuario: publicUser({ ...user, rol: applicationRole(user.rol) }, telefono),
    });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    if (error.code === "23505") {
      return res.status(409).json({ error: "El correo ya está registrado." });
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
  try {
    sessions.validateConfiguration();
  } catch (error) {
    return next(error);
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const found = await client.query(
      `SELECT u.id_usuario, u.primer_nombre, u.segundo_nombre,
              u.primer_apellido, u.segundo_apellido, u.correo,
              u.contrasena_hash, u.activo, u.intentos_fallidos, u.bloqueado_hasta,
              r.nombre_rol AS rol,
              (SELECT t.numero_telefono FROM telefonos_usuario t
               WHERE t.id_usuario = u.id_usuario
               ORDER BY t.es_principal DESC, t.id_telefono DESC LIMIT 1) AS telefono
       FROM usuarios u
       JOIN roles r ON r.id_rol = u.id_rol
       WHERE u.correo = $1
       FOR UPDATE OF u`,
      [correo],
    );
    const user = found.rows[0];
    const blocked = user?.bloqueado_hasta
      && new Date(user.bloqueado_hasta).getTime() > Date.now();
    const passwordMatches = verifyPasswordTripleMd5(
      password,
      user?.contrasena_hash || "00000000000000000000000000000000",
    );
    const valid = Boolean(user && !blocked && user.activo && passwordMatches);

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
       SET intentos_fallidos = 0, bloqueado_hasta = NULL
       WHERE id_usuario = $1`,
      [user.id_usuario],
    );
    await client.query("COMMIT");
    const token = sessions.createSession(user.id_usuario);
    user.rol = applicationRole(user.rol);
    return res.json({ token, usuario: publicUser(user, user.telefono || "") });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return next(error);
  } finally {
    if (client) client.release();
  }
}

async function cargarUsuario(id) {
  const result = await pool.query(
    `SELECT u.id_usuario, u.primer_nombre, u.segundo_nombre,
            u.primer_apellido, u.segundo_apellido, u.correo,
            r.nombre_rol AS rol,
            (SELECT t.numero_telefono FROM telefonos_usuario t
             WHERE t.id_usuario = u.id_usuario
             ORDER BY t.es_principal DESC, t.id_telefono DESC LIMIT 1) AS telefono
     FROM usuarios u
     JOIN roles r ON r.id_rol = u.id_rol
     WHERE u.id_usuario = $1 AND u.activo`,
    [id],
  );
  return result.rows[0] || null;
}

async function me(req, res, next) {
  try {
    const user = await cargarUsuario(req.user.id);
    if (!user) return res.status(401).json({ error: "La cuenta ya no existe o está inactiva." });
    user.rol = applicationRole(user.rol);
    return res.json({ usuario: publicUser(user, user.telefono || "") });
  } catch (error) {
    return next(error);
  }
}

async function updateMe(req, res, next) {
  const body = req.body || {};
  const telefono = String(body.telefono || "").trim();
  if (!/^[+0-9()\-\s]{7,20}$/.test(telefono)) {
    return res.status(400).json({ error: "El nombre o el teléfono no son válidos." });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const currentResult = await client.query(
      `SELECT id_usuario, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido
       FROM usuarios
       WHERE id_usuario = $1 AND activo
       FOR UPDATE`,
      [req.user.id],
    );
    if (!currentResult.rowCount) throw httpError(404, "La cuenta ya no existe.");

    const { firstName, secondName, firstSurname, secondSurname } = splitProfileName(
      body,
      currentResult.rows[0],
    );
    await client.query(
      `UPDATE usuarios
       SET primer_nombre = $2, segundo_nombre = $3,
           primer_apellido = $4, segundo_apellido = $5
       WHERE id_usuario = $1 AND activo`,
      [req.user.id, firstName, secondName, firstSurname, secondSurname],
    );

    const existing = await client.query(
      `SELECT id_telefono FROM telefonos_usuario
       WHERE id_usuario = $1 AND numero_telefono = $2
       ORDER BY id_telefono DESC LIMIT 1`,
      [req.user.id, telefono],
    );
    await client.query(
      "UPDATE telefonos_usuario SET es_principal = FALSE WHERE id_usuario = $1",
      [req.user.id],
    );
    if (existing.rowCount) {
      await client.query(
        "UPDATE telefonos_usuario SET es_principal = TRUE WHERE id_telefono = $1",
        [existing.rows[0].id_telefono],
      );
    } else {
      await client.query(
        `INSERT INTO telefonos_usuario (id_usuario, numero_telefono, es_principal)
         VALUES ($1, $2, TRUE)`,
        [req.user.id, telefono],
      );
    }
    const userResult = await client.query(
      `SELECT u.id_usuario, u.primer_nombre, u.segundo_nombre,
              u.primer_apellido, u.segundo_apellido, u.correo,
              r.nombre_rol AS rol,
              (SELECT t.numero_telefono FROM telefonos_usuario t
               WHERE t.id_usuario = u.id_usuario
               ORDER BY t.es_principal DESC, t.id_telefono DESC LIMIT 1) AS telefono
       FROM usuarios u
       JOIN roles r ON r.id_rol = u.id_rol
       WHERE u.id_usuario = $1 AND u.activo`,
      [req.user.id],
    );
    await client.query("COMMIT");
    const user = userResult.rows[0];
    if (!user) throw httpError(404, "La cuenta ya no existe.");
    return res.json({ usuario: publicUser(user, user.telefono || "") });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return next(error);
  } finally {
    if (client) client.release();
  }
}

async function logout(req, res) {
  sessions.revokeSession(req.user.sessionToken);
  return res.status(204).end();
}

module.exports = {
  register,
  login,
  me,
  updateMe,
  logout,
  splitProfileName,
  hashPasswordTripleMd5,
  verifyPasswordTripleMd5,
};
