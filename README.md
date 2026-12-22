# Bodyloveu

Sitio estático de catálogo y demostración de cuentas.

## Estructura

- `frontend/`: páginas HTML, estilos en `css/`, scripts y datos locales en `js/`, cliente REST en `api/`, imágenes en `img/` y máscaras en `mascaras/`.
- `backend/`: API REST Node.js/Express y configuración de PostgreSQL.
- `database/`: nueve archivos SQL numerados para organizar los módulos de la base de datos.
- `assets-raw/`: fuentes, máscaras y herramienta para regenerar recortes y variantes de color.
- `docs/` y `Maquetado/`: documentación, revisiones y referencias visuales del proyecto.

Para regenerar un vestido, usa los modos individuales disponibles `--vestido-001` a `--vestido-004`, por ejemplo `python assets-raw\tools\generar_colores.py --vestido-004`.

## Ejecución

Configura `backend/.env` a partir de `backend/.env.example`, instala dependencias dentro de `backend/` con `npm install` y ejecuta `npm start`. Usa `http://localhost:3000`; el servidor entrega el frontend y la API bajo el mismo origen.

Antes de iniciar la aplicación, ejecuta en PostgreSQL los archivos `database/01_modulo_seguridad.sql` a `database/09_modulo_sugerencias_color.sql`, en orden. Si usas Live Server (puerto 5500) o sirves el frontend por separado (puerto 8000), mantén la API ejecutándose en el puerto 3000; el cliente la detecta y esos orígenes están permitidos por defecto en CORS. Para producción con API en otro origen, configura `window.BODYLOVEU_API_BASE_URL` antes de cargar `api/apiClient.js` o añade el meta `api-base-url` con la URL completa de la API.

El panel `frontend/cliente.html` consulta el historial autenticado y enlaza las notas disponibles en `frontend/nota-entrega.html`. La simulación local sigue identificada como ficticia y no se presenta como información de producción.

Las sugerencias se envían desde el carrusel de `frontend/index.html`; el servidor limita cada cuenta a una sugerencia por vestido cada 30 días. `frontend/administradora.html` y `frontend/super-administrador.html` incluyen la bandeja de gestión, y el cliente puede consultar su historial en `frontend/cliente.html`. La simulación persiste sus sugerencias en `localStorage` por identificador de usuario.

## Datos de demostración

El catálogo, el registro, el inicio/cierre de sesión, la edición de perfil y los pedidos autenticados usan la API. El cliente conserva el token de sesión en `localStorage`; los datos sensibles de credenciales se validan y almacenan en PostgreSQL.

Los puntos `[PENDIENTE-01]` a `[PENDIENTE-05]` permanecen visibles como pendientes y no contienen datos inventados.

La autenticación actual conserva sesiones mediante tokens Bearer y `pgcrypto`. La migración a Argon2id, cookies HttpOnly y protección CSRF indicada en la propuesta arquitectónica no forma parte de este ajuste.
