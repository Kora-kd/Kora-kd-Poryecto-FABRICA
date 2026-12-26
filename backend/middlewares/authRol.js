const pool = require("../config/db");
const sessions = require("../services/sessionService");
const { applicationRole, canonicalRole, roleMatches } = require("../services/roleService");

async function authenticate(req, res, next) {
  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer ([a-f0-9]{64})$/i);
  if (!match) {
    return res.status(401).json({ error: "Se requiere una sesión válida." });
  }

  const session = sessions.findSession(match[1]);
  if (!session) {
    return res.status(401).json({ error: "La sesión expiró o no es válida." });
  }

  try {
    const result = await pool.query(
      `SELECT u.id_usuario, u.primer_nombre, u.segundo_nombre,
              u.primer_apellido, u.segundo_apellido, u.correo,
              r.nombre_rol AS rol
       FROM usuarios u
       JOIN roles r ON r.id_rol = u.id_rol
       WHERE u.id_usuario = $1 AND u.activo`,
      [session.userId],
    );
    if (!result.rowCount) {
      sessions.revokeSession(match[1]);
      return res.status(401).json({ error: "La cuenta ya no existe o está inactiva." });
    }

    const user = result.rows[0];
    const rolBase = canonicalRole(user.rol);
    req.user = {
      id: user.id_usuario,
      nombre: [user.primer_nombre, user.segundo_nombre, user.primer_apellido, user.segundo_apellido]
        .filter(Boolean).join(" "),
      correo: user.correo,
      rol: applicationRole(rolBase),
      rolBase,
      sessionToken: match[1],
    };
    return next();
  } catch (error) {
    return next(error);
  }
}

function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: "Se requiere una sesión válida." });
    }
    if (!roleMatches(req.user, roles)) {
      return res.status(403).json({ error: "No tienes permiso para esta acción." });
    }
    return next();
  };
}

module.exports = { authenticate, authorizeRoles };
