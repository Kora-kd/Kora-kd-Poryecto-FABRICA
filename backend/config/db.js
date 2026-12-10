const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  throw new Error("Falta DATABASE_URL en la configuración del backend.");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: true } : false,
});

pool.on("error", error => {
  console.error("Error inesperado en el pool PostgreSQL:", error);
});

module.exports = pool;
