BEGIN;

CREATE TABLE IF NOT EXISTS bitacora_auditoria (
    id_evento BIGSERIAL PRIMARY KEY,
    id_usuario UUID REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
    accion VARCHAR(120) NOT NULL,
    metodo VARCHAR(10) NOT NULL,
    ruta TEXT NOT NULL,
    codigo_http SMALLINT NOT NULL CHECK (codigo_http BETWEEN 100 AND 599),
    direccion_ip INET,
    user_agent TEXT,
    registrado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bitacora_auditoria_fecha
    ON bitacora_auditoria(registrado_en DESC);
CREATE INDEX IF NOT EXISTS idx_bitacora_auditoria_usuario
    ON bitacora_auditoria(id_usuario, registrado_en DESC);

COMMIT;
