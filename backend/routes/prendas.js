const express = require("express");
const controller = require("../controllers/prendasController");
const { authenticate, authorizeRoles } = require("../middlewares/authRol");

const router = express.Router();
const admins = authorizeRoles("administrador", "root");
const inventoryStaff = authorizeRoles("administrador", "root", "almacenista");
const ruta = funcion => (req, res, next) => funcion(req, res, next).catch(next);

router.get("/opciones", ruta(controller.opciones));
router.get("/inventario", authenticate, inventoryStaff, ruta(controller.inventario));
router.get("/", ruta(controller.listar));
router.get("/:codigo/vista", ruta(controller.vista));
router.get("/:codigo", ruta(controller.obtener));
router.post("/", authenticate, admins, ruta(controller.crear));
router.patch("/:codigo", authenticate, admins, ruta(controller.actualizar));
router.patch("/:codigo/stock", authenticate, inventoryStaff, ruta(controller.ajustarStock));

module.exports = router;
