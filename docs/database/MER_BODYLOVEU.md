# MER / Modelo lógico - Bodyloveu

## Normalización

El modelo está normalizado hasta 3FN:

- Las tablas principales usan `UUID` como clave primaria.
- Los datos de rol, método de pago, estado y entrega están separados.
- Los nombres y precios se congelan como snapshots en cada pedido.
- La tasa BCV se guarda en una tabla histórica y se referencia al crear/confirmar el pedido.
- El stock depende de la variante `Prenda + Color`; los movimientos conservan el antes y después.

## Entidades principales

| Entidad | Propósito | Relaciones clave |
|---|---|---|
| `roles` / `permissions` / `role_permissions` | RBAC del sistema | `users` N:N `roles`; `roles` N:N `permissions` |
| `users` | Cuenta de cliente o personal | 1:N pedidos y solicitudes |
| `password_recovery_requests` | Recuperación segura de acceso | N:1 usuarios |
| `categories` | Clasificación futura | 1:N prendas |
| `garments` | Vestidos base 001–008 | 1:N variantes |
| `garment_colors` | Paleta oficial de telas | 1:N variantes |
| `garment_variants` | Inventario y imagen por prenda + color | N:1 prenda y color |
| `variant_images` | Fotos reales por variante | N:1 variante |
| `carts` | Carrito activo de un usuario | 1:1 usuario |
| `cart_items` | Líneas del carrito por variante | N:1 carrito y variante |
| `system_settings` | Configuración editable | Sin relación obligatoria |
| `exchange_rates` | Caché histórico BCV | Referenciado por pedidos |
| `payment_methods` / `payment_accounts` | Pago Móvil y Binance | N:1 método por cuenta |
| `delivery_methods` | MRW, regional, delivery y retiro | 1:N pedidos |
| `order_statuses` | Estados del pedido | 1:N historial y pedidos |
| `orders` | Cabecera de pedido | N:1 usuario y estado |
| `order_items` | Líneas del pedido | N:1 pedido y variante |
| `payments` | Referencia de 4 dígitos | 1:1 pedido |
| `order_status_history` | Auditoría de estados | N:1 pedido |
| `stock_movements` | Auditoría de stock | N:1 variante y pedido opcional |
| `color_requests` | Solicitudes especiales | N:1 usuario y prenda opcional |
| `delivery_notes` | Nota de entrega | 1:1 pedido |
| `non_fiscal_invoices` | Nota de factura no fiscal | 1:1 pedido |

## Cardinalidades

- Usuario – Rol: N:N
- Usuario – Pedido: 1:N
- Usuario – Solicitud de color: 1:N
- Categoría – Prenda: 1:N
- Prenda – Variante: 1:N
- Color – Variante: 1:N
- Prenda – Color: N:N mediante `garment_variants`
- Variante – Imagen: 1:N
- Usuario – Carrito: 1:1
- Carrito – Línea de carrito: 1:N
- Variante – Línea de carrito: 1:N
- Pedido – Línea: 1:N
- Variante – Movimiento de stock: 1:N
- Pedido – Pago: 1:1
- Pedido – Nota de entrega: 1:1
- Pedido – Nota de factura no fiscal: 1:1
- Pedido – Historial de estados: 1:N

## Seguridad y contraseñas

`password_hash_md5_x3` debe contener exactamente 32 caracteres hexadecimales. El
backend debe calcular `MD5(MD5(MD5(password)))`, sin guardar texto plano. Para
cuentas existentes, el login debe comparar contra el valor de tres pasadas.
