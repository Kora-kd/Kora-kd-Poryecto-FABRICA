const express = require("express");
const pool = require("../config/db");
const { authenticate, authorizeRoles } = require("../middlewares/authRol");

const router = express.Router();
const staff = authorizeRoles("asesora", "administradora", "superadministrador");

router.get("/:numero", authenticate, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT n.numero_nota AS numero, n.creada_en AS "creadaEn",
              p.numero_pedido AS pedido, p.entrega,
              p.subtotal_usd AS subtotal, p.total_unidades AS unidades,
              u.nombres || ' ' || u.apellidos AS cliente,
              COALESCE(
                jsonb_agg(jsonb_build_object(
                  'prenda', d.nombre_prenda,
                  'color', d.nombre_color,
                  'talla', d.talla,
                  'cantidad', d.cantidad,
                  'precio', d.precio_unitario_usd
                ) ORDER BY d.nombre_prenda, d.nombre_color)
                  FILTER (WHERE d.id_detalle IS NOT NULL),
                '[]'::jsonb
              ) AS items
       FROM notas_entrega n
       JOIN pedidos p ON p.id_pedido = n.id_pedido
       JOIN usuarios u ON u.id_usuario = p.id_usuario
       LEFT JOIN detalle_pedidos d ON d.id_pedido = p.id_pedido
       WHERE n.numero_nota = $1
         AND ($2::boolean OR p.id_usuario = $3)
       GROUP BY n.id_nota, p.id_pedido, u.id_usuario`,
      [req.params.numero, req.user.rol !== "cliente", req.user.id],
    );
    if (!result.rowCount) return res.status(404).json({ error: "Nota de entrega no encontrada." });
    return res.json(result.rows[0]);
  } catch (error) {
    return next(error);
  }
});

router.post("/", authenticate, staff, async (req, res, next) => {
  const orderId = String(req.body?.pedido_id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) {
    return res.status(400).json({ error: "El identificador del pedido no es válido." });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const order = await client.query(
      `SELECT id_pedido, numero_pedido, estado
       FROM pedidos
       WHERE id_pedido = $1
       FOR UPDATE`,
      [orderId],
    );
    if (!order.rowCount) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Pedido no encontrado." });
    }
    if (order.rows[0].estado !== "pagado_confirmado") {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "La nota requiere un pedido con pago confirmado." });
    }

    const created = await client.query(
      `INSERT INTO notas_entrega (id_pedido, numero_nota, creada_por)
       VALUES ($1, 'NE-' || $2, $3)
       ON CONFLICT (id_pedido) DO UPDATE SET id_pedido = EXCLUDED.id_pedido
       RETURNING id_nota, numero_nota AS numero, creada_en AS "creadaEn"`,
      [orderId, order.rows[0].numero_pedido, req.user.id],
    );
    await client.query("COMMIT");
    return res.status(201).json(created.rows[0]);
  } catch (error) {
    if (client) await client.query("ROLLBACK");
    return next(error);
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
