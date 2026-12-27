# Base de datos — Bodyloveu (`bodyloveu_db`)

Este directorio contiene el **esquema canónico aprobado** de `bodyloveu_db` (PostgreSQL 19, claves primarias `INT IDENTITY`) y conserva, solo como referencia histórica, los scripts legados del modelo anterior (`UUID`).

## Esquema canónico activo

- **[`bodyloveu_db_canonico.sql`](./bodyloveu_db_canonico.sql)** — Volcado estructural oficial (`schema-only`) de `bodyloveu_db` en PostgreSQL 19 (**29 tablas en total**):
  - **25 tablas de dominio (`INT IDENTITY`):**
    - Seguridad y RBAC: `roles`, `permisos`, `rol_permisos`, `usuarios`, `telefonos_usuario`, `recuperacion_pw`, `bitacora_sistema`.
    - Catálogo e inventario (talla única, `Prenda + Color`, `minimo_mayor_n` editable): `categorias`, `prendas`, `colores`, `prenda_colores`, `movimientos_inventario`.
    - Tasa BCV, pedidos, entregas y pagos: `tasas_cambio_bcv`, `modalidades_entrega`, `direcciones_envio`, `pedidos`, `detalle_pedidos`, `envios`, `metodos_pago`, `transacciones`.
    - Notas de entrega y consultas/sugerencias: `nota_entrega`, `nota_entrega_detalles`, `nota_entrega_pagos`, `nota_entrega_aud`, `consultas_clientes`.
  - **4 tablas territoriales preservadas (Venezuela):** `estados`, `municipios`, `parroquias`, `ciudades`.

### Reglas del esquema canónico

- **Roles canónicos en `roles`:** `root` (nivel 1), `administrador` (nivel 2), `almacenista` (nivel 3) y `usuario_normal` (nivel 4).
- **Contraseñas:** triple MD5 sin sal (`usuarios.contrasena_hash CHAR(32)`) encapsulado en `backend/services/passwordService.js`.
- **Tasa BCV:** consulta automática a `APIBs` (`http://127.0.0.1:8000/api/v1/rate`) con respaldo automático en `tasas_cambio_bcv` (sin ajuste manual).

---

## Scripts LEGADOS (`01`–`10` y `reversion/`) — NO ejecutar sobre `bodyloveu_db`

Los siguientes archivos pertenecen al **esquema anterior basado en `UUID` (38 tablas)** y se conservan únicamente por trazabilidad histórica y compatibilidad con la suite legada (`npm run test:legado`). **No los ejecutes sobre `bodyloveu_db`:**

| Archivo | Estado | Motivo |
|---|---|---|
| `01_modulo_seguridad.sql` | **LEGADO** | Usa `UUID`, rol `asesora` y tablas `venezuela_*` / `sesiones_usuario`. |
| `02_modulo_catalogo_inventario.sql` | **LEGADO** | Usa `variantes_prenda`, `variante_tallas` y `movimientos_stock`. |
| `03_modulo_reglas_tasa.sql` | **LEGADO** | Usa `reglas_comerciales` y ajuste manual de tasa. |
| `04_modulo_carrito_pedidos_pagos.sql` | **LEGADO** | Usa `UUID`, `pedidos_numero_seq`, `pagos_pedido` e `incidencias_confeccion`. |
| `05_modulo_notas_reportes.sql` | **LEGADO** | Usa `notas_entrega` con `UUID`. |
| `06_modulo_bitacora.sql` | **LEGADO** | Estructura de bitácora anterior (`UUID`). |
| `07_datos_ejemplo.sql` | **LEGADO** | Semillas del esquema `UUID`. |
| `08_consultas_verificacion.sql` | **LEGADO** | Consultas del esquema `UUID`. |
| `09_modulo_sugerencias_color.sql` | **LEGADO** | Usa tabla `sugerencias_color` (reemplazada por `consultas_clientes`). |
| `10_modulo_personalizacion.sql` | **LEGADO** | Módulo de personalización fotográfica (`trabajos_imagen`, `prenda_capas`). |
| `reversion/10_revertir_personalizacion.sql` | **LEGADO** | Reversión del script legado `10`. |
