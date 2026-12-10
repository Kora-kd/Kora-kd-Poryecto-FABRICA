const pool = require("../config/db");

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function normalizeItems(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
    throw httpError(400, "El pedido debe contener entre 1 y 50 variantes.");
  }

  const merged = new Map();
  for (const item of items) {
    if (!item || typeof item !== "object") {
      throw httpError(400, "Una prenda, color o cantidad del pedido no es válida.");
    }
    const codigo = String(item.prenda || "").trim();
    const color = String(item.color || "").trim();
    const cantidad = Number(item.cantidad);
    if (
      !/^vestido_[0-9]{3}$/.test(codigo)
      || !/^[a-z0-9_]{2,40}$/i.test(color)
      || !Number.isInteger(cantidad)
      || cantidad < 1
      || cantidad > 100
    ) {
      throw httpError(400, "Una prenda, color o cantidad del pedido no es válida.");
    }
    const key = `${codigo}:${color}`;
    merged.set(key, (merged.get(key) || 0) + cantidad);
    if (merged.get(key) > 100) throw httpError(400, "La cantidad máxima por variante es 100.");
  }
  return [...merged.entries()].map(([key, cantidad]) => {
    const [codigo, color] = key.split(":");
    return { codigo, color, cantidad };
  });
}

async function createOrder(req, res, next) {
  let items;
  try {
    items = normalizeItems(req.body?.items);
  } catch (error) {
    return next(error);
  }

  const delivery = String(req.body?.entrega || "").trim();
  const paymentCode = String(req.body?.metodo_pago || "").trim();
  const reference = String(req.body?.referencia_ultimos4 || "").trim();
  const allowedDelivery = ["MRW nacional", "Envio regional", "Delivery", "Retiro"];
  if (!allowedDelivery.includes(delivery)) {
    return res.status(400).json({ error: "El método de entrega no es válido." });
  }
  if (!["pago_movil", "binance"].includes(paymentCode)) {
    return res.status(400).json({ error: "El método de pago no está disponible." });
  }
  if (!/^[0-9]{4}$/.test(reference)) {
    return res.status(400).json({ error: "La referencia debe tener exactamente cuatro dígitos." });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const minimumResult = await client.query(
      "SELECT valor FROM reglas_comerciales WHERE clave = 'cantidad_minima_mayor'",
    );
    if (!minimumResult.rowCount) throw httpError(503, "No está configurada la regla de compra mayorista.");
    const totalUnits = items.reduce((sum, item) => sum + item.cantidad, 0);
    const wholesale = totalUnits >= Number(minimumResult.rows[0].valor);
    const variants = [];

    for (const item of items) {
      const variant = await client.query(
        `SELECT p.id_prenda, p.codigo, p.nombre, p.precio_detal, p.precio_mayor,
                c.id_color, c.codigo AS color_codigo, c.nombre AS color_nombre,
                pc.imagen_url
         FROM prendas p
         JOIN prenda_colores pc
           ON pc.id_prenda = p.id_prenda AND pc.activo = TRUE
         JOIN colores c ON c.id_color = pc.id_color AND c.activo = TRUE
         WHERE p.codigo = $1 AND c.codigo = $2 AND p.activa = TRUE
         FOR SHARE OF p, pc, c`,
        [item.codigo, item.color],
      );
      if (!variant.rowCount) {
        throw httpError(400, `La variante ${item.codigo} / ${item.color} no está disponible.`);
      }
      const product = variant.rows[0];
      const price = wholesale && product.precio_mayor !== null
        ? Number(product.precio_mayor)
        : Number(product.precio_detal);
      variants.push({ ...product, cantidad: item.cantidad, precio });
    }

    const subtotal = variants.reduce((sum, item) => sum + item.precio * item.cantidad, 0);
    const sequence = await client.query("SELECT nextval('pedidos_numero_seq') AS valor");
    const orderNumber = `BL-${new Date().getFullYear()}-${String(sequence.rows[0].valor).padStart(6, "0")}`;
    const orderResult = await client.query(
      `INSERT INTO pedidos
         (numero_pedido, id_usuario, entrega, subtotal_usd, total_unidades, aplica_mayor)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id_pedido, numero_pedido, estado, subtotal_usd, total_unidades, creado_en`,
      [orderNumber, req.user.id, delivery, subtotal, totalUnits, wholesale],
    );
    const order = orderResult.rows[0];

    for (const item of variants) {
      await client.query(
        `INSERT INTO detalle_pedidos
           (id_pedido, id_prenda, id_color, cantidad, precio_unitario_usd,
            nombre_prenda, nombre_color, imagen_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          order.id_pedido,
          item.id_prenda,
          item.id_color,
          item.cantidad,
          item.precio,
          item.nombre,
          item.color_nombre,
          item.imagen_url,
        ],
      );
    }
    await client.query(
      `INSERT INTO pagos_pedido (id_pedido, metodo_codigo, referencia_ultimos4)
       VALUES ($1, $2, $3)`,
      [order.id_pedido, paymentCode, reference],
    );
    await client.query(
      `INSERT INTO historial_pedidos (id_pedido, estado_nuevo, cambiado_por)
       VALUES ($1, 'pendiente_pago', $2)`,
      [order.id_pedido, req.user.id],
    );
    await client.query("COMMIT");
    return res.status(201).json({
      pedido: {
        id: order.id_pedido,
        numero: order.numero_pedido,
        estado: order.estado,
        subtotal: Number(order.subtotal_usd),
        unidades: order.total_unidades,
        aplicaMayor: wholesale,
      },
    });
  } catch (error) {
    if (client) await client.query("ROLLBACK");
    return next(error);
  } finally {
    if (client) client.release();
  }
}

async function listOrders(req, res, next) {
  try {
    const isClient = req.user.rol === "cliente";
    const result = await pool.query(
      `SELECT p.id_pedido AS id, p.numero_pedido AS numero, p.estado,
              p.entrega, p.subtotal_usd AS subtotal, p.total_unidades AS unidades,
              p.aplica_mayor AS "aplicaMayor", p.creado_en AS "creadoEn",
              u.nombres || ' ' || u.apellidos AS cliente,
              pago.metodo_codigo AS "metodoPago",
              pago.referencia_ultimos4 AS referencia,
              jsonb_agg(jsonb_build_object(
                'prenda', d.nombre_prenda,
                'color', d.nombre_color,
                'cantidad', d.cantidad,
                'precio', d.precio_unitario_usd,
                'imagen', d.imagen_url
              ) ORDER BY d.nombre_prenda, d.nombre_color) AS items
       FROM pedidos p
       JOIN usuarios u ON u.id_usuario = p.id_usuario
       JOIN pagos_pedido pago ON pago.id_pedido = p.id_pedido
       JOIN detalle_pedidos d ON d.id_pedido = p.id_pedido
       WHERE ($1::uuid IS NULL OR p.id_usuario = $1)
       GROUP BY p.id_pedido, u.nombres, u.apellidos,
                pago.metodo_codigo, pago.referencia_ultimos4
       ORDER BY p.creado_en DESC
       LIMIT 100`,
      [isClient ? req.user.id : null],
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
}

async function changeOrderStatus(req, res, next) {
  const target = String(req.body?.estado || "");
  if (!["pagado_confirmado", "rechazado", "cancelado"].includes(target)) {
    return res.status(400).json({ error: "El estado solicitado no es válido." });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const orderResult = await client.query(
      "SELECT id_pedido, estado FROM pedidos WHERE id_pedido = $1 FOR UPDATE",
      [req.params.id],
    );
    if (!orderResult.rowCount) throw httpError(404, "Pedido no encontrado.");
    const order = orderResult.rows[0];
    if (order.estado !== "pendiente_pago") {
      throw httpError(409, "Solo se pueden procesar pedidos pendientes de pago.");
    }

    if (target === "pagado_confirmado") {
      const payment = await client.query(
        "SELECT estado FROM pagos_pedido WHERE id_pedido = $1 FOR UPDATE",
        [order.id_pedido],
      );
      if (!payment.rowCount || payment.rows[0].estado !== "reportado") {
        throw httpError(409, "El pedido no tiene un pago reportado para verificar.");
      }

      const details = await client.query(
        `SELECT d.id_prenda, d.id_color, d.cantidad,
                p.codigo, c.codigo AS color_codigo, pc.stock
         FROM detalle_pedidos d
         JOIN prendas p ON p.id_prenda = d.id_prenda
         JOIN colores c ON c.id_color = d.id_color
         JOIN prenda_colores pc
           ON pc.id_prenda = d.id_prenda AND pc.id_color = d.id_color
         WHERE d.id_pedido = $1
         ORDER BY d.id_prenda, d.id_color
         FOR UPDATE OF pc`,
        [order.id_pedido],
      );
      const shortage = details.rows.filter(item => item.stock < item.cantidad);
      if (shortage.length) {
        for (const item of shortage) {
          await client.query(
            `INSERT INTO incidencias_confeccion
               (id_pedido, id_prenda, id_color, cantidad, detalle, creada_por)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              order.id_pedido,
              item.id_prenda,
              item.id_color,
              item.cantidad - item.stock,
              `Stock insuficiente para ${item.codigo} / ${item.color_codigo}.`,
              req.user.id,
            ],
          );
        }
        await client.query(
          "UPDATE pedidos SET estado = 'incidencia_stock' WHERE id_pedido = $1",
          [order.id_pedido],
        );
        await client.query(
          `INSERT INTO historial_pedidos
             (id_pedido, estado_anterior, estado_nuevo, cambiado_por, nota)
           VALUES ($1, $2, 'incidencia_stock', $3, $4)`,
          [order.id_pedido, order.estado, req.user.id, "Stock insuficiente al verificar el pago."],
        );
        await client.query("COMMIT");
        return res.status(409).json({
          error: "Stock insuficiente; el pedido pasó a incidencia de confección.",
          estado: "incidencia_stock",
        });
      }

      for (const item of details.rows) {
        const updated = await client.query(
          `UPDATE prenda_colores
           SET stock = stock - $3, actualizado_en = NOW()
           WHERE id_prenda = $1 AND id_color = $2
           RETURNING stock`,
          [item.id_prenda, item.id_color, item.cantidad],
        );
        await client.query(
          `INSERT INTO movimientos_stock
             (id_prenda, id_color, id_pedido, tipo, cambio, stock_anterior,
              stock_nuevo, motivo, cambiado_por)
           VALUES ($1, $2, $3, 'confirmacion_pedido', $4, $5, $6, $7, $8)`,
          [
            item.id_prenda,
            item.id_color,
            order.id_pedido,
            -item.cantidad,
            item.stock,
            updated.rows[0].stock,
            "Descuento tras confirmar pago.",
            req.user.id,
          ],
        );
      }
      await client.query(
        `UPDATE pagos_pedido
         SET estado = 'verificado', verificado_en = NOW(), verificado_por = $2
         WHERE id_pedido = $1`,
        [order.id_pedido, req.user.id],
      );
    } else {
      await client.query(
        `UPDATE pagos_pedido
         SET estado = 'rechazado', verificado_en = NOW(), verificado_por = $2
         WHERE id_pedido = $1`,
        [order.id_pedido, req.user.id],
      );
    }

    await client.query(
      `UPDATE pedidos
       SET estado = $2,
           confirmado_en = CASE WHEN $2 = 'pagado_confirmado' THEN NOW() ELSE confirmado_en END,
           confirmado_por = CASE WHEN $2 = 'pagado_confirmado' THEN $3 ELSE confirmado_por END
       WHERE id_pedido = $1`,
      [order.id_pedido, target, req.user.id],
    );
    await client.query(
      `INSERT INTO historial_pedidos
         (id_pedido, estado_anterior, estado_nuevo, cambiado_por)
       VALUES ($1, $2, $3, $4)`,
      [order.id_pedido, order.estado, target, req.user.id],
    );
    await client.query("COMMIT");
    return res.json({ id: order.id_pedido, estado: target });
  } catch (error) {
    if (client) await client.query("ROLLBACK");
    return next(error);
  } finally {
    if (client) client.release();
  }
}

module.exports = { createOrder, listOrders, changeOrderStatus };
