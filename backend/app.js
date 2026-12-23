require("dotenv").config({ path: require("node:path").join(__dirname, ".env") });

const cors = require("cors");
const express = require("express");
const path = require("node:path");
const pool = require("./config/db");
const authRoutes = require("./routes/auth");
const adminProductRoutes = require("./routes/adminProductos");
const auditRoutes = require("./routes/bitacora");
const notesRoutes = require("./routes/notas");
const orderRoutes = require("./routes/pedidos");
const garmentRoutes = require("./routes/prendas");
const colorSuggestionRoutes = require("./routes/sugerenciasColor");
const locationRoutes = require("./routes/ubicacion");
const bitacora = require("./middlewares/bitacora");
const { medios } = require("./services/almacenamiento");
const trabajos = require("./services/trabajos");
const { authenticate, authorizeRoles } = require("./middlewares/authRol");
const { getBcvRate, setManualBcvRate } = require("./services/bcvService");

const app = express();
const frontendRoot = path.resolve(__dirname, "..", "frontend");
const allowedOrigins = new Set(
  (process.env.FRONTEND_ORIGINS || [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
    "http://localhost:5500",
    "http://127.0.0.1:5500",
  ].join(","))
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean),
);

app.disable("x-powered-by");
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    const error = new Error("Origen no autorizado.");
    error.status = 403;
    return callback(error);
  },
  allowedHeaders: ["Content-Type", "Authorization"],
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  credentials: true,
}));
app.use(express.json({ limit: "1mb" }));
app.use("/api", bitacora);

app.get("/api/health", async (req, res, next) => {
  try {
    await pool.query("SELECT 1");
    return res.json({ estado: "ok", baseDatos: "conectada" });
  } catch (error) {
    error.status = 503;
    return next(error);
  }
});

app.get("/api/tasa/bcv", async (req, res, next) => {
  try {
    return res.json(await getBcvRate());
  } catch (error) {
    return next(error);
  }
});

app.put(
  "/api/tasa/bcv",
  authenticate,
  authorizeRoles("administradora", "superadministrador"),
  async (req, res, next) => {
    try {
      const resultado = await setManualBcvRate({
        tasa: req.body?.tasa,
        fechaTasa: req.body?.fecha_tasa,
        usuarioId: req.user?.id,
      });
      return res.json(resultado);
    } catch (error) {
      return next(error);
    }
  },
);

// El cliente del navegador vive en frontend/api y comparte prefijo con la API.
app.get("/api/apiClient.js", (req, res) => res.sendFile(path.join(frontendRoot, "api", "apiClient.js")));

app.use("/api/auth", authRoutes);
app.use("/api/admin", adminProductRoutes);
app.use("/api/bitacora", auditRoutes);
app.use("/api/prendas", garmentRoutes);
app.use("/api/sugerencias-color", colorSuggestionRoutes);
app.use("/api/pedidos", orderRoutes);
app.use("/api/notas", notesRoutes);
app.use("/api/ubicacion", locationRoutes);

app.use("/api", (req, res) => {
  res.status(404).json({ error: "Ruta API no encontrada." });
});
app.use("/media", medios);
app.use(express.static(frontendRoot, { index: "index.html" }));
app.use((req, res) => {
  res.status(404).send("Página no encontrada.");
});
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (!error.status || error.status >= 500) {
    console.error("Error en el servidor:", error);
  }
  if (error.type === "entity.too.large") error.message = "El archivo supera el tamaño permitido.";
  const status = Number.isInteger(error.status) ? error.status : 500;
  return res.status(status).json({
    error: status < 500 ? error.message : "Error interno del servidor.",
  });
});

if (require.main === module) {
  const port = Number.parseInt(process.env.PORT || "3000", 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT debe ser un puerto válido.");
  }
  if (!process.env.PROCESADOR_TOKEN) {
    console.warn("Falta PROCESADOR_TOKEN: la tienda funciona, pero no se podrán procesar imágenes.");
  }
  const server = app.listen(port, () => {
    console.log(`Bodyloveu disponible en http://localhost:${port}`);
  });
  trabajos.iniciar();
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, async () => {
      server.close();
      server.closeIdleConnections();
      await trabajos.detener(); // Termina la imagen en curso.
      await pool.end();
    });
  }
}

module.exports = app;
