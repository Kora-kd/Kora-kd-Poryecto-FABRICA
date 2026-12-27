const pool = require("../config/db");

const PLACEHOLDER_IMAGE = "/img/catalogo-sin-imagen.svg";
const MAX_STOCK = 10_000_000;

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function idDesdeRuta(value) {
  const match = String(value || "").match(/^(?:prenda_)?([1-9]\d*)$/i);
  if (!match) throw httpError(404, "Prenda no encontrada.");
  const id = Number(match[1]);
  if (!Number.isSafeInteger(id)) throw httpError(404, "Prenda no encontrada.");
  return id;
}

function colorSlug(name) {
  return String(name).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function numberField(value, label, { integer = false, min = 0, max = 99_999_999 } = {}) {
  const parsed = typeof value === "string" && value.trim() ? Number(value) : value;
  if (
    typeof parsed !== "number" || !Number.isFinite(parsed)
    || parsed < min || parsed > max || (integer && !Number.isInteger(parsed))
  ) {
    throw httpError(400, `${label} no es válido.`);
  }
  return integer ? parsed : Math.round(parsed * 100) / 100;
}

function parseColors(value, required) {
  if (value === undefined && !required) return null;
  if (!Array.isArray(value) || value.length < 1 || value.length > 40) {
    throw httpError(400, "Indica entre 1 y 40 colores para la prenda.");
  }
  const seen = new Set();
  return value.map(entry => {
    const rawId = entry?.id_color ?? entry?.id;
    const idColor = numberField(rawId, "El color", { integer: true, min: 1, max: 2_147_483_647 });
    if (seen.has(idColor)) throw httpError(400, "No repitas colores en la misma prenda.");
    seen.add(idColor);
    return {
      id_color: idColor,
      stock: numberField(entry.stock ?? 0, "El stock", { integer: true, max: MAX_STOCK }),
    };
  });
}

function parseFields(body, partial = false) {
  const fields = {};
  const name = body.nombre;
  if (!partial || name !== undefined) {
    if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 120) {
      throw httpError(400, "El nombre debe tener entre 2 y 120 caracteres.");
    }
    fields.nombre = name.trim();
  }

  if (!partial || body.descripcion !== undefined) {
    if (body.descripcion !== undefined && typeof body.descripcion !== "string") {
      throw httpError(400, "La descripción no es válida.");
    }
    const description = String(body.descripcion || "").trim();
    if (description.length > 5000) throw httpError(400, "La descripción supera el máximo permitido.");
    fields.descripcion = description || null;
  }

  const category = body.id_categoria ?? body.categoria;
  if (!partial || category !== undefined) {
    if (
      (typeof category !== "string" && typeof category !== "number")
      || String(category).trim().length === 0
    ) {
      throw httpError(400, "Selecciona una categoría válida.");
    }
    fields.category = String(category).trim();
  }

  const detailPrice = body.precio_detal_usd ?? body.precio_detal;
  if (!partial || detailPrice !== undefined) {
    fields.detailPrice = numberField(detailPrice, "El precio al detal");
  }
  const wholesalePrice = body.precio_mayor_usd ?? body.precio_mayor;
  if (!partial || wholesalePrice !== undefined) {
    fields.wholesalePrice = numberField(wholesalePrice, "El precio al mayor");
  }
  if (
    fields.detailPrice !== undefined
    && fields.wholesalePrice !== undefined
    && fields.wholesalePrice > fields.detailPrice
  ) {
    throw httpError(400, "El precio al mayor no puede ser mayor que el precio al detal.");
  }

  const minimum = body.minimo_mayor_n;
  if (!partial || minimum !== undefined) {
    fields.wholesaleMinimum = numberField(minimum ?? 1, "La cantidad mínima al mayor", {
      integer: true,
      min: 1,
      max: 2_147_483_647,
    });
  }

  if (body.activa !== undefined) {
    if (typeof body.activa !== "boolean") throw httpError(400, "El estado de publicación no es válido.");
    fields.active = body.activa;
  } else if (!partial) {
    fields.active = false;
  }

  return fields;
}

async function findCategory(db, value) {
  const numeric = /^[1-9]\d*$/.test(value);
  const result = await db.query(
    `SELECT id_categoria FROM categorias
     WHERE activa AND ${numeric ? "id_categoria = $1" : "lower(nombre_categoria) = lower($1)"}`,
    [numeric ? Number(value) : value],
  );
  if (!result.rowCount) throw httpError(400, "La categoría no existe o está inactiva.");
  return result.rows[0].id_categoria;
}

async function loadRow(db, id, includeInactive = false) {
  const result = await db.query(
    `SELECT p.id_prenda, p.nombre_prenda, p.descripcion,
            p.precio_detal_usd, p.precio_mayor_usd, p.minimo_mayor_n, p.activa,
            c.id_categoria, c.nombre_categoria,
            COALESCE(
              jsonb_agg(jsonb_build_object(
                'id_prenda_color', pc.id_prenda_color,
                'id_color', color.id_color,
                'nombre_color', color.nombre_color,
                'codigo_hex', color.codigo_hex,
                'stock', pc.stock
              ) ORDER BY lower(color.nombre_color), color.id_color)
              FILTER (WHERE color.id_color IS NOT NULL),
              '[]'::jsonb
            ) AS colores
     FROM prendas p
     JOIN categorias c ON c.id_categoria = p.id_categoria
     LEFT JOIN prenda_colores pc ON pc.id_prenda = p.id_prenda
     LEFT JOIN colores color ON color.id_color = pc.id_color
     WHERE p.id_prenda = $1 AND ($2::boolean OR p.activa)
     GROUP BY p.id_prenda, c.id_categoria`,
    [id, includeInactive],
  );
  if (!result.rowCount) throw httpError(404, "Prenda no encontrada.");
  return result.rows[0];
}

function productDto(row) {
  const id = `prenda_${row.id_prenda}`;
  const variants = row.colores.map((entry, index) => {
    const color = colorSlug(entry.nombre_color);
    const image = PLACEHOLDER_IMAGE;
    return {
      id: null,
      id_prenda_color: entry.id_prenda_color,
      id_color: entry.id_color,
      nombre: entry.nombre_color,
      color,
      hex: entry.codigo_hex || "#D8C8CF",
      imagen: image,
      miniatura: image,
      imagenes: [image],
      predeterminada: index === 0,
      capas: {},
      tallas: { UNICA: entry.stock },
      stock: entry.stock,
    };
  });
  const images = Object.fromEntries(variants.map(variant => [variant.color, PLACEHOLDER_IMAGE]));
  const stockByColor = Object.fromEntries(variants.map(variant => [variant.color, variant.stock]));
  const active = Boolean(row.activa);

  return {
    id,
    codigo: id,
    id_prenda: row.id_prenda,
    nombre: row.nombre_prenda,
    descripcion: row.descripcion || "",
    categoria: row.nombre_categoria,
    id_categoria: row.id_categoria,
    precioDetal: Number(row.precio_detal_usd),
    precioMayor: Number(row.precio_mayor_usd),
    precio_detal: Number(row.precio_detal_usd),
    precio_mayor: Number(row.precio_mayor_usd),
    minimoMayorN: row.minimo_mayor_n,
    minimo_mayor_n: row.minimo_mayor_n,
    activa: active,
    estado: active ? "publicada" : "borrador",
    destacada: false,
    permiteEncargo: false,
    permite_encargo: false,
    imagen: PLACEHOLDER_IMAGE,
    miniatura: PLACEHOLDER_IMAGE,
    imagenes: images,
    existencias: stockByColor,
    variantes: variants,
    tallas: ["UNICA"],
    capas: [],
    colores: row.colores,
    placeholder: PLACEHOLDER_IMAGE,
  };
}

async function withTransaction(task) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await task(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function recordAudit(db, userId, action, idPrenda, details) {
  await db.query(
    `INSERT INTO bitacora_sistema
       (id_usuario, modulo, accion, entidad_afectada, id_registro_afectado, detalle_cambio)
     VALUES ($1, 'CATALOGO', $2, 'prendas', $3, $4)`,
    [userId, action, idPrenda, JSON.stringify(details)],
  );
}

async function setStock(db, idPrenda, entry, userId, reason) {
  const color = await db.query(
    "SELECT id_color FROM colores WHERE id_color = $1",
    [entry.id_color],
  );
  if (!color.rowCount) throw httpError(400, "Uno de los colores no existe.");

  const existing = await db.query(
    `SELECT id_prenda_color, stock FROM prenda_colores
     WHERE id_prenda = $1 AND id_color = $2 FOR UPDATE`,
    [idPrenda, entry.id_color],
  );
  let idPrendaColor;
  let previousStock;
  if (!existing.rowCount) {
    const inserted = await db.query(
      `INSERT INTO prenda_colores (id_prenda, id_color, stock)
       VALUES ($1, $2, $3) RETURNING id_prenda_color`,
      [idPrenda, entry.id_color, entry.stock],
    );
    idPrendaColor = inserted.rows[0].id_prenda_color;
    previousStock = 0;
  } else {
    idPrendaColor = existing.rows[0].id_prenda_color;
    previousStock = existing.rows[0].stock;
    if (previousStock === entry.stock) return false;
    await db.query(
      "UPDATE prenda_colores SET stock = $2 WHERE id_prenda_color = $1",
      [idPrendaColor, entry.stock],
    );
  }

  if (entry.stock > previousStock) {
    await db.query(
      `INSERT INTO movimientos_inventario
         (id_prenda_color, id_usuario, tipo_movimiento, cantidad,
          stock_anterior, stock_nuevo, motivo)
       VALUES ($1, $2, 'ENTRADA', $3, $4, $5, $6)`,
      [idPrendaColor, userId, entry.stock - previousStock, previousStock, entry.stock, reason],
    );
  } else if (entry.stock < previousStock) {
    await db.query(
      `INSERT INTO movimientos_inventario
         (id_prenda_color, id_usuario, tipo_movimiento, cantidad,
          stock_anterior, stock_nuevo, motivo)
       VALUES ($1, $2, 'AJUSTE', $3, $4, $5, $6)`,
      [idPrendaColor, userId, previousStock - entry.stock, previousStock, entry.stock, reason],
    );
  }
  return true;
}

async function list({ includeInactive = false } = {}) {
  const result = await pool.query(
    `SELECT p.id_prenda, p.nombre_prenda, p.descripcion,
            p.precio_detal_usd, p.precio_mayor_usd, p.minimo_mayor_n, p.activa,
            c.id_categoria, c.nombre_categoria,
            COALESCE(
              jsonb_agg(jsonb_build_object(
                'id_prenda_color', pc.id_prenda_color,
                'id_color', color.id_color,
                'nombre_color', color.nombre_color,
                'codigo_hex', color.codigo_hex,
                'stock', pc.stock
              ) ORDER BY lower(color.nombre_color), color.id_color)
              FILTER (WHERE color.id_color IS NOT NULL),
              '[]'::jsonb
            ) AS colores
     FROM prendas p
     JOIN categorias c ON c.id_categoria = p.id_categoria
     LEFT JOIN prenda_colores pc ON pc.id_prenda = p.id_prenda
     LEFT JOIN colores color ON color.id_color = pc.id_color
     WHERE ($1::boolean OR p.activa)
     GROUP BY p.id_prenda, c.id_categoria
     ORDER BY p.id_prenda DESC`,
    [includeInactive],
  );
  return result.rows.map(productDto);
}

async function get(value, { includeInactive = false } = {}) {
  return productDto(await loadRow(pool, idDesdeRuta(value), includeInactive));
}

async function options() {
  const [categories, colors] = await Promise.all([
    pool.query(
      "SELECT id_categoria, nombre_categoria FROM categorias WHERE activa ORDER BY nombre_categoria",
    ),
    pool.query(
      "SELECT id_color, nombre_color, codigo_hex FROM colores ORDER BY nombre_color",
    ),
  ]);
  return {
    categorias: categories.rows,
    colores: colors.rows.map(color => ({ ...color, codigo: colorSlug(color.nombre_color) })),
  };
}

async function create(body, userId) {
  const fields = parseFields(body);
  const colors = parseColors(body.colores ?? body.variantes, true);
  return withTransaction(async client => {
    const categoryId = await findCategory(client, fields.category);
    const inserted = await client.query(
      `INSERT INTO prendas
         (id_categoria, nombre_prenda, descripcion, precio_detal_usd,
          precio_mayor_usd, minimo_mayor_n, activa)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id_prenda`,
      [
        categoryId,
        fields.nombre,
        fields.descripcion,
        fields.detailPrice,
        fields.wholesalePrice,
        fields.wholesaleMinimum,
        fields.active,
      ],
    );
    const idPrenda = inserted.rows[0].id_prenda;
    for (const entry of colors) {
      await setStock(client, idPrenda, entry, userId, "Stock inicial de catálogo");
    }
    await recordAudit(client, userId, "ALTA PRENDA", idPrenda, {
      nombre: fields.nombre,
      id_categoria: categoryId,
      colores: colors.length,
      activa: fields.active,
    });
    return productDto(await loadRow(client, idPrenda, true));
  });
}

async function update(value, body, userId) {
  const idPrenda = idDesdeRuta(value);
  const fields = parseFields(body, true);
  const colors = parseColors(body.colores, false);
  if (!Object.keys(fields).length && colors === null) {
    throw httpError(400, "No se recibieron cambios para guardar.");
  }

  return withTransaction(async client => {
    const current = await client.query(
      "SELECT id_prenda, precio_detal_usd, precio_mayor_usd FROM prendas WHERE id_prenda = $1 FOR UPDATE",
      [idPrenda],
    );
    if (!current.rowCount) throw httpError(404, "Prenda no encontrada.");
    const nextDetail = fields.detailPrice ?? Number(current.rows[0].precio_detal_usd);
    const nextWholesale = fields.wholesalePrice ?? Number(current.rows[0].precio_mayor_usd);
    if (nextWholesale > nextDetail) {
      throw httpError(400, "El precio al mayor no puede ser mayor que el precio al detal.");
    }
    const assignments = [];
    const values = [];
    const set = (column, value) => {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    };
    if (fields.category !== undefined) set("id_categoria", await findCategory(client, fields.category));
    if (fields.nombre !== undefined) set("nombre_prenda", fields.nombre);
    if (fields.descripcion !== undefined) set("descripcion", fields.descripcion);
    if (fields.detailPrice !== undefined) set("precio_detal_usd", fields.detailPrice);
    if (fields.wholesalePrice !== undefined) set("precio_mayor_usd", fields.wholesalePrice);
    if (fields.wholesaleMinimum !== undefined) set("minimo_mayor_n", fields.wholesaleMinimum);
    if (fields.active !== undefined) set("activa", fields.active);
    if (assignments.length) {
      values.push(idPrenda);
      await client.query(
        `UPDATE prendas SET ${assignments.join(", ")} WHERE id_prenda = $${values.length}`,
        values,
      );
    }
    let updatedColors = 0;
    if (colors) {
      for (const entry of colors) {
        if (await setStock(client, idPrenda, entry, userId, "Ajuste de inventario")) updatedColors += 1;
      }
    }
    await recordAudit(client, userId, "ACTUALIZAR PRENDA", idPrenda, {
      campos: Object.keys(fields),
      ajustesInventario: updatedColors,
    });
    return productDto(await loadRow(client, idPrenda, true));
  });
}

async function adjustStock(value, body, userId) {
  const idPrenda = idDesdeRuta(value);
  const rawColor = body.id_color ?? body.color;
  const stock = numberField(body.stock, "El stock", { integer: true, max: MAX_STOCK });
  let idColor = /^[1-9]\d*$/.test(String(rawColor || "")) ? Number(rawColor) : null;
  if (!idColor && typeof rawColor === "string") {
    const { rows } = await pool.query("SELECT id_color, nombre_color FROM colores");
    const slug = colorSlug(rawColor);
    idColor = rows.find(color => colorSlug(color.nombre_color) === slug)?.id_color || null;
  }
  if (!Number.isSafeInteger(idColor) || idColor < 1) throw httpError(400, "El color no existe.");
  const entries = [{ id_color: idColor, stock }];
  const reason = typeof body.motivo === "string" && body.motivo.trim()
    ? body.motivo.trim().slice(0, 255)
    : "Ajuste de inventario";
  return withTransaction(async client => {
    const product = await client.query(
      "SELECT id_prenda FROM prendas WHERE id_prenda = $1 FOR UPDATE",
      [idPrenda],
    );
    if (!product.rowCount) throw httpError(404, "Prenda no encontrada.");
    await setStock(client, idPrenda, entries[0], userId, reason);
    await recordAudit(client, userId, "AJUSTAR INVENTARIO", idPrenda, {
      id_color: entries[0].id_color,
      stock: entries[0].stock,
      motivo: reason,
    });
    return productDto(await loadRow(client, idPrenda, true));
  });
}

module.exports = {
  PLACEHOLDER_IMAGE,
  idDesdeRuta,
  colorSlug,
  productDto,
  list,
  get,
  options,
  create,
  update,
  adjustStock,
};
