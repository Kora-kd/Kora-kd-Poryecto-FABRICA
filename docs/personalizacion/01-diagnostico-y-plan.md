# Diagnóstico técnico y plan

Auditoría hecha sobre el commit `6143471` de `main`. Todo lo que sigue se comprobó en el código o ejecutándolo.

## 1. Estado encontrado

| Área | Hallazgo |
|---|---|
| Backend vigente | `backend/`: Node ≥ 18, Express 4, `pg`, CommonJS. Sin pruebas ni carga de archivos. |
| Frontend vigente | `frontend/`: HTML, CSS y JavaScript sin framework ni compilación. |
| Base de datos | PostgreSQL con nueve scripts numerados en `database/`. No hay herramienta de migraciones. |
| Copias antiguas | `aislada/BodyLoveU.Backend`, `aislada/BodyLoveU.Database` y `aislada/BodyLoveU.Frontend` se conservan como archivo histórico; no las usa el stack canónico iniciado desde `backend/app.js`. |
| `docs/database/` | Describe otro modelo, en inglés, que no es el que consulta la API. No se tocó. |
| Docker | El proyecto no lo utiliza. |
| Panel administrativo | `administradora.html` es una maqueta: lista fija de 8 vestidos y botones que solo muestran un aviso. |

### Cómo se cargaban y mostraban los productos

1. `assets-raw/tools/generar_colores.py` extrae las fotos de un PDF de catálogo, las recorta, crea una máscara por vestido y escribe 64 PNG en `frontend/img/colores/`.
2. `07_datos_ejemplo.sql` crea las 8 prendas y guarda la ruta de cada PNG en `prenda_colores.imagen_url`.
3. `GET /api/prendas` devuelve `imagenes` y `existencias` por código de color. Si la API falla, la tienda usa la copia fija `frontend/js/prendas.js`.

### Algoritmo existente

| Función | Qué hace | Reutilizable |
|---|---|---|
| `crear_mascaras()` | Dibuja los polígonos de `mascaras.json`, resta piel y tonos oscuros con umbrales por vestido y desenfoca el borde. | Solo la idea (polígonos + borde suave). Los polígonos y umbrales valen para una única foto. |
| `recolorear()` | Normaliza la luminancia de la tela entre los percentiles 3 y 97 y la multiplica por el color. | **Sí.** No depende del vestido, solo de una curva por color. |
| `generar_colores()` | Recorre los vestidos 1 a 8 y los 8 colores. | No: rutas, rango y paleta fijos. |

### Valores fijos que impedían agregar productos

- `range(1, 9)`, y casos `numero == 2`, `3` y `4` en `generar_colores.py`.
- `^vestido_[0-9]{3}$` en `pedidoController.js`, `sugerenciasColorController.js` y `app.js`: un producto con otro código rompía **todo** el catálogo.
- La lista `COLORES` de `app.js`: un color creado en la base de datos no se mostraba.
- `vestido_003` como prenda del Hero; si faltaba, se detenía el arranque de la tienda.
- `renderCatalogo()` lanzaba una excepción si una sola prenda no tenía imágenes.
- `apiClient.js` suponía que la API está en el puerto 3000 aunque el servidor use otro.

### Defectos previos que bloqueaban el objetivo

1. **Ningún pedido podía registrarse.** `createOrder` usaba `precio`, una variable que no existe (la declarada es `price`), y respondía siempre con error 500.
2. **Ningún pago podía confirmarse.** La consulta que cambia el estado del pedido fallaba en PostgreSQL por tipos inconsistentes (`42P08`), así que el inventario nunca se descontaba.
3. **`09_modulo_sugerencias_color.sql` no se podía ejecutar.** Faltaba un `;` antes de `END IF`, y al ser una transacción se revertía completa: ni tabla de sugerencias ni rol `almacenista`.
4. **El panel de administración mostraba datos simulados también a una administradora real**, porque `demo-roles.js` lo redibujaba sin comprobar si había simulación activa.
5. **Nadie podía iniciar sesión con el sitio servido por Node.** `/api/apiClient.js` recibía el 404 de la API en vez del archivo, así que el navegador nunca cargaba el cliente.

## 2. Arquitectura

### Antes

```
PDF → generar_colores.py (a mano) → 64 PNG en frontend/ → SQL a mano → API → tienda
```

### Propuesta

```
Panel ──► API Express ──► PostgreSQL (productos, capas, máscaras, variantes, trabajos)
              │  ▲
              │  └── trabajador en segundo plano (cola en PostgreSQL)
              ▼
        procesador FastAPI (solo 127.0.0.1, con token)
              ▼
          storage/productos/<id>/{originales,base,mascaras,variantes,miniaturas,combinaciones}
```

### Decisiones

| Decisión | Motivo |
|---|---|
| Servicio Python aparte, con FastAPI | El algoritmo ya está en Python. Aísla la CPU y la memoria del procesamiento: si una imagen lo tumba, la tienda sigue. |
| Node es el único que toca la base de datos | El procesador recibe rutas relativas y devuelve medidas; no conoce productos ni usuarios. |
| Cola en PostgreSQL (`FOR UPDATE SKIP LOCKED`), sin Redis | Un taller genera decenas de imágenes, no miles por segundo. PostgreSQL ya está y los trabajos sobreviven a un reinicio. |
| Editor en Canvas nativo | Una máscara es un mapa de píxeles. Fabric.js y Konva.js manejan objetos vectoriales y añadirían una dependencia sin aportar. |
| Subida del archivo como cuerpo binario | Evita agregar un analizador de `multipart`. |
| Variantes en tablas nuevas y `prenda_colores` sincronizada por disparador | `prenda_colores` admite un solo registro por prenda y color: no puede expresar «rojo con cinturón negro» ni tallas. Se conserva actualizada para no romper consultas ni una reversión. |
| Sin Docker por ahora | Son dos procesos y una base de datos. Incorporarlo obligaría a cambiar el despliegue actual sin resolver un problema existente. |

### Modelos evaluados

| Modelo | Uso | Licencia | Decisión |
|---|---|---|---|
| GrabCut (OpenCV) | Asistida | Apache 2.0 | **Incluido.** Sin descargas ni IA. |
| SAM 2.1 *hiera-tiny*, ONNX | Asistida | Apache 2.0 | **Opcional**, 155 MB. |
| MediaPipe Selfie Multiclass | Automática | Apache 2.0 | **Opcional**, 16 MB. Distingue fondo, cabello, piel, ropa y accesorios. |
| `segformer_b2_clothes`, `fashn-human-parser` | Automática | NVIDIA SegFormer | **Descartados**: la licencia solo permite investigación o evaluación no comercial. |
| `segformer_b3_clothes` | Automática | Declara MIT, pero deriva del mismo SegFormer de NVIDIA | **Descartado** por el mismo motivo. |

Consecuencia: no se encontró un modelo con licencia comercial clara que separe mangas, falda, cinturón, encajes y bordados. Esas regiones se marcan con la selección asistida o a mano.

## 3. Plan

| Fase | Entrega | Cómo se verifica |
|---|---|---|
| 1 | Motor genérico en `procesador/motor/` | Reproduce las 64 imágenes existentes |
| 2 | Migración 10, carga de fotos y almacenamiento | Pruebas de API con imágenes válidas e inválidas |
| 3 | Editor de máscaras y capas | Navegador |
| 4 | Variantes en segundo plano | Pruebas y navegador |
| 5 | Publicación, catálogo, detalle y pedidos | Flujo completo con un vestido nuevo |
| 6 | SAM 2.1 opcional | Fotografías reales del catálogo |
| 7 | MediaPipe opcional | Fotografías reales del catálogo |
| 8 | Pruebas, manual y documentación | Suite completa |
