const pool = require("./db");

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

/** Ejecuta `tarea(client)` dentro de una transacción y la revierte si falla. */
async function transaccion(tarea) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const resultado = await tarea(client);
    await client.query("COMMIT");
    return resultado;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { httpError, transaccion };
