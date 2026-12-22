# Verificación y limitaciones

## Pruebas automatizadas

| Suite | Resultado | Cómo repetirla |
|---|---|---|
| API y base de datos | 21 de 21 | En `backend/`: `TEST_PG_URL=postgresql://… npm test` |
| Motor y procesador | 72 de 72 | En `procesador/`: `pip install -r requirements-dev.txt` y `python -m pytest` |

Las pruebas de API crean y borran su propia base de datos: apunta `TEST_PG_URL` a un servidor de pruebas, nunca al de producción.

## Recorrido en el navegador

Con una foto que el sistema no conocía, y sin tocar código:

1. Crear el producto y subir la foto.
2. Detectar capas, añadir «Cintura» con el polígono, pintar, deshacer y usar la selección asistida.
3. Crear el color «Turquesa Caribe», aplicar la paleta Pasteles y generar 14 variantes (unos 2,5 s).
4. Rechazar una, aprobar 13, cargar existencias por talla y publicar.
5. Como clienta: elegir colores por capa, ver una combinación que no se vende (compra bloqueada), agregar hasta el tope de existencias y registrar el pedido con talla.
6. Reiniciar el servidor: todo sigue ahí.
7. Repetir la vista de las cinco etapas a 375 px de ancho, sin desbordes.

8. Segundo recorrido, con una base limpia: dos fotos en un producto, corregir una máscara y regenerar un producto publicado, restaurar una versión, retirar y volver a publicar, y apagar el procesador con la tienda abierta.
9. Como asesora: confirmar un pago desde la pantalla (descuenta la talla correcta) y uno sin existencias, que pasa a incidencia. La nota de entrega muestra la talla.

Capturas en [`evidencias/`](evidencias/).

## Fotografías difíciles

Pasaron por la API real, solo con la detección automática y sin corregir nada (`evidencias/fotos-dificiles.jpg`). Son variaciones de las fotos del catálogo.

| Caso | Resultado |
|---|---|
| Luz lateral fuerte | La tela bien; tomó **parte del cabello como tela**. Hay que borrarlo a mano. |
| Alta resolución, 17,7 MP | Correcto. Se trabaja a 1600 px de alto. |
| Estampado de lunares | Correcto. El estampado se conserva como tono sobre tono. |
| Fondo complejo | Correcto, con pequeños restos en el borde inferior. |
| Sin modelo | Correcto. |

## Tiempos

Medidos en un Mac con Apple Silicon; en un servidor modesto serán mayores.

| Operación | Tiempo |
|---|---|
| Subir y preparar una foto | 0,2 a 0,7 s |
| Detección automática | 0,2 a 0,5 s |
| Selección con SAM 2.1 | unos 2,3 s la primera vez por foto, luego menos de 0,1 s |
| Cuatro variantes | 0,4 a 1 s |

## Limitaciones

- **Fidelidad del color.** Se mide la mediana de la tela contra el código elegido, en los 8 vestidos. Los tonos medios y oscuros quedan tan cerca como los 8 colores oficiales. Los pasteles salen unos 13 a 15 puntos de luminosidad más oscuros (el blanco oficial, 21), porque se conservan las sombras de la foto. Es una referencia visual, no una muestra de tela.
- **Estampados.** Se cambia el tono general; no se recolorea cada motivo por separado, salvo que se marque como capa.
- **Mangas, falda, cinturón, encajes y bordados** no se separan solos: no se encontró un modelo con licencia comercial clara. Se marcan con la selección asistida o a mano.
- **Telas quemadas o negras puras** tienen pocos pliegues que conservar y se ven más planas.
- **No se probó** en Windows, en teléfonos físicos, con encajes reales ni con fotos tomadas por el taller. Conviene hacerlo antes de publicar el primer producto.
- La conversión a bolívares depende de un servicio externo; en las pruebas no respondió y la portada mostró el valor fijo que ya tenía.
- El alta de personal sigue siendo por SQL.
- **La nota de entrega se emite solo por la API** (`POST /api/notas`); la asesora no tiene un botón para hacerlo.
- **Con sesión iniciada, el pedido se registra pero no abre WhatsApp**, aunque el botón diga «Continuar a WhatsApp». Es el comportamiento anterior.
- Los usuarios y la bitácora de `super-administrador.html` siguen siendo simulados.

## Archivos

**Nuevos**
- `procesador/`: servicio Python, motor de color, segmentación y pruebas.
- `database/10_modulo_personalizacion.sql`, `database/reversion/10_revertir_personalizacion.sql`.
- `backend/`: `config/transaccion.js`, `controllers/adminProductosController.js`, `controllers/prendasController.js`, `routes/adminProductos.js`, `services/{almacenamiento,composicion,procesador,trabajos}.js`, `scripts/`, `test/`.
- `frontend/`: `admin-producto.html`, `producto.html`, `css/admin-producto.css`, `js/{admin-catalogo,admin-producto,editor-mascaras,producto}.js`.

**Modificados**
- `backend/`: `app.js`, `package.json`, `.env.example`, `routes/{prendas,notas}.js`, `controllers/{pedido,sugerenciasColor}Controller.js`.
- `frontend/`: `administradora.html`, `asesora.html`, `super-administrador.html`, `index.html`, `css/styles.css`, `api/apiClient.js`, `js/{app,cliente,demo-roles,nota-entrega,prendas,sugerencias-color}.js`.
- `database/09_modulo_sugerencias_color.sql`, `assets-raw/tools/generar_colores.py`, `.gitignore`, `README.md`.
