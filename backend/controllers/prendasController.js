const pool = require("../config/db");
const { httpError, transaccion } = require("../config/transaccion");
const almacen = require("../services/almacenamiento");
const composicion = require("../services/composicion");
const { ajustarExistencias } = require("./adminProductosController");

const CODIGO = /^[a-z0-9_]{3,30}$/i;
const MAX_COMBINACIONES = 200; // Por producto; se descartan las menos usadas.
const VENTANA_MS = 60_000;
const MAX_GENERACIONES = 20; // Imágenes nuevas por dirección IP y minuto.

const VENDIBLE = "v.activa AND v.estado = 'aprobada'";

function consultaPrendas(filtro) {
  return `
    SELECT p.id_prenda, p.codigo AS id, p.nombre, p.categoria, p.descripcion,
           p.precio_detal AS "precioDetal", p.precio_mayor AS "precioMayor",
           p.destacada, p.permite_encargo AS "permiteEncargo",
           (SELECT jsonb_object_agg(c.codigo, pc.imagen_url) FROM prenda_colores pc
            JOIN colores c ON c.id_color = pc.id_color
            WHERE pc.id_prenda = p.id_prenda AND pc.activo) AS imagenes,
           (SELECT jsonb_object_agg(c.codigo, pc.stock) FROM prenda_colores pc
            JOIN colores c ON c.id_color = pc.id_color
            WHERE pc.id_prenda = p.id_prenda AND pc.activo) AS existencias,
           (SELECT jsonb_agg(jsonb_build_object(
                     'id', v.id_variante, 'nombre', v.nombre, 'color', c.codigo, 'hex', c.hex,
                     'imagen', v.imagen_url, 'miniatura', v.miniatura_url,
                     'predeterminada', v.predeterminada,
                     'tonos', (SELECT jsonb_agg(k.hex ORDER BY cp.orden, cp.creado_en) FROM variante_capas vc
                               JOIN capas_prenda cp USING (id_capa) JOIN colores k ON k.id_color = vc.id_color
                               WHERE vc.id_variante = v.id_variante HAVING COUNT(*) > 1),
                     'tallas', (SELECT COALESCE(jsonb_object_agg(t.talla, t.stock), '{}') FROM variante_tallas t
                                WHERE t.id_variante = v.id_variante))
                   ORDER BY v.creado_en, v.nombre, v.id_variante)
            FROM variantes_prenda v JOIN colores c ON c.id_color = v.id_color
            WHERE v.id_prenda = p.id_prenda AND ${VENDIBLE}) AS variantes,
           p.tallas
    FROM prendas p
    WHERE p.activa ${filtro}
      -- Una prenda sin nada a la venta no aparece en la tienda.
      AND EXISTS (SELECT 1 FROM variantes_prenda v WHERE v.id_prenda = p.id_prenda AND ${VENDIBLE})
    ORDER BY p.codigo`;
}

async function listar(req, res) {
  const { rows } = await pool.query(consultaPrendas(""));
  return res.json(rows.map(({ id_prenda, ...prenda }) => prenda));
}

async function buscar(codigo) {
  if (!CODIGO.test(codigo)) throw httpError(404, "Prenda no encontrada.");
  const { rows } = await pool.query(consultaPrendas("AND p.codigo = $1"), [codigo]);
  if (!rows.length) throw httpError(404, "Prenda no encontrada.");
  return rows[0];
}

/** Capas que la clienta puede cambiar, con sus colores permitidos. */
async function capasPublicas(idPrenda) {
  const { rows } = await pool.query(
    `SELECT c.id_capa AS id, c.nombre,
            jsonb_agg(jsonb_build_object('id', k.codigo, 'nombre', k.nombre, 'hex', k.hex) ORDER BY k.nombre) AS colores
     FROM capas_prenda c
     JOIN capa_colores cc ON cc.id_capa = c.id_capa
     JOIN colores k ON k.id_color = cc.id_color AND k.activo
     WHERE c.id_prenda = $1 AND c.personalizable AND c.visible AND NOT c.protegida
       AND EXISTS (SELECT 1 FROM mascaras_capa m WHERE m.id_capa = c.id_capa AND m.vigente AND m.cobertura > 0)
     GROUP BY c.id_capa ORDER BY c.orden, c.creado_en`,
    [idPrenda],
  );
  return rows;
}

async function obtener(req, res) {
  const { id_prenda: idPrenda, ...prenda } = await buscar(req.params.codigo);
  const [capas, detalles] = await Promise.all([
    capasPublicas(idPrenda),
    pool.query(
      `SELECT v.id_variante AS id,
              COALESCE((SELECT jsonb_object_agg(vc.id_capa, k.codigo) FROM variante_capas vc
                        JOIN colores k ON k.id_color = vc.id_color WHERE vc.id_variante = v.id_variante), '{}') AS capas,
              COALESCE((SELECT jsonb_agg($2::text || i.ruta ORDER BY f.orden, f.creado_en)
                        FROM imagenes_variante i JOIN fotos_prenda f USING (id_foto)
                        WHERE i.id_variante = v.id_variante), '[]') AS imagenes
       FROM variantes_prenda v WHERE v.id_prenda = $1`,
      [idPrenda, almacen.PREFIJO_URL],
    ),
  ]);
  const porId = Object.fromEntries(detalles.rows.map(({ id, ...resto }) => [id, resto]));
  prenda.variantes = prenda.variantes.map(v => ({
    ...v, ...porId[v.id], imagenes: porId[v.id].imagenes.length ? porId[v.id].imagenes : [v.imagen],
  }));
  return res.json({ ...prenda, capas });
}

const generaciones = new Map();
function permitirGeneracion(ip) {
  const ahora = Date.now();
  if (generaciones.size > 5_000) {
    for (const [clave, { desde }] of generaciones) if (ahora - desde > VENTANA_MS) generaciones.delete(clave);
  }
  const registro = generaciones.get(ip);
  if (!registro || ahora - registro.desde > VENTANA_MS) {
    generaciones.set(ip, { desde: ahora, total: 1 });
    return true;
  }
  registro.total += 1;
  return registro.total <= MAX_GENERACIONES;
}

const enCurso = new Map();

/**
 * Vista previa de una combinación: GET /prendas/:codigo/vista?c=<capa>:<color>,…
 * Es solo una imagen; `variante` indica si además se vende.
 */
async function vista(req, res) {
  const { id_prenda: idPrenda, variantes } = await buscar(req.params.codigo);
  const capas = await capasPublicas(idPrenda);
  const partes = String(req.query.c || "").split(",").filter(Boolean);
  const elegidos = {};
  const hex = {};
  for (const parte of partes.slice(0, 20)) {
    const [idCapa, codigo] = parte.split(":");
    const color = capas.find(c => c.id === idCapa)?.colores.find(c => c.id === codigo);
    if (!color || elegidos[idCapa]) throw httpError(400, "La combinación de colores no es válida.");
    elegidos[idCapa] = codigo;
    hex[idCapa] = color.hex;
  }
  if (!Object.keys(elegidos).length) throw httpError(400, "Elige al menos un color.");

  const firma = composicion.firmar(elegidos);
  const { rows: propias } = await pool.query(
    `SELECT v.id_variante AS id, jsonb_object_agg(vc.id_capa, k.codigo) AS capas
     FROM variantes_prenda v JOIN variante_capas vc USING (id_variante) JOIN colores k ON k.id_color = vc.id_color
     WHERE v.id_prenda = $1 AND ${VENDIBLE} GROUP BY v.id_variante`, [idPrenda]);
  const enVenta = propias.find(v => composicion.firmar(v.capas) === firma);
  if (enVenta) {
    return res.json({ imagen: variantes.find(v => v.id === enVenta.id).imagen, variante: enVenta.id });
  }

  const [foto] = await composicion.cargarFotos(pool, idPrenda);
  const plan = composicion.planificar(foto, hex);
  if (!plan.colorea) throw httpError(409, "Esa parte no se ve en la foto principal.");
  const cache = await pool.query(
    "UPDATE combinaciones_visuales SET usado_en = NOW() WHERE clave = $1 AND id_prenda = $2 RETURNING ruta",
    [plan.clave, idPrenda]);
  if (cache.rowCount && await almacen.existe(cache.rows[0].ruta)) {
    return res.json({ imagen: almacen.urlPublica(cache.rows[0].ruta), variante: null });
  }
  if (!enCurso.has(plan.clave)) {
    if (!permitirGeneracion(req.ip)) throw httpError(429, "Has probado muchas combinaciones seguidas. Espera un minuto.");
    // Si varias clientas piden lo mismo a la vez, se genera una sola vez.
    enCurso.set(plan.clave, generarCombinacion(idPrenda, foto, plan).finally(() => enCurso.delete(plan.clave)));
  }
  return res.json({ imagen: almacen.urlPublica(await enCurso.get(plan.clave)), variante: null });
}

async function generarCombinacion(idPrenda, foto, plan) {
  const { ruta } = await composicion.dibujar(idPrenda, foto, plan, "combinaciones");
  await pool.query(
    `INSERT INTO combinaciones_visuales (clave, id_prenda, ruta) VALUES ($1, $2, $3)
     ON CONFLICT (clave) DO UPDATE SET usado_en = NOW()`, [plan.clave, idPrenda, ruta]);
  const { rows } = await pool.query(
    `DELETE FROM combinaciones_visuales WHERE clave IN (
       SELECT clave FROM combinaciones_visuales WHERE id_prenda = $1 ORDER BY usado_en DESC OFFSET $2)
     RETURNING ruta`, [idPrenda, MAX_COMBINACIONES]);
  await almacen.borrar(...rows.map(f => f.ruta));
  return ruta;
}

/** Ajuste por código de color, anterior al panel. Se conserva para integraciones. */
async function ajustarStock(req, res) {
  const { color, stock, talla = "UNICA", motivo = "Ajuste manual" } = req.body || {};
  if (!/^[a-z0-9_]{2,40}$/i.test(String(color || "")) || !Number.isInteger(Number(stock)) || Number(stock) < 0) {
    throw httpError(400, "El color o el stock no son válidos.");
  }
  await transaccion(async client => {
    const { rows } = await client.query(
      `SELECT v.* FROM variantes_prenda v
       JOIN prendas p ON p.id_prenda = v.id_prenda JOIN colores c ON c.id_color = v.id_color
       WHERE p.codigo = $1 AND c.codigo = $2 FOR UPDATE OF v`, [req.params.codigo, color]);
    if (!rows.length) throw httpError(404, "No existe esa variante de prenda.");
    if (rows.length > 1) throw httpError(409, "Hay varias variantes con ese color: ajusta el stock desde el panel.");
    await ajustarExistencias(client, rows[0], { [talla]: Number(stock) }, req.user.id, String(motivo).slice(0, 500));
  });
  return res.json({ codigo: req.params.codigo, color, talla, stock: Number(stock) });
}

module.exports = { listar, obtener, vista, ajustarStock };
