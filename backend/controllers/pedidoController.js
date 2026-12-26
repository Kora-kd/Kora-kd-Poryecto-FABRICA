const pedidoService = require("../services/pedidoService");

async function createOrder(req, res, next) {
  try {
    const result = await pedidoService.createOrder(req.body || {}, req.user);
    res.locals.omitApiAudit = true;
    return res.status(201).json(result);
  } catch (error) {
    return next(error);
  }
}

async function listOrders(req, res, next) {
  try {
    const orders = await pedidoService.listOrders(req.user);
    return res.json(orders);
  } catch (error) {
    return next(error);
  }
}

async function changeOrderStatus(req, res, next) {
  try {
    const result = await pedidoService.changeOrderStatus(req.params.id, req.body || {}, req.user);
    res.locals.omitApiAudit = true;
    if (result.conflict) {
      return res.status(409).json({
        error: result.error,
        id: result.id,
        estado: result.estado,
        estadoPedido: result.estadoPedido,
      });
    }
    return res.json({
      id: result.id,
      estado: result.estado,
      estadoPedido: result.estadoPedido,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = { createOrder, listOrders, changeOrderStatus };
