const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { levantar } = require("./entorno");
const { CINTURON, VESTIDO, foto, mascara, png } = require("./imagenes");

let e;
let admin;
let cliente;
let asesora;
let vestido; // Producto compartido por el flujo principal.
let colores;

before(async () => {
  e = await levantar({
    antesDeMigrar: c => c.query(
      `UPDATE prenda_colores SET stock = 4 WHERE id_color = (SELECT id_color FROM colores WHERE codigo = 'rojo')`),
  });
  [admin, cliente, asesora] = [await e.crearUsuario("administradora"), await e.crearUsuario("cliente"), await e.crearUsuario("asesora")];
});
after(() => e?.cerrar());

const api = (metodo, ruta, opciones = {}) => e.pedir(metodo, `/api/admin${ruta}`, { token: admin, ...opciones });
const ok = (r, estado = 200) => { assert.equal(r.estado, estado, JSON.stringify(r.cuerpo)); return r.cuerpo; };
const color = codigo => colores.find(c => c.codigo === codigo).id;
const capa = nombre => vestido.capas.find(c => c.nombre === nombre);
const ruta = resto => `/productos/${vestido.codigo}${resto}`;
const refrescar = async () => { vestido = ok(await api("GET", ruta(""))); return vestido; };
const enReposo = () => e.esperar(async () => (await refrescar()).variantes.every(v => !["pendiente", "procesando"].includes(v.estado)));
const tienda = async () => ok(await e.pedir("GET", "/api/prendas"));

test("la migración conserva las 8 prendas, sus colores y existencias", async () => {
  const prendas = await tienda();
  assert.equal(prendas.length, 8);
  for (const p of prendas) {
    assert.equal(Object.keys(p.imagenes).length, 8);
    assert.equal(p.existencias.rojo, 4);
    assert.equal(p.variantes.length, 8);
    assert.match(p.imagenes.rojo, /^img\/colores\/vestido-\d{3}-rojo\.png$/);
    assert.ok(fs.existsSync(path.join(e.RAIZ, "frontend", p.imagenes.rojo)));
  }
  assert.equal(prendas.filter(p => p.destacada).length, 1);
});

test("el panel exige rol de administración", async () => {
  for (const [token, estado] of [[undefined, 401], ["0".repeat(64), 401], [cliente, 403], [asesora, 403]]) {
    for (const [metodo, r] of [["GET", "/productos"], ["POST", "/productos"], ["POST", "/colores"], ["GET", "/capacidades"], ["PUT", "/productos/x/capas/y/mascaras/z"]]) {
      assert.equal((await e.pedir(metodo, `/api/admin${r}`, { token })).estado, estado, `${metodo} ${r}`);
    }
  }
});

test("el servidor entrega el cliente de API al navegador", async () => {
  assert.equal((await e.pedir("GET", "/api/apiClient.js", { crudo: true })).estado, 200);
  assert.equal((await e.pedir("GET", "/api/no-existe")).estado, 404);
});

test("crea un borrador que la tienda no muestra", async () => {
  colores = ok(await api("GET", "/colores"));
  vestido = ok(await api("POST", "/productos", { json: { nombre: "Vestido Niña Bonita", precio_detal: 32.5, precio_mayor: 25, categoria: "Dama", tallas: ["s", "M"] } }), 201);
  assert.match(vestido.codigo, /^vestido_nina_bonita_[0-9a-f]{6}$/);
  assert.equal(vestido.estado, "borrador");
  assert.deepEqual(vestido.tallas, ["S", "M"]);
  assert.equal((await tienda()).length, 8);
  assert.equal((await e.pedir("GET", `/api/prendas/${vestido.codigo}`)).estado, 404);
  assert.equal((await api("POST", ruta("/publicar"))).estado, 409);
});

test("rechaza datos de producto y colores inválidos", async () => {
  for (const json of [{ nombre: "" }, { nombre: "x".repeat(200) }, { nombre: "Ok", precio_detal: -1 }, { nombre: "Ok", precio_detal: "1e99" }, { nombre: "Ok", tallas: [] }, { nombre: "Ok", tallas: ["<b>"] }]) {
    assert.equal((await api("POST", "/productos", { json })).estado, 400, JSON.stringify(json));
  }
  for (const hex of ["rojo", "#12345", "#GGGGGG", "#123456;x", ""]) {
    assert.equal((await api("POST", "/colores", { json: { nombre: "Malo", hex } })).estado, 400, hex);
  }
  assert.equal((await api("POST", "/colores", { json: { nombre: "Otro negro", hex: "#000000" } })).estado, 409);
  const nuevo = ok(await api("POST", "/colores", { json: { nombre: "Lavanda", hex: "#b9a7e0" } }), 201);
  assert.equal(nuevo.hex, "#B9A7E0");
  colores = ok(await api("GET", "/colores"));
});

test("sube fotos validando el contenido y sin duplicados", async () => {
  const subir = (binario, tipo) => api("POST", ruta("/fotos"), { binario, tipo });
  assert.equal((await subir(Buffer.from("<script>alert(1)</script>"))).estado, 422);
  assert.equal((await subir(foto(), "text/html")).estado, 400);
  assert.equal((await subir(Buffer.concat([foto().subarray(0, 60), Buffer.alloc(500)]))).estado, 422);
  assert.equal((await subir(Buffer.alloc(21 * 1024 * 1024))).estado, 413);
  vestido = ok(await subir(foto()), 201);
  assert.equal(vestido.capas[0].nombre, "Tela principal");
  assert.equal((await subir(foto())).estado, 409);
  assert.deepEqual(fs.readdirSync(path.join(e.almacen, "tmp")), []);
});

test("los originales y las máscaras no son públicos ni se puede salir del almacén", async () => {
  const [{ ruta_original: original, ruta_base: base, ruta_miniatura: mini }] = (await e.pool.query("SELECT * FROM fotos_prenda")).rows;
  assert.equal((await e.pedir("GET", `/media/${mini}`, { crudo: true })).estado, 200);
  for (const r of [original, base, "../backend/.env", "%2e%2e/%2e%2e/backend/.env", "productos/..%2f..%2fx.webp", ""]) {
    assert.equal((await e.pedir("GET", `/media/${r}`, { crudo: true })).estado, 404, r);
  }
  assert.equal((await e.pedir("GET", `/api/admin${ruta(`/fotos/${vestido.fotos[0].id}`)}`)).estado, 401);
});

test("administra capas y versiones de máscaras", async () => {
  vestido = ok(await api("POST", ruta("/capas"), { json: { nombre: "Cinturón" } }), 201);
  vestido = ok(await api("POST", ruta("/capas"), { json: { nombre: "Manos", protegida: true } }), 201);
  assert.equal((await api("POST", ruta("/capas"), { json: { nombre: "Cinturón" } })).estado, 409);
  vestido = ok(await api("PATCH", ruta(`/capas/${capa("Manos").id}`), { json: { nombre: "Piel y manos" } }));
  assert.equal(capa("Piel y manos").personalizable, false);

  const f = vestido.fotos[0].id;
  const poner = (nombre, caja) => api("PUT", ruta(`/capas/${capa(nombre).id}/mascaras/${f}`), { binario: mascara(caja) });
  assert.equal((await api("PATCH", ruta(`/capas/${capa("Cinturón").id}`), { json: { validacion: "validada" } })).estado, 409);
  ok(await poner("Tela principal", [0, 0, 1, 1]));
  ok(await poner("Tela principal", VESTIDO));
  ok(await poner("Tela principal", VESTIDO)); // Igual: no crea otra versión.
  ok(await poner("Piel y manos", [0.3, 0.6, 0.4, 0.7]));
  vestido = ok(await poner("Cinturón", CINTURON));
  assert.equal(capa("Tela principal").mascaras[f].version, 2);
  assert.equal((await api("PUT", ruta(`/capas/${capa("Cinturón").id}/mascaras/${f}`), { binario: mascara(CINTURON, 20, 30) })).estado, 422);

  const versiones = ruta(`/capas/${capa("Tela principal").id}/mascaras/${f}`);
  vestido = ok(await api("POST", `${versiones}/restaurar`, { json: { version: 1 } }));
  assert.equal(capa("Tela principal").mascaras[f].version, 1);
  vestido = ok(await api("POST", `${versiones}/restaurar`, { json: { version: 2 } }));
  assert.equal(ok(await api("GET", `${versiones}/versiones`)).length, 2);
  assert.equal((await api("GET", versiones, { crudo: true })).cabeceras.get("content-type"), "image/png");
});

test("la selección asistida propone una máscara sin guardarla", async () => {
  const f = vestido.fotos[0].id;
  assert.equal((await api("POST", ruta(`/fotos/${f}/segmentar`), { json: { modo: "asistida", puntos: [] } })).estado, 400);
  const trabajo = ok(await api("POST", ruta(`/fotos/${f}/segmentar`), { json: { modo: "asistida", proveedor: "grabcut", caja: [0.2, 0.1, 0.8, 0.95], puntos: [{ x: 0.5, y: 0.4 }] } }), 202);
  const listo = await e.esperar(async () => { const t = ok(await api("GET", `/trabajos/${trabajo.id}`)); return t.estado === "listo" && t; });
  assert.ok(Math.abs(listo.cobertura - 0.28) < 0.02, String(listo.cobertura));
  assert.equal((await api("GET", `/trabajos/${trabajo.id}/mascara`, { crudo: true })).cabeceras.get("content-type"), "image/png");
  assert.equal(capa("Tela principal").mascaras[f].version, (await refrescar()).capas[0].mascaras[f].version);
});

test("genera variantes en segundo plano, sin repetir combinaciones", async () => {
  const [tela, cinturon] = [capa("Tela principal").id, capa("Cinturón").id];
  const crear = variantes => api("POST", ruta("/variantes"), { json: { variantes } });
  assert.equal((await crear([{ capas: { [tela]: color("rojo") } }])).estado, 400); // Fuera de la paleta.
  ok(await api("PATCH", ruta(`/capas/${tela}`), { json: { colores: [color("rojo"), color("azul_rey"), colores.find(c => c.nombre === "Lavanda").id] } }));
  ok(await api("PATCH", ruta(`/capas/${cinturon}`), { json: { colores: [color("negro"), color("blanco")] } }));
  assert.equal((await crear([{ capas: {} }])).estado, 400);
  const creado = ok(await crear([
    { capas: { [tela]: color("rojo") } },
    { capas: { [tela]: color("rojo"), [cinturon]: color("negro") } },
    { capas: { [cinturon]: color("negro"), [tela]: color("rojo") } },
    { nombre: "Lavanda de fiesta", capas: { [tela]: colores.find(c => c.nombre === "Lavanda").id } },
  ]), 202);
  assert.equal(creado.variantes.length, 3);
  assert.equal((await crear([{ capas: { [tela]: color("rojo") } }])).estado, 409);
  await enReposo();
  assert.deepEqual(vestido.variantes.map(v => v.estado), ["lista", "lista", "lista"]);
  assert.ok(vestido.variantes.some(v => v.nombre === "Rojo, cinturón negro"));
  for (const v of vestido.variantes) {
    const r = await e.pedir("GET", v.imagen, { crudo: true });
    assert.equal(r.estado, 200);
    assert.equal(r.cabeceras.get("content-type"), "image/webp");
    assert.deepEqual(Object.keys(v.existencias).sort(), ["M", "S"]);
  }
  assert.equal(new Set(vestido.variantes.map(v => v.imagen)).size, 3);
});

test("solo se publica con variantes aprobadas y la tienda muestra solo esas", async () => {
  assert.equal((await api("POST", ruta("/publicar"))).estado, 409);
  const lavanda = vestido.variantes.find(v => v.nombre === "Lavanda de fiesta");
  ok(await api("POST", ruta(`/variantes/${lavanda.id}/rechazar`)));
  vestido = ok(await api("POST", ruta("/variantes/aprobar")));
  assert.equal(vestido.variantes.filter(v => v.estado === "aprobada").length, 2);
  vestido = ok(await api("POST", ruta("/publicar")));
  assert.equal(vestido.estado, "publicada");
  const enTienda = (await tienda()).find(p => p.id === vestido.codigo);
  assert.equal(enTienda.variantes.length, 2);
  assert.equal(enTienda.precioDetal, "32.50");
  assert.equal((await tienda()).length, 9);
});

test("cambiar una máscara marca la imagen como desactualizada y exige volver a aprobar", async () => {
  const f = vestido.fotos[0].id;
  vestido = ok(await api("PUT", ruta(`/capas/${capa("Cinturón").id}/mascaras/${f}`), { binario: mascara([0.3, 0.48, 0.7, 0.58]) }));
  assert.ok(vestido.variantes.every(v => v.desactualizada));
  assert.equal((await tienda()).length, 9); // Sigue a la venta con la imagen aprobada.
  ok(await api("POST", ruta("/variantes/regenerar")), 202);
  await enReposo();
  const rechazadas = vestido.variantes.filter(v => v.estado === "rechazada");
  assert.deepEqual(rechazadas.map(v => v.nombre), ["Lavanda de fiesta"]); // En bloque no se revive lo rechazado.
  assert.ok(vestido.variantes.every(v => v.estado === "rechazada" || (v.estado === "lista" && !v.desactualizada)));
  assert.equal((await tienda()).length, 8);
  ok(await api("POST", ruta("/variantes/aprobar")));
  assert.equal((await tienda()).length, 9);
  await refrescar();
});

test("la vista previa distingue combinación visual de variante a la venta", async () => {
  const detalle = ok(await e.pedir("GET", `/api/prendas/${vestido.codigo}`));
  assert.deepEqual(detalle.capas.map(c => c.nombre), ["Tela principal", "Cinturón"]);
  const [tela, cinturon] = detalle.capas.map(c => c.id);
  const ver = c => e.pedir("GET", `/api/prendas/${vestido.codigo}/vista?c=${c}`);
  assert.ok(ok(await ver(`${cinturon}:negro,${tela}:rojo`)).variante);
  const soloVisual = ok(await ver(`${tela}:azul_rey,${cinturon}:blanco`));
  assert.equal(soloVisual.variante, null);
  assert.equal((await e.pedir("GET", soloVisual.imagen, { crudo: true })).estado, 200);
  assert.deepEqual(ok(await ver(`${tela}:azul_rey,${cinturon}:blanco`)), soloVisual); // De la caché.
  for (const mala of ["", `${tela}:verde_militar`, `${tela}:%23fff`, "x:rojo", `${tela}:rojo,${tela}:azul_rey`]) {
    assert.equal((await ver(mala)).estado, 400, mala);
  }
});

test("controla existencias por talla y registra pedidos", async () => {
  const v = vestido.variantes.find(x => x.nombre === "Rojo");
  vestido = ok(await api("PATCH", ruta(`/variantes/${v.id}`), { json: { existencias: { S: 2 } } }));
  assert.equal((await api("PATCH", ruta(`/variantes/${v.id}`), { json: { existencias: { XXL: 2 } } })).estado, 400);
  assert.equal((await api("PATCH", ruta(""), { json: { tallas: ["M"] } })).estado, 409);
  const pedir = items => e.pedir("POST", "/api/pedidos", { token: cliente, json: { items, entrega: "Retiro", metodo_pago: "pago_movil", referencia_ultimos4: "1234" } });
  assert.equal((await pedir([{ variante: v.id, talla: "M", cantidad: 1 }])).estado, 409); // Sin existencias ni encargo.
  assert.equal((await pedir([{ variante: v.id, cantidad: 1 }])).estado, 400); // Falta la talla.
  const { pedido } = ok(await pedir([{ variante: v.id, talla: "S", cantidad: 2 }]), 201);
  assert.equal(pedido.subtotal, 65);
  const [registrado] = ok(await e.pedir("GET", "/api/pedidos", { token: cliente }));
  assert.equal(registrado.items[0].talla, "S");
  assert.equal(registrado.items[0].imagen, vestido.variantes.find(x => x.id === v.id).imagen);
  ok(await e.pedir("PATCH", `/api/pedidos/${pedido.id}/estado`, { token: asesora, json: { estado: "pagado_confirmado" } }));
  await refrescar();
  assert.equal(vestido.variantes.find(x => x.id === v.id).existencias.S, 0);
  assert.equal((await api("DELETE", ruta(`/variantes/${v.id}`))).estado, 409);
});

test("los carritos anteriores (prenda y color) siguen funcionando", async () => {
  const r = await e.pedir("POST", "/api/pedidos", { token: cliente, json: {
    items: [{ prenda: "vestido_001", color: "rojo", cantidad: 4 }, { prenda: "vestido_002", color: "negro", cantidad: 3 }],
    entrega: "Delivery", metodo_pago: "binance", referencia_ultimos4: "0001" } });
  const { pedido } = ok(r, 201);
  assert.equal(pedido.aplicaMayor, true);
  // Sin stock del 002: pasa a confección, como antes.
  const conf = await e.pedir("PATCH", `/api/pedidos/${pedido.id}/estado`, { token: asesora, json: { estado: "pagado_confirmado" } });
  assert.equal(conf.cuerpo.estado, "incidencia_stock");
  const uno = ok(await e.pedir("POST", "/api/pedidos", { token: cliente, json: {
    items: [{ prenda: "vestido_001", color: "rojo", cantidad: 1 }], entrega: "Delivery", metodo_pago: "binance", referencia_ultimos4: "0002" } }), 201);
  ok(await e.pedir("PATCH", `/api/pedidos/${uno.pedido.id}/estado`, { token: asesora, json: { estado: "pagado_confirmado" } }));
  assert.equal((await tienda()).find(p => p.id === "vestido_001").existencias.rojo, 3);
  ok(await e.pedir("PATCH", "/api/prendas/vestido_001/stock", { token: admin, json: { color: "rojo", stock: 9 } }));
  assert.equal((await tienda()).find(p => p.id === "vestido_001").existencias.rojo, 9);
});

test("si el procesador cae, la tienda sigue y el trabajo se completa al volver", async () => {
  await e.detenerProcesador();
  assert.equal((await tienda()).length, 9);
  assert.equal(ok(await api("GET", "/capacidades")).disponible, false);
  assert.equal((await api("POST", ruta("/fotos"), { binario: foto(5) })).estado, 424);
  assert.equal((await api("POST", ruta(`/fotos/${vestido.fotos[0].id}/segmentar`), { json: { modo: "automatica" } })).estado, 424);
  const tela = capa("Tela principal").id;
  ok(await api("POST", ruta("/variantes"), { json: { variantes: [{ capas: { [tela]: color("azul_rey") } }] } }), 202);
  await e.esperar(async () => (await e.pool.query("SELECT 1 FROM trabajos_imagen WHERE intentos > 0 AND estado = 'pendiente'")).rowCount);
  await e.trabajos.detener();
  await e.iniciarProcesador();
  e.trabajos.iniciar(); // Equivale a reiniciar el servidor.
  await enReposo();
  assert.equal(vestido.variantes.find(v => v.nombre === "Azul rey").estado, "lista");
});

test("una foto sin máscara deja un error claro y se puede corregir", async () => {
  vestido = ok(await api("POST", ruta("/fotos"), { binario: foto(9) }), 201);
  const azul = vestido.variantes.find(v => v.nombre === "Azul rey");
  ok(await api("POST", ruta(`/variantes/${azul.id}/regenerar`)), 202);
  await enReposo();
  const fallida = vestido.variantes.find(v => v.id === azul.id);
  assert.equal(fallida.estado, "error");
  assert.match(fallida.error, /foto 2/i);
  vestido = ok(await api("PUT", ruta(`/capas/${capa("Tela principal").id}/mascaras/${vestido.fotos[1].id}`), { binario: mascara(VESTIDO) }));
  ok(await api("POST", ruta(`/variantes/${azul.id}/regenerar`)), 202);
  await enReposo();
  const lista = vestido.variantes.find(v => v.id === azul.id);
  assert.equal(lista.imagenes.length, 2);
  assert.match(vestido.avisos.join(), /foto 2.*«Cinturón»/); // Avisa sin impedir la publicación.
  assert.ok(!vestido.avisos.join().includes("Tela principal"));
  vestido = ok(await api("POST", ruta(`/fotos/${vestido.fotos[1].id}/principal`)));
  assert.notEqual(vestido.variantes.find(v => v.id === azul.id).imagen, lista.imagen);
  vestido = ok(await api("DELETE", ruta(`/fotos/${vestido.fotos[0].id}`)));
  assert.equal(vestido.fotos.length, 1);
  assert.equal(vestido.variantes.find(v => v.id === azul.id).imagen, lista.imagen);
});

test("retira de la tienda sin borrar y elimina solo borradores", async () => {
  assert.equal((await api("DELETE", ruta(""))).estado, 409);
  vestido = ok(await api("POST", ruta("/retirar")));
  assert.equal(vestido.estado, "retirada");
  assert.equal((await tienda()).length, 8);
  const borrador = ok(await api("POST", "/productos", { json: { nombre: "Temporal" } }), 201);
  ok(await api("POST", `/productos/${borrador.codigo}/fotos`, { binario: foto(20) }), 201);
  assert.equal((await api("DELETE", `/productos/${borrador.codigo}`)).estado, 204);
  assert.equal((await api("GET", `/productos/${borrador.codigo}`)).estado, 404);
  assert.equal(fs.readdirSync(path.join(e.almacen, "productos")).length, 1);
});

test("importa las prendas previas sin cambiar la tienda y admite colores nuevos", async () => {
  const antes = await tienda();
  const correr = (script, ...args) => execFileSync(process.execPath, [path.join(e.RAIZ, "backend/scripts", script), ...args], { env: process.env }).toString();
  assert.equal(correr("importar-catalogo-previo.js").match(/importada/g).length, 8);
  assert.match(correr("importar-catalogo-previo.js"), /omite|ya tienen/);
  assert.deepEqual(await tienda(), antes);
  const p = ok(await api("GET", "/productos/vestido_003"));
  assert.ok(p.variantes.every(v => !v.desactualizada && Object.keys(v.capas).length === 1));
  const [tela] = p.capas;
  const lavanda = colores.find(c => c.nombre === "Lavanda").id;
  ok(await api("PATCH", `/productos/vestido_003/capas/${tela.id}`, { json: { colores: [...tela.colores, lavanda] } }));
  ok(await api("POST", "/productos/vestido_003/variantes", { json: { variantes: [{ capas: { [tela.id]: lavanda } }] } }), 202);
  await e.esperar(async () => ok(await api("GET", "/productos/vestido_003")).variantes.find(v => v.nombre === "Lavanda").estado === "lista");

  // La limpieza conserva todo lo que está en uso.
  process.env.LIMPIEZA_HORAS = "0";
  correr("limpiar-medios.js", "--aplicar");
  delete process.env.LIMPIEZA_HORAS;
  for (const codigo of ["vestido_003", vestido.codigo]) {
    for (const v of ok(await api("GET", `/productos/${codigo}`)).variantes) {
      const destino = v.imagen.startsWith("/media/") ? v.imagen : `/${v.imagen}`;
      assert.equal((await e.pedir("GET", destino, { crudo: true })).estado, 200, destino);
    }
  }
  const { rows } = await e.pool.query("SELECT imagen_url FROM detalle_pedidos WHERE imagen_url LIKE '/media/%'");
  assert.ok(rows.length);
  for (const fila of rows) assert.equal((await e.pedir("GET", fila.imagen_url, { crudo: true })).estado, 200);
});

test("limita la generación pública de combinaciones", async () => {
  const p = ok(await e.pedir("GET", "/api/prendas/vestido_005"));
  assert.ok(p.capas.length);
  const respuestas = [];
  // Vacía la caché en cada vuelta para forzar generaciones.
  for (let i = 0; i < 24; i += 1) {
    await e.pool.query("UPDATE variantes_prenda SET activa = FALSE WHERE id_variante = $1", [p.variantes[0].id]);
    await e.pool.query("DELETE FROM combinaciones_visuales");
    respuestas.push((await e.pedir("GET", `/api/prendas/vestido_005/vista?c=${p.capas[0].id}:${p.variantes[0].color}`)).estado);
  }
  assert.equal(respuestas[0], 200);
  assert.equal(respuestas.at(-1), 429);
});

test("rechaza PNG con dimensiones desmedidas", async () => {
  const borrador = ok(await api("POST", "/productos", { json: { nombre: "Límites" } }), 201);
  const bomba = png(8000, 8000, () => 0);
  assert.ok(bomba.length < 1_000_000);
  const r = await api("POST", `/productos/${borrador.codigo}/fotos`, { binario: bomba });
  assert.equal(r.estado, 422);
  assert.match(r.cuerpo.error, /megap/);
});
