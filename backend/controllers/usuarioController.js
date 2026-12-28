const usuarioService = require("../services/usuarioService");

async function listarRoles(req, res, next) {
  try {
    return res.json(await usuarioService.listRoles(req.user));
  } catch (error) {
    return next(error);
  }
}

async function listar(req, res, next) {
  try {
    return res.json(await usuarioService.listUsers(req.user, req.query || {}));
  } catch (error) {
    return next(error);
  }
}

async function crear(req, res, next) {
  try {
    const usuario = await usuarioService.createUser(req.body || {}, req.user);
    res.locals.omitApiAudit = true;
    return res.status(201).json(usuario);
  } catch (error) {
    return next(error);
  }
}

async function actualizar(req, res, next) {
  try {
    const usuario = await usuarioService.updateUser(req.params.id, req.body || {}, req.user);
    res.locals.omitApiAudit = true;
    return res.json(usuario);
  } catch (error) {
    return next(error);
  }
}

module.exports = { listarRoles, listar, crear, actualizar };
