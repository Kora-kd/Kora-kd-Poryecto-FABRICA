const pool = require("../config/db");
const { httpError, transaccion } = require("../config/transaccion");
const bcvService = require("./bcvService");
const { PLACEHOLDER_IMAGE, colorSlug, idDesdeRuta } = require("./catalogoService");
const { roleMatches } = require("./roleService");

const MAX_INT4 = 2_147_483_647;
const MAX_ITEMS = 50;
const MAX_QTY_PER_ITEM = 100;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REFERENCE_PATTERN = /^[A-Za-z0-9._\-\s]{4,100}$/;

const DB_TO_APP_STATUS = Object.freeze({
  PENDIENTE: "pendiente_pago",
  PAGADO: "pagado_confirmado",
  RECHAZADO: "rechazado",
  CANCELADO: "cancelado",
  INCIDENCIA_STOCK: "incidencia_stock",
});

const TARGET_STATUS_MAP = Object.freeze({
  pagado: "PAGADO",
  pagado_confirmado: "PAGADO",
  rechazado: "RECHAZADO",
  cancelado: "CANCELADO",
});

function parsePositiveInt(value) {
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= 1 && value <= MAX_INT4 ? value : null;
  }
  const raw = String(value ?? "").trim();
  if (!/^[1-9][0-9]{0,9}$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed <= MAX_INT4 ? parsed : null;
}

function roundMoney(value) {
  return Math.round(Number(value) * 100) / 100;
}

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase();
}

function formatOrderNumber(idPedido) {
  return String(idPedido).padStart(5, "0");
}

function appOrderStatus(estadoPedido) {
  return DB_TO_APP_STATUS[String(estadoPedido || "").toUpperCase()] || String(estadoPedido || "").toLowerCase();
}

function normalizeRawItems(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ITEMS) {
    throw httpError(400, `El pedido debe contener entre 1 y ${MAX_ITEMS} ítems.`);
  }

  return items.map(item => {
    const cantidad = Number(item?.cantidad);
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_QTY_PER_ITEM) {
      throw httpError(400, "La cantidad de cada prenda debe ser un entero entre 1 y 100.");
    }

    const rawTalla = item?.talla ? String(item.talla).trim().toUpperCase() : "UNICA";
    if (rawTalla !== "UNICA" && rawTalla !== "ÚNICA") {
      throw httpError(400, "El catálogo aprobado maneja únicamente talla única (UNICA).");
    }

    const idPrendaColor = item?.id_prenda_color !== undefined && item?.id_prenda_color !== null
      ? parsePositiveInt(item.id_prenda_color)
      : null;
    if (item?.id_prenda_color !== undefined && item?.id_prenda_color !== null && !idPrendaColor) {
      throw httpError(400, "El identificador de prenda y color no es válido.");
    }

    if (idPrendaColor) {
      return { idPrendaColor, cantidad };
    }

    const rawPrenda = item?.id_prenda ?? item?.prenda;
    const rawColor = item?.id_color ?? item?.color;
    if (rawPrenda === undefined || rawPrenda === null || rawColor === undefined || rawColor === null) {
      throw httpError(400, "Cada ítem debe indicar id_prenda_color o prenda y color.");
    }

    let idPrenda;
    try {
      idPrenda = idDesdeRuta(rawPrenda);
    } catch {
      throw httpError(400, "La prenda indicada en el pedido no es válida.");
    }

    const idColor = parsePositiveInt(rawColor);
    const colorKey = idColor ? null : colorSlug(rawColor);
    if (!idColor && !colorKey) {
      throw httpError(400, "El color indicado en el pedido no es válido.");
    }

    return { idPrendaColor: null, idPrenda, idColor, colorKey, cantidad };
  });
}

async function resolvePrendaColorId(client, item) {
  if (item.idPrendaColor) {
    const { rows } = await client.query(
      `SELECT pc.id_prenda_color
       FROM prenda_colores pc
       JOIN prendas p ON p.id_prenda = pc.id_prenda
       WHERE pc.id_prenda_color = $1 AND p.activa = TRUE`,
      [item.idPrendaColor],
    );
    if (!rows.length) {
      throw httpError(400, "Una de las prendas seleccionadas ya no está disponible.");
    }
    return rows[0].id_prenda_color;
  }

  if (item.idColor) {
    const { rows } = await client.query(
      `SELECT pc.id_prenda_color
       FROM prenda_colores pc
       JOIN prendas p ON p.id_prenda = pc.id_prenda
       WHERE pc.id_prenda = $1 AND pc.id_color = $2 AND p.activa = TRUE`,
      [item.idPrenda, item.idColor],
    );
    if (!rows.length) {
      throw httpError(400, "Una de las prendas seleccionadas ya no está disponible.");
    }
    return rows[0].id_prenda_color;
  }

  const { rows } = await client.query(
    `SELECT pc.id_prenda_color, c.nombre_color
     FROM prenda_colores pc
     JOIN prendas p ON p.id_prenda = pc.id_prenda
     JOIN colores c ON c.id_color = pc.id_color
     WHERE pc.id_prenda = $1 AND p.activa = TRUE`,
    [item.idPrenda],
  );
  const found = rows.find(row => colorSlug(row.nombre_color) === item.colorKey);
  if (!found) {
    throw httpError(400, "Una de las prendas seleccionadas ya no está disponible.");
  }
  return found.id_prenda_color;
}

/**
 * Resuelve todos los ítems a id_prenda_color, fusiona duplicados ANTES de validar stock
 * y calcula precios detal/mayor usando prendas.minimo_mayor_n.
 */
async function resolveMergeAndPriceItems(client, rawItems) {
  const merged = new Map();
  for (const raw of rawItems) {
    const idPrendaColor = await resolvePrendaColorId(client, raw);
    const total = (merged.get(idPrendaColor) || 0) + raw.cantidad;
    if (total > MAX_QTY_PER_ITEM) {
      throw httpError(400, `La cantidad máxima por prenda y color es ${MAX_QTY_PER_ITEM}.`);
    }
    merged.set(idPrendaColor, total);
  }

  const orderedIds = [...merged.keys()].sort((a, b) => a - b);
  const locked = [];
  for (const idPrendaColor of orderedIds) {
    const { rows } = await client.query(
      `SELECT pc.id_prenda_color, pc.stock,
              p.id_prenda, p.nombre_prenda, p.precio_detal_usd, p.precio_mayor_usd, p.minimo_mayor_n,
              c.id_color, c.nombre_color
       FROM prenda_colores pc
       JOIN prendas p ON p.id_prenda = pc.id_prenda
       JOIN colores c ON c.id_color = pc.id_color
       WHERE pc.id_prenda_color = $1 AND p.activa = TRUE
       FOR SHARE OF pc, p`,
      [idPrendaColor],
    );
    if (!rows.length) {
      throw httpError(400, "Una de las prendas seleccionadas ya no está disponible.");
    }
    const row = rows[0];
    const cantidad = merged.get(idPrendaColor);
    if (row.stock < cantidad) {
      throw httpError(
        409,
        `Solo quedan ${row.stock} unidades de ${row.nombre_prenda} (${row.nombre_color}).`,
      );
    }
    locked.push({ ...row, cantidad });
  }

  const garmentQty = new Map();
  for (const line of locked) {
    garmentQty.set(line.id_prenda, (garmentQty.get(line.id_prenda) || 0) + line.cantidad);
  }

  let anyWholesale = false;
  const priced = locked.map(line => {
    const totalGarmentUnits = garmentQty.get(line.id_prenda);
    const appliesWholesale = totalGarmentUnits >= Number(line.minimo_mayor_n);
    if (appliesWholesale) anyWholesale = true;
    const precioUnitario = appliesWholesale
      ? Number(line.precio_mayor_usd)
      : Number(line.precio_detal_usd);
    const subtotalUsd = roundMoney(precioUnitario * line.cantidad);
    return {
      id_prenda_color: line.id_prenda_color,
      id_prenda: line.id_prenda,
      nombre_prenda: line.nombre_prenda,
      nombre_color: line.nombre_color,
      cantidad: line.cantidad,
      precio_unitario_usd: precioUnitario,
      subtotal_usd: subtotalUsd,
      aplica_mayor: appliesWholesale,
    };
  });

  const subtotalUsd = roundMoney(priced.reduce((sum, line) => sum + line.subtotal_usd, 0));
  const totalUnidades = priced.reduce((sum, line) => sum + line.cantidad, 0);
  if (!(subtotalUsd > 0)) {
    throw httpError(400, "El monto total del pedido debe ser mayor a cero.");
  }

  return { lines: priced, subtotalUsd, totalUnidades, aplicaMayor: anyWholesale };
}

async function resolveModalidad(client, body) {
  const { rows } = await client.query(
    `SELECT id_modalidad, nombre_modalidad, requiere_direccion
     FROM modalidades_entrega
     WHERE activa = TRUE
     ORDER BY id_modalidad`,
  );
  if (!rows.length) {
    throw httpError(503, "No hay modalidades de entrega activas configuradas.");
  }

  const explicitId = body.id_modalidad !== undefined && body.id_modalidad !== null
    ? parsePositiveInt(body.id_modalidad)
    : null;
  if (body.id_modalidad !== undefined && body.id_modalidad !== null && !explicitId) {
    throw httpError(400, "La modalidad de entrega no es válida.");
  }
  if (explicitId) {
    const found = rows.find(row => row.id_modalidad === explicitId);
    if (!found) throw httpError(400, "La modalidad de entrega no está disponible.");
    return { modalidad: found, notaEntrega: null };
  }

  const rawDelivery = String(body.entrega || body.modalidad || "").trim();
  const key = normalizeText(rawDelivery);
  let targetName = null;
  if (key === "retiro" || key.startsWith("retiro")) targetName = "retiro";
  else if (key === "delivery") targetName = "delivery";
  else if (key === "envio" || key.includes("mrw") || key.includes("regional") || key.includes("envio")) {
    targetName = "envio";
  }

  if (!targetName) {
    throw httpError(400, "La modalidad de entrega no es válida.");
  }
  const found = rows.find(row => normalizeText(row.nombre_modalidad) === targetName);
  if (!found) throw httpError(400, "La modalidad de entrega no está disponible.");
  const notaEntrega = normalizeText(found.nombre_modalidad) !== key ? rawDelivery.slice(0, 255) : null;
  return { modalidad: found, notaEntrega };
}

async function resolveDireccion(client, userId, modalidad, body) {
  if (!modalidad.requiere_direccion) return null;

  if (body.id_direccion !== undefined && body.id_direccion !== null) {
    const idDireccion = parsePositiveInt(body.id_direccion);
    if (!idDireccion) throw httpError(400, "La dirección de envío no es válida.");
    const { rows } = await client.query(
      "SELECT id_direccion FROM direcciones_envio WHERE id_direccion = $1 AND id_usuario = $2",
      [idDireccion, userId],
    );
    if (!rows.length) throw httpError(400, "La dirección de envío no pertenece al usuario.");
    return rows[0].id_direccion;
  }

  if (body.direccion && typeof body.direccion === "object") {
    const dir = body.direccion;
    const detalle = String(dir.direccion_detalle || dir.detalle || "").trim();
    const referencia = dir.referencia ? String(dir.referencia).trim() : null;
    const idEstado = parsePositiveInt(dir.id_estado);
    const idMunicipio = parsePositiveInt(dir.id_municipio);
    const idParroquia = parsePositiveInt(dir.id_parroquia);
    const idCiudad = parsePositiveInt(dir.id_ciudad);

    if (
      detalle.length < 5 || detalle.length > 255
      || (referencia && referencia.length > 255)
      || !idEstado || !idMunicipio || !idParroquia || !idCiudad
    ) {
      throw httpError(400, "Los datos territoriales o el detalle de la dirección no son válidos.");
    }

    const territory = await client.query(
      `SELECT 1
       FROM estados e
       JOIN municipios m ON m.id_estado = e.id_estado
       JOIN parroquias p ON p.id_municipio = m.id_municipio
       JOIN ciudades c ON c.id_estado = e.id_estado
       WHERE e.id_estado = $1 AND m.id_municipio = $2
         AND p.id_parroquia = $3 AND c.id_ciudad = $4`,
      [idEstado, idMunicipio, idParroquia, idCiudad],
    );
    if (!territory.rowCount) {
      throw httpError(400, "La combinación de estado, municipio, parroquia y ciudad no es coherente.");
    }

    const inserted = await client.query(
      `INSERT INTO direcciones_envio
         (id_usuario, direccion_detalle, referencia, es_principal,
          id_estado, id_municipio, id_parroquia, id_ciudad)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id_direccion`,
      [userId, detalle, referencia, Boolean(dir.es_principal), idEstado, idMunicipio, idParroquia, idCiudad],
    );
    return inserted.rows[0].id_direccion;
  }

  const existing = await client.query(
    `SELECT id_direccion
     FROM direcciones_envio
     WHERE id_usuario = $1
     ORDER BY es_principal DESC, id_direccion DESC
     LIMIT 1`,
    [userId],
  );
  return existing.rows[0]?.id_direccion ?? null;
}

async function resolveMetodoPago(client, body) {
  const { rows } = await client.query(
    `SELECT id_metodo_pago, nombre_metodo
     FROM metodos_pago
     WHERE activo = TRUE
     ORDER BY id_metodo_pago`,
  );
  if (!rows.length) {
    throw httpError(503, "No hay métodos de pago activos configurados.");
  }

  const explicitId = body.id_metodo_pago !== undefined && body.id_metodo_pago !== null
    ? parsePositiveInt(body.id_metodo_pago)
    : null;
  if (body.id_metodo_pago !== undefined && body.id_metodo_pago !== null && !explicitId) {
    throw httpError(400, "El método de pago no es válido.");
  }
  if (explicitId) {
    const found = rows.find(row => row.id_metodo_pago === explicitId);
    if (!found) throw httpError(400, "El método de pago no está disponible.");
    return found;
  }

  const rawMethod = normalizeText(body.metodo_pago).replace(/_/g, " ");
  const target = rawMethod.includes("binance")
    ? "binance"
    : rawMethod.includes("pago") && rawMethod.includes("movil")
      ? "pago movil"
      : null;
  if (!target) throw httpError(400, "El método de pago no está disponible.");
  const found = rows.find(row => normalizeText(row.nombre_metodo) === target);
  if (!found) throw httpError(400, "El método de pago no está disponible.");
  return found;
}

function parsePaymentFields(body, metodoPago) {
  const reference = String(body.referencia_pago ?? body.referencia_ultimos4 ?? "").trim();
  if (!REFERENCE_PATTERN.test(reference)) {
    throw httpError(400, "La referencia de pago debe tener entre 4 y 100 caracteres válidos.");
  }

  const rawBinanceEmail = body.correo_binance !== undefined && body.correo_binance !== null
    ? String(body.correo_binance).trim().toLowerCase()
    : "";
  if (rawBinanceEmail) {
    if (rawBinanceEmail.length > 120 || !EMAIL_PATTERN.test(rawBinanceEmail)) {
      throw httpError(400, "El correo de Binance no es válido.");
    }
  }
  const isBinance = normalizeText(metodoPago.nombre_metodo) === "binance";
  return {
    referenciaPago: reference,
    correoBinance: isBinance && rawBinanceEmail ? rawBinanceEmail : null,
  };
}

async function resolveWhatsappContact(client, userId, body) {
  if (body.contacto_whatsapp !== undefined && body.contacto_whatsapp !== null) {
    const custom = String(body.contacto_whatsapp).trim();
    if (!/^[+0-9()\-\s]{7,20}$/.test(custom)) {
      throw httpError(400, "El teléfono de contacto WhatsApp no es válido.");
    }
    return custom;
  }

  const { rows } = await client.query(
    `SELECT numero_telefono
     FROM telefonos_usuario
     WHERE id_usuario = $1
     ORDER BY es_principal DESC, id_telefono DESC
     LIMIT 1`,
    [userId],
  );
  return String(rows[0]?.numero_telefono || "POR_COORDINAR").slice(0, 20);
}

async function recordAudit(client, userId, action, orderId, details) {
  await client.query(
    `INSERT INTO bitacora_sistema
       (id_usuario, modulo, accion, entidad_afectada, id_registro_afectado, detalle_cambio)
     VALUES ($1, 'PEDIDOS', $2, 'pedidos', $3, $4)`,
    [userId, action.slice(0, 50), orderId, JSON.stringify(details)],
  );
}

async function resolveActiveRate() {
  const rate = await bcvService.getBcvRate();
  let idTasa = rate.id_tasa;
  if (!idTasa) {
    const saved = await bcvService.getLastSavedRate();
    idTasa = saved?.id_tasa ?? null;
  }
  if (!idTasa || !(Number(rate.tasa) > 0)) {
    throw httpError(503, "No hay una tasa BCV registrada para calcular el pedido.");
  }
  return { idTasa, tasa: Number(rate.tasa), obsoleta: Boolean(rate.obsoleta) };
}

async function createOrder(body, user) {
  const rawItems = normalizeRawItems(body?.items);
  const observaciones = typeof body?.observaciones === "string" && body.observaciones.trim()
    ? body.observaciones.trim().slice(0, 255)
    : null;
  const notaManual = typeof body?.nota_coordinacion === "string" && body.nota_coordinacion.trim()
    ? body.nota_coordinacion.trim().slice(0, 255)
    : null;

  // Consultar tasa BCV fuera de la transacción para no retener conexiones de BD.
  const rateInfo = await resolveActiveRate();

  return transaccion(async client => {
    const { lines, subtotalUsd, totalUnidades, aplicaMayor } = await resolveMergeAndPriceItems(
      client,
      rawItems,
    );
    const { modalidad, notaEntrega } = await resolveModalidad(client, body || {});
    const idDireccion = await resolveDireccion(client, user.id, modalidad, body || {});
    const metodoPago = await resolveMetodoPago(client, body || {});
    const { referenciaPago, correoBinance } = parsePaymentFields(body || {}, metodoPago);
    const contactoWhatsapp = await resolveWhatsappContact(client, user.id, body || {});

    const totalUsd = subtotalUsd;
    const totalBs = roundMoney(totalUsd * rateInfo.tasa);
    if (!(totalBs > 0)) {
      throw httpError(400, "El total en bolívares debe ser mayor a cero.");
    }

    const orderResult = await client.query(
      `INSERT INTO pedidos
         (id_usuario, id_tasa, id_modalidad, id_direccion, estado_pedido,
          subtotal_usd, total_usd, total_bs, observaciones)
       VALUES ($1, $2, $3, $4, 'PENDIENTE', $5, $6, $7, $8)
       RETURNING id_pedido, fecha_pedido, estado_pedido, subtotal_usd, total_usd, total_bs`,
      [
        user.id,
        rateInfo.idTasa,
        modalidad.id_modalidad,
        idDireccion,
        subtotalUsd,
        totalUsd,
        totalBs,
        observaciones,
      ],
    );
    const order = orderResult.rows[0];

    for (const line of lines) {
      await client.query(
        `INSERT INTO detalle_pedidos
           (id_pedido, id_prenda_color, cantidad, precio_unitario_usd, subtotal_usd)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          order.id_pedido,
          line.id_prenda_color,
          line.cantidad,
          line.precio_unitario_usd,
          line.subtotal_usd,
        ],
      );
    }

    const txResult = await client.query(
      `INSERT INTO transacciones
         (id_pedido, id_metodo_pago, referencia_pago, correo_binance,
          monto_usd, monto_bs, estado_transaccion)
       VALUES ($1, $2, $3, $4, $5, $6, 'PENDIENTE')
       RETURNING id_transaccion, estado_transaccion`,
      [
        order.id_pedido,
        metodoPago.id_metodo_pago,
        referenciaPago,
        correoBinance,
        totalUsd,
        totalBs,
      ],
    );

    const notaCoordinacion = [notaEntrega, notaManual].filter(Boolean).join(" · ").slice(0, 255) || null;
    const envioResult = await client.query(
      `INSERT INTO envios
         (id_pedido, tipo_entrega, estado_envio, contacto_whatsapp, nota_coordinacion)
       VALUES ($1, $2, 'POR_COORDINAR', $3, $4)
       RETURNING id_envio, tipo_entrega, estado_envio`,
      [
        order.id_pedido,
        modalidad.nombre_modalidad.slice(0, 30),
        contactoWhatsapp,
        notaCoordinacion,
      ],
    );

    await recordAudit(client, user.id, "CREAR PEDIDO", order.id_pedido, {
      unidades: totalUnidades,
      total_usd: totalUsd,
      total_bs: totalBs,
      id_tasa: rateInfo.idTasa,
      modalidad: modalidad.nombre_modalidad,
      metodo_pago: metodoPago.nombre_metodo,
      aplica_mayor: aplicaMayor,
    });

    return {
      pedido: {
        id: order.id_pedido,
        numero: formatOrderNumber(order.id_pedido),
        estado: appOrderStatus(order.estado_pedido),
        estadoPedido: order.estado_pedido,
        subtotal: Number(order.subtotal_usd),
        totalUsd: Number(order.total_usd),
        totalBs: Number(order.total_bs),
        idTasa: rateInfo.idTasa,
        tasaBcv: rateInfo.tasa,
        unidades: totalUnidades,
        aplicaMayor,
        modalidad: modalidad.nombre_modalidad,
        idDireccion,
        idTransaccion: txResult.rows[0].id_transaccion,
        estadoTransaccion: txResult.rows[0].estado_transaccion,
        idEnvio: envioResult.rows[0].id_envio,
        estadoEnvio: envioResult.rows[0].estado_envio,
      },
    };
  });
}

async function listOrders(user) {
  const isStaff = roleMatches(user, ["administrador", "root"]);
  const isClient = roleMatches(user, ["usuario_normal"]);
  if (!isStaff && !isClient) {
    throw httpError(403, "No tienes permiso para consultar pedidos.");
  }

  const { rows } = await pool.query(
    `SELECT p.id_pedido, p.estado_pedido, p.subtotal_usd, p.total_usd, p.total_bs,
            p.fecha_pedido, p.observaciones, p.id_tasa, p.id_direccion,
            t.tasa_bs_por_usd,
            m.id_modalidad, m.nombre_modalidad, m.requiere_direccion,
            concat_ws(' ', u.primer_nombre, u.segundo_nombre,
                      u.primer_apellido, u.segundo_apellido) AS cliente,
            tx.id_transaccion, tx.referencia_pago, tx.correo_binance,
            tx.estado_transaccion, mp.nombre_metodo AS metodo_pago,
            env.id_envio, env.tipo_entrega, env.estado_envio,
            env.contacto_whatsapp, env.nota_coordinacion,
            ne.numero_correlativo AS numero_nota,
            COALESCE(
              (SELECT jsonb_agg(jsonb_build_object(
                 'idDetalle', d.id_detalle,
                 'idPrendaColor', d.id_prenda_color,
                 'prenda', pr.nombre_prenda,
                 'color', col.nombre_color,
                 'talla', 'UNICA',
                 'cantidad', d.cantidad,
                 'precio', d.precio_unitario_usd,
                 'subtotal', d.subtotal_usd,
                 'imagen', $2::text
               ) ORDER BY d.id_detalle)
               FROM detalle_pedidos d
               JOIN prenda_colores pc ON pc.id_prenda_color = d.id_prenda_color
               JOIN prendas pr ON pr.id_prenda = pc.id_prenda
               JOIN colores col ON col.id_color = pc.id_color
               WHERE d.id_pedido = p.id_pedido),
              '[]'::jsonb
            ) AS items
     FROM pedidos p
     JOIN usuarios u ON u.id_usuario = p.id_usuario
     JOIN tasas_cambio_bcv t ON t.id_tasa = p.id_tasa
     JOIN modalidades_entrega m ON m.id_modalidad = p.id_modalidad
     LEFT JOIN LATERAL (
       SELECT tr.id_transaccion, tr.id_metodo_pago, tr.referencia_pago,
              tr.correo_binance, tr.estado_transaccion
       FROM transacciones tr
       WHERE tr.id_pedido = p.id_pedido
       ORDER BY tr.id_transaccion DESC
       LIMIT 1
     ) tx ON TRUE
     LEFT JOIN metodos_pago mp ON mp.id_metodo_pago = tx.id_metodo_pago
     LEFT JOIN LATERAL (
       SELECT e.id_envio, e.tipo_entrega, e.estado_envio,
              e.contacto_whatsapp, e.nota_coordinacion
       FROM envios e
       WHERE e.id_pedido = p.id_pedido
       ORDER BY e.id_envio DESC
       LIMIT 1
     ) env ON TRUE
     LEFT JOIN nota_entrega ne ON ne.id_pedido = p.id_pedido
     WHERE ($1::int IS NULL OR p.id_usuario = $1)
     ORDER BY p.fecha_pedido DESC, p.id_pedido DESC
     LIMIT 100`,
    [isStaff ? null : user.id, PLACEHOLDER_IMAGE],
  );

  return rows.map(row => {
    const items = Array.isArray(row.items) ? row.items : [];
    const unidades = items.reduce((sum, item) => sum + Number(item.cantidad || 0), 0);
    return {
      id: row.id_pedido,
      numero: formatOrderNumber(row.id_pedido),
      estado: appOrderStatus(row.estado_pedido),
      estadoPedido: row.estado_pedido,
      entrega: row.nota_coordinacion
        ? `${row.nombre_modalidad} (${row.nota_coordinacion})`
        : row.nombre_modalidad,
      modalidad: {
        id: row.id_modalidad,
        nombre: row.nombre_modalidad,
        requiereDireccion: row.requiere_direccion,
      },
      idDireccion: row.id_direccion,
      subtotal: Number(row.subtotal_usd),
      totalUsd: Number(row.total_usd),
      totalBs: Number(row.total_bs),
      idTasa: row.id_tasa,
      tasaBcv: Number(row.tasa_bs_por_usd),
      unidades,
      creadoEn: row.fecha_pedido,
      observaciones: row.observaciones,
      cliente: row.cliente,
      metodoPago: row.metodo_pago || "",
      referencia: row.referencia_pago || "",
      correoBinance: row.correo_binance || null,
      idTransaccion: row.id_transaccion || null,
      estadoTransaccion: row.estado_transaccion || null,
      numeroNota: row.numero_nota || null,
      envio: row.id_envio
        ? {
            id: row.id_envio,
            tipoEntrega: row.tipo_entrega,
            estadoEnvio: row.estado_envio,
            contactoWhatsapp: row.contacto_whatsapp,
            notaCoordinacion: row.nota_coordinacion,
          }
        : null,
      items,
    };
  });
}

async function changeOrderStatus(orderIdRaw, body, actorUser) {
  if (!roleMatches(actorUser, ["administrador", "root"])) {
    throw httpError(403, "No tienes permiso para modificar el estado del pedido.");
  }

  const idPedido = parsePositiveInt(orderIdRaw);
  if (!idPedido) {
    throw httpError(400, "El identificador del pedido no es válido.");
  }

  const rawTarget = String(body?.estado || body?.estado_pedido || "").trim().toLowerCase();
  const target = TARGET_STATUS_MAP[rawTarget];
  if (!target) {
    throw httpError(400, "El estado solicitado no es válido.");
  }
  const nota = typeof body?.observaciones === "string" && body.observaciones.trim()
    ? body.observaciones.trim().slice(0, 255)
    : null;

  return transaccion(async client => {
    const orderResult = await client.query(
      "SELECT id_pedido, estado_pedido, total_usd, total_bs FROM pedidos WHERE id_pedido = $1 FOR UPDATE",
      [idPedido],
    );
    if (!orderResult.rowCount) {
      throw httpError(404, "Pedido no encontrado.");
    }
    const order = orderResult.rows[0];
    if (order.estado_pedido !== "PENDIENTE") {
      throw httpError(409, "Solo se pueden procesar pedidos pendientes de pago.");
    }

    const txResult = await client.query(
      `SELECT id_transaccion, estado_transaccion
       FROM transacciones
       WHERE id_pedido = $1 AND estado_transaccion = 'PENDIENTE'
       ORDER BY id_transaccion DESC
       LIMIT 1
       FOR UPDATE`,
      [idPedido],
    );

    if (target === "PAGADO") {
      if (!txResult.rowCount) {
        throw httpError(409, "El pedido no tiene una transacción pendiente por verificar.");
      }

      const { rows: details } = await client.query(
        `SELECT d.id_detalle, d.id_prenda_color, d.cantidad,
                pr.nombre_prenda, col.nombre_color
         FROM detalle_pedidos d
         JOIN prenda_colores pc ON pc.id_prenda_color = d.id_prenda_color
         JOIN prendas pr ON pr.id_prenda = pc.id_prenda
         JOIN colores col ON col.id_color = pc.id_color
         WHERE d.id_pedido = $1
         ORDER BY d.id_prenda_color ASC, d.id_detalle ASC`,
        [idPedido],
      );
      if (!details.length) {
        throw httpError(409, "El pedido no contiene prendas asociadas.");
      }

      const lockedStock = new Map();
      const neededByVariant = new Map();
      for (const line of details) {
        neededByVariant.set(
          line.id_prenda_color,
          (neededByVariant.get(line.id_prenda_color) || 0) + line.cantidad,
        );
      }

      const shortages = [];
      for (const idPrendaColor of [...neededByVariant.keys()].sort((a, b) => a - b)) {
        const stockRow = await client.query(
          "SELECT id_prenda_color, stock FROM prenda_colores WHERE id_prenda_color = $1 FOR UPDATE",
          [idPrendaColor],
        );
        const currentStock = stockRow.rows[0]?.stock ?? 0;
        lockedStock.set(idPrendaColor, currentStock);
        const needed = neededByVariant.get(idPrendaColor);
        if (currentStock < needed) {
          const sample = details.find(d => d.id_prenda_color === idPrendaColor);
          shortages.push(`${sample.nombre_prenda} (${sample.nombre_color}): faltan ${needed - currentStock}`);
        }
      }

      if (shortages.length) {
        const obs = `Stock insuficiente al confirmar pago: ${shortages.join("; ")}`.slice(0, 255);
        await client.query(
          "UPDATE pedidos SET estado_pedido = 'INCIDENCIA_STOCK', observaciones = $2 WHERE id_pedido = $1",
          [idPedido, obs],
        );
        await recordAudit(client, actorUser.id, "INCIDENCIA STOCK", idPedido, {
          faltantes: shortages,
        });
        return {
          conflict: true,
          id: idPedido,
          estado: appOrderStatus("INCIDENCIA_STOCK"),
          estadoPedido: "INCIDENCIA_STOCK",
          error: "Stock insuficiente; el pedido pasó a incidencia de stock.",
        };
      }

      for (const line of details) {
        const previousStock = lockedStock.get(line.id_prenda_color);
        const newStock = previousStock - line.cantidad;
        lockedStock.set(line.id_prenda_color, newStock);
        await client.query(
          "UPDATE prenda_colores SET stock = $2 WHERE id_prenda_color = $1",
          [line.id_prenda_color, newStock],
        );
        await client.query(
          `INSERT INTO movimientos_inventario
             (id_prenda_color, id_usuario, id_detalle, tipo_movimiento,
              estado_movimiento, cantidad, stock_anterior, stock_nuevo, motivo)
           VALUES ($1, $2, $3, 'SALIDA_VENTA', 'APLICADO', $4, $5, $6, $7)`,
          [
            line.id_prenda_color,
            actorUser.id,
            line.id_detalle,
            line.cantidad,
            previousStock,
            newStock,
            `Descuento por confirmación de pago pedido #${idPedido}`,
          ],
        );
      }

      await client.query(
        `UPDATE transacciones
         SET estado_transaccion = 'APROBADA',
             validada_por = $2,
             fecha_validacion = NOW()
         WHERE id_transaccion = $1`,
        [txResult.rows[0].id_transaccion, actorUser.id],
      );
      await client.query(
        `UPDATE pedidos
         SET estado_pedido = 'PAGADO',
             observaciones = COALESCE($2, observaciones)
         WHERE id_pedido = $1`,
        [idPedido, nota],
      );
      await recordAudit(client, actorUser.id, "CONFIRMAR PAGO", idPedido, {
        id_transaccion: txResult.rows[0].id_transaccion,
        lineas_descontadas: details.length,
      });
      return {
        conflict: false,
        id: idPedido,
        estado: appOrderStatus("PAGADO"),
        estadoPedido: "PAGADO",
      };
    }

    if (txResult.rowCount) {
      await client.query(
        `UPDATE transacciones
         SET estado_transaccion = 'RECHAZADA',
             validada_por = $2,
             fecha_validacion = NOW()
         WHERE id_transaccion = $1`,
        [txResult.rows[0].id_transaccion, actorUser.id],
      );
    }
    await client.query(
      "UPDATE envios SET estado_envio = 'CANCELADO' WHERE id_pedido = $1",
      [idPedido],
    );
    await client.query(
      `UPDATE pedidos
       SET estado_pedido = $2,
           observaciones = COALESCE($3, observaciones)
       WHERE id_pedido = $1`,
      [idPedido, target, nota],
    );
    await recordAudit(client, actorUser.id, `PEDIDO ${target}`, idPedido, {
      estado_anterior: order.estado_pedido,
      estado_nuevo: target,
    });
    return {
      conflict: false,
      id: idPedido,
      estado: appOrderStatus(target),
      estadoPedido: target,
    };
  });
}

module.exports = {
  parsePositiveInt,
  formatOrderNumber,
  appOrderStatus,
  createOrder,
  listOrders,
  changeOrderStatus,
};
