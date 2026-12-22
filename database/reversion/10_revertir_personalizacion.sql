-- Deshace 10_modulo_personalizacion.sql. BORRA fotos, capas, máscaras y variantes.
-- No hace falta para volver al código anterior: ese código funciona con la
-- migración aplicada. Úsalo solo si quieres retirar el módulo, tras un respaldo.
BEGIN;
DROP TRIGGER IF EXISTS trg_variantes_sincronizar ON variantes_prenda;
DROP TRIGGER IF EXISTS trg_tallas_sincronizar ON variante_tallas;
DROP FUNCTION IF EXISTS fn_variantes_sincronizar(), fn_tallas_sincronizar();
DROP FUNCTION IF EXISTS fn_resumir_prenda_color(UUID, UUID);
-- La restricción única original no se recrea: puede haber pedidos con dos
-- tallas del mismo color.
DROP INDEX IF EXISTS uq_detalle_pedido_variante;
ALTER TABLE detalle_pedidos DROP COLUMN IF EXISTS id_variante, DROP COLUMN IF EXISTS talla;
ALTER TABLE movimientos_stock DROP COLUMN IF EXISTS id_variante, DROP COLUMN IF EXISTS talla;
ALTER TABLE incidencias_confeccion DROP COLUMN IF EXISTS id_variante, DROP COLUMN IF EXISTS talla;
DROP TABLE IF EXISTS trabajos_imagen, combinaciones_visuales, imagenes_variante,
    variante_tallas, variante_capas, variantes_prenda, mascaras_capa, capa_colores,
    capas_prenda, fotos_prenda;
DROP INDEX IF EXISTS uq_prendas_destacada;
ALTER TABLE prendas DROP COLUMN IF EXISTS publicada_en, DROP COLUMN IF EXISTS destacada,
    DROP COLUMN IF EXISTS permite_encargo, DROP COLUMN IF EXISTS tallas;
COMMIT;
