const pool = require("../config/db");

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PRODUCT_CODE = /^[a-z0-9_]{3,30}$/i;
const COLOR_CODE = /^[a-z0-9_]{2,40}$/i;

function normalizeItems(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
    throw httpError(400, "El pedido debe contener entre 1 y 50 variantes.");
  }

  const merged = new Map();
  for (const item of items) {
    const cantidad = Number(item?.cantidad);
    const talla = item?.talla ? String(item.talla).trim().toUpperCase() : null;
    // Los carritos anteriores a las variantes solo guardan prenda y color.
    const variante = item?.variante ? String(item.variante) : null;
    const codigo = String(item?.prenda || "").trim();
    const color = String(item?.color || "").trim();
    if (
      !(variante ? UUID_PATTERN.test(variante) : PRODUCT_CODE.test(codigo) && COLOR_CODE.test(color))
      || (talla && !/^[A-Z0-9/-]{1,10}$/.test(talla))
      || !Number.isInteger(cantidad)
      || cantidad < 1
      || cantidad > 100
    ) {
      throw httpError(400, "Una prenda, color, talla o cantidad del pedido no es válida.");
    }
    const key = JSON.stringify([variante, variante ? null : codigo, variante ? null : color, talla]);
    const total = (merged.get(key)?.cantidad || 0) + cantidad;
    if (total > 100) throw httpError(400, "La cantidad máxima por variante es 100.");
    merged.set(key, { variante, codigo, color, talla, cantidad: total });
  }
  return [...merged.values()];
}

/** Resuelve una línea del pedido con el precio y las existencias del servidor. */
async function resolveItem(client, item, wholesale) {
  const { rows } = await client.query(
    `SELECT p.id_prenda, p.nombre, p.precio_detal, p.precio_mayor, p.permite_encargo, p.tallas,
            v.id_variante, v.id_color, v.nombre AS variante_nombre, v.imagen_url
     FROM variantes_prenda v
     JOIN prendas p ON p.id_prenda = v.id_prenda
     JOIN colores c ON c.id_color = v.id_color
     WHERE p.activa AND v.activa AND v.estado = 'aprobada'
       AND CASE WHEN $1::uuid IS NOT NULL THEN v.id_variante = $1 ELSE p.codigo = $2 AND c.codigo = $3 END
     ORDER BY v.creado_en
     LIMIT 1
     FOR SHARE OF p, v`,
    [item.variante, item.codigo, item.color],
  );
  if (!rows.length) {
    throw httpError(400, "Una de las prendas ya no está disponible. Quítala del carrito y elige otra.");
  }
  const product = rows[0];
  const talla = item.talla || (product.tallas.length === 1 ? product.tallas[0] : null);
  if (!talla) throw httpError(400, `Elige la talla de ${product.nombre}.`);
  const size = await client.query(
    "SELECT stock FROM variante_tallas WHERE id_variante = $1 AND talla = $2 FOR SHARE",
    [product.id_variante, talla],
  );
  if (!size.rowCount) throw httpError(400, `${product.nombre} no está disponible en la talla ${talla}.`);
  if (!product.permite_encargo && size.rows[0].stock < item.cantidad) {
    throw httpError(409, `Solo quedan ${size.rows[0].stock} unidades de ${product.nombre} (${product.variante_nombre}).`);
  }
  const precio = wholesale && product.precio_mayor !== null
    ? Number(product.precio_mayor)
    : Number(product.precio_detal);
  return { ...product, talla, cantidad: item.cantidad, precio };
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
      const line = await resolveItem(client, item, wholesale);
      // Un carrito antiguo y uno nuevo pueden nombrar la misma variante.
      const same = variants.find(v => v.id_variante === line.id_variante && v.talla === line.talla);
      if (same) same.cantidad += line.cantidad;
      else variants.push(line);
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
            nombre_prenda, nombre_color, imagen_url, id_variante, talla)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          order.id_pedido,
          item.id_prenda,
          item.id_color,
          item.cantidad,
          item.precio,
          item.nombre,
          item.variante_nombre,
          item.imagen_url,
          item.id_variante,
          item.talla,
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
                'talla', d.talla,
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

      const { rows: lines } = await client.query(
        `SELECT d.id_prenda, d.id_color, d.cantidad, d.talla, d.nombre_prenda, d.nombre_color,
                COALESCE(d.id_variante, (
                  SELECT v.id_variante FROM variantes_prenda v
                  WHERE v.id_prenda = d.id_prenda AND v.id_color = d.id_color
                  ORDER BY v.creado_en LIMIT 1)) AS id_variante
         FROM detalle_pedidos d
         WHERE d.id_pedido = $1`,
        [order.id_pedido],
      );
      // Mismo orden de bloqueo en todas las confirmaciones: evita interbloqueos.
      lines.sort((a, b) => `${a.id_variante}${a.talla}`.localeCompare(`${b.id_variante}${b.talla}`));
      const details = { rows: [] };
      for (const line of lines) {
        const size = await client.query(
          "SELECT stock FROM variante_tallas WHERE id_variante = $1 AND talla = COALESCE($2, 'UNICA') FOR UPDATE",
          [line.id_variante, line.talla],
        );
        // Si la talla se retiró después del pedido, cuenta como falta de stock.
        details.rows.push({ ...line, talla: line.talla || "UNICA", stock: size.rows[0]?.stock ?? 0 });
      }
      const shortage = details.rows.filter(item => item.stock < item.cantidad);
      if (shortage.length) {
        for (const item of shortage) {
          await client.query(
            `INSERT INTO incidencias_confeccion
               (id_pedido, id_prenda, id_color, cantidad, detalle, creada_por, id_variante, talla)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
              order.id_pedido,
              item.id_prenda,
              item.id_color,
              item.cantidad - item.stock,
              `Stock insuficiente para ${item.nombre_prenda} / ${item.nombre_color} / talla ${item.talla}.`,
              req.user.id,
              item.id_variante,
              item.talla,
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
          `UPDATE variante_tallas
           SET stock = stock - $3, actualizado_en = NOW()
           WHERE id_variante = $1 AND talla = $2
           RETURNING stock`,
          [item.id_variante, item.talla, item.cantidad],
        );
        await client.query(
          `INSERT INTO movimientos_stock
             (id_prenda, id_color, id_pedido, tipo, cambio, stock_anterior,
              stock_nuevo, motivo, cambiado_por, id_variante, talla)
           VALUES ($1, $2, $3, 'confirmacion_pedido', $4, $5, $6, $7, $8, $9, $10)`,
          [
            item.id_prenda,
            item.id_color,
            order.id_pedido,
            -item.cantidad,
            item.stock,
            updated.rows[0].stock,
            "Descuento tras confirmar pago.",
            req.user.id,
            item.id_variante,
            item.talla,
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
       SET estado = $2::varchar,
           confirmado_en = CASE WHEN $2::varchar = 'pagado_confirmado' THEN NOW() ELSE confirmado_en END,
           confirmado_por = CASE WHEN $2::varchar = 'pagado_confirmado' THEN $3::uuid ELSE confirmado_por END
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
