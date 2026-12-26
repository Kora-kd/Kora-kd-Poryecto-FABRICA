# Bodyloveu

Tienda virtual de vestidos con catálogo, gestión de inventario por `Prenda + Color` (talla única), carrito con regla mayorista editable (`minimo_mayor_n`), tasa BCV automática, pedidos, pagos, notas de entrega, consultas/sugerencias de color y bitácora de auditoría sobre **`bodyloveu_db` (PostgreSQL 19)**.

---

## Arquitectura monorepo

El repositorio opera como monorepo con backend y frontend integrados bajo el mismo origen (`http://localhost:3000`), más servicios auxiliares aislados:

| Directorio / Servicio | Rol en el sistema | Puerto / Estado |
|---|---|---|
| `backend/` | API REST en Node.js + Express (`backend/app.js`) conectada a `bodyloveu_db` (`pg`). Sirve también los archivos estáticos de `frontend/`. | `:3000` (activo) |
| `frontend/` | Aplicación web MPA (HTML, CSS en `css/`, lógica en `js/`, cliente REST en `api/apiClient.js`, medios en `img/`). | Servido por `backend/` en `:3000` |
| `database/` | Esquema canónico [`database/bodyloveu_db_canonico.sql`](database/bodyloveu_db_canonico.sql) (25 tablas de dominio `INT IDENTITY` + 4 tablas territoriales preservadas: `estados`, `municipios`, `parroquias`, `ciudades`). Los scripts `01`–`10` se conservan marcados como **legados** en [`database/README.md`](database/README.md). | Esquema oficial `bodyloveu_db` |
| `APIBs` *(externo)* | Servicio `rapanuti/APIBs` para consulta oficial de tasa USD/VES del BCV. | `:8000` (externo; con respaldo automático en BD) |
| `procesador/` | Servicio interno en Python (FastAPI) para personalización fotográfica heredada. Se mantiene intacto e independiente del catálogo aprobado. | `:8090` (opcional / heredado) |
| `aislada/` | Copias archivadas de carpetas heredadas (`BodyLoveU.*`); no se importan ni ejecutan. | Archivado |
| `storage/`, `assets-raw/`, `docs/`, `Maquetado/` | Medios locales no versionados, recursos gráficos y documentación de apoyo. | Soporte |

---

## Roles canónicos y alias de interfaz (UI)

El esquema aprobado `bodyloveu_db` define **4 roles canónicos** en la tabla `roles`. Para no romper rutas ni vistas HTML existentes, tanto el backend (`backend/services/roleService.js`) como el frontend (`frontend/js/auth.js`, `window.bodyloveuRoles`) normalizan bidireccionalmente los roles canónicos y sus alias históricos:

| Rol canónico (`bodyloveu_db`) | Nivel | Alias en UI / legado | Vista(s) principal(es) | Alcance funcional |
|---|---|---|---|---|
| `root` | 1 | `superadministrador` | `super-administrador.html` (acceso total a todos los paneles) | Control total, tasa BCV, bitácora (`GET /api/bitacora`), pedidos, notas y bandeja completa de sugerencias. |
| `administrador` | 2 | `administradora` *(y gestión en `asesora.html`)* | `administradora.html`, `admin-producto.html`, `asesora.html` | Catálogo, precios detal/mayor (`minimo_mayor_n`), confirmación de pagos, descuento de stock, notas de entrega y respuesta a sugerencias. |
| `almacenista` | 3 | `almacenista` | `index.html` (inventario `Prenda + Color`) | Gestión de inventario por `Prenda + Color` y envío/consulta de sus propias sugerencias de color. |
| `usuario_normal` | 4 | `cliente` | `index.html`, `producto.html`, `carrito.html`, `cliente.html`, `nota-entrega.html` | Registro/perfil, carrito, pedidos propios, consulta de sus notas de entrega y envío de sugerencias de color. |

> **Nota sobre rutas conservadas:** `asesora.html` mantiene su nombre de archivo para compatibilidad de enlaces, pero está etiquetada como **Gestión de pedidos** y autorizada para `administrador` y `root` (el rol `asesora` no existe en `bodyloveu_db`).

---

## Reglas técnicas clave (validadas contra `bodyloveu_db`)

- **Tasa BCV automática (`backend/services/bcvService.js`):**
  1. Consulta `GET http://127.0.0.1:8000/api/v1/rate` (`APIBS_URL`, timeout configurable vía `APIBS_TIMEOUT_MS`).
  2. Si `APIBs` responde con una tasa válida (`rate > 0` y `effective_date`), la persiste automáticamente de forma idempotente en `tasas_cambio_bcv` (`activa = TRUE`).
  3. Si `APIBs` no está disponible, utiliza automáticamente el último registro válido de `tasas_cambio_bcv` (`obsoleta: true`).
  4. **Prohibido el ajuste manual** de la tasa desde UI o API.
- **Autenticación y contraseñas:** Triple MD5 sin sal (`MD5(MD5(MD5(password)))`, `usuarios.contrasena_hash CHAR(32)`) encapsulado en `backend/services/passwordService.js`. Los tokens Bearer opacos se gestionan en memoria (`backend/services/sessionService.js`), ya que `bodyloveu_db` no define tabla de sesiones.
- **Catálogo e inventario:** Talla única, stock por `prenda_colores` (`Prenda + Color`), `precio_mayor_usd <= precio_detal_usd` y mínimo mayorista editable (`prendas.minimo_mayor_n`).
- **Módulos validados contra `bodyloveu_db`:** Auth/perfil, ubicación territorial (`estados`, `municipios`, `parroquias`, `ciudades`), tasa BCV, catálogo/inventario, pedidos + `transacciones` + `movimientos_inventario`, `nota_entrega` (+ detalles, pagos y auditoría), `consultas_clientes` (sugerencias de color) y `bitacora_sistema`.

---

## Arranque

1. **Configurar variables de entorno:**
   - Copia `backend/.env.example` a `backend/.env` (no se versiona en Git).
   - Apunta `DATABASE_URL` a la base aprobada `bodyloveu_db` en PostgreSQL 19.
   - Mantén `PORT=3000` y `APIBS_URL=http://127.0.0.1:8000`.
   - **No ejecutes** los scripts legados `database/01_*.sql` a `database/10_*.sql` sobre `bodyloveu_db` (usa `database/bodyloveu_db_canonico.sql` como referencia oficial).

2. **Instalar dependencias e iniciar backend + frontend:**
   ```bash
   cd backend
   npm install
   npm start
   ```
   Abre `http://localhost:3000`. El backend entrega el frontend y la API bajo el mismo origen.

3. **Servicios auxiliares (opcionales según necesidad):**
   - **APIBs (`:8000`):** si está activo en `http://127.0.0.1:8000`, `GET /api/tasa/bcv` sincroniza en tiempo real y actualiza `tasas_cambio_bcv`; si está detenido, el sistema opera con el respaldo automático en BD.
   - **Procesador de imágenes heredado (`:8090`):** solo necesario para el módulo legado de personalización fotográfica (`python procesador/iniciar.py`).

---

## Pruebas

### Suite activa (`bodyloveu_db`)
Desde `backend/`:
```bash
npm test
```
Ejecuta de forma secuencial (`--test-concurrency=1`) las pruebas alineadas a `bodyloveu_db`:
- `test/passwordService.test.js`
- `test/bcvService.test.js`
- `test/catalogo.test.js`
- `test/fase1.test.js`
- `test/pedidos.test.js`
- `test/notas.test.js`
- `test/sugerenciasColor.test.js`

### Suite legada (personalización fotográfica)
Desde `backend/`:
```bash
npm run test:legado
```
Ejecuta únicamente `test/personalizacion.test.js` (dependiente del esquema heredado de `database/10_modulo_personalizacion.sql`).

### Pruebas del procesador de imágenes (`procesador/`)
Desde `procesador/` (usando su entorno virtual `.venv`):
```bash
.venv\Scripts\pytest
```

---

## Personalización heredada

La documentación del módulo anterior de personalización de fotografías se conserva en `docs/personalizacion/`:

- [Diagnóstico y plan](docs/personalizacion/01-diagnostico-y-plan.md)
- [Instalación, despliegue y reversión](docs/personalizacion/02-instalacion-y-reversion.md)
- [API](docs/personalizacion/03-api.md)
- [Manual de la administradora](docs/personalizacion/04-manual-administradora.md)
- [Verificación y limitaciones](docs/personalizacion/05-verificacion-y-limitaciones.md)
