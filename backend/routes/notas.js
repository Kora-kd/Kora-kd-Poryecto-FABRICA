const express = require("express");
const notaEntregaService = require("../services/notaEntregaService");
const { authenticate, authorizeRoles } = require("../middlewares/authRol");

const router = express.Router();

router.get(
  "/:numero",
  authenticate,
  authorizeRoles("usuario_normal", "administrador", "root"),
  async (req, res, next) => {
    try {
      const nota = await notaEntregaService.obtenerNotaEntrega(req.params.numero, req.user);
      return res.json(nota);
    } catch (error) {
      return next(error);
    }
  },
);

router.post(
  "/",
  authenticate,
  authorizeRoles("administrador", "root"),
  async (req, res, next) => {
    try {
      const orderId = req.body?.id_pedido ?? req.body?.pedido_id;
      const { created, nota } = await notaEntregaService.emitirNotaEntrega(orderId, req.user);
      res.locals.omitApiAudit = true;
      return res.status(created ? 201 : 200).json(nota);
    } catch (error) {
      return next(error);
    }
  },
);

module.exports = router;
