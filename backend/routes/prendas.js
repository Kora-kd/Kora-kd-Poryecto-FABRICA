const express = require("express");
const { crear } = require("../controllers/adminProductosController");
const controller = require("../controllers/prendasController");
const { authenticate, authorizeRoles } = require("../middlewares/authRol");

const router = express.Router();
const admins = authorizeRoles("administradora", "superadministrador");
const ruta = funcion => (req, res, next) => funcion(req, res, next).catch(next);

router.get("/", ruta(controller.listar));
router.get("/:codigo", ruta(controller.obtener));
router.get("/:codigo/vista", ruta(controller.vista));
// Crea un borrador: se publica desde /api/admin cuando tiene fotos y variantes.
router.post("/", authenticate, admins, ruta(crear));
router.patch("/:codigo/stock", authenticate, admins, ruta(controller.ajustarStock));

module.exports = router;
