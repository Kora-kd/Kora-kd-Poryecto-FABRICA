const pool = require("../config/db");

async function authenticate(req, res, next) {
  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer ([a-f0-9]{64})$/i);
  if (!match) {
    return res.status(401).json({ error: "Se requiere una sesión válida." });
  }

  try {
    const result = await pool.query(
      `SELECT
         u.id_usuario,
         u.nombres,
         u.apellidos,
         u.correo_principal,
         u.estado,
         r.codigo AS rol,
         s.id_sesion
       FROM sesiones_usuario s
       JOIN usuarios u ON u.id_usuario = s.id_usuario
       JOIN roles r ON r.id_rol = u.id_rol
       WHERE s.id_sesion = $1
         AND s.expira_en > NOW()
         AND u.estado = 'activo'`,
      [match[1]],
    );

    if (!result.rowCount) {
      return res.status(401).json({ error: "La sesión expiró o no es válida." });
    }

    const user = result.rows[0];
    req.user = {
      id: user.id_usuario,
      nombre: `${user.nombres} ${user.apellidos}`.trim(),
      correo: user.correo_principal,
      rol: user.rol,
      sessionId: user.id_sesion,
    };
    await pool.query(
      "UPDATE sesiones_usuario SET ultimo_acceso = NOW() WHERE id_sesion = $1",
      [user.id_sesion],
    );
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
    if (!roles.includes(req.user.rol)) {
      return res.status(403).json({ error: "No tienes permiso para esta acción." });
    }
    return next();
  };
}

module.exports = { authenticate, authorizeRoles };
