require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env") });

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { after, before, test } = require("node:test");
const app = require("../app");
const pool = require("../config/db");

let server;
let baseUrl;
const createdUserIds = [];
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
  const email = `usr-${roleName}-${suffix}@bodyloveu.test`;
  const pass = `Clave_${suffix}_2026!`;
  const res = await api("POST", "/api/auth/register", {
    json: {
      nombres: "Usuario Test",
      apellidos: roleName,
      correo: email,
      telefono: "0412-5550707",
      contrasena: pass,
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
  return { userId, token: res.body.token, email, pass };
}

before(async () => {
  server = await new Promise(resolve => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (createdGarmentIds.length) {
    await pool.query(
      "DELETE FROM movimientos_inventario WHERE id_prenda_color IN (SELECT id_prenda_color FROM prenda_colores WHERE id_prenda = ANY($1::int[]))",
      [createdGarmentIds],
    );
    await pool.query("DELETE FROM prenda_colores WHERE id_prenda = ANY($1::int[])", [createdGarmentIds]);
    await pool.query("DELETE FROM prendas WHERE id_prenda = ANY($1::int[])", [createdGarmentIds]);
  }
  if (createdUserIds.length) {
    await pool.query("DELETE FROM movimientos_inventario WHERE id_usuario = ANY($1::int[])", [createdUserIds]);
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

test("gestión de usuarios y roles (/api/usuarios) e inventario de almacenista (/api/prendas/inventario) sobre bodyloveu_db", async () => {
  const root = await createUserWithRole("root");
  const admin = await createUserWithRole("administrador");
  const cliente = await createUserWithRole("usuario_normal");

  // 1. Consulta de los 4 roles canónicos desde bodyloveu_db
  const rolesRes = await api("GET", "/api/usuarios/roles", { token: root.token });
  assert.equal(rolesRes.status, 200, JSON.stringify(rolesRes.body));
  const roleNames = rolesRes.body.map(r => r.nombre_rol);
  for (const expected of ["root", "administrador", "almacenista", "usuario_normal"]) {
    assert.ok(roleNames.includes(expected), `Falta el rol ${expected}`);
  }

  // 2. RBAC: solo root crea cuentas en /api/usuarios
  const suffix = crypto.randomBytes(4).toString("hex");
  const newAlmacEmail = `almac-created-${suffix}@bodyloveu.test`;
  const newAlmacPass = `Almac_${suffix}_2026!`;
  assert.equal((await api("POST", "/api/usuarios", {
    token: admin.token,
    json: {
      nombres: "Ana",
      apellidos: "Almacen",
      correo: newAlmacEmail,
      telefono: "0412-5550808",
      rol: "almacenista",
      contrasena: newAlmacPass,
    },
  })).status, 403);

  const createdRes = await api("POST", "/api/usuarios", {
    token: root.token,
    json: {
      nombres: "Ana María",
      apellidos: "Almacén Real",
      correo: newAlmacEmail,
      telefono: "0412-5550808",
      rol: "almacenista",
      contrasena: newAlmacPass,
    },
  });
  assert.equal(createdRes.status, 201, JSON.stringify(createdRes.body));
  const createdId = createdRes.body.id;
  createdUserIds.push(createdId);
  assert.equal(createdRes.body.rolBase, "almacenista");
  assert.equal(createdRes.body.activo, true);

  // Correo duplicado => 409
  assert.equal((await api("POST", "/api/usuarios", {
    token: root.token,
    json: {
      nombres: "Duplicado",
      apellidos: "Test",
      correo: newAlmacEmail,
      telefono: "0412-5550808",
      rol: "almacenista",
      contrasena: newAlmacPass,
    },
  })).status, 409);

  // Login real con la cuenta creada por root (triple MD5)
  const almacLogin = await api("POST", "/api/auth/login", {
    json: { correo: newAlmacEmail, contrasena: newAlmacPass },
  });
  assert.equal(almacLogin.status, 200, JSON.stringify(almacLogin.body));
  assert.equal(almacLogin.body.usuario.rolBase, "almacenista");
  const almacToken = almacLogin.body.token;

  // 3. RBAC de listado: admin ve solo equipo (admin + almacenista), nunca root ni cliente; almacenista y cliente => 403
  const listAdmin = await api("GET", "/api/usuarios", { token: admin.token });
  assert.equal(listAdmin.status, 200);
  assert.ok(listAdmin.body.every(u => ["administrador", "almacenista"].includes(u.rolBase)));
  assert.ok(listAdmin.body.some(u => u.id === createdId));
  assert.equal(listAdmin.body.some(u => u.id === root.userId), false);
  assert.equal(listAdmin.body.some(u => u.id === cliente.userId), false);

  assert.equal((await api("GET", "/api/usuarios", { token: almacToken })).status, 403);
  assert.equal((await api("GET", "/api/usuarios", { token: cliente.token })).status, 403);

  // 4. Inventario Prenda + Color para almacenista (/api/prendas/inventario y PATCH /api/prendas/:codigo/stock)
  const opciones = await api("GET", "/api/prendas/opciones");
  const garmentRes = await api("POST", "/api/prendas", {
    token: admin.token,
    json: {
      nombre: `Vestido Almacén ${suffix}`,
      id_categoria: opciones.body.categorias[0].id_categoria,
      precio_detal_usd: 25,
      precio_mayor_usd: 19,
      minimo_mayor_n: 4,
      activa: false,
      colores: [{ id_color: opciones.body.colores[0].id_color, stock: 2 }],
    },
  });
  assert.equal(garmentRes.status, 201, JSON.stringify(garmentRes.body));
  createdGarmentIds.push(garmentRes.body.id_prenda);

  assert.equal((await api("GET", "/api/prendas/inventario", { token: cliente.token })).status, 403);
  const invRes = await api("GET", "/api/prendas/inventario", { token: almacToken });
  assert.equal(invRes.status, 200);
  assert.ok(invRes.body.some(p => p.codigo === garmentRes.body.codigo));

  const stockPatch = await api("PATCH", `/api/prendas/${garmentRes.body.codigo}/stock`, {
    token: almacToken,
    json: {
      id_color: opciones.body.colores[0].id_color,
      stock: 9,
      motivo: "Reposición verificada en prueba",
    },
  });
  assert.equal(stockPatch.status, 200, JSON.stringify(stockPatch.body));
  assert.equal(stockPatch.body.colores[0].stock, 9);

  // 5. Cambio de rol entre los 4 canónicos + autoprotección de root + suspensión/reactivación + desbloqueo
  assert.equal((await api("PATCH", `/api/usuarios/${root.userId}`, {
    token: root.token,
    json: { rol: "usuario_normal" },
  })).status, 409);
  assert.equal((await api("PATCH", `/api/usuarios/${root.userId}`, {
    token: root.token,
    json: { activo: false },
  })).status, 409);

  const promoteAdmin = await api("PATCH", `/api/usuarios/${createdId}`, {
    token: root.token,
    json: { rol: "administrador" },
  });
  assert.equal(promoteAdmin.status, 200, JSON.stringify(promoteAdmin.body));
  assert.equal(promoteAdmin.body.rolBase, "administrador");

  // Simular bloqueo y probar desbloqueo + suspensión + reactivación
  await pool.query(
    "UPDATE usuarios SET intentos_fallidos = 5, bloqueado_hasta = NOW() + INTERVAL '15 minutes' WHERE id_usuario = $1",
    [createdId],
  );
  const unlockRes = await api("PATCH", `/api/usuarios/${createdId}`, {
    token: root.token,
    json: { rol: "usuario_normal", activo: false, desbloquear: true },
  });
  assert.equal(unlockRes.status, 200, JSON.stringify(unlockRes.body));
  assert.equal(unlockRes.body.rolBase, "usuario_normal");
  assert.equal(unlockRes.body.activo, false);
  assert.equal(unlockRes.body.bloqueado, false);
  assert.equal(unlockRes.body.intentos_fallidos, 0);
});
