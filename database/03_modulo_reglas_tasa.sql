BEGIN;

CREATE TABLE IF NOT EXISTS reglas_comerciales (
    clave VARCHAR(60) PRIMARY KEY,
    valor NUMERIC(12, 2) NOT NULL CHECK (valor >= 0),
    descripcion TEXT NOT NULL,
    actualizado_por UUID REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO reglas_comerciales (clave, valor, descripcion)
VALUES ('cantidad_minima_mayor', 6, 'Unidades mínimas para aplicar precio mayorista.')
ON CONFLICT (clave) DO NOTHING;

CREATE TABLE IF NOT EXISTS tasas_cambio_bcv (
    id_tasa BIGSERIAL PRIMARY KEY,
    fecha_tasa DATE NOT NULL UNIQUE,
    tasa NUMERIC(18, 6) NOT NULL CHECK (tasa > 0),
    fuente TEXT NOT NULL,
    estado VARCHAR(20) NOT NULL DEFAULT 'valida'
        CHECK (estado IN ('valida', 'obsoleta', 'fallida')),
    consultada_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tasas_bcv_fecha
    ON tasas_cambio_bcv(fecha_tasa DESC, consultada_en DESC);

COMMIT;
