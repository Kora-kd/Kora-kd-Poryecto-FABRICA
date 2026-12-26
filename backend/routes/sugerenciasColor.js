const express = require("express");
const controller = require("../controllers/sugerenciasColorController");
const { authenticate, authorizeRoles } = require("../middlewares/authRol");

const router = express.Router();

router.use(authenticate);
router.get(
  "/",
  authorizeRoles("usuario_normal", "almacenista", "administrador", "root"),
  controller.list,
);
router.post(
  "/",
  authorizeRoles("usuario_normal", "almacenista", "administrador", "root"),
  controller.create,
);
router.patch(
  "/:id",
  authorizeRoles("administrador", "root"),
  controller.respond,
);

module.exports = router;
