const express = require("express");
const controller = require("../controllers/sugerenciasColorController");
const { authenticate, authorizeRoles } = require("../middlewares/authRol");

const router = express.Router();

router.use(authenticate);
router.get(
  "/",
  authorizeRoles("cliente", "administradora", "superadministrador", "asesora", "almacenista"),
  controller.list,
);
router.post(
  "/",
  authorizeRoles("cliente", "administradora", "superadministrador", "asesora", "almacenista"),
  controller.create,
);
router.patch(
  "/:id",
  authorizeRoles("administradora", "superadministrador"),
  controller.respond,
);

module.exports = router;
