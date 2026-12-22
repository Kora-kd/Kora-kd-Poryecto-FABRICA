# API de personalización

Todas las respuestas son JSON. Los errores tienen la forma `{ "error": "mensaje" }`.

## Tienda (pública)

| Método y ruta | Descripción |
|---|---|
| `GET /api/prendas` | Prendas publicadas, con `variantes[]` (`id`, `nombre`, `color`, `hex`, `tonos`, `imagen`, `miniatura`, `tallas`). Conserva `imagenes` y `existencias` por color para integraciones previas. |
| `GET /api/prendas/:codigo` | Detalle: añade `capas[]` con sus colores y, por variante, `capas` e `imagenes[]`. |
| `GET /api/prendas/:codigo/vista?c=<capa>:<color>,…` | Imagen de una combinación. `variante` es `null` si no se vende. Máximo 20 imágenes nuevas por minuto e IP (429). |
| `POST /api/pedidos` | Cada línea acepta `{ variante, talla, cantidad }` o la forma anterior `{ prenda, color, cantidad }`. |

## Administración

Prefijo `/api/admin`. Exige `Authorization: Bearer …` de una administradora o superadministradora: 401 sin sesión, 403 con otro rol. Salvo indicación, devuelve el producto completo.

| Método y ruta | Descripción |
|---|---|
| `GET /capacidades` | Métodos de selección instalados. |
| `GET /colores`, `POST /colores` | Lista y crea colores `{ nombre, hex }`. |
| `GET /productos`, `POST /productos` | Lista y crea borradores. |
| `GET`, `PATCH`, `DELETE /productos/:codigo` | Solo se eliminan productos que nunca se publicaron. |
| `POST /productos/:codigo/publicar`, `…/retirar` | 409 con los pendientes si no está listo. |
| `POST …/fotos` | Cuerpo binario `image/jpeg`, `image/png` o `image/webp`. |
| `GET`, `DELETE …/fotos/:id`, `POST …/fotos/:id/principal` | Foto privada, borrado y orden. |
| `POST …/fotos/:id/segmentar` | `{ modo: "asistida", puntos: [{x, y, incluir}], caja: [x0, y0, x1, y1] }` en fracciones de 0 a 1, o `{ modo: "automatica" }`. Responde 202 con el trabajo. |
| `GET /trabajos/:id`, `…/mascara`, `POST …/aplicar` | Estado, máscara propuesta y conversión de la detección automática en capas. |
| `POST`, `PUT …/capas` | Crea una capa; `PUT { capas: [ids] }` las ordena. |
| `PATCH`, `DELETE …/capas/:id` | `nombre`, `visible`, `personalizable`, `protegida`, `validacion`, `colores: [ids]`. |
| `GET`, `PUT …/capas/:id/mascaras/:foto` | PNG en grises: 0 no se toca, 255 tela completa. Cada `PUT` crea una versión. |
| `GET …/mascaras/:foto/versiones`, `POST …/restaurar` | Historial y `{ version }`. |
| `POST …/variantes` | `{ variantes: [{ nombre?, capas: { idCapa: idColor } }] }`. Responde 202. |
| `POST …/variantes/aprobar`, `…/regenerar` | En bloque. |
| `PATCH`, `DELETE …/variantes/:id` | `nombre`, `activa`, `predeterminada`, `existencias: { talla: cantidad }`. |
| `POST …/variantes/:id/aprobar`, `…/rechazar`, `…/regenerar` | Individual. |

Códigos habituales: 400 dato inválido, 404 no existe, 409 conflicto con el estado actual, 413 archivo muy grande, 422 imagen no válida, 424 procesador apagado, 429 demasiadas peticiones.

## Reglas de composición

- Una capa protegida nunca se colorea, y gana sobre las demás.
- Entre las otras, la que está más adelante tapa a la de atrás.
- Una capa sin color elegido conserva la tela original.
- El nombre de cada imagen es la huella de foto, máscaras, orden, colores y versión del motor: la misma combinación no se genera dos veces.

## Seguridad

- El contenido de la imagen se decodifica y se vuelve a codificar; no se confía en la extensión ni en el tipo declarado. Límites: 20 MB, 40 megapíxeles, 300 px por lado como mínimo.
- Los nombres de archivo los genera el servidor. `/media` solo sirve variantes, miniaturas y combinaciones; originales y máscaras exigen sesión.
- El procesador atiende solo en `127.0.0.1`, exige un token y limita hilos y trabajos simultáneos.
- El token de sesión sigue en `localStorage`, como antes de este trabajo.
