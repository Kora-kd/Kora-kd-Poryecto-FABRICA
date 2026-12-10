BEGIN;

CREATE SEQUENCE IF NOT EXISTS pedidos_numero_seq;

CREATE TABLE IF NOT EXISTS carritos (
    id_carrito UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    id_usuario UUID NOT NULL REFERENCES usuarios(id_usuario) ON DELETE CASCADE,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id_usuario)
);

CREATE TABLE IF NOT EXISTS carrito_items (
    id_carrito UUID NOT NULL REFERENCES carritos(id_carrito) ON DELETE CASCADE,
    id_prenda UUID NOT NULL,
    id_color UUID NOT NULL,
    cantidad INTEGER NOT NULL CHECK (cantidad > 0),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (id_carrito, id_prenda, id_color),
    FOREIGN KEY (id_prenda, id_color)
        REFERENCES prenda_colores(id_prenda, id_color) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS metodos_pago (
    codigo VARCHAR(30) PRIMARY KEY,
    nombre VARCHAR(60) NOT NULL UNIQUE,
    activo BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO metodos_pago (codigo, nombre) VALUES
    ('pago_movil', 'Pago Móvil'),
    ('binance', 'Binance')
ON CONFLICT (codigo) DO NOTHING;

CREATE TABLE IF NOT EXISTS pedidos (
    id_pedido UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    numero_pedido VARCHAR(30) NOT NULL UNIQUE,
    id_usuario UUID NOT NULL REFERENCES usuarios(id_usuario) ON DELETE RESTRICT,
    estado VARCHAR(24) NOT NULL DEFAULT 'pendiente_pago'
        CHECK (estado IN (
            'pendiente_pago', 'pagado_confirmado', 'rechazado',
            'cancelado', 'incidencia_stock'
        )),
    entrega VARCHAR(100) NOT NULL,
    subtotal_usd NUMERIC(12, 2) NOT NULL CHECK (subtotal_usd >= 0),
    total_unidades INTEGER NOT NULL CHECK (total_unidades > 0),
    aplica_mayor BOOLEAN NOT NULL DEFAULT FALSE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    confirmado_en TIMESTAMPTZ,
    confirmado_por UUID REFERENCES usuarios(id_usuario) ON DELETE SET NULL
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_movimientos_stock_pedido'
    ) THEN
        ALTER TABLE movimientos_stock
            ADD CONSTRAINT fk_movimientos_stock_pedido
            FOREIGN KEY (id_pedido) REFERENCES pedidos(id_pedido) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_incidencias_confeccion_pedido'
    ) THEN
        ALTER TABLE incidencias_confeccion
            ADD CONSTRAINT fk_incidencias_confeccion_pedido
            FOREIGN KEY (id_pedido) REFERENCES pedidos(id_pedido) ON DELETE SET NULL;
    END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_pedidos_usuario_fecha
    ON pedidos(id_usuario, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_pedidos_estado_fecha
    ON pedidos(estado, creado_en DESC);

CREATE TABLE IF NOT EXISTS detalle_pedidos (
    id_detalle UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    id_pedido UUID NOT NULL REFERENCES pedidos(id_pedido) ON DELETE CASCADE,
    id_prenda UUID NOT NULL REFERENCES prendas(id_prenda) ON DELETE RESTRICT,
    id_color UUID NOT NULL REFERENCES colores(id_color) ON DELETE RESTRICT,
    cantidad INTEGER NOT NULL CHECK (cantidad > 0),
    precio_unitario_usd NUMERIC(12, 2) NOT NULL CHECK (precio_unitario_usd >= 0),
    nombre_prenda VARCHAR(120) NOT NULL,
    nombre_color VARCHAR(60) NOT NULL,
    imagen_url TEXT NOT NULL,
    UNIQUE (id_pedido, id_prenda, id_color)
);

CREATE TABLE IF NOT EXISTS pagos_pedido (
    id_pago UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    id_pedido UUID NOT NULL UNIQUE REFERENCES pedidos(id_pedido) ON DELETE CASCADE,
    metodo_codigo VARCHAR(30) NOT NULL REFERENCES metodos_pago(codigo),
    referencia_ultimos4 CHAR(4) NOT NULL CHECK (referencia_ultimos4 ~ '^[0-9]{4}$'),
    estado VARCHAR(20) NOT NULL DEFAULT 'reportado'
        CHECK (estado IN ('reportado', 'verificado', 'rechazado')),
    reportado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    verificado_en TIMESTAMPTZ,
    verificado_por UUID REFERENCES usuarios(id_usuario) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS historial_pedidos (
    id_historial BIGSERIAL PRIMARY KEY,
    id_pedido UUID NOT NULL REFERENCES pedidos(id_pedido) ON DELETE CASCADE,
    estado_anterior VARCHAR(24),
    estado_nuevo VARCHAR(24) NOT NULL,
    cambiado_por UUID REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
    nota TEXT,
    cambiado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
