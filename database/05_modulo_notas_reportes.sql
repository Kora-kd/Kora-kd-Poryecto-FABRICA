BEGIN;

CREATE TABLE IF NOT EXISTS notas_entrega (
    id_nota UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    id_pedido UUID NOT NULL UNIQUE REFERENCES pedidos(id_pedido) ON DELETE RESTRICT,
    numero_nota VARCHAR(30) NOT NULL UNIQUE,
    creada_por UUID REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
    creada_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE VIEW vw_ventas_reporte AS
SELECT
    date_trunc('day', p.confirmado_en)::date AS fecha,
    p.numero_pedido,
    p.id_pedido,
    p.total_unidades,
    p.subtotal_usd,
    p.aplica_mayor
FROM pedidos p
WHERE p.estado = 'pagado_confirmado';

COMMIT;
