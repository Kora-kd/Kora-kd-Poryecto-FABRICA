<div align="center">

# Bodyloveu

**Plataforma web de tienda de vestidos, inventario y gestión operativa sobre `bodyloveu_db` (PostgreSQL).**

*Viste como te sientes. Ama tu cuerpo.*

[![Node.js](https://img.shields.io/badge/Node.js_%3E%3D18-Express_4-3B1A2A?style=flat-square&logo=node.js&logoColor=white)](backend/package.json)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-bodyloveu__db_(29_tablas)-8E1046?style=flat-square&logo=postgresql&logoColor=white)](database/bodyloveu_db_canonico.sql)
[![Acceso a datos](https://img.shields.io/badge/Datos-pg_parametrizado_(sin_ORM)-6A2C46?style=flat-square)](backend/config/db.js)
[![Tasa BCV](https://img.shields.io/badge/Tasa_BCV-APIBs_%2B_tasas__cambio__bcv-FC4C94?style=flat-square)](backend/services/bcvService.js)

[Vista previa](#vista-previa) · [Arquitectura](#arquitectura-del-monorepo) · [Roles y vistas](#roles-canónicos-y-vistas) · [API real](#endpoints-de-la-api) · [Arranque](#arranque-desde-la-raíz) · [Pruebas](#pruebas)

</div>

---

## Vista previa

<div align="center">
  <img src="Maquetado/escritorio/captura-index.png" alt="Vista previa de la tienda Bodyloveu" width="88%">
  <br>
  <sub><em>Portada y catálogo de Bodyloveu — selección por prenda y color (talla única), precios en USD y referencia automática en bolívares vía tasa BCV.</em></sub>
</div>

---

## Qué hace el sistema hoy

| Área | Capacidades implementadas en el repositorio |
|---|---|
| **Catálogo y compra (`frontend/` + `/api/prendas`, `/api/pedidos`, `/api/ubicacion`)** | Catálogo por **Prenda + Color** (talla única), cálculo automático de precio al detal vs. al mayor (`minimo_mayor_n` combinando colores), referencia en bolívares con tasa BCV, cascada territorial de Venezuela (`estados`, `municipios`, `parroquias`, `ciudades`), Pago Móvil y Binance, seguimiento de pedidos y coordinación por WhatsApp. |
| **Inventario (`almacenista.html` + `/api/prendas/inventario`, `PATCH /api/prendas/:codigo/stock`)** | Vista dedicada para existencias por `Prenda + Color`, filtros de stock bajo/agotado y ajuste con motivo registrado en `movimientos_inventario` y `bitacora_sistema`. |
| **Administración y pedidos (`administradora.html`, `admin-producto.html`, `asesora.html`)** | Alta y edición de prendas y precios (`precio_mayor_usd <= precio_detal_usd`), publicación/retiro, consulta del equipo operativo, confirmación/cancelación de pedidos con descuento atómico de stock, emisión de notas de entrega (`/api/notas`) y respuesta a sugerencias de color (`consultas_clientes`). |
| **Super administración (`super-administrador.html` + `/api/usuarios`, `/api/bitacora`)** | Gestión real de usuarios sobre `usuarios`, `roles` y `telefonos_usuario` (alta con triple MD5, cambio entre los 4 roles canónicos, activar/suspender, desbloquear y protección del último `root` activo), consulta de tasa BCV y bitácora de auditoría. |

---

## Arquitectura del monorepo

`backend/app.js` sirve la API REST (`/api/*`) y los archivos estáticos de `frontend/` bajo el mismo origen (`http://localhost:3000`).

```mermaid
flowchart LR
  UI["frontend/\n(11 vistas HTML + JS + api/apiClient.js)"] -->|Mismo origen :3000| API["backend/app.js\nExpress + RBAC + Servicios"]
  API -->|pg · SQL parametrizado\nsin ORM| DB[("PostgreSQL · bodyloveu_db\n25 tablas dominio + 4 territoriales")]
  API -->|APIBS_URL :8000| BCV["APIBs (externo)\nTasa oficial BCV"]
  BCV -.->|Respaldo automático| DB
```

| Carpeta / Servicio | Rol real en el proyecto | Puerto / Estado |
|---|---|---|
| [`frontend/`](frontend/) | Aplicación web multipágina (11 vistas HTML, `css/`, `js/`, `api/apiClient.js`, `img/`). | Servido por `backend/` en `:3000` |
| [`backend/`](backend/) | API REST en Node.js + Express (`app.js`) con driver `pg` (SQL parametrizado, sin ORM). | `:3000` · Activo |
| [`database/bodyloveu_db_canonico.sql`](database/bodyloveu_db_canonico.sql) | Esquema canónico de **`bodyloveu_db`** (**29 tablas**: 25 de dominio `INT IDENTITY` + 4 territoriales preservadas: `estados`, `municipios`, `parroquias`, `ciudades`). Los scripts `01`–`10` se conservan intactos y marcados como **legados** en [`database/README.md`](database/README.md). | Esquema oficial |
| `APIBs` *(externo)* | Servicio `rapanuti/APIBs` consultado vía `APIBS_URL` (`GET /api/v1/rate`) con respaldo automático en `tasas_cambio_bcv`. | `:8000` · Opcional |
| [`procesador/`](procesador/) | Servicio aislado en Python (FastAPI) para personalización fotográfica heredada; independiente del catálogo aprobado. | `:8090` · Aislado / heredado |
| `aislada/` | Respaldo archivado de carpetas heredadas; no se importa ni ejecuta desde la aplicación. | Archivado |

---

## Roles canónicos y vistas

`bodyloveu_db` define únicamente **4 roles canónicos** en `roles`. Tanto `backend/services/roleService.js` como `frontend/js/auth.js` normalizan los alias visuales que todavía existen en las vistas:

| Rol canónico (`bodyloveu_db`) | Nivel | Alias visuales existentes | Vistas asociadas | Alcance real |
|---|---|---|---|---|
| **`usuario_normal`** | 4 | `cliente` | [`index.html`](frontend/index.html), [`producto.html`](frontend/producto.html), [`carrito.html`](frontend/carrito.html), [`cliente.html`](frontend/cliente.html), [`nota-entrega.html`](frontend/nota-entrega.html), [`login.html`](frontend/login.html) | Registro/login/perfil, carrito con regla mayorista, creación y seguimiento de pedidos, consulta de sus notas de entrega y sugerencias de color. |
| **`almacenista`** | 3 | `almacenista` | [`almacenista.html`](frontend/almacenista.html) | Consulta de inventario (`GET /api/prendas/inventario`), ajuste de stock `Prenda + Color` (`PATCH /api/prendas/:codigo/stock`) y envío/consulta de sus propias sugerencias de color. |
| **`administrador`** | 2 | `administradora` | [`administradora.html`](frontend/administradora.html), [`admin-producto.html`](frontend/admin-producto.html), [`asesora.html`](frontend/asesora.html), [`almacenista.html`](frontend/almacenista.html) | Gestión del catálogo y precios, consulta de equipo operativo (`GET /api/usuarios`), confirmación/cancelación de pedidos, emisión de notas de entrega y respuesta a sugerencias de color. |
| **`root`** | 1 | `superadministrador` | [`super-administrador.html`](frontend/super-administrador.html) *(acceso total)* | Todo lo de `administrador` y `almacenista`, más creación/edición de usuarios y cambio de roles (`/api/usuarios`) y consulta de bitácora (`/api/bitacora`). |

> **Nota sobre [`asesora.html`](frontend/asesora.html):** conserva ese nombre de archivo para no romper enlaces existentes, pero corresponde al módulo de **Gestión de pedidos** autorizado para `administrador` y `root` (`asesora` no es un rol de `bodyloveu_db`).

---

## Reglas técnicas clave

- **Acceso a datos sin ORM:** consultas SQL directas parametrizadas (`$1, $2…`) con `pg` (`^8.13.1`) y transacciones atómicas (`backend/services/transaccion.js`) sobre las 29 tablas fijas de `bodyloveu_db`.
- **Tasa BCV automática (`backend/services/bcvService.js`):** consulta `APIBs` en `APIBS_URL` (`GET /api/v1/rate`, timeout configurable por `APIBS_TIMEOUT_MS`), guarda la tasa de forma idempotente en `tasas_cambio_bcv` y, si `APIBs` no responde, devuelve automáticamente el último registro válido en `tasas_cambio_bcv` (`obsoleta: true`). No existe edición manual de la tasa.
- **Autenticación y sesiones:** contraseñas con triple MD5 sin sal (`MD5(MD5(MD5(password)))`, `usuarios.contrasena_hash CHAR(32)`) en [`backend/services/passwordService.js`](backend/services/passwordService.js) y tokens Bearer opacos en memoria (`backend/services/sessionService.js`, duración configurable con `SESSION_TTL_HOURS`).
- **Auditoría:** acciones sobre `/api` y operaciones críticas se registran en `bitacora_sistema`.

---

## Endpoints de la API

<details>
<summary><strong>Ver rutas activas montadas en <code>backend/app.js</code></strong></summary>

- **Sistema y BCV:** `GET /api/health`, `GET /api/tasa/bcv`, `GET /api/bitacora`
- **Autenticación:** `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/auth/me`, `POST /api/auth/logout`
- **Usuarios y roles:** `GET /api/usuarios/roles`, `GET /api/usuarios`, `POST /api/usuarios`, `PATCH /api/usuarios/:id`
- **Catálogo e inventario:** `GET /api/prendas`, `GET /api/prendas/opciones`, `GET /api/prendas/inventario`, `GET /api/prendas/:codigo`, `GET /api/prendas/:codigo/vista`, `POST /api/prendas`, `PATCH /api/prendas/:codigo`, `PATCH /api/prendas/:codigo/stock`
- **Administración de catálogo:** `GET /api/admin/productos`, `POST /api/admin/productos`, `GET /api/admin/productos/:codigo`, `PATCH /api/admin/productos/:codigo`, `POST /api/admin/productos/:codigo/publicar`, `POST /api/admin/productos/:codigo/retirar`, `GET /api/admin/colores`, `GET /api/admin/capacidades`
- **Ubicación territorial:** `GET /api/ubicacion`, `GET /api/ubicacion/estados/:id/municipios`, `GET /api/ubicacion/estados/:id/ciudades`, `GET /api/ubicacion/municipios/:id/parroquias`
- **Pedidos y notas de entrega:** `GET /api/pedidos`, `POST /api/pedidos`, `PATCH /api/pedidos/:id/estado`, `GET /api/notas/:numero`, `POST /api/notas`
- **Sugerencias de color:** `GET /api/sugerencias-color`, `POST /api/sugerencias-color`, `PATCH /api/sugerencias-color/:id`

</details>

---

## Arranque desde la raíz

1. **Variables de entorno:** copia [`backend/.env.example`](backend/.env.example) a `backend/.env` *(no se versiona en Git)* y configura `DATABASE_URL` apuntando a `bodyloveu_db`, junto con `PORT=3000`, `SESSION_TTL_HOURS`, `FRONTEND_ORIGINS` y `APIBS_URL=http://127.0.0.1:8000`.
   > No ejecutes los scripts legados `database/01_*.sql` a `database/10_*.sql` sobre `bodyloveu_db`; usa [`database/bodyloveu_db_canonico.sql`](database/bodyloveu_db_canonico.sql) como referencia oficial.

2. **Instalar dependencias e iniciar servidor (Node.js ≥ 18):**
   ```bash
   npm --prefix backend ci
   npm --prefix backend start
   ```
   Disponible en `http://localhost:3000`.

3. **Servicios auxiliares (opcionales):**
   - **APIBs (`:8000`):** sincroniza en vivo `GET /api/tasa/bcv`; si está detenido, opera el respaldo en `tasas_cambio_bcv`.
   - **Procesador heredado (`:8090`):** aislado en `procesador/` (`python procesador/iniciar.py`).

---

## Pruebas

### Suite activa (`bodyloveu_db`)
```bash
npm --prefix backend test
```
Ejecuta secuencialmente (`--test-concurrency=1`) las 8 suites alineadas a `bodyloveu_db`:
`passwordService.test.js`, `bcvService.test.js`, `catalogo.test.js`, `fase1.test.js`, `pedidos.test.js`, `notas.test.js`, `sugerenciasColor.test.js` y `usuarios.test.js`.

### Suite legada (personalización fotográfica)
```bash
npm --prefix backend run test:legado
```
Ejecuta `test/personalizacion.test.js` (asociada al esquema legado de `database/10_modulo_personalizacion.sql`).

### Procesador aislado (`procesador/`)
```bash
cd procesador
.venv\Scripts\pytest
```

---

## Documentación relacionada

- [`database/README.md`](database/README.md) · [`database/bodyloveu_db_canonico.sql`](database/bodyloveu_db_canonico.sql)
- Personalización heredada: [Diagnóstico y plan](docs/personalizacion/01-diagnostico-y-plan.md) · [Instalación y reversión](docs/personalizacion/02-instalacion-y-reversion.md) · [API](docs/personalizacion/03-api.md) · [Manual de la administradora](docs/personalizacion/04-manual-administradora.md) · [Verificación y limitaciones](docs/personalizacion/05-verificacion-y-limitaciones.md)
