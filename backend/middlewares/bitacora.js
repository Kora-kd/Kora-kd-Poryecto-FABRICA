const pool = require("../config/db");

function bitacora(req, res, next) {
  res.on("finish", () => {
    const accion = `${req.method} ${req.path}`.slice(0, 120);
    pool.query(
      `INSERT INTO bitacora_auditoria
         (id_usuario, accion, metodo, ruta, codigo_http, direccion_ip, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        req.user?.id || null,
        accion,
        req.method,
        req.path,
        res.statusCode,
        req.ip || null,
        req.get("user-agent") || null,
      ],
    ).catch(error => {
      console.error("No se pudo registrar la petición en la bitácora:", error);
    });
  });
  next();
}

module.exports = bitacora;
