require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env") });

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { after, before, test } = require("node:test");
const app = require("../app");
const pool = require("../config/db");

let server;
let baseUrl;
const createdUserIds = [];
const createdOrderIds = [];
const createdGarmentIds = [];
const createdAddressIds = [];

async function api(method, route, { token, json } = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: json !== undefined ? JSON.stringify(json) : undefined,
  });
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: response.status, body };
}

async function createUserWithRole(roleName) {
  const suffix = crypto.randomBytes(4).toString("hex");
  const email = `ped-${roleName}-${suffix}@bodyloveu.test`;
  const password = `Clave_${suffix}_2026!`;
  const res = await api("POST", "/api/auth/register", {
    json: {
      nombres: "Prueba",
      apellidos: `Rol ${roleName}`,
      correo: email,
      telefono: "0414-5550101",
      contrasena: password,
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const userId = res.body.usuario.id;
  createdUserIds.push(userId);
  if (roleName !== "usuario_normal") {
    await pool.query(
      "UPDATE usuarios SET id_rol = (SELECT id_rol FROM roles WHERE nombre_rol = $2) WHERE id_usuario = $1",
      [userId, roleName],
    );
  }
  return { userId, token: res.body.token, email };
}

before(async () => {
  server = await new Promise(resolve => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (createdOrderIds.length) {
    await pool.query(
      "DELETE FROM movimientos_inventario WHERE id_detalle IN (SELECT id_detalle FROM detalle_pedidos WHERE id_pedido = ANY($1::int[]))",
      [createdOrderIds],
    );
    await pool.query("DELETE FROM envios WHERE id_pedido = ANY($1::int[])", [createdOrderIds]);
    await pool.query("DELETE FROM transacciones WHERE id_pedido = ANY($1::int[])", [createdOrderIds]);
    await pool.query("DELETE FROM detalle_pedidos WHERE id_pedido = ANY($1::int[])", [createdOrderIds]);
    await pool.query("DELETE FROM pedidos WHERE id_pedido = ANY($1::int[])", [createdOrderIds]);
  }
  if (createdAddressIds.length) {
    await pool.query("DELETE FROM direcciones_envio WHERE id_direccion = ANY($1::int[])", [createdAddressIds]);
  }
  if (createdGarmentIds.length) {
    await pool.query(
      "DELETE FROM movimientos_inventario WHERE id_prenda_color IN (SELECT id_prenda_color FROM prenda_colores WHERE id_prenda = ANY($1::int[]))",
      [createdGarmentIds],
    );
    await pool.query("DELETE FROM prenda_colores WHERE id_prenda = ANY($1::int[])", [createdGarmentIds]);
    await pool.query("DELETE FROM prendas WHERE id_prenda = ANY($1::int[])", [createdGarmentIds]);
  }
  if (createdUserIds.length) {
    await pool.query("DELETE FROM direcciones_envio WHERE id_usuario = ANY($1::int[])", [createdUserIds]);
    await pool.query("DELETE FROM bitacora_sistema WHERE id_usuario = ANY($1::int[])", [createdUserIds]);
    await pool.query("DELETE FROM telefonos_usuario WHERE id_usuario = ANY($1::int[])", [createdUserIds]);
    await pool.query("DELETE FROM usuarios WHERE id_usuario = ANY($1::int[])", [createdUserIds]);
  }
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  await pool.end();
});

test("catalogoService rechaza precio_mayor_usd > precio_detal_usd al crear y actualizar prendas", async () => {
  const admin = await createUserWithRole("administrador");
  const opciones = await api("GET", "/api/prendas/opciones");
  const idCategoria = opciones.body.categorias[0].id_categoria;
  const idColor = opciones.body.colores[0].id_color;

  const invalidCreate = await api("POST", "/api/prendas", {
    token: admin.token,
    json: {
      nombre: "Vestido Precio Inválido",
      id_categoria: idCategoria,
      precio_detal_usd: 15,
      precio_mayor_usd: 18,
      minimo_mayor_n: 4,
      activa: false,
      colores: [{ id_color: idColor, stock: 3 }],
    },
  });
  assert.equal(invalidCreate.status, 400);

  const validCreate = await api("POST", "/api/prendas", {
    token: admin.token,
    json: {
      nombre: "Vestido Test Precio",
      id_categoria: idCategoria,
      precio_detal_usd: 20,
      precio_mayor_usd: 15,
      minimo_mayor_n: 4,
      activa: false,
      colores: [{ id_color: idColor, stock: 3 }],
    },
  });
  assert.equal(validCreate.status, 201, JSON.stringify(validCreate.body));
  createdGarmentIds.push(validCreate.body.id_prenda);

  const invalidPatchWholesale = await api("PATCH", `/api/prendas/${validCreate.body.codigo}`, {
    token: admin.token,
    json: { precio_mayor_usd: 25 },
  });
  assert.equal(invalidPatchWholesale.status, 400);

  const invalidPatchRetail = await api("PATCH", `/api/prendas/${validCreate.body.codigo}`, {
    token: admin.token,
    json: { precio_detal_usd: 10 },
  });
  assert.equal(invalidPatchRetail.status, 400);
});

test("flujo completo de pedidos, duplicados, mayorista minimo_mayor_n, Binance/territorio, RBAC, confirmación y stock", async () => {
  const admin = await createUserWithRole("administrador");
  const almacenista = await createUserWithRole("almacenista");
  const clienteA = await createUserWithRole("usuario_normal");
  const clienteB = await createUserWithRole("usuario_normal");

  const opciones = await api("GET", "/api/prendas/opciones");
  const idCategoria = opciones.body.categorias[0].id_categoria;
  const color1 = opciones.body.colores[0];
  const color2 = opciones.body.colores[1];

  const createdGarment = await api("POST", "/api/prendas", {
    token: admin.token,
    json: {
      nombre: `Vestido Fase2 ${crypto.randomBytes(2).toString("hex")}`,
      id_categoria: idCategoria,
      precio_detal_usd: 20,
      precio_mayor_usd: 15,
      minimo_mayor_n: 4,
      activa: true,
      colores: [
        { id_color: color1.id_color, stock: 5 },
        { id_color: color2.id_color, stock: 5 },
      ],
    },
  });
  assert.equal(createdGarment.status, 201, JSON.stringify(createdGarment.body));
  const garment = createdGarment.body;
  createdGarmentIds.push(garment.id_prenda);
  const pc1 = garment.variantes.find(v => v.id_color === color1.id_color).id_prenda_color;
  const pc2 = garment.variantes.find(v => v.id_color === color2.id_color).id_prenda_color;

  // 1. Duplicados fusionados ANTES de validar stock (3 + 3 = 6 > stock 5 => 409)
  const dupOrder = await api("POST", "/api/pedidos", {
    token: clienteA.token,
    json: {
      items: [
        { id_prenda_color: pc1, cantidad: 3 },
        { prenda: garment.codigo, color: color1.codigo, cantidad: 3 },
      ],
      entrega: "Retiro",
      metodo_pago: "pago_movil",
      referencia_ultimos4: "1234",
    },
  });
  assert.equal(dupOrder.status, 409, JSON.stringify(dupOrder.body));

  // 2. Pedido al detal (< minimo_mayor_n = 4) con Retiro + Pago Móvil
  const retailOrder = await api("POST", "/api/pedidos", {
    token: clienteA.token,
    json: {
      items: [{ id_prenda_color: pc1, cantidad: 2 }],
      entrega: "Retiro",
      metodo_pago: "pago_movil",
      referencia_pago: "PM-456789",
    },
  });
  assert.equal(retailOrder.status, 201, JSON.stringify(retailOrder.body));
  const retailId = retailOrder.body.pedido.id;
  createdOrderIds.push(retailId);
  assert.equal(retailOrder.body.pedido.aplicaMayor, false);
  assert.equal(retailOrder.body.pedido.subtotal, 40);
  assert.equal(retailOrder.body.pedido.estadoPedido, "PENDIENTE");
  assert.ok(retailOrder.body.pedido.totalBs > 0);
  assert.ok(Number.isInteger(retailOrder.body.pedido.idTasa));

  // 3. Pedido al mayor (>= minimo_mayor_n = 4 sumando dos colores) con Delivery + dirección territorial + Binance
  const territory = await pool.query(
    `SELECT e.id_estado, m.id_municipio, p.id_parroquia, c.id_ciudad
     FROM estados e
     JOIN municipios m ON m.id_estado = e.id_estado
     JOIN parroquias p ON p.id_municipio = m.id_municipio
     JOIN ciudades c ON c.id_estado = e.id_estado
     LIMIT 1`,
  );
  const t = territory.rows[0];
  const wholesaleOrder = await api("POST", "/api/pedidos", {
    token: clienteA.token,
    json: {
      items: [
        { id_prenda_color: pc1, cantidad: 2 },
        { id_prenda_color: pc2, cantidad: 2 },
      ],
      entrega: "Delivery",
      direccion: {
        direccion_detalle: "Av. Lara con calle 5, edificio prueba",
        referencia: "Frente a la plaza",
        id_estado: t.id_estado,
        id_municipio: t.id_municipio,
        id_parroquia: t.id_parroquia,
        id_ciudad: t.id_ciudad,
      },
      metodo_pago: "binance",
      referencia_pago: "BN-998877",
      correo_binance: "pagos@bodyloveu.test",
    },
  });
  assert.equal(wholesaleOrder.status, 201, JSON.stringify(wholesaleOrder.body));
  const wholesaleId = wholesaleOrder.body.pedido.id;
  createdOrderIds.push(wholesaleId);
  if (wholesaleOrder.body.pedido.idDireccion) {
    createdAddressIds.push(wholesaleOrder.body.pedido.idDireccion);
  }
  assert.equal(wholesaleOrder.body.pedido.aplicaMayor, true);
  assert.equal(wholesaleOrder.body.pedido.subtotal, 60);
  assert.ok(Number.isInteger(wholesaleOrder.body.pedido.idDireccion));

  const txCheck = await pool.query(
    "SELECT correo_binance, estado_transaccion, monto_usd, monto_bs FROM transacciones WHERE id_pedido = $1",
    [wholesaleId],
  );
  assert.equal(txCheck.rows[0].correo_binance, "pagos@bodyloveu.test");
  assert.equal(txCheck.rows[0].estado_transaccion, "PENDIENTE");

  // 4. RBAC estricto en GET / PATCH pedidos
  const almacList = await api("GET", "/api/pedidos", { token: almacenista.token });
  assert.equal(almacList.status, 403);
  const almacConfirm = await api("PATCH", `/api/pedidos/${wholesaleId}/estado`, {
    token: almacenista.token,
    json: { estado: "PAGADO" },
  });
  assert.equal(almacConfirm.status, 403);

  const clienteBList = await api("GET", "/api/pedidos", { token: clienteB.token });
  assert.equal(clienteBList.status, 200);
  assert.equal(clienteBList.body.some(o => o.id === wholesaleId || o.id === retailId), false);

  const clientConfirm = await api("PATCH", `/api/pedidos/${wholesaleId}/estado`, {
    token: clienteA.token,
    json: { estado: "PAGADO" },
  });
  assert.equal(clientConfirm.status, 403);

  // 5. Confirmación por administrador: descuenta stock, registra movimientos_inventario y bitacora_sistema
  const confirmed = await api("PATCH", `/api/pedidos/${wholesaleId}/estado`, {
    token: admin.token,
    json: { estado: "pagado_confirmado" },
  });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.equal(confirmed.body.estadoPedido, "PAGADO");

  const stockAfter = await pool.query(
    "SELECT id_prenda_color, stock FROM prenda_colores WHERE id_prenda_color = ANY($1::int[]) ORDER BY id_prenda_color",
    [[pc1, pc2]],
  );
  assert.deepEqual(stockAfter.rows.map(r => r.stock), [3, 3]);

  const movs = await pool.query(
    `SELECT tipo_movimiento, estado_movimiento, cantidad, stock_anterior, stock_nuevo
     FROM movimientos_inventario
     WHERE id_detalle IN (SELECT id_detalle FROM detalle_pedidos WHERE id_pedido = $1)
     ORDER BY id_movimiento`,
    [wholesaleId],
  );
  assert.equal(movs.rowCount, 2);
  assert.equal(movs.rows[0].tipo_movimiento, "SALIDA_VENTA");
  assert.equal(movs.rows[0].stock_anterior, 5);
  assert.equal(movs.rows[0].stock_nuevo, 3);

  const txApproved = await pool.query(
    "SELECT estado_transaccion, validada_por FROM transacciones WHERE id_pedido = $1",
    [wholesaleId],
  );
  assert.equal(txApproved.rows[0].estado_transaccion, "APROBADA");
  assert.equal(txApproved.rows[0].validada_por, admin.userId);

  const auditConfirm = await pool.query(
    "SELECT accion FROM bitacora_sistema WHERE modulo = 'PEDIDOS' AND id_registro_afectado = $1 AND accion = 'CONFIRMAR PAGO'",
    [wholesaleId],
  );
  assert.equal(auditConfirm.rowCount, 1);

  // 6. Incidencia de stock al confirmar si el stock cayó por debajo de lo pedido
  await pool.query("UPDATE prenda_colores SET stock = 1 WHERE id_prenda_color = $1", [pc1]);
  const shortageConfirm = await api("PATCH", `/api/pedidos/${retailId}/estado`, {
    token: admin.token,
    json: { estado: "PAGADO" },
  });
  assert.equal(shortageConfirm.status, 409, JSON.stringify(shortageConfirm.body));
  assert.equal(shortageConfirm.body.estadoPedido, "INCIDENCIA_STOCK");

  // 7. Rechazo de pedido pendiente
  await pool.query("UPDATE prenda_colores SET stock = 3 WHERE id_prenda_color = $1", [pc1]);
  const toReject = await api("POST", "/api/pedidos", {
    token: clienteA.token,
    json: {
      items: [{ id_prenda_color: pc1, cantidad: 1 }],
      entrega: "MRW nacional",
      metodo_pago: "pago_movil",
      referencia_ultimos4: "7890",
    },
  });
  assert.equal(toReject.status, 201, JSON.stringify(toReject.body));
  createdOrderIds.push(toReject.body.pedido.id);

  const rejected = await api("PATCH", `/api/pedidos/${toReject.body.pedido.id}/estado`, {
    token: admin.token,
    json: { estado: "RECHAZADO" },
  });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.estadoPedido, "RECHAZADO");

  const rejectedTx = await pool.query(
    "SELECT estado_transaccion FROM transacciones WHERE id_pedido = $1",
    [toReject.body.pedido.id],
  );
  assert.equal(rejectedTx.rows[0].estado_transaccion, "RECHAZADA");
});
