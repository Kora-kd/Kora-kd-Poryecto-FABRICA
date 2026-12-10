const express = require("express");
const pool = require("../config/db");

const router = express.Router();

function validId(value) {
  return /^[0-9]{1,10}$/.test(String(value));
}

router.get("/", async (req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT id_estado AS id, nombre, iso_3166_2 AS codigo FROM venezuela_estados ORDER BY nombre",
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
});

router.get("/estados/:id/municipios", async (req, res, next) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "El estado no es válido." });
  try {
    const result = await pool.query(
      `SELECT id_municipio AS id, nombre
       FROM venezuela_municipios WHERE id_estado = $1 ORDER BY nombre`,
      [Number(req.params.id)],
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
});

router.get("/estados/:id/ciudades", async (req, res, next) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "El estado no es válido." });
  try {
    const result = await pool.query(
      `SELECT id_ciudad AS id, nombre, es_capital AS "esCapital"
       FROM venezuela_ciudades WHERE id_estado = $1 ORDER BY nombre`,
      [Number(req.params.id)],
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
});

router.get("/municipios/:id/parroquias", async (req, res, next) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "El municipio no es válido." });
  try {
    const result = await pool.query(
      `SELECT id_parroquia AS id, nombre
       FROM venezuela_parroquias WHERE id_municipio = $1 ORDER BY nombre`,
      [Number(req.params.id)],
    );
    return res.json(result.rows);
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
