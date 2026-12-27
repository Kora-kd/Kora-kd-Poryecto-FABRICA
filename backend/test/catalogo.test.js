require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env") });

const assert = require("node:assert/strict");
const test = require("node:test");
const catalogo = require("../services/catalogoService");
const sesiones = require("../services/sessionService");

test("adapta stock de prenda-color a una sola talla y una imagen neutral", () => {
  const product = catalogo.productDto({
    id_prenda: 41,
    nombre_prenda: "Vestido de prueba",
    descripcion: null,
    precio_detal_usd: "12.50",
    precio_mayor_usd: "10.00",
    minimo_mayor_n: 6,
    activa: true,
    id_categoria: 3,
    nombre_categoria: "Vestidos",
    colores: [{
      id_prenda_color: 81,
      id_color: 2,
      nombre_color: "Lila",
      codigo_hex: "#C8A2C8",
      stock: 7,
    }],
  });

  assert.equal(product.id, "prenda_41");
  assert.deepEqual(product.tallas, ["UNICA"]);
  assert.equal(product.variantes[0].tallas.UNICA, 7);
  assert.equal(product.variantes[0].id, null);
  assert.equal(product.variantes[0].color, "lila");
  assert.equal(product.variantes[0].imagen, "/img/catalogo-sin-imagen.svg");
  assert.equal(product.precioDetal, 12.5);
  assert.equal(product.minimoMayorN, 6);
});

test("acepta identificadores enteros o el alias de prenda y rechaza el resto", () => {
  assert.equal(catalogo.idDesdeRuta("41"), 41);
  assert.equal(catalogo.idDesdeRuta("prenda_41"), 41);
  assert.throws(() => catalogo.idDesdeRuta("vestido-41"), { status: 404 });
});

test("sesiones opacas se pueden resolver y revocar", () => {
  const token = sesiones.createSession(17);
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(sesiones.findSession(token).userId, 17);
  sesiones.revokeSession(token);
  assert.equal(sesiones.findSession(token), null);
});
