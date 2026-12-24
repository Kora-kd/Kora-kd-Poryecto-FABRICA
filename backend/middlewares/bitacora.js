const pool = require("../config/db");

function bitacora(req, res, next) {
  res.on("finish", () => {
    const userId = Number(req.user?.id);
    if (!Number.isSafeInteger(userId) || userId < 1 || res.locals.omitApiAudit) return;
    const accion = `${req.method} ${req.path}`.slice(0, 50);
    pool.query(
      `INSERT INTO bitacora_sistema
         (id_usuario, modulo, accion, entidad_afectada, detalle_cambio)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        userId,
        String(req.path.split("/")[1] || "API").slice(0, 50),
        accion,
        "api_request",
        JSON.stringify({
          ruta: req.originalUrl,
          metodo: req.method,
          codigoHttp: res.statusCode,
          direccionIp: req.ip || null,
          userAgent: req.get("user-agent") || null,
        }),
      ],
    ).catch(error => {
      console.error("No se pudo registrar la petición en la bitácora:", error);
    });
  });
  next();
}

module.exports = bitacora;
