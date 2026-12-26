require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env") });

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { after, before, test } = require("node:test");
const app = require("../app");
const pool = require("../config/db");
const { buildSubject, parseSubject } = require("../controllers/sugerenciasColorController");

let server;
let baseUrl;
const createdUserIds = [];
const createdConsultaIds = [];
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
      nombres: "Sugerencia",
      apellidos: `Rol ${roleName}`,
      correo: `sug-${roleName}-${suffix}@bodyloveu.test`,
      telefono: "0414-5550303",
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
  if (createdConsultaIds.length) {
    await pool.query("DELETE FROM consultas_clientes WHERE id_consulta = ANY($1::int[])", [createdConsultaIds]);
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
    await pool.query("DELETE FROM consultas_clientes WHERE id_usuario = ANY($1::int[])", [createdUserIds]);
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

test("buildSubject y parseSubject codifican y decodifican prenda y color dentro de 120 chars", () => {
  const subject = buildSubject(42, "Azul lavanda pastel");
  assert.ok(subject.length <= 120);
  assert.deepEqual(parseSubject(subject), {
    idPrenda: 42,
    colorSugerido: "Azul lavanda pastel",
  });
});

test("flujo completo de /api/sugerencias-color sobre consultas_clientes en bodyloveu_db con RBAC canónico", async () => {
  const root = await createUserWithRole("root");
  const admin = await createUserWithRole("administrador");
  const almacenista = await createUserWithRole("almacenista");
  const clienteA = await createUserWithRole("usuario_normal");
  const clienteB = await createUserWithRole("usuario_normal");

  const opciones = await api("GET", "/api/prendas/opciones");
  const garmentRes = await api("POST", "/api/prendas", {
    token: admin.token,
    json: {
      nombre: `Vestido Sugerencia ${crypto.randomBytes(2).toString("hex")}`,
      id_categoria: opciones.body.categorias[0].id_categoria,
      precio_detal_usd: 22,
      precio_mayor_usd: 18,
      minimo_mayor_n: 4,
      activa: true,
      colores: [{ id_color: opciones.body.colores[0].id_color, stock: 5 }],
    },
  });
  assert.equal(garmentRes.status, 201, JSON.stringify(garmentRes.body));
  const garment = garmentRes.body;
  createdGarmentIds.push(garment.id_prenda);

  // Validación: color_sugerido > 80 chars se rechaza aunque nota sea válida
  const tooLongColor = await api("POST", "/api/sugerencias-color", {
    token: clienteA.token,
    json: {
      prenda_id: garment.codigo,
      color_sugerido: "x".repeat(81),
      nota: "Nota normal",
    },
  });
  assert.equal(tooLongColor.status, 400);

  // Creación separando color_sugerido y nota larga (> 80 chars)
  const longNote = "Me encantaría ver este vestido en tono lavanda suave para una boda de día en Barquisimeto, en tela fresca.";
  const created = await api("POST", "/api/sugerencias-color", {
    token: clienteA.token,
    json: {
      prenda_id: garment.codigo,
      color_sugerido: "Lavanda suave",
      nota: longNote,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  createdConsultaIds.push(created.body.id_consulta);
  assert.equal(created.body.color_sugerido, "Lavanda suave");
  assert.equal(created.body.nota, longNote);
  assert.equal(created.body.prenda_codigo, garment.codigo);
  assert.equal(created.body.estado, "PENDIENTE");

  // Duplicado del mismo usuario y misma prenda -> 409
  const duplicate = await api("POST", "/api/sugerencias-color", {
    token: clienteA.token,
    json: {
      prenda_id: garment.codigo,
      color_sugerido: "Otro tono",
      nota: "",
    },
  });
  assert.equal(duplicate.status, 409);

  // Almacenista también puede crear su propia sugerencia y ver solo las suyas
  const almacCreated = await api("POST", "/api/sugerencias-color", {
    token: almacenista.token,
    json: {
      id_prenda: garment.id_prenda,
      color_sugerido: "Esmeralda",
      nota: "Muy pedido en almacén",
    },
  });
  assert.equal(almacCreated.status, 201, JSON.stringify(almacCreated.body));
  createdConsultaIds.push(almacCreated.body.id_consulta);

  // RBAC lectura: clienteB no ve la de clienteA; almacenista solo ve la suya; admin y root ven todas
  const listClienteB = await api("GET", "/api/sugerencias-color", { token: clienteB.token });
  assert.equal(listClienteB.status, 200);
  assert.equal(listClienteB.body.some(s => s.id === created.body.id), false);

  const listAlmac = await api("GET", "/api/sugerencias-color", { token: almacenista.token });
  assert.equal(listAlmac.status, 200);
  assert.equal(listAlmac.body.some(s => s.id === almacCreated.body.id), true);
  assert.equal(listAlmac.body.some(s => s.id === created.body.id), false);

  const listAdmin = await api("GET", "/api/sugerencias-color", { token: admin.token });
  assert.equal(listAdmin.status, 200);
  const foundAdmin = listAdmin.body.find(s => s.id === created.body.id);
  assert.ok(foundAdmin);
  assert.equal(foundAdmin.usuario_telefono, "0414-5550303");

  // RBAC respuesta: clienteA y almacenista => 403; administrador y root => 200
  assert.equal((await api("PATCH", `/api/sugerencias-color/${created.body.id}`, {
    token: clienteA.token,
    json: { estado: "APROBADA", respuesta_staff: "Intento" },
  })).status, 403);
  assert.equal((await api("PATCH", `/api/sugerencias-color/${created.body.id}`, {
    token: almacenista.token,
    json: { estado: "APROBADA", respuesta_staff: "Intento" },
  })).status, 403);

  const responded = await api("PATCH", `/api/sugerencias-color/${created.body.id}`, {
    token: admin.token,
    json: { estado: "EN_REVISION", respuesta_staff: "Evaluando disponibilidad de tela lavanda." },
  });
  assert.equal(responded.status, 200, JSON.stringify(responded.body));
  assert.equal(responded.body.estado, "EN_REVISION");
  assert.equal(responded.body.respuesta_staff, "Evaluando disponibilidad de tela lavanda.");

  const respondedRoot = await api("PATCH", `/api/sugerencias-color/${created.body.id}`, {
    token: root.token,
    json: { estado: "APROBADA", respuesta_staff: "Aprobada para próximo lote." },
  });
  assert.equal(respondedRoot.status, 200);
  assert.equal(respondedRoot.body.estado, "APROBADA");
});
