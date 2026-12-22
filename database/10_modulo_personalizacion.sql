-- Personalización dinámica de prendas: fotos, capas, máscaras y variantes.
-- Solo agrega estructura; no borra datos. Se puede ejecutar más de una vez.
BEGIN;

-- Los disparadores se crean al final: durante la copia inicial de existencias
-- no deben recalcular prenda_colores.
DO $$
BEGIN
    IF to_regclass('variantes_prenda') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS trg_variantes_sincronizar ON variantes_prenda;
        DROP TRIGGER IF EXISTS trg_tallas_sincronizar ON variante_tallas;
    END IF;
END
$$;

-- Prendas: `activa` sigue decidiendo si se ve en la tienda.
-- Borrador = no activa y sin publicada_en; retirada = no activa y con fecha.
ALTER TABLE prendas ADD COLUMN IF NOT EXISTS publicada_en TIMESTAMPTZ;
ALTER TABLE prendas ADD COLUMN IF NOT EXISTS destacada BOOLEAN NOT NULL DEFAULT FALSE;
-- Las prendas previas ya admitían pedidos sin existencia; las nuevas lo eligen.
ALTER TABLE prendas ADD COLUMN IF NOT EXISTS permite_encargo BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE prendas ALTER COLUMN permite_encargo SET DEFAULT FALSE;
ALTER TABLE prendas ADD COLUMN IF NOT EXISTS tallas TEXT[] NOT NULL DEFAULT '{UNICA}'
    CHECK (cardinality(tallas) BETWEEN 1 AND 15);
UPDATE prendas SET publicada_en = creado_en WHERE activa AND publicada_en IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_prendas_destacada ON prendas(destacada) WHERE destacada;

CREATE TABLE IF NOT EXISTS fotos_prenda (
    id_foto UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    id_prenda UUID NOT NULL REFERENCES prendas(id_prenda) ON DELETE CASCADE,
    orden SMALLINT NOT NULL DEFAULT 0,
    ruta_original TEXT NOT NULL,
    ruta_base TEXT NOT NULL,
    ruta_miniatura TEXT NOT NULL,
    sha256 CHAR(64) NOT NULL,
    formato VARCHAR(10) NOT NULL CHECK (formato IN ('JPEG', 'PNG', 'WEBP')),
    bytes INTEGER NOT NULL CHECK (bytes > 0),
    ancho_original INTEGER NOT NULL CHECK (ancho_original > 0),
    alto_original INTEGER NOT NULL CHECK (alto_original > 0),
    ancho INTEGER NOT NULL CHECK (ancho > 0),
    alto INTEGER NOT NULL CHECK (alto > 0),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id_prenda, sha256),
    UNIQUE (id_foto, id_prenda)
);
CREATE INDEX IF NOT EXISTS idx_fotos_prenda_orden ON fotos_prenda(id_prenda, orden, creado_en);

CREATE TABLE IF NOT EXISTS capas_prenda (
    id_capa UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    id_prenda UUID NOT NULL REFERENCES prendas(id_prenda) ON DELETE CASCADE,
    nombre VARCHAR(60) NOT NULL CHECK (length(trim(nombre)) >= 2),
    orden SMALLINT NOT NULL DEFAULT 0,
    visible BOOLEAN NOT NULL DEFAULT TRUE,
    personalizable BOOLEAN NOT NULL DEFAULT TRUE,
    protegida BOOLEAN NOT NULL DEFAULT FALSE,
    validacion VARCHAR(12) NOT NULL DEFAULT 'pendiente'
        CHECK (validacion IN ('pendiente', 'validada')),
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (NOT (protegida AND personalizable)),
    UNIQUE (id_prenda, nombre),
    UNIQUE (id_capa, id_prenda)
);

-- Colores que la clienta puede elegir en cada capa.
CREATE TABLE IF NOT EXISTS capa_colores (
    id_capa UUID NOT NULL REFERENCES capas_prenda(id_capa) ON DELETE CASCADE,
    id_color UUID NOT NULL REFERENCES colores(id_color) ON DELETE RESTRICT,
    PRIMARY KEY (id_capa, id_color)
);

-- Cada guardado es una versión nueva; solo una por capa y foto está vigente.
CREATE TABLE IF NOT EXISTS mascaras_capa (
    id_mascara UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    id_prenda UUID NOT NULL,
    id_capa UUID NOT NULL,
    id_foto UUID NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    ruta TEXT NOT NULL,
    sha256 CHAR(64) NOT NULL,
    cobertura NUMERIC(7, 6) NOT NULL CHECK (cobertura BETWEEN 0 AND 1),
    origen VARCHAR(12) NOT NULL
        CHECK (origen IN ('manual', 'asistida', 'automatica', 'importada')),
    vigente BOOLEAN NOT NULL DEFAULT TRUE,
    creado_por UUID REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (id_capa, id_foto, version),
    -- Capa y foto deben ser de la misma prenda.
    FOREIGN KEY (id_capa, id_prenda) REFERENCES capas_prenda(id_capa, id_prenda) ON DELETE CASCADE,
    FOREIGN KEY (id_foto, id_prenda) REFERENCES fotos_prenda(id_foto, id_prenda) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mascara_vigente ON mascaras_capa(id_capa, id_foto) WHERE vigente;
CREATE INDEX IF NOT EXISTS idx_mascaras_foto ON mascaras_capa(id_foto) WHERE vigente;

-- Variante comercial: la combinación de colores que se vende.
CREATE TABLE IF NOT EXISTS variantes_prenda (
    id_variante UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    id_prenda UUID NOT NULL REFERENCES prendas(id_prenda) ON DELETE CASCADE,
    id_color UUID NOT NULL REFERENCES colores(id_color) ON DELETE RESTRICT,
    nombre VARCHAR(60) NOT NULL CHECK (length(trim(nombre)) >= 2),
    firma TEXT NOT NULL,
    estado VARCHAR(12) NOT NULL DEFAULT 'pendiente'
        CHECK (estado IN ('pendiente', 'procesando', 'lista', 'aprobada', 'rechazada', 'error')),
    activa BOOLEAN NOT NULL DEFAULT TRUE,
    predeterminada BOOLEAN NOT NULL DEFAULT FALSE,
    imagen_url TEXT,
    miniatura_url TEXT,
    aprobada_por UUID REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
    aprobada_en TIMESTAMPTZ,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (estado <> 'aprobada' OR imagen_url IS NOT NULL),
    UNIQUE (id_prenda, firma)
);
COMMENT ON COLUMN variantes_prenda.id_color IS 'Color de la capa principal';
COMMENT ON COLUMN variantes_prenda.firma IS 'Combinación capa:color normalizada; evita variantes repetidas';
CREATE INDEX IF NOT EXISTS idx_variantes_color ON variantes_prenda(id_prenda, id_color);
CREATE UNIQUE INDEX IF NOT EXISTS uq_variante_predeterminada
    ON variantes_prenda(id_prenda) WHERE predeterminada;

CREATE TABLE IF NOT EXISTS variante_capas (
    id_variante UUID NOT NULL REFERENCES variantes_prenda(id_variante) ON DELETE CASCADE,
    id_capa UUID NOT NULL REFERENCES capas_prenda(id_capa) ON DELETE RESTRICT,
    id_color UUID NOT NULL REFERENCES colores(id_color) ON DELETE RESTRICT,
    PRIMARY KEY (id_variante, id_capa)
);
CREATE INDEX IF NOT EXISTS idx_variante_capas_capa ON variante_capas(id_capa);

CREATE TABLE IF NOT EXISTS variante_tallas (
    id_variante UUID NOT NULL REFERENCES variantes_prenda(id_variante) ON DELETE CASCADE,
    talla VARCHAR(10) NOT NULL CHECK (talla ~ '^[A-Z0-9/-]{1,10}$'),
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (id_variante, talla)
);

-- Imagen de cada variante en cada foto.
CREATE TABLE IF NOT EXISTS imagenes_variante (
    id_variante UUID NOT NULL REFERENCES variantes_prenda(id_variante) ON DELETE CASCADE,
    id_foto UUID NOT NULL REFERENCES fotos_prenda(id_foto) ON DELETE CASCADE,
    clave CHAR(64) NOT NULL,
    ruta TEXT NOT NULL,
    ruta_miniatura TEXT NOT NULL,
    generado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (id_variante, id_foto)
);
COMMENT ON COLUMN imagenes_variante.clave IS 'Huella de foto, máscaras y colores; si cambia, la imagen está desactualizada';

-- Caché de combinaciones que pide la clienta y no son variantes a la venta.
CREATE TABLE IF NOT EXISTS combinaciones_visuales (
    clave CHAR(64) PRIMARY KEY,
    id_prenda UUID NOT NULL REFERENCES prendas(id_prenda) ON DELETE CASCADE,
    ruta TEXT NOT NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    usado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_combinaciones_prenda ON combinaciones_visuales(id_prenda, usado_en);

-- Cola de procesamiento en segundo plano.
CREATE TABLE IF NOT EXISTS trabajos_imagen (
    id_trabajo UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tipo VARCHAR(12) NOT NULL CHECK (tipo IN ('variante', 'asistida', 'automatica')),
    id_prenda UUID NOT NULL REFERENCES prendas(id_prenda) ON DELETE CASCADE,
    id_variante UUID REFERENCES variantes_prenda(id_variante) ON DELETE CASCADE,
    id_foto UUID REFERENCES fotos_prenda(id_foto) ON DELETE CASCADE,
    datos JSONB NOT NULL DEFAULT '{}'::jsonb,
    resultado JSONB,
    estado VARCHAR(12) NOT NULL DEFAULT 'pendiente'
        CHECK (estado IN ('pendiente', 'procesando', 'listo', 'error')),
    intentos SMALLINT NOT NULL DEFAULT 0,
    error TEXT,
    disponible_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reservado_hasta TIMESTAMPTZ,
    creado_por UUID REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
    creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (tipo <> 'variante' OR id_variante IS NOT NULL),
    CHECK (tipo = 'variante' OR id_foto IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_trabajos_cola ON trabajos_imagen(disponible_en)
    WHERE estado IN ('pendiente', 'procesando');
CREATE INDEX IF NOT EXISTS idx_trabajos_prenda ON trabajos_imagen(id_prenda, creado_en DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_trabajo_variante_pendiente
    ON trabajos_imagen(id_variante) WHERE estado = 'pendiente' AND tipo = 'variante';

-- Pedidos y movimientos por variante y talla. Las filas previas quedan válidas.
ALTER TABLE detalle_pedidos ADD COLUMN IF NOT EXISTS id_variante UUID
    REFERENCES variantes_prenda(id_variante) ON DELETE RESTRICT;
ALTER TABLE detalle_pedidos ADD COLUMN IF NOT EXISTS talla VARCHAR(10);
ALTER TABLE detalle_pedidos DROP CONSTRAINT IF EXISTS detalle_pedidos_id_pedido_id_prenda_id_color_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_detalle_pedido_variante
    ON detalle_pedidos(id_pedido, id_variante, talla);
ALTER TABLE movimientos_stock ADD COLUMN IF NOT EXISTS id_variante UUID
    REFERENCES variantes_prenda(id_variante) ON DELETE SET NULL;
ALTER TABLE movimientos_stock ADD COLUMN IF NOT EXISTS talla VARCHAR(10);
ALTER TABLE incidencias_confeccion ADD COLUMN IF NOT EXISTS id_variante UUID
    REFERENCES variantes_prenda(id_variante) ON DELETE SET NULL;
ALTER TABLE incidencias_confeccion ADD COLUMN IF NOT EXISTS talla VARCHAR(10);

-- Copia de las variantes previas (solo prendas que aún no tienen ninguna).
WITH previas AS (
    SELECT pc.*, c.codigo AS color_codigo, c.nombre AS color_nombre
    FROM prenda_colores pc
    JOIN colores c ON c.id_color = pc.id_color
    WHERE NOT EXISTS (SELECT 1 FROM variantes_prenda v WHERE v.id_prenda = pc.id_prenda)
), nuevas AS (
    INSERT INTO variantes_prenda
        (id_prenda, id_color, nombre, firma, estado, activa, imagen_url, miniatura_url)
    SELECT id_prenda, id_color, color_nombre, 'color:' || color_codigo,
           'aprobada', activo, imagen_url, imagen_url
    FROM previas
    RETURNING id_variante, id_prenda, id_color
)
INSERT INTO variante_tallas (id_variante, talla, stock)
SELECT n.id_variante, 'UNICA', p.stock
FROM nuevas n
JOIN previas p ON p.id_prenda = n.id_prenda AND p.id_color = n.id_color;

UPDATE detalle_pedidos d
SET id_variante = v.id_variante, talla = 'UNICA'
FROM variantes_prenda v
JOIN colores c ON c.id_color = v.id_color
WHERE d.id_variante IS NULL
  AND v.id_prenda = d.id_prenda AND v.id_color = d.id_color
  AND v.firma = 'color:' || c.codigo;

-- Color inicial y prenda del Hero que la tienda tenía escritos en app.js.
UPDATE variantes_prenda v
SET predeterminada = TRUE
FROM prendas p, colores c,
     (VALUES ('vestido_001', 'beige'), ('vestido_002', 'negro'), ('vestido_003', 'negro'),
             ('vestido_004', 'blanco'), ('vestido_005', 'blanco'), ('vestido_006', 'vinotinto'),
             ('vestido_007', 'negro'), ('vestido_008', 'beige')) AS inicial(prenda, color)
WHERE p.id_prenda = v.id_prenda AND c.id_color = v.id_color
  AND p.codigo = inicial.prenda AND c.codigo = inicial.color
  AND v.firma = 'color:' || c.codigo
  AND NOT EXISTS (SELECT 1 FROM variantes_prenda x WHERE x.id_prenda = v.id_prenda AND x.predeterminada);
UPDATE prendas SET destacada = TRUE
WHERE codigo = 'vestido_003' AND NOT EXISTS (SELECT 1 FROM prendas WHERE destacada);

-- prenda_colores queda como resumen por color, siempre al día, para las
-- consultas, claves foráneas y versiones anteriores que dependen de ella.
CREATE OR REPLACE FUNCTION fn_resumir_prenda_color(p_prenda UUID, p_color UUID)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
    v_imagen TEXT;
    v_activa BOOLEAN;
    v_stock INTEGER;
BEGIN
    SELECT (array_agg(v.imagen_url ORDER BY (v.activa AND v.estado = 'aprobada') DESC, v.creado_en)
                FILTER (WHERE v.imagen_url IS NOT NULL))[1],
           COALESCE(bool_or(v.activa AND v.estado = 'aprobada'), FALSE)
    INTO v_imagen, v_activa
    FROM variantes_prenda v
    WHERE v.id_prenda = p_prenda AND v.id_color = p_color;

    SELECT COALESCE(SUM(t.stock), 0) INTO v_stock
    FROM variantes_prenda v
    JOIN variante_tallas t ON t.id_variante = v.id_variante
    WHERE v.id_prenda = p_prenda AND v.id_color = p_color;

    INSERT INTO prenda_colores (id_prenda, id_color, imagen_url, stock, activo)
    VALUES (p_prenda, p_color, COALESCE(v_imagen, ''), v_stock, v_activa)
    ON CONFLICT (id_prenda, id_color) DO UPDATE
    SET imagen_url = EXCLUDED.imagen_url, stock = EXCLUDED.stock,
        activo = EXCLUDED.activo, actualizado_en = NOW();
END;
$$;

CREATE OR REPLACE FUNCTION fn_variantes_sincronizar()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    -- Si se está borrando la prenda completa no hay nada que resumir.
    IF TG_OP <> 'INSERT' AND EXISTS (SELECT 1 FROM prendas WHERE id_prenda = OLD.id_prenda) THEN
        PERFORM fn_resumir_prenda_color(OLD.id_prenda, OLD.id_color);
    END IF;
    IF TG_OP <> 'DELETE' THEN
        PERFORM fn_resumir_prenda_color(NEW.id_prenda, NEW.id_color);
    END IF;
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION fn_tallas_sincronizar()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_variante RECORD;
BEGIN
    SELECT id_prenda, id_color INTO v_variante FROM variantes_prenda
    WHERE id_variante = CASE WHEN TG_OP = 'DELETE' THEN OLD.id_variante ELSE NEW.id_variante END;
    IF FOUND THEN
        PERFORM fn_resumir_prenda_color(v_variante.id_prenda, v_variante.id_color);
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER trg_variantes_sincronizar
AFTER INSERT OR DELETE OR UPDATE OF id_color, imagen_url, estado, activa ON variantes_prenda
FOR EACH ROW EXECUTE FUNCTION fn_variantes_sincronizar();
CREATE TRIGGER trg_tallas_sincronizar
AFTER INSERT OR DELETE OR UPDATE OF stock ON variante_tallas
FOR EACH ROW EXECUTE FUNCTION fn_tallas_sincronizar();

COMMIT;
