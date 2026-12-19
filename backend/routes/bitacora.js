const express = require("express");
const pool = require("../config/db");
const { authenticate, authorizeRoles } = require("../middlewares/authRol");

const router = express.Router();

router.get("/", authenticate, authorizeRoles("superadministrador"), async (req, res, next) => {
  const requestedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(requestedLimit)
    ? Math.max(1, Math.min(requestedLimit, 100))
    : 50;

  try {
    const result = await pool.query(
      `SELECT b.id_evento AS id, b.accion, b.metodo, b.ruta,
              b.codigo_http AS "codigoHttp", b.direccion_ip AS "direccionIp",
              b.user_agent AS "userAgent", b.registrado_en AS "registradoEn",
              u.nombres || ' ' || u.apellidos AS usuario,
              r.codigo AS rol
       FROM bitacora_auditoria b
       LEFT JOIN usuarios u ON u.id_usuario = b.id_usuario
       LEFT JOIN roles r ON r.id_rol = u.id_rol
       ORDER BY b.registrado_en DESC
       LIMIT $1`,
      [limit],
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
