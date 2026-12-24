# Bodyloveu

Tienda de vestidos con catálogo, cuentas y pedidos, y un panel donde la administradora sube fotos, marca las partes de la prenda, elige colores y publica las variantes sin ayuda técnica.

## Stack canónico

El stack activo y soportado es `backend/app.js` + `frontend/` + `database/`, con `procesador/` para personalización de imágenes y el servicio externo `APIBs` para consultar la tasa BCV. Los directorios `BodyLoveU.*` archivados no forman parte del arranque ni de la ejecución de la aplicación.

- Base de datos: `bodyloveu_db` en PostgreSQL 19.
- APIBs: servicio rapanuti/APIBs en `http://127.0.0.1:8000`; la tasa es automática y el backend usa la última tasa válida guardada en la BD si el servicio falla. No se configura manualmente.
- Backend: `backend/app.js`, iniciado mediante `npm start` desde `backend/`.
- Frontend: `frontend/`, servido por el backend en `http://localhost:3000`.
- Procesador de imágenes: `procesador/iniciar.py`, servicio local en el puerto `8090`.
- SQL activo: scripts `database/01` a `database/10`, ejecutados en orden sobre `bodyloveu_db`.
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

Los vestidos nuevos se crean desde el panel. La herramienta anterior sigue disponible para los del catálogo original: para regenerar uno, usa los modos individuales disponibles `--vestido-001` a `--vestido-004`, por ejemplo `python assets-raw\tools\generar_colores.py --vestido-004`.

## Ejecución

Configura `backend/.env` a partir de `backend/.env.example`, instala dependencias dentro de `backend/` con `npm install` y ejecuta `npm start`. Usa `http://localhost:3000`; el servidor entrega el frontend y la API bajo el mismo origen.

Antes de iniciar la aplicación, configura `DATABASE_URL` para `bodyloveu_db` en PostgreSQL 19 y ejecuta allí los archivos `database/01_modulo_seguridad.sql` a `database/10_modulo_personalizacion.sql`, en orden. Para personalización de imágenes, define `PROCESADOR_TOKEN` y ejecuta `python procesador\iniciar.py` desde la raíz. La tasa BCV requiere que rapanuti/APIBs esté disponible en `http://127.0.0.1:8000`; su servicio es externo al repositorio.

Si usas Live Server (puerto 5500) u otro servidor estático en un puerto libre, mantén la API ejecutándose en el puerto 3000; el cliente la detecta y esos orígenes están permitidos por defecto en CORS. No uses el puerto 8000 para servir el frontend mientras APIBs esté activo allí. Para producción con API en otro origen, configura `window.BODYLOVEU_API_BASE_URL` antes de cargar `api/apiClient.js` o añade el meta `api-base-url` con la URL completa de la API.

El panel `frontend/cliente.html` consulta el historial autenticado y enlaza las notas disponibles en `frontend/nota-entrega.html`. La simulación local sigue identificada como ficticia y no se presenta como información de producción.

Las sugerencias se envían desde el carrusel de `frontend/index.html`; el servidor limita cada cuenta a una sugerencia por vestido cada 30 días. `frontend/administradora.html` y `frontend/super-administrador.html` incluyen la bandeja de gestión, y el cliente puede consultar su historial en `frontend/cliente.html`. La simulación persiste sus sugerencias en `localStorage` por identificador de usuario.

## Personalización de prendas

Para subir fotos y generar colores, inicia además el procesador (`procesador/iniciar.py`). Si está apagado, la tienda sigue funcionando.

- [Diagnóstico y plan](docs/personalizacion/01-diagnostico-y-plan.md)
- [Instalación, despliegue y reversión](docs/personalizacion/02-instalacion-y-reversion.md)
- [API](docs/personalizacion/03-api.md)
- [Manual de la administradora](docs/personalizacion/04-manual-administradora.md)
- [Verificación y limitaciones](docs/personalizacion/05-verificacion-y-limitaciones.md)

## Datos de demostración

El catálogo, el registro, el inicio/cierre de sesión, la edición de perfil y los pedidos autenticados usan la API. El cliente conserva el token de sesión en `localStorage`; los datos sensibles de credenciales se validan y almacenan en PostgreSQL.

Los puntos `[PENDIENTE-01]` a `[PENDIENTE-05]` permanecen visibles como pendientes y no contienen datos inventados.

La autenticación actual conserva sesiones mediante tokens Bearer y `pgcrypto`. La migración a Argon2id, cookies HttpOnly y protección CSRF indicada en la propuesta arquitectónica no forma parte de este ajuste.
