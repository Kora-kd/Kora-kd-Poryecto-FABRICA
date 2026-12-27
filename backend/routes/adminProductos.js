const express = require("express");
const prendas = require("../controllers/prendasController");
const catalogo = require("../services/catalogoService");
const { authenticate, authorizeRoles } = require("../middlewares/authRol");

const router = express.Router();
const ruta = funcion => (req, res, next) => funcion(req, res, next).catch(next);

router.use(authenticate, authorizeRoles("administradora", "superadministrador"));

router.get("/capacidades", (req, res) => res.json({
  disponible: false,
  segmentacion: { asistida: [], automatica: [] },
}));
router.get("/colores", ruta(async (req, res) => res.json((await catalogo.options()).colores)));
router.post("/colores", (req, res) => res.status(409).json({
  error: "El catálogo aprobado utiliza los colores ya registrados en la base de datos.",
}));

router.get("/productos", ruta(async (req, res) => {
  const products = await catalogo.list({ includeInactive: true });
  return res.json(products.map(product => ({
    codigo: product.codigo,
    nombre: product.nombre,
    precio_detal: product.precio_detal,
    variantes: product.variantes.length,
    existencias: Object.values(product.existencias).reduce((sum, stock) => sum + stock, 0),
    estado: product.estado,
    miniatura: product.miniatura,
  })));
}));
router.post("/productos", ruta(prendas.crear));
router.get("/productos/:codigo", ruta(async (req, res) => {
  return res.json(await catalogo.get(req.params.codigo, { includeInactive: true }));
}));
router.patch("/productos/:codigo", ruta(prendas.actualizar));
router.delete("/productos/:codigo", (req, res) => res.status(409).json({
  error: "La base aprobada no incluye eliminación lógica de prendas.",
}));
router.post("/productos/:codigo/publicar", ruta(async (req, res) => {
  req.body = { activa: true };
  return prendas.actualizar(req, res);
}));
router.post("/productos/:codigo/retirar", ruta(async (req, res) => {
  req.body = { activa: false };
  return prendas.actualizar(req, res);
}));

const personalizacionNoDisponible = (req, res) => res.status(409).json({
  error: "La personalización de imágenes no está disponible con el esquema aprobado.",
});
router.use("/trabajos", personalizacionNoDisponible);
router.use("/productos/:codigo/fotos", personalizacionNoDisponible);
router.use("/productos/:codigo/capas", personalizacionNoDisponible);
router.use("/productos/:codigo/variantes", personalizacionNoDisponible);

module.exports = router;
