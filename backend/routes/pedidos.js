const express = require("express");
const pedidoController = require("../controllers/pedidoController");
const { authenticate, authorizeRoles } = require("../middlewares/authRol");

const router = express.Router();

router.use(authenticate);
router.get("/", pedidoController.listOrders);
router.post("/", authorizeRoles("cliente"), pedidoController.createOrder);
router.patch(
  "/:id/estado",
  authorizeRoles("asesora", "administradora", "superadministrador"),
  pedidoController.changeOrderStatus,
);

module.exports = router;
