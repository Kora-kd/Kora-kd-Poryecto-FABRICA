const express = require("express");
const pedidoController = require("../controllers/pedidoController");
const { authenticate, authorizeRoles } = require("../middlewares/authRol");

const router = express.Router();

router.use(authenticate);
router.get(
  "/",
  authorizeRoles("usuario_normal", "administrador", "root"),
  pedidoController.listOrders,
);
router.post(
  "/",
  authorizeRoles("usuario_normal"),
  pedidoController.createOrder,
);
router.patch(
  "/:id/estado",
  authorizeRoles("administrador", "root"),
  pedidoController.changeOrderStatus,
);

module.exports = router;
