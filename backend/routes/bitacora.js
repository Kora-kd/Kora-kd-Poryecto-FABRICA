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
      `SELECT b.id_bitacora AS id, b.modulo, b.accion, b.entidad_afectada AS "entidadAfectada",
              b.id_registro_afectado AS "idRegistroAfectado",
              b.detalle_cambio AS "detalleCambio", b.fecha_evento AS "fechaEvento",
              concat_ws(' ', u.primer_nombre, u.segundo_nombre,
                        u.primer_apellido, u.segundo_apellido) AS usuario,
              r.nombre_rol AS rol
       FROM bitacora_sistema b
       JOIN usuarios u ON u.id_usuario = b.id_usuario
       JOIN roles r ON r.id_rol = u.id_rol
       ORDER BY b.fecha_evento DESC
       LIMIT $1`,
      [limit],
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
