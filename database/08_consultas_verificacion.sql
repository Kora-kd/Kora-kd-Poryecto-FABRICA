SELECT p.codigo, p.nombre, p.precio_detal, c.codigo AS color,
       pc.stock, pc.imagen_url
FROM prendas p
JOIN prenda_colores pc ON pc.id_prenda = p.id_prenda
JOIN colores c ON c.id_color = pc.id_color
ORDER BY p.codigo, c.codigo;

SELECT estado, COUNT(*) AS pedidos, SUM(subtotal_usd) AS total_usd
FROM pedidos
GROUP BY estado
ORDER BY estado;

SELECT * FROM vw_ventas_reporte
ORDER BY fecha DESC, numero_pedido;

SELECT id_evento, id_usuario, accion, codigo_http, registrado_en
FROM bitacora_auditoria
ORDER BY registrado_en DESC
LIMIT 50;
