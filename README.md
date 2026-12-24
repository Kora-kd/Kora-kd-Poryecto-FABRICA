# Bodyloveu

Tienda de vestidos con catálogo y cuentas. El catálogo aprobado administra prendas por color con talla única; la personalización de fotografías pertenece al flujo heredado y no forma parte del alta actual.

## Stack canónico

El stack activo y soportado es `backend/app.js` + `frontend/` + `database/`, con `procesador/` para personalización de imágenes y el servicio externo `APIBs` para consultar la tasa BCV. Los directorios `BodyLoveU.*` archivados no forman parte del arranque ni de la ejecución de la aplicación.

- Base de datos: `bodyloveu_db` en PostgreSQL 19.
- APIBs: servicio rapanuti/APIBs en `http://127.0.0.1:8000`; la tasa es automática y el backend usa la última tasa válida guardada en la BD si el servicio falla. No se configura manualmente.
- Backend: `backend/app.js`, iniciado mediante `npm start` desde `backend/`.
- Frontend: `frontend/`, servido por el backend en `http://localhost:3000`.
- Procesador de imágenes: `procesador/iniciar.py`, servicio local en el puerto `8090`.
- Esquema aprobado: `bodyloveu_db` en PostgreSQL 19. Los scripts actuales `database/01` a `database/10` describen módulos del esquema anterior; no los ejecutes sobre `bodyloveu_db` hasta reconciliarlos con el SQL aprobado.
- Legado: `aislada/` conserva archivos históricos y no debe usarse como fuente del código ejecutable.

## Estructura

- `frontend/`: páginas HTML, estilos en `css/`, scripts y datos locales en `js/`, cliente REST en `api/`, imágenes en `img/` y máscaras en `mascaras/`.
- `backend/`: API REST Node.js/Express y configuración de PostgreSQL.
- `database/`: diez archivos SQL numerados, uno por módulo, y su script de reversión.
- `aislada/`: copias archivadas de carpetas heredadas; no se importan ni ejecutan.
- `procesador/`: servicio interno en Python que prepara fotos, detecta regiones y colorea la tela.
- `storage/`: fotos y variantes generadas. No se sube a git; inclúyela en las copias de seguridad.
- `assets-raw/`: fuentes, máscaras y herramienta para regenerar recortes y variantes de color.
- `docs/` y `Maquetado/`: documentación, revisiones y referencias visuales del proyecto.

Las prendas nuevas se crean desde el panel con categoría, precios, publicación, colores registrados y stock por `Prenda + Color`. La talla es única. El catálogo usa una imagen neutral cuando no hay fotografía; no consulta `trabajos_imagen` ni requiere iniciar el procesador.

## Ejecución

Configura `backend/.env` a partir de `backend/.env.example`, instala dependencias dentro de `backend/` con `npm install` y ejecuta `npm start`. Usa `http://localhost:3000`; el servidor entrega el frontend y la API bajo el mismo origen.

Antes de iniciar la aplicación, configura `DATABASE_URL` para la base aprobada `bodyloveu_db` en PostgreSQL 19. No ejecutes los scripts `database/01` a `database/10` sobre esa base: todavía describen un esquema distinto. El catálogo actual no requiere iniciar `procesador/`. La tasa BCV se consulta automáticamente desde rapanuti/APIBs en `http://127.0.0.1:8000` y, si no está disponible, utiliza la última tasa válida guardada en la BD; no existe ajuste manual.

Si usas Live Server (puerto 5500) u otro servidor estático en un puerto libre, mantén la API ejecutándose en el puerto 3000; el cliente la detecta y esos orígenes están permitidos por defecto en CORS. No uses el puerto 8000 para servir el frontend mientras APIBs esté activo allí. Para producción con API en otro origen, configura `window.BODYLOVEU_API_BASE_URL` antes de cargar `api/apiClient.js` o añade el meta `api-base-url` con la URL completa de la API.

Las páginas de pedidos, pagos, notas y sugerencias todavía dependen del esquema anterior; no se consideran validadas contra `bodyloveu_db` y requieren adaptadores separados.

## Personalización heredada

La documentación y el procesador de imágenes corresponden al módulo anterior. No están habilitados para las prendas de `bodyloveu_db`, cuyo esquema no incluye fotos, capas ni `trabajos_imagen`. Esa cola se omite de forma segura cuando la tabla no existe; no se inicia ni modifica `procesador/` como parte del catálogo aprobado.

- [Diagnóstico y plan](docs/personalizacion/01-diagnostico-y-plan.md)
- [Instalación, despliegue y reversión](docs/personalizacion/02-instalacion-y-reversion.md)
- [API](docs/personalizacion/03-api.md)
- [Manual de la administradora](docs/personalizacion/04-manual-administradora.md)
- [Verificación y limitaciones](docs/personalizacion/05-verificacion-y-limitaciones.md)

## Datos de demostración

El catálogo, el registro, el inicio/cierre de sesión y la edición de perfil usan la API. El cliente conserva el token de sesión en `localStorage`; las credenciales se validan contra PostgreSQL.

Las cuentas nuevas se registran con nombres, correo, teléfono y contraseña; el esquema aprobado no almacena documento de identidad.

Las contraseñas se procesan con triple MD5 encapsulado en `backend/services/passwordService.js`. Como `bodyloveu_db` no tiene tabla de sesiones, los tokens Bearer aleatorios viven en memoria y expiran; reiniciar el backend cierra las sesiones activas. No se crea ni modifica una tabla para autenticación.

El catálogo y su alta están alineados con `bodyloveu_db`. Pedidos, pagos y notas aún requieren su propia adaptación antes de considerarlos validados contra ese esquema.
