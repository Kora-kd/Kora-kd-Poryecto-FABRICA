BEGIN;

CREATE TABLE IF NOT EXISTS prendas (
    id_prenda UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo VARCHAR(30) NOT NULL UNIQUE,
    nombre VARCHAR(120) NOT NULL,
    categoria VARCHAR(60) NOT NULL DEFAULT 'dama',
    descripcion TEXT,
    precio_detal NUMERIC(12, 2) NOT NULL CHECK (precio_detal >= 0),
    precio_mayor NUMERIC(12, 2) CHECK (precio_mayor IS NULL OR precio_mayor >= 0),
    activa BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS colores (
    id_color UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo VARCHAR(40) NOT NULL UNIQUE,
    nombre VARCHAR(60) NOT NULL UNIQUE,
    hex VARCHAR(7) NOT NULL UNIQUE CHECK (hex ~ '^#[0-9A-Fa-f]{6}$'),
    activo BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS prenda_colores (
    id_prenda UUID NOT NULL REFERENCES prendas(id_prenda) ON DELETE CASCADE,
    id_color UUID NOT NULL REFERENCES colores(id_color) ON DELETE RESTRICT,
    imagen_url TEXT NOT NULL,
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (id_prenda, id_color)
);

CREATE TABLE IF NOT EXISTS movimientos_stock (
    id_movimiento BIGSERIAL PRIMARY KEY,
    id_prenda UUID NOT NULL,
    id_color UUID NOT NULL,
    id_pedido UUID,
    tipo VARCHAR(30) NOT NULL
        CHECK (tipo IN ('confirmacion_pedido', 'reposicion_manual', 'ajuste_manual')),
    cambio INTEGER NOT NULL,
    stock_anterior INTEGER NOT NULL CHECK (stock_anterior >= 0),
    stock_nuevo INTEGER NOT NULL CHECK (stock_nuevo >= 0),
    motivo TEXT,
    cambiado_por UUID REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
    cambiado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (id_prenda, id_color)
        REFERENCES prenda_colores(id_prenda, id_color) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_prenda_colores_stock
    ON prenda_colores(id_prenda, stock);
CREATE INDEX IF NOT EXISTS idx_movimientos_stock_fecha
    ON movimientos_stock(cambiado_en DESC);

CREATE TABLE IF NOT EXISTS incidencias_confeccion (
    id_incidencia UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    id_pedido UUID,
    id_prenda UUID NOT NULL,
    id_color UUID NOT NULL,
    cantidad INTEGER NOT NULL CHECK (cantidad > 0),
    detalle TEXT NOT NULL,
    estado VARCHAR(20) NOT NULL DEFAULT 'abierta'
        CHECK (estado IN ('abierta', 'en_proceso', 'resuelta', 'cancelada')),
    creada_por UUID REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
    creada_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resuelta_en TIMESTAMPTZ,
    FOREIGN KEY (id_prenda, id_color)
        REFERENCES prenda_colores(id_prenda, id_color) ON DELETE RESTRICT
);

COMMIT;
