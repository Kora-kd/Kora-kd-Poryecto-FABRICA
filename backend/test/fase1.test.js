require("dotenv").config({ path: require("node:path").join(__dirname, "..", ".env") });

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { after, before, test } = require("node:test");
const app = require("../app");
const pool = require("../config/db");
const { splitProfileName } = require("../controllers/authController");
const {
  getBcvRate,
  normalizeSourceForDb,
  saveApibsRate,
} = require("../services/bcvService");
const { hashPasswordTripleMd5 } = require("../services/passwordService");
const {
  CANONICAL_ROLES,
  applicationRole,
  canonicalRole,
  roleMatches,
} = require("../services/roleService");

let server;
let baseUrl;
const createdUserIds = [];
const createdRateIds = [];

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

before(async () => {
  server = await new Promise(resolve => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (createdUserIds.length) {
    await pool.query("DELETE FROM bitacora_sistema WHERE id_usuario = ANY($1::int[])", [createdUserIds]);
    await pool.query("DELETE FROM telefonos_usuario WHERE id_usuario = ANY($1::int[])", [createdUserIds]);
    await pool.query("DELETE FROM usuarios WHERE id_usuario = ANY($1::int[])", [createdUserIds]);
  }
  if (createdRateIds.length) {
    await pool.query("DELETE FROM tasas_cambio_bcv WHERE id_tasa = ANY($1::int[])", [createdRateIds]);
  }
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  await pool.end();
});

test("roleService normaliza bidireccionalmente los 4 roles canónicos y sus alias", () => {
  assert.deepEqual(CANONICAL_ROLES, ["root", "administrador", "almacenista", "usuario_normal"]);
  assert.equal(canonicalRole("superadministrador"), "root");
  assert.equal(canonicalRole("administradora"), "administrador");
  assert.equal(canonicalRole("cliente"), "usuario_normal");
  assert.equal(canonicalRole("almacenista"), "almacenista");
  assert.equal(applicationRole("root"), "superadministrador");
  assert.equal(applicationRole("administrador"), "administradora");
  assert.equal(applicationRole("usuario_normal"), "cliente");
  assert.equal(applicationRole("almacenista"), "almacenista");

  const rootUser = { rol: "superadministrador", rolBase: "root" };
  const warehouseUser = { rol: "almacenista", rolBase: "almacenista" };
  assert.equal(roleMatches(rootUser, ["root"]), true);
  assert.equal(roleMatches(rootUser, ["superadministrador"]), true);
  assert.equal(roleMatches(warehouseUser, ["root", "administrador"]), false);
  assert.equal(roleMatches(warehouseUser, ["almacenista"]), true);
});

test("splitProfileName preserva apellidos sin duplicarlos y acepta nombres/apellidos explícitos", () => {
  const current = {
    primer_nombre: "Ana",
    segundo_nombre: "María",
    primer_apellido: "Pérez",
    segundo_apellido: "Gómez",
  };
  assert.deepEqual(
    splitProfileName({ nombre: "Ana Sofía Pérez Gómez" }, current),
    {
      firstName: "Ana",
      secondName: "Sofía",
      firstSurname: "Pérez",
      secondSurname: "Gómez",
    },
  );
  assert.deepEqual(
    splitProfileName({ nombres: "Carla Beatriz", apellidos: "Rivas Rojas" }, current),
    {
      firstName: "Carla",
      secondName: "Beatriz",
      firstSurname: "Rivas",
      secondSurname: "Rojas",
    },
  );
  assert.throws(() => splitProfileName({ nombre: "A" }, current), { status: 400 });
});

test("bcvService normaliza la fuente a <=30 chars, respalda automáticamente y usa fallback en BD", async () => {
  assert.equal(normalizeSourceForDb("https://www.bcv.org.ve/"), "bcv.org.ve");
  assert.ok(normalizeSourceForDb("https://www.bcv.org.ve/ruta/muy/larga/de/prueba").length <= 30);

  let savedPayload = null;
  const live = await getBcvRate({
    fetcher: async () => ({
      rate: 51.2345,
      effectiveDate: "2026-12-24",
      source: "https://www.bcv.org.ve/",
      fetchedAt: "2026-12-24T20:00:00.000Z",
      cached: false,
    }),
    saver: async payload => {
      savedPayload = payload;
      return { id_tasa: 999 };
    },
    fallback: async () => null,
  });
  assert.equal(live.id_tasa, 999);
  assert.equal(live.tasa, 51.2345);
  assert.equal(live.obsoleta, false);
  assert.equal(savedPayload.rate, 51.2345);

  const degraded = await getBcvRate({
    fetcher: async () => { throw new Error("APIBs offline"); },
    fallback: async () => ({
      id_tasa: 4,
      fecha_tasa: "2026-12-16",
      tasa: 46.5,
      fuente: "bcv.org.ve",
      consultada_en: "2026-12-16T03:07:37.356Z",
      cached: true,
      obsoleta: true,
    }),
  });
  assert.equal(degraded.id_tasa, 4);
  assert.equal(degraded.obsoleta, true);
  assert.equal(degraded.tasa, 46.5);

  await assert.rejects(
    () => getBcvRate({
      fetcher: async () => { throw new Error("APIBs offline"); },
      fallback: async () => null,
    }),
    { status: 503 },
  );
});

test("saveApibsRate guarda tasa en bodyloveu_db de forma idempotente sin duplicar filas", async () => {
  const first = await saveApibsRate({
    rate: 999.1234,
    effectiveDate: "2099-01-02",
    source: "https://www.bcv.org.ve/",
  });
  createdRateIds.push(first.id_tasa);
  assert.equal(Number(first.tasa_bs_por_usd), 999.1234);
  assert.equal(first.fuente, "bcv.org.ve");

  const second = await saveApibsRate({
    rate: 999.1234,
    effectiveDate: "2099-01-02",
    source: "https://www.bcv.org.ve/",
  });
  assert.equal(second.id_tasa, first.id_tasa);
});

test("salud, catálogo y tasa BCV responden correctamente contra bodyloveu_db", async () => {
  const health = await api("GET", "/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.body.estado, "ok");

  const prendas = await api("GET", "/api/prendas");
  assert.equal(prendas.status, 200);
  assert.ok(Array.isArray(prendas.body));

  const tasa = await api("GET", "/api/tasa/bcv");
  assert.equal(tasa.status, 200);
  assert.ok(Number(tasa.body.tasa) > 0);
  assert.ok(Number.isInteger(tasa.body.id_tasa));
});

test("rutas territoriales /api/ubicacion leen estados, municipios, ciudades y parroquias de bodyloveu_db", async () => {
  const estados = await api("GET", "/api/ubicacion");
  assert.equal(estados.status, 200);
  assert.equal(estados.body.length, 25);
  assert.ok(estados.body[0].id && estados.body[0].nombre && estados.body[0].codigo);

  const estadoId = estados.body[0].id;
  const municipios = await api("GET", `/api/ubicacion/estados/${estadoId}/municipios`);
  assert.equal(municipios.status, 200);
  assert.ok(municipios.body.length > 0);

  const ciudades = await api("GET", `/api/ubicacion/estados/${estadoId}/ciudades`);
  assert.equal(ciudades.status, 200);
  assert.ok(ciudades.body.length > 0);
  assert.equal(typeof ciudades.body[0].esCapital, "boolean");

  const municipioId = municipios.body[0].id;
  const parroquias = await api("GET", `/api/ubicacion/municipios/${municipioId}/parroquias`);
  assert.equal(parroquias.status, 200);
  assert.ok(parroquias.body.length > 0);

  for (const invalid of ["0", "abc", "9999999999"]) {
    const res = await api("GET", `/api/ubicacion/estados/${invalid}/municipios`);
    assert.equal(res.status, 400);
  }
});

test("flujo auth completo en bodyloveu_db: registro triple MD5, login, perfil sin duplicar apellidos, RBAC bitácora y logout", async () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  const email = `fase1-${suffix}@bodyloveu.test`;
  const password = `Clave_${suffix}_2026!`;

  const registered = await api("POST", "/api/auth/register", {
    json: {
      nombres: "Ana María",
      apellidos: "Pérez Gómez",
      correo: email,
      telefono: "0414-5551234",
      contrasena: password,
    },
  });
  assert.equal(registered.status, 201, JSON.stringify(registered.body));
  const userId = registered.body.usuario.id;
  createdUserIds.push(userId);
  assert.equal(registered.body.usuario.rol, "cliente");
  assert.equal(registered.body.usuario.rolBase, "usuario_normal");

  const stored = await pool.query(
    "SELECT contrasena_hash FROM usuarios WHERE id_usuario = $1",
    [userId],
  );
  assert.equal(stored.rows[0].contrasena_hash, hashPasswordTripleMd5(password));

  const badLogin = await api("POST", "/api/auth/login", {
    json: { correo: email, contrasena: "Incorrecta123" },
  });
  assert.equal(badLogin.status, 401);

  const loggedIn = await api("POST", "/api/auth/login", {
    json: { correo: email, contrasena: password },
  });
  assert.equal(loggedIn.status, 200);
  const token = loggedIn.body.token;

  const me = await api("GET", "/api/auth/me", { token });
  assert.equal(me.status, 200);
  assert.equal(me.body.usuario.nombre, "Ana María Pérez Gómez");

  const updatedLegacy = await api("PATCH", "/api/auth/me", {
    token,
    json: { nombre: "Ana Sofía Pérez Gómez", telefono: "0424-5559999" },
  });
  assert.equal(updatedLegacy.status, 200, JSON.stringify(updatedLegacy.body));
  assert.equal(updatedLegacy.body.usuario.nombre, "Ana Sofía Pérez Gómez");
  assert.equal(updatedLegacy.body.usuario.apellidos, "Pérez Gómez");
  assert.equal(updatedLegacy.body.usuario.telefono, "0424-5559999");

  const updatedExplicit = await api("PATCH", "/api/auth/me", {
    token,
    json: { nombres: "Lucía", apellidos: "Rivas", telefono: "0412-5550000" },
  });
  assert.equal(updatedExplicit.status, 200, JSON.stringify(updatedExplicit.body));
  assert.equal(updatedExplicit.body.usuario.nombre, "Lucía Rivas");
  assert.equal(updatedExplicit.body.usuario.nombres, "Lucía");
  assert.equal(updatedExplicit.body.usuario.apellidos, "Rivas");

  const forbiddenAudit = await api("GET", "/api/bitacora", { token });
  assert.equal(forbiddenAudit.status, 403);

  await pool.query(
    "UPDATE usuarios SET id_rol = (SELECT id_rol FROM roles WHERE nombre_rol = 'root') WHERE id_usuario = $1",
    [userId],
  );
  const allowedAudit = await api("GET", "/api/bitacora?limit=5", { token });
  assert.equal(allowedAudit.status, 200);
  assert.ok(Array.isArray(allowedAudit.body));

  const loggedOut = await api("POST", "/api/auth/logout", { token });
  assert.equal(loggedOut.status, 204);

  const afterLogout = await api("GET", "/api/auth/me", { token });
  assert.equal(afterLogout.status, 401);
});
