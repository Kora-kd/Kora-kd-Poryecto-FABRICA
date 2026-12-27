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
const createdNoteIds = [];
const createdGarmentIds = [];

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
  const res = await api("POST", "/api/auth/register", {
    json: {
      nombres: "Nota",
      apellidos: `Test ${roleName}`,
      correo: `nota-${roleName}-${suffix}@bodyloveu.test`,
      telefono: "0412-5550202",
      contrasena: `Clave_${suffix}_2026!`,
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
  return { userId, token: res.body.token };
}

before(async () => {
  server = await new Promise(resolve => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (createdNoteIds.length) {
    await pool.query("DELETE FROM nota_entrega_aud WHERE id_nota_entrega = ANY($1::int[])", [createdNoteIds]);
    await pool.query("DELETE FROM nota_entrega_pagos WHERE id_nota_entrega = ANY($1::int[])", [createdNoteIds]);
    await pool.query("DELETE FROM nota_entrega_detalles WHERE id_nota_entrega = ANY($1::int[])", [createdNoteIds]);
    await pool.query("DELETE FROM nota_entrega WHERE id_nota_entrega = ANY($1::int[])", [createdNoteIds]);
  }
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
  if (createdGarmentIds.length) {
    await pool.query(
      "DELETE FROM movimientos_inventario WHERE id_prenda_color IN (SELECT id_prenda_color FROM prenda_colores WHERE id_prenda = ANY($1::int[]))",
      [createdGarmentIds],
    );
    await pool.query("DELETE FROM prenda_colores WHERE id_prenda = ANY($1::int[])", [createdGarmentIds]);
    await pool.query("DELETE FROM prendas WHERE id_prenda = ANY($1::int[])", [createdGarmentIds]);
  }
  if (createdUserIds.length) {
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

test("emisión, idempotencia, auditoría y RBAC estricto de nota_entrega en bodyloveu_db", async () => {
  const root = await createUserWithRole("root");
  const admin = await createUserWithRole("administrador");
  const almacenista = await createUserWithRole("almacenista");
  const clienteA = await createUserWithRole("usuario_normal");
  const clienteB = await createUserWithRole("usuario_normal");

  const opciones = await api("GET", "/api/prendas/opciones");
  const createdGarment = await api("POST", "/api/prendas", {
    token: admin.token,
    json: {
      nombre: `Vestido Nota ${crypto.randomBytes(2).toString("hex")}`,
      id_categoria: opciones.body.categorias[0].id_categoria,
      precio_detal_usd: 25,
      precio_mayor_usd: 20,
      minimo_mayor_n: 5,
      activa: true,
      colores: [{ id_color: opciones.body.colores[0].id_color, stock: 6 }],
    },
  });
  assert.equal(createdGarment.status, 201, JSON.stringify(createdGarment.body));
  createdGarmentIds.push(createdGarment.body.id_prenda);
  const pcId = createdGarment.body.variantes[0].id_prenda_color;

  // Pedido pendiente
  const order = await api("POST", "/api/pedidos", {
    token: clienteA.token,
    json: {
      items: [{ id_prenda_color: pcId, cantidad: 2 }],
      entrega: "Retiro",
      metodo_pago: "pago_movil",
      referencia_pago: "PM-556677",
    },
  });
  assert.equal(order.status, 201, JSON.stringify(order.body));
  const idPedido = order.body.pedido.id;
  createdOrderIds.push(idPedido);

  // Rechaza ID no entero y pedido sin pago confirmado
  const badId = await api("POST", "/api/notas", {
    token: admin.token,
    json: { pedido_id: "550e8400-e29b-41d4-a716-446655440000" },
  });
  assert.equal(badId.status, 400);

  const unpaidNote = await api("POST", "/api/notas", {
    token: admin.token,
    json: { id_pedido: idPedido },
  });
  assert.equal(unpaidNote.status, 409);

  // Confirmar pago del pedido
  const confirmed = await api("PATCH", `/api/pedidos/${idPedido}/estado`, {
    token: admin.token,
    json: { estado: "PAGADO" },
  });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));

  // Cliente y almacenista no pueden emitir notas
  assert.equal((await api("POST", "/api/notas", { token: clienteA.token, json: { id_pedido: idPedido } })).status, 403);
  assert.equal((await api("POST", "/api/notas", { token: almacenista.token, json: { id_pedido: idPedido } })).status, 403);

  // Emitir nota como administrador
  const emitted = await api("POST", "/api/notas", {
    token: admin.token,
    json: { id_pedido: idPedido },
  });
  assert.equal(emitted.status, 201, JSON.stringify(emitted.body));
  const nota = emitted.body;
  createdNoteIds.push(nota.idNotaEntrega);
  assert.equal(nota.idPedido, idPedido);
  assert.equal(nota.estado, "EMITIDA");
  assert.equal(nota.totalUsd, 50);
  assert.equal(nota.items.length, 1);
  assert.equal(nota.pagos.length, 1);
  assert.match(nota.numero, /^NE-/);

  // Verificar persistencia en las 4 tablas nota_entrega*
  const [detalles, pagos, aud] = await Promise.all([
    pool.query("SELECT * FROM nota_entrega_detalles WHERE id_nota_entrega = $1", [nota.idNotaEntrega]),
    pool.query("SELECT * FROM nota_entrega_pagos WHERE id_nota_entrega = $1", [nota.idNotaEntrega]),
    pool.query("SELECT * FROM nota_entrega_aud WHERE id_nota_entrega = $1", [nota.idNotaEntrega]),
  ]);
  assert.equal(detalles.rowCount, 1);
  assert.equal(pagos.rowCount, 1);
  assert.equal(aud.rowCount, 1);
  assert.equal(aud.rows[0].accion, "EMISION");

  // Reemisión idempotente devuelve 200 y misma nota
  const repeated = await api("POST", "/api/notas", {
    token: root.token,
    json: { pedido_id: idPedido },
  });
  assert.equal(repeated.status, 200);
  assert.equal(repeated.body.idNotaEntrega, nota.idNotaEntrega);

  // Lectura RBAC: dueño (por correlativo y por id_pedido), admin y root => 200; otro cliente => 404; almacenista => 403
  assert.equal((await api("GET", `/api/notas/${encodeURIComponent(nota.numero)}`, { token: clienteA.token })).status, 200);
  assert.equal((await api("GET", `/api/notas/${idPedido}`, { token: clienteA.token })).status, 200);
  assert.equal((await api("GET", `/api/notas/${encodeURIComponent(nota.numero)}`, { token: clienteB.token })).status, 404);
  assert.equal((await api("GET", `/api/notas/${encodeURIComponent(nota.numero)}`, { token: almacenista.token })).status, 403);
  assert.equal((await api("GET", `/api/notas/${encodeURIComponent(nota.numero)}`, { token: admin.token })).status, 200);
  assert.equal((await api("GET", `/api/notas/${encodeURIComponent(nota.numero)}`, { token: root.token })).status, 200);
});
