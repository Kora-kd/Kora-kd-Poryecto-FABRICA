const express = require("express");
const pool = require("../config/db");
const { authenticate, authorizeRoles } = require("../middlewares/authRol");

const router = express.Router();
const staff = authorizeRoles("asesora", "administradora", "superadministrador");
const admins = authorizeRoles("administradora", "superadministrador");

router.get("/", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT p.codigo AS id,
              p.nombre,
              p.categoria,
              p.precio_detal AS "precioDetal",
              p.precio_mayor AS "precioMayor",
              COALESCE(
                jsonb_object_agg(c.codigo, pc.imagen_url)
                  FILTER (WHERE c.codigo IS NOT NULL),
                '{}'::jsonb
              ) AS imagenes,
              COALESCE(
                jsonb_object_agg(c.codigo, pc.stock)
                  FILTER (WHERE c.codigo IS NOT NULL),
                '{}'::jsonb
              ) AS existencias
       FROM prendas p
       LEFT JOIN prenda_colores pc
         ON pc.id_prenda = p.id_prenda AND pc.activo = TRUE
       LEFT JOIN colores c ON c.id_color = pc.id_color AND c.activo = TRUE
       WHERE p.activa = TRUE
       GROUP BY p.id_prenda
       ORDER BY p.codigo`,
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
});

router.get("/:codigo", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT p.codigo AS id,
              p.nombre,
              p.categoria,
              p.precio_detal AS "precioDetal",
              p.precio_mayor AS "precioMayor",
              COALESCE(jsonb_object_agg(c.codigo, pc.imagen_url)
                FILTER (WHERE c.codigo IS NOT NULL), '{}'::jsonb) AS imagenes
       FROM prendas p
       LEFT JOIN prenda_colores pc
         ON pc.id_prenda = p.id_prenda AND pc.activo = TRUE
       LEFT JOIN colores c ON c.id_color = pc.id_color AND c.activo = TRUE
       WHERE p.codigo = $1 AND p.activa = TRUE
       GROUP BY p.id_prenda`,
      [req.params.codigo],
    );
    if (!result.rowCount) return res.status(404).json({ error: "Prenda no encontrada." });
    return res.json(result.rows[0]);
  } catch (error) {
    return next(error);
  }
});

router.post("/", authenticate, admins, async (req, res, next) => {
  const { codigo, nombre, categoria = "dama", precio_detal: price } = req.body || {};
  const precio = Number(price);
  if (
    !/^[a-z0-9_]{3,30}$/i.test(String(codigo || ""))
    || !String(nombre || "").trim()
    || !Number.isFinite(precio)
    || precio < 0
  ) {
    return res.status(400).json({ error: "Los datos de la prenda no son válidos." });
  }
  try {
    const result = await pool.query(
      `INSERT INTO prendas (codigo, nombre, categoria, precio_detal)
       VALUES ($1, $2, $3, $4)
       RETURNING codigo AS id, nombre, categoria, precio_detal AS "precioDetal"`,
      [String(codigo).trim(), String(nombre).trim(), String(categoria).trim(), precio],
    );
    return res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ error: "Ya existe una prenda con ese código." });
    }
    return next(error);
  }
});

router.patch("/:codigo/stock", authenticate, admins, async (req, res, next) => {
  const { color, stock, motivo = "Ajuste manual" } = req.body || {};
  const quantity = Number(stock);
  if (!/^[a-z0-9_]{2,40}$/i.test(String(color || "")) || !Number.isInteger(quantity) || quantity < 0) {
    return res.status(400).json({ error: "El color o el stock no son válidos." });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const current = await client.query(
      `SELECT p.id_prenda, c.id_color, pc.stock
       FROM prendas p
       JOIN prenda_colores pc ON pc.id_prenda = p.id_prenda
       JOIN colores c ON c.id_color = pc.id_color
       WHERE p.codigo = $1 AND c.codigo = $2
       FOR UPDATE OF pc`,
      [req.params.codigo, color],
    );
    if (!current.rowCount) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "No existe esa variante de prenda." });
    }
    const variant = current.rows[0];
    await client.query(
      `UPDATE prenda_colores
       SET stock = $3, actualizado_en = NOW()
       WHERE id_prenda = $1 AND id_color = $2`,
      [variant.id_prenda, variant.id_color, quantity],
    );
    await client.query(
      `INSERT INTO movimientos_stock
         (id_prenda, id_color, tipo, cambio, stock_anterior, stock_nuevo, motivo, cambiado_por)
       VALUES ($1, $2, 'ajuste_manual', $3, $4, $5, $6, $7)`,
      [
        variant.id_prenda,
        variant.id_color,
        quantity - variant.stock,
        variant.stock,
        quantity,
        String(motivo).slice(0, 500),
        req.user.id,
      ],
    );
    await client.query("COMMIT");
    return res.json({ codigo: req.params.codigo, color, stock: quantity });
  } catch (error) {
    if (client) await client.query("ROLLBACK");
    return next(error);
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
