BEGIN;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'codigo_rol_enum')
       AND NOT EXISTS (
           SELECT 1 FROM pg_enum
           WHERE enumtypid = 'codigo_rol_enum'::regtype
             AND enumlabel = 'almacenista'
       ) THEN
        ALTER TYPE codigo_rol_enum ADD VALUE 'almacenista';
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS sugerencias_color (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID NOT NULL REFERENCES usuarios(id_usuario) ON DELETE RESTRICT,
    prenda_id UUID NOT NULL REFERENCES prendas(id_prenda) ON DELETE RESTRICT,
    color_sugerido VARCHAR(80) NOT NULL CHECK (length(trim(color_sugerido)) BETWEEN 2 AND 80),
    nota TEXT CHECK (nota IS NULL OR length(nota) <= 1000),
    estado VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE'
        CHECK (estado IN ('PENDIENTE', 'EN_REVISION', 'APROBADA', 'DESCARTADA')),
    respuesta_staff TEXT CHECK (respuesta_staff IS NULL OR length(respuesta_staff) <= 1000),
    respondido_por UUID REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    respondido_en TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sugerencias_color_usuario_prenda_fecha
    ON sugerencias_color(usuario_id, prenda_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_sugerencias_color_bandeja
    ON sugerencias_color(estado, creado_en DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sugerencias_color_usuario_prenda
    ON sugerencias_color(usuario_id, prenda_id);

CREATE OR REPLACE FUNCTION fn_sugerencias_color_unica()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(
        hashtextextended(NEW.usuario_id::TEXT || ':' || NEW.prenda_id::TEXT, 0)
    );

    IF EXISTS (
        SELECT 1
        FROM sugerencias_color
        WHERE usuario_id = NEW.usuario_id
          AND prenda_id = NEW.prenda_id
    ) THEN
        RAISE EXCEPTION USING
            ERRCODE = '23514',
            CONSTRAINT = 'uq_sugerencias_color_usuario_prenda',
            MESSAGE = 'Ya existe una sugerencia para este usuario y prenda.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sugerencias_color_unica ON sugerencias_color;
CREATE TRIGGER trg_sugerencias_color_unica
BEFORE INSERT ON sugerencias_color
FOR EACH ROW EXECUTE FUNCTION fn_sugerencias_color_unica();

COMMIT;
