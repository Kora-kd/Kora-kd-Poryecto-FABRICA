const pool = require("../config/db");
const { httpError, transaccion } = require("../config/transaccion");
const { formatOrderNumber, parsePositiveInt } = require("./pedidoService");
const { roleMatches } = require("./roleService");

function formatCorrelative(idPedido) {
  return `NE-${formatOrderNumber(idPedido)}`;
}

async function generateUniqueCorrelative(client, idPedido) {
  const base = formatCorrelative(idPedido);
  const exists = await client.query(
    "SELECT 1 FROM nota_entrega WHERE numero_correlativo = $1",
    [base],
  );
  if (!exists.rowCount) return base;
  return `${base}-${Date.now().toString().slice(-6)}`.slice(0, 30);
}

async function loadNoteById(db, idNotaEntrega) {
  const { rows } = await db.query(
    `SELECT n.id_nota_entrega, n.id_pedido, n.numero_correlativo, n.fecha_emision,
            n.total_usd, n.total_bs, n.estado_nota,
            p.id_usuario, p.subtotal_usd,
            m.nombre_modalidad AS entrega,
            concat_ws(' ', u.primer_nombre, u.segundo_nombre,
                      u.primer_apellido, u.segundo_apellido) AS cliente,
            COALESCE(
              (SELECT jsonb_agg(jsonb_build_object(
                 'idNotaDetalle', nd.id_nota_detalle,
                 'idDetalle', nd.id_detalle,
                 'descripcion', nd.descripcion_prenda_color,
                 'prenda', pr.nombre_prenda,
                 'color', col.nombre_color,
                 'talla', 'UNICA',
                 'cantidad', nd.cantidad,
                 'precio', nd.precio_unitario_usd,
                 'subtotal', nd.subtotal_usd
               ) ORDER BY nd.id_nota_detalle)
               FROM nota_entrega_detalles nd
               JOIN detalle_pedidos dp ON dp.id_detalle = nd.id_detalle
               JOIN prenda_colores pc ON pc.id_prenda_color = dp.id_prenda_color
               JOIN prendas pr ON pr.id_prenda = pc.id_prenda
               JOIN colores col ON col.id_color = pc.id_color
               WHERE nd.id_nota_entrega = n.id_nota_entrega),
              '[]'::jsonb
            ) AS items,
            COALESCE(
              (SELECT jsonb_agg(jsonb_build_object(
                 'idNotaPago', np.id_nota_pago,
                 'idTransaccion', np.id_transaccion,
                 'metodo', mp.nombre_metodo,
                 'referencia', tr.referencia_pago,
                 'correoBinance', tr.correo_binance,
                 'montoUsd', np.monto_aplicado_usd,
                 'montoBs', np.monto_aplicado_bs
               ) ORDER BY np.id_nota_pago)
               FROM nota_entrega_pagos np
               JOIN transacciones tr ON tr.id_transaccion = np.id_transaccion
               JOIN metodos_pago mp ON mp.id_metodo_pago = tr.id_metodo_pago
               WHERE np.id_nota_entrega = n.id_nota_entrega),
              '[]'::jsonb
            ) AS pagos
     FROM nota_entrega n
     JOIN pedidos p ON p.id_pedido = n.id_pedido
     JOIN usuarios u ON u.id_usuario = p.id_usuario
     JOIN modalidades_entrega m ON m.id_modalidad = p.id_modalidad
     WHERE n.id_nota_entrega = $1`,
    [idNotaEntrega],
  );
  if (!rows.length) return null;
  const row = rows[0];
  const items = Array.isArray(row.items) ? row.items : [];
  const pagos = Array.isArray(row.pagos) ? row.pagos : [];
  const unidades = items.reduce((sum, item) => sum + Number(item.cantidad || 0), 0);

  return {
    idUsuario: row.id_usuario,
    dto: {
      id: row.id_nota_entrega,
      idNotaEntrega: row.id_nota_entrega,
      idPedido: row.id_pedido,
      numero: row.numero_correlativo,
      pedido: formatOrderNumber(row.id_pedido),
      estado: row.estado_nota,
      creadaEn: row.fecha_emision,
      cliente: row.cliente,
      entrega: row.entrega,
      subtotal: Number(row.subtotal_usd),
      totalUsd: Number(row.total_usd),
      totalBs: Number(row.total_bs),
      unidades,
      items: items.map(item => ({
        ...item,
        cantidad: Number(item.cantidad),
        precio: Number(item.precio),
        subtotal: Number(item.subtotal),
      })),
      pagos: pagos.map(pago => ({
        ...pago,
        montoUsd: Number(pago.montoUsd),
        montoBs: Number(pago.montoBs),
      })),
    },
  };
}

async function emitirNotaEntrega(orderIdRaw, actorUser) {
  if (!roleMatches(actorUser, ["administrador", "root"])) {
    throw httpError(403, "No tienes permiso para emitir notas de entrega.");
  }

  const idPedido = parsePositiveInt(orderIdRaw);
  if (!idPedido) {
    throw httpError(400, "El identificador del pedido no es válido.");
  }

  return transaccion(async client => {
    const orderResult = await client.query(
      `SELECT id_pedido, estado_pedido, total_usd, total_bs
       FROM pedidos
       WHERE id_pedido = $1
       FOR UPDATE`,
      [idPedido],
    );
    if (!orderResult.rowCount) {
      throw httpError(404, "Pedido no encontrado.");
    }
    const order = orderResult.rows[0];
    if (order.estado_pedido !== "PAGADO") {
      throw httpError(409, "La nota de entrega requiere un pedido con pago confirmado.");
    }

    const existing = await client.query(
      "SELECT id_nota_entrega FROM nota_entrega WHERE id_pedido = $1 FOR UPDATE",
      [idPedido],
    );
    if (existing.rowCount) {
      const loaded = await loadNoteById(client, existing.rows[0].id_nota_entrega);
      return { created: false, nota: loaded.dto };
    }

    const { rows: details } = await client.query(
      `SELECT d.id_detalle, d.cantidad, d.precio_unitario_usd, d.subtotal_usd,
              pr.nombre_prenda, col.nombre_color
       FROM detalle_pedidos d
       JOIN prenda_colores pc ON pc.id_prenda_color = d.id_prenda_color
       JOIN prendas pr ON pr.id_prenda = pc.id_prenda
       JOIN colores col ON col.id_color = pc.id_color
       WHERE d.id_pedido = $1
       ORDER BY d.id_detalle ASC`,
      [idPedido],
    );
    if (!details.length) {
      throw httpError(409, "El pedido no tiene detalles para emitir la nota de entrega.");
    }

    const { rows: payments } = await client.query(
      `SELECT id_transaccion, monto_usd, monto_bs
       FROM transacciones
       WHERE id_pedido = $1 AND estado_transaccion = 'APROBADA'
       ORDER BY id_transaccion ASC`,
      [idPedido],
    );
    if (!payments.length) {
      throw httpError(409, "El pedido no tiene pagos aprobados para respaldar la nota de entrega.");
    }

    const correlativo = await generateUniqueCorrelative(client, idPedido);
    const insertedNote = await client.query(
      `INSERT INTO nota_entrega
         (id_pedido, numero_correlativo, total_usd, total_bs, estado_nota)
       VALUES ($1, $2, $3, $4, 'EMITIDA')
       RETURNING id_nota_entrega`,
      [idPedido, correlativo, order.total_usd, order.total_bs],
    );
    const idNotaEntrega = insertedNote.rows[0].id_nota_entrega;

    for (const detail of details) {
      const descripcion = `${detail.nombre_prenda} - ${detail.nombre_color} (Talla Única)`.slice(0, 255);
      await client.query(
        `INSERT INTO nota_entrega_detalles
           (id_nota_entrega, id_detalle, descripcion_prenda_color,
            cantidad, precio_unitario_usd, subtotal_usd)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          idNotaEntrega,
          detail.id_detalle,
          descripcion,
          detail.cantidad,
          detail.precio_unitario_usd,
          detail.subtotal_usd,
        ],
      );
    }

    for (const payment of payments) {
      await client.query(
        `INSERT INTO nota_entrega_pagos
           (id_nota_entrega, id_transaccion, monto_aplicado_usd, monto_aplicado_bs)
         VALUES ($1, $2, $3, $4)`,
        [idNotaEntrega, payment.id_transaccion, payment.monto_usd, payment.monto_bs],
      );
    }

    await client.query(
      `INSERT INTO nota_entrega_aud (id_nota_entrega, id_usuario, accion, detalle)
       VALUES ($1, $2, 'EMISION', $3)`,
      [idNotaEntrega, actorUser.id, `Emisión de nota ${correlativo} para pedido #${idPedido}`],
    );

    await client.query(
      `INSERT INTO bitacora_sistema
         (id_usuario, modulo, accion, entidad_afectada, id_registro_afectado, detalle_cambio)
       VALUES ($1, 'NOTAS', 'EMITIR NOTA', 'nota_entrega', $2, $3)`,
      [
        actorUser.id,
        idNotaEntrega,
        JSON.stringify({ id_pedido: idPedido, numero_correlativo: correlativo }),
      ],
    );

    const loaded = await loadNoteById(client, idNotaEntrega);
    return { created: true, nota: loaded.dto };
  });
}

async function obtenerNotaEntrega(identifierRaw, user) {
  const isStaff = roleMatches(user, ["administrador", "root"]);
  const isClient = roleMatches(user, ["usuario_normal"]);
  if (!isStaff && !isClient) {
    throw httpError(403, "No tienes permiso para consultar notas de entrega.");
  }

  const identifier = String(identifierRaw || "").trim();
  if (!identifier || identifier.length > 30) {
    throw httpError(400, "El número de nota de entrega no es válido.");
  }

  const numericOrderId = parsePositiveInt(identifier);
  const found = await pool.query(
    `SELECT id_nota_entrega
     FROM nota_entrega
     WHERE numero_correlativo = $1
        OR ($2::int IS NOT NULL AND id_pedido = $2)
     LIMIT 1`,
    [identifier, numericOrderId],
  );
  if (!found.rowCount) {
    throw httpError(404, "Nota de entrega no encontrada.");
  }

  const loaded = await loadNoteById(pool, found.rows[0].id_nota_entrega);
  if (!loaded || (!isStaff && loaded.idUsuario !== user.id)) {
    throw httpError(404, "Nota de entrega no encontrada.");
  }
  return loaded.dto;
}

module.exports = {
  formatCorrelative,
  emitirNotaEntrega,
  obtenerNotaEntrega,
};
