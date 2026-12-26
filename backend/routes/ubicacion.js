const express = require("express");
const pool = require("../config/db");

const router = express.Router();

const MAX_INT4 = 2_147_483_647;

function parsePositiveInt(value) {
  const raw = String(value || "");
  if (!/^[1-9][0-9]{0,9}$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed <= MAX_INT4 ? parsed : null;
}

router.get("/", async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id_estado AS id, estado AS nombre, iso_3166_2 AS codigo
       FROM estados
       ORDER BY estado`,
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
});

router.get("/estados/:id/municipios", async (req, res, next) => {
  const estadoId = parsePositiveInt(req.params.id);
  if (!estadoId) return res.status(400).json({ error: "El estado no es válido." });
  try {
    const result = await pool.query(
      `SELECT id_municipio AS id, municipio AS nombre
       FROM municipios
       WHERE id_estado = $1
       ORDER BY municipio`,
      [estadoId],
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
});

router.get("/estados/:id/ciudades", async (req, res, next) => {
  const estadoId = parsePositiveInt(req.params.id);
  if (!estadoId) return res.status(400).json({ error: "El estado no es válido." });
  try {
    const result = await pool.query(
      `SELECT id_ciudad AS id, ciudad AS nombre, capital AS "esCapital"
       FROM ciudades
       WHERE id_estado = $1
       ORDER BY ciudad`,
      [estadoId],
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
});

router.get("/municipios/:id/parroquias", async (req, res, next) => {
  const municipioId = parsePositiveInt(req.params.id);
  if (!municipioId) return res.status(400).json({ error: "El municipio no es válido." });
  try {
    const result = await pool.query(
      `SELECT id_parroquia AS id, parroquia AS nombre
       FROM parroquias
       WHERE id_municipio = $1
       ORDER BY parroquia`,
      [municipioId],
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
