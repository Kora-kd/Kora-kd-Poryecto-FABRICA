<div align="center">

# Bodyloveu

**Plataforma web integral de comercio electrónico, inventario y gestión operativa para fábrica de vestidos.**

*Viste como te sientes. Ama tu cuerpo.*

[![Node.js](https://img.shields.io/badge/Node.js-Express-3B1A2A?style=flat-square&logo=node.js&logoColor=white)](backend/package.json)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL_19-bodyloveu__db_(29_tablas)-8E1046?style=flat-square&logo=postgresql&logoColor=white)](database/bodyloveu_db_canonico.sql)
[![Pruebas](https://img.shields.io/badge/Backend_Tests-23%2F23_OK-1B7F4B?style=flat-square)](backend/package.json)
[![Tasa BCV](https://img.shields.io/badge/Tasa_BCV-Autom%C3%A1tica_%2B_Respaldo_BD-FC4C94?style=flat-square)](backend/services/bcvService.js)

[Vista previa](#vista-previa) · [Funcionalidades](#qué-incluye-la-plataforma) · [Arquitectura](#arquitectura-del-sistema) · [Roles y vistas](#roles-canónicos-y-vistas) · [Inicio rápido](#inicio-rápido) · [Pruebas](#pruebas)

</div>

---

## Vista previa

<div align="center">
  <img src="Maquetado/escritorio/captura-index.png" alt="Vista previa de la tienda Bodyloveu" width="88%">
  <br>
  <sub><em>Portada y catálogo interactivo de Bodyloveu — selección de vestidos por color, precios en USD y referencia automática en bolívares (BCV).</em></sub>
</div>

---

## ¿Qué incluye la plataforma?

Bodyloveu conecta el **catálogo público** con toda la **operación interna de la fábrica** en un monorepo unificado (`http://localhost:3000`) respaldado por PostgreSQL (`bodyloveu_db`):

| Experiencia de compra (Clientas) | Operación interna (Equipo Bodyloveu) |
|---|---|
| Catálogo por **Prenda + Color** (talla única) con disponibilidad real | Gestión de catálogo: alta/edición de prendas, precios detal/mayor y publicación |
| **Cálculo automático al mayor** (`minimo_mayor_n`) combinando colores de la misma prenda | **Control de inventario dedicado (`almacenista`)** con historial en `movimientos_inventario` |
| **Tasa BCV automática** en vivo (`APIBs`) con respaldo en BD para referencia en bolívares | **Gestión de pedidos** (`asesora.html`): validación de pagos, descuento atómico de stock y emisión de **Notas de entrega** |
| **Checkout completo:** cascada territorial de Venezuela (estado, municipio, parroquia, ciudad), Pago Móvil, Binance y coordinación por WhatsApp | **Panel Super Administrador (`root`):** gestión real de usuarios, cambio de roles canónicos, activación/suspensión, desbloqueo y **bitácora de auditoría** |
| Historial de pedidos propios, notas de entrega y **sugerencias de nuevos colores** | Bandeja centralizada de sugerencias de color (`consultas_clientes`) con respuesta del equipo |

---

## Arquitectura del sistema

El backend en Node.js + Express entrega tanto la **API REST (`/api/*`)** como las vistas del **frontend (`frontend/`)** bajo el mismo origen, consumiendo `bodyloveu_db` mediante SQL parametrizado directo con `pg` (sin ORM) y transacciones atómicas.

```mermaid
flowchart LR
  UI["Frontend MPA\n(11 vistas HTML + JS + apiClient.js)"] -->|Mismo origen :3000| API["Backend Express\n(backend/app.js · RBAC + Servicios)"]
  API -->|SQL parametrizado pg| DB[("PostgreSQL 19\nbodyloveu_db\n25 tablas dominio + 4 territoriales")]
  API -->|Consulta automática| BCV["APIBs (:8000)\nTasa oficial BCV"]
  BCV -.->|Respaldo automático| DB
```

### Estructura del monorepo

| Carpeta / Servicio | Propósito | Estado / Puerto |
|---|---|---|
| [`backend/`](backend/) | API REST en Node.js + Express (`app.js`, rutas, controladores, servicios y pruebas). Sirve también el frontend estático. | `:3000` · Activo |
| [`frontend/`](frontend/) | Aplicación web multipágina (HTML, CSS, scripts modulares y `api/apiClient.js`). | Servido por `backend/` en `:3000` |
| [`database/`](database/) | Esquema canónico [`bodyloveu_db_canonico.sql`](database/bodyloveu_db_canonico.sql) (**29 tablas**: 25 de dominio `INT IDENTITY` + `estados`, `municipios`, `parroquias`, `ciudades`). Scripts `01`–`10` marcados como legado en [`database/README.md`](database/README.md). | Esquema oficial `bodyloveu_db` |
| `APIBs` *(externo)* | Microservicio `rapanuti/APIBs` para sincronizar la tasa USD/VES oficial del BCV. | `:8000` · Opcional (respaldo automático en BD) |
| [`procesador/`](procesador/) | Servicio auxiliar en Python (FastAPI) para personalización fotográfica heredada. | `:8090` · Opcional / heredado |
| `aislada/` | Respaldo histórico archivado; no se importa ni ejecuta desde la aplicación. | Archivado |

---

## Roles canónicos y vistas

`bodyloveu_db` define **4 roles canónicos** en `roles`. Tanto el backend ([`roleService.js`](backend/services/roleService.js)) como el frontend ([`auth.js`](frontend/js/auth.js)) los normalizan junto con sus alias históricos de interfaz:

| Rol canónico | Nivel | Alias UI | Vistas principales | Permisos clave |
|---|---|---|---|---|
| **`root`** | 1 | `superadministrador` | [`super-administrador.html`](frontend/super-administrador.html) *(acceso total)* | Gestión real de usuarios y roles (`/api/usuarios`), tasa BCV, bitácora (`/api/bitacora`), catálogo, inventario, pedidos y sugerencias. |
| **`administrador`** | 2 | `administradora` | [`administradora.html`](frontend/administradora.html), [`admin-producto.html`](frontend/admin-producto.html), [`asesora.html`](frontend/asesora.html) | Crear/editar prendas y precios, consultar equipo operativo, gestionar pedidos/pagos/notas de entrega y responder sugerencias de color. |
| **`almacenista`** | 3 | `almacenista` | [`almacenista.html`](frontend/almacenista.html) | Control de existencias por `Prenda + Color`, alertas de stock bajo/agotado y ajuste con motivo registrado en `movimientos_inventario`. |
| **`usuario_normal`** | 4 | `cliente` | [`index.html`](frontend/index.html), [`producto.html`](frontend/producto.html), [`carrito.html`](frontend/carrito.html), [`cliente.html`](frontend/cliente.html), [`nota-entrega.html`](frontend/nota-entrega.html) | Registro/perfil, carrito con regla mayorista, pedidos con dirección territorial y pago, seguimiento, notas de entrega y sugerencias de color. |

> **Nota sobre compatibilidad:** [`asesora.html`](frontend/asesora.html) conserva su nombre de archivo para no romper enlaces previos, pero corresponde al módulo de **Gestión de pedidos** autorizado para `administrador` y `root` (en `bodyloveu_db` solo existen los 4 roles canónicos).

<details>
<summary><strong>Ver mapa rápido de módulos de API (<code>/api/*</code>)</strong></summary>

- **Salud y sistema:** `GET /api/health`, `GET /api/tasa/bcv`, `GET /api/bitacora`
- **Autenticación y usuarios:** `POST /api/auth/registro`, `POST /api/auth/login`, `GET / PATCH /api/auth/perfil`, `POST /api/auth/logout`, `GET /api/usuarios/roles`, `GET / POST / PATCH /api/usuarios`
- **Catálogo e inventario:** `GET /api/prendas`, `GET /api/prendas/opciones`, `GET /api/prendas/inventario`, `PATCH /api/prendas/:codigo/stock`, `GET / POST / PATCH /api/admin/productos`
- **Territorio (Venezuela):** `GET /api/ubicacion`, `GET /api/ubicacion/estados/:id/municipios`, `GET /api/ubicacion/estados/:id/ciudades`, `GET /api/ubicacion/municipios/:id/parroquias`
- **Pedidos y notas de entrega:** `GET / POST /api/pedidos`, `PATCH /api/pedidos/:id/confirmar`, `PATCH /api/pedidos/:id/cancelar`, `GET / POST /api/notas-entrega`
- **Sugerencias de color:** `GET / POST /api/sugerencias-color`, `PATCH /api/sugerencias-color/:id`

</details>

---

## Reglas técnicas y seguridad

- **Integridad de base de datos:** 29 tablas fijas en `bodyloveu_db` (`INT IDENTITY`), consultas 100% parametrizadas con `pg` (`$1, $2…`) y bloqueos transaccionales (`FOR UPDATE`) al confirmar pagos y descontar stock.
- **Contraseñas y sesiones:** Triple MD5 sin sal (`MD5(MD5(MD5(password)))`, `CHAR(32)`) centralizado en [`passwordService.js`](backend/services/passwordService.js) + tokens Bearer opacos en memoria ([`sessionService.js`](backend/services/sessionService.js)).
- **Protección de cuentas `root`:** bloquea la autodegradación/autosuspensión de la sesión activa y exige al menos un `root` activo en el sistema.
- **Tasa BCV sin edición manual:** consulta `APIBs` (`GET /api/v1/rate`), guarda automáticamente de forma idempotente en `tasas_cambio_bcv` y hace respaldo automático desde BD si `APIBs` no responde.

---

## Inicio rápido

### 1. Configurar variables de entorno
Copia `backend/.env.example` a `backend/.env` *(no se versiona en Git)* y apunta `DATABASE_URL` a tu instancia local de PostgreSQL 19 (`bodyloveu_db`), manteniendo `PORT=3000` y `APIBS_URL=http://127.0.0.1:8000`.

> **Importante:** No ejecutes los scripts legados `database/01_*.sql` a `database/10_*.sql` sobre `bodyloveu_db`. Usa [`database/bodyloveu_db_canonico.sql`](database/bodyloveu_db_canonico.sql) como esquema oficial.

### 2. Instalar dependencias y arrancar
```bash
cd backend
npm install
npm start
```
Abre **[http://localhost:3000](http://localhost:3000)** en tu navegador.

### 3. Servicios opcionales
- **APIBs (`:8000`):** al encenderlo, `GET /api/tasa/bcv` sincroniza la tasa oficial del día y la almacena en `tasas_cambio_bcv`. Si está apagado, la tienda continúa operando con el último respaldo válido en BD.
- **Procesador de imágenes (`:8090`):** solo requerido para el módulo legado de personalización fotográfica (`python procesador/iniciar.py`).

---

## Pruebas

### Suite activa (`bodyloveu_db` — 8 archivos / 23 pruebas)
```bash
cd backend
npm test
```
Ejecuta secuencialmente (`--test-concurrency=1`) contra `bodyloveu_db` con limpieza automática de registros de prueba:
- `passwordService.test.js` · `bcvService.test.js` · `catalogo.test.js` · `fase1.test.js`
- `pedidos.test.js` · `notas.test.js` · `sugerenciasColor.test.js` · `usuarios.test.js`

### Suites auxiliares
- **Módulo legado de personalización:** `cd backend && npm run test:legado`
- **Procesador Python:** `cd procesador && .venv\Scripts\pytest`

---

## Documentación adicional

- **Base de datos y scripts legados:** [`database/README.md`](database/README.md) · [`database/bodyloveu_db_canonico.sql`](database/bodyloveu_db_canonico.sql)
- **Personalización heredada:** [Diagnóstico y plan](docs/personalizacion/01-diagnostico-y-plan.md) · [Instalación y reversión](docs/personalizacion/02-instalacion-y-reversion.md) · [API](docs/personalizacion/03-api.md) · [Manual de administradora](docs/personalizacion/04-manual-administradora.md) · [Verificación y limitaciones](docs/personalizacion/05-verificacion-y-limitaciones.md)
