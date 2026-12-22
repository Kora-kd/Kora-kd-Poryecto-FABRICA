/**
 * Levanta una base de datos desechable, el procesador y la API para las pruebas.
 * Requiere TEST_PG_URL: un servidor PostgreSQL donde se pueda crear una base.
 */
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Client } = require("pg");

const RAIZ = path.resolve(__dirname, "..", "..");
const PYTHON = [path.join(RAIZ, "procesador/.venv/bin/python"), path.join(RAIZ, "procesador/.venv/Scripts/python.exe")]
  .find(fs.existsSync);

async function conCliente(url, tarea) {
  const cliente = new Client({ connectionString: url });
  await cliente.connect();
  try {
    return await tarea(cliente);
  } finally {
    await cliente.end();
  }
}

async function levantar({ antesDeMigrar } = {}) {
  if (!process.env.TEST_PG_URL) throw new Error("Define TEST_PG_URL, por ejemplo postgresql://postgres@127.0.0.1:5432/postgres");
  if (!PYTHON) throw new Error("Falta el entorno del procesador: procesador/.venv");
  const base = `bodyloveu_prueba_${crypto.randomBytes(4).toString("hex")}`;
  const url = new URL(process.env.TEST_PG_URL);
  await conCliente(url.href, c => c.query(`CREATE DATABASE ${base}`));
  url.pathname = `/${base}`;
  const almacen = fs.mkdtempSync(path.join(os.tmpdir(), "bodyloveu-"));
  const puerto = 20_000 + crypto.randomInt(20_000);
  Object.assign(process.env, {
    DATABASE_URL: url.href,
    ALMACEN_DIR: almacen,
    PROCESADOR_TOKEN: crypto.randomBytes(32).toString("hex"),
    PROCESADOR_PUERTO: String(puerto),
    PROCESADOR_URL: `http://127.0.0.1:${puerto}`,
  });
  await conCliente(url.href, async c => {
    const scripts = fs.readdirSync(path.join(RAIZ, "database")).filter(f => /^\d+.*\.sql$/.test(f) && !f.startsWith("08")).sort();
    for (const script of scripts) {
      if (script.startsWith("10") && antesDeMigrar) await antesDeMigrar(c);
      await c.query(fs.readFileSync(path.join(RAIZ, "database", script), "utf8"));
    }
  });

  let proceso;
  async function iniciarProcesador() {
    proceso = spawn(PYTHON, ["iniciar.py"], { cwd: path.join(RAIZ, "procesador"), stdio: ["ignore", "ignore", "inherit"], env: process.env });
    for (let i = 0; i < 100; i += 1) {
      if (await fetch(`${process.env.PROCESADOR_URL}/salud`).then(r => r.ok, () => false)) return;
      await new Promise(r => setTimeout(r, 150));
    }
    throw new Error("El procesador no arrancó.");
  }
  async function detenerProcesador() {
    if (proceso.exitCode !== null || proceso.signalCode) return;
    proceso.kill();
    await new Promise(r => proceso.once("exit", r));
  }
  await iniciarProcesador();

  const app = require("../app");
  const pool = require("../config/db");
  const trabajos = require("../services/trabajos");
  const servidor = await new Promise(r => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
  trabajos.iniciar();
  const origen = `http://127.0.0.1:${servidor.address().port}`;

  async function pedir(metodo, ruta, { token, json, binario, tipo, crudo } = {}) {
    const respuesta = await fetch(origen + ruta, {
      method: metodo,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(binario ? { "Content-Type": tipo || "image/png" } : {}),
      },
      body: json !== undefined ? JSON.stringify(json) : binario,
    });
    const datos = Buffer.from(await respuesta.arrayBuffer());
    let cuerpo = datos;
    if (!crudo) { try { cuerpo = JSON.parse(datos.toString()); } catch { cuerpo = null; } }
    return { estado: respuesta.status, cuerpo, cabeceras: respuesta.headers };
  }

  async function crearUsuario(rol) {
    const sufijo = crypto.randomBytes(4).toString("hex");
    const { cuerpo } = await pedir("POST", "/api/auth/register", { json: {
      tipo_documento: "V", numero_documento: String(crypto.randomInt(1e7, 9e7)), nombres: "Prueba", apellidos: rol,
      correo: `${rol}-${sufijo}@ejemplo.test`, telefono: "04140000000", contrasena: crypto.randomBytes(12).toString("hex"),
    } });
    if (rol !== "cliente") {
      await pool.query("UPDATE usuarios SET id_rol = (SELECT id_rol FROM roles WHERE codigo = $2) WHERE id_usuario = $1", [cuerpo.usuario.id, rol]);
    }
    return cuerpo.token;
  }

  async function esperar(condicion, segundos = 40) {
    const limite = Date.now() + segundos * 1000;
    for (;;) {
      const valor = await condicion();
      if (valor) return valor;
      if (Date.now() > limite) throw new Error("Se agotó la espera.");
      await new Promise(r => setTimeout(r, 150));
    }
  }

  async function cerrar() {
    servidor.closeAllConnections();
    servidor.close();
    await trabajos.detener();
    await pool.end();
    await detenerProcesador();
    await conCliente(process.env.TEST_PG_URL, c => c.query(`DROP DATABASE ${base} WITH (FORCE)`));
    fs.rmSync(almacen, { recursive: true, force: true });
  }
  return { pedir, pool, trabajos, crearUsuario, esperar, cerrar, almacen, iniciarProcesador, detenerProcesador, RAIZ };
}

module.exports = { levantar };
