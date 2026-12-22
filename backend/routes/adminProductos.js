const express = require("express");
const c = require("../controllers/adminProductosController");
const { authenticate, authorizeRoles } = require("../middlewares/authRol");

const router = express.Router();
const megas = Number.parseInt(process.env.FOTO_MAX_MB || "20", 10);
const imagen = express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: `${megas > 0 ? megas : 20}mb` });

/** Express 4 no captura promesas rechazadas: aquí llegan al manejador de errores. */
const ruta = funcion => (req, res, next) => funcion(req, res, next).catch(next);

router.use(authenticate, authorizeRoles("administradora", "superadministrador"));

router.get("/capacidades", ruta(c.capacidades));
router.get("/colores", ruta(c.listarColores));
router.post("/colores", ruta(c.crearColor));

router.get("/trabajos/:id", ruta(c.verTrabajo));
router.get("/trabajos/:id/mascara", ruta(c.verPropuesta));
router.post("/trabajos/:id/aplicar", ruta(c.aplicarAutomatica));

router.get("/productos", ruta(c.listar));
router.post("/productos", ruta(c.crear));
router.get("/productos/:codigo", ruta(c.obtener));
router.patch("/productos/:codigo", ruta(c.actualizar));
router.delete("/productos/:codigo", ruta(c.eliminar));
router.post("/productos/:codigo/publicar", ruta(c.publicar));
router.post("/productos/:codigo/retirar", ruta(c.retirar));

router.post("/productos/:codigo/fotos", imagen, ruta(c.subirFoto));
router.get("/productos/:codigo/fotos/:id", ruta(c.verFoto));
router.delete("/productos/:codigo/fotos/:id", ruta(c.eliminarFoto));
router.post("/productos/:codigo/fotos/:id/principal", ruta(c.hacerPrincipal));
router.post("/productos/:codigo/fotos/:id/segmentar", ruta(c.segmentar));

router.post("/productos/:codigo/capas", ruta(c.crearCapa));
router.put("/productos/:codigo/capas", ruta(c.ordenarCapas));
router.patch("/productos/:codigo/capas/:id", ruta(c.actualizarCapa));
router.delete("/productos/:codigo/capas/:id", ruta(c.eliminarCapa));
router.get("/productos/:codigo/capas/:id/mascaras/:foto", ruta(c.verMascara));
router.put("/productos/:codigo/capas/:id/mascaras/:foto", imagen, ruta(c.guardarMascara));
router.get("/productos/:codigo/capas/:id/mascaras/:foto/versiones", ruta(c.listarVersiones));
router.post("/productos/:codigo/capas/:id/mascaras/:foto/restaurar", ruta(c.restaurarVersion));

router.post("/productos/:codigo/variantes", ruta(c.crearVariantes));
router.post("/productos/:codigo/variantes/:accion(aprobar|regenerar)", ruta(c.revisarVariantes));
router.patch("/productos/:codigo/variantes/:id", ruta(c.actualizarVariante));
router.delete("/productos/:codigo/variantes/:id", ruta(c.eliminarVariante));
router.post("/productos/:codigo/variantes/:id/:accion(aprobar|rechazar|regenerar)", ruta(c.revisarVariantes));

module.exports = router;
