const express = require("express");
const controller = require("../controllers/usuarioController");
const { authenticate, authorizeRoles } = require("../middlewares/authRol");

const router = express.Router();

router.use(authenticate);
router.get("/roles", authorizeRoles("root", "administrador"), controller.listarRoles);
router.get("/", authorizeRoles("root", "administrador"), controller.listar);
router.post("/", authorizeRoles("root"), controller.crear);
router.patch("/:id", authorizeRoles("root"), controller.actualizar);

module.exports = router;
