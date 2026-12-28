const catalogo = require("../services/catalogoService");

async function listar(req, res) {
  return res.json(await catalogo.list());
}

async function inventario(req, res) {
  return res.json(await catalogo.list({ includeInactive: true }));
}

async function obtener(req, res) {
  return res.json(await catalogo.get(req.params.codigo));
}

async function opciones(req, res) {
  return res.json(await catalogo.options());
}

async function crear(req, res) {
  const product = await catalogo.create(req.body || {}, req.user.id);
  res.locals.omitApiAudit = true;
  return res.status(201).json(product);
}

async function actualizar(req, res) {
  const product = await catalogo.update(req.params.codigo, req.body || {}, req.user.id);
  res.locals.omitApiAudit = true;
  return res.json(product);
}

async function ajustarStock(req, res) {
  const product = await catalogo.adjustStock(req.params.codigo, req.body || {}, req.user.id);
  res.locals.omitApiAudit = true;
  return res.json(product);
}

function vista(req, res) {
  return res.status(409).json({
    error: "El esquema aprobado no incluye capas ni trabajos de personalización.",
  });
}

module.exports = { listar, inventario, obtener, opciones, crear, actualizar, ajustarStock, vista };
