BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";


DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'estado_usuario_enum') THEN
        CREATE TYPE estado_usuario_enum AS ENUM ('activo', 'inactivo', 'suspendido');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'codigo_rol_enum') THEN
        CREATE TYPE codigo_rol_enum AS ENUM ('cliente', 'asesora', 'administradora', 'superadministrador');
    END IF;
END
$$;


CREATE TABLE IF NOT EXISTS venezuela_estados (
    id_estado   INTEGER      PRIMARY KEY,
    nombre      VARCHAR(100) NOT NULL UNIQUE,
    iso_3166_2  VARCHAR(10)  NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS venezuela_municipios (
    id_municipio INTEGER      PRIMARY KEY,
    id_estado    INTEGER      NOT NULL REFERENCES venezuela_estados(id_estado) ON UPDATE CASCADE ON DELETE RESTRICT,
    nombre       VARCHAR(100) NOT NULL,
    UNIQUE (id_estado, nombre)
);

CREATE TABLE IF NOT EXISTS venezuela_ciudades (
    id_ciudad   INTEGER      PRIMARY KEY,
    id_estado   INTEGER      NOT NULL REFERENCES venezuela_estados(id_estado) ON UPDATE CASCADE ON DELETE RESTRICT,
    nombre      VARCHAR(120) NOT NULL,
    es_capital  BOOLEAN      NOT NULL DEFAULT FALSE,
    UNIQUE (id_estado, nombre)
);

CREATE TABLE IF NOT EXISTS venezuela_parroquias (
    id_parroquia INTEGER      PRIMARY KEY,
    id_municipio INTEGER      NOT NULL REFERENCES venezuela_municipios(id_municipio) ON UPDATE CASCADE ON DELETE RESTRICT,
    nombre       VARCHAR(120) NOT NULL,
    UNIQUE (id_municipio, nombre)
);

CREATE INDEX IF NOT EXISTS idx_ven_municipios_estado ON venezuela_municipios(id_estado);
CREATE INDEX IF NOT EXISTS idx_ven_ciudades_estado   ON venezuela_ciudades(id_estado);
CREATE INDEX IF NOT EXISTS idx_ven_parroquias_mun    ON venezuela_parroquias(id_municipio);


CREATE TABLE IF NOT EXISTS roles (
    id_rol       UUID            PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo       codigo_rol_enum NOT NULL UNIQUE,
    nombre       VARCHAR(60)     NOT NULL UNIQUE,
    nivel        SMALLINT        NOT NULL UNIQUE CHECK (nivel > 0),
    ruta_inicio  VARCHAR(120)    NOT NULL,
    descripcion  TEXT            NOT NULL,
    activo       BOOLEAN         NOT NULL DEFAULT TRUE,
    creado_en    TIMESTAMPTZ     NOT NULL DEFAULT NOW()
);

INSERT INTO roles (codigo, nombre, nivel, ruta_inicio, descripcion) VALUES
    ('cliente',            'Cliente',             10,  '/inicio',          'Navega el catálogo, arma carrito, realiza pedidos y reporta pagos por Pago Móvil o Binance.'),
    ('asesora',            'Asesora de Ventas',   50,  '/panel/ventas',    'Valida referencias de pago, gestiona pedidos, verifica existencias o envía a confección y emite notas de entrega.'),
    ('administradora',     'Administradora',      80,  '/admin/gestion',   'Gestiona prendas, colores, stock por Prenda + Color, regla editable de compra al mayor N, tasa BCV y reportes.'),
    ('superadministrador', 'Superadministrador',  100, '/admin/dashboard', 'Control total del sistema, gestión de cuentas del personal y auditoría completa de la bitácora.')
ON CONFLICT (codigo) DO UPDATE SET
    nivel       = EXCLUDED.nivel,
    ruta_inicio = EXCLUDED.ruta_inicio,
    descripcion = EXCLUDED.descripcion;


CREATE TABLE IF NOT EXISTS usuarios (
    id_usuario           UUID                PRIMARY KEY DEFAULT gen_random_uuid(),
    id_rol               UUID                NOT NULL REFERENCES roles(id_rol) ON UPDATE CASCADE ON DELETE RESTRICT,
    tipo_documento       CHAR(1)             NOT NULL CHECK (tipo_documento IN ('V', 'E', 'J', 'P')),
    numero_documento     VARCHAR(15)         NOT NULL,
    nombres              VARCHAR(80)         NOT NULL,
    apellidos            VARCHAR(80)         NOT NULL,
    correo_principal     VARCHAR(120)        NOT NULL UNIQUE,
    password_hash        VARCHAR(255)        NOT NULL,
    intentos_fallidos    SMALLINT            NOT NULL DEFAULT 0 CHECK (intentos_fallidos >= 0),
    bloqueado_hasta      TIMESTAMPTZ         NULL,
    ultimo_login         TIMESTAMPTZ         NULL,
    id_parroquia         INTEGER             REFERENCES venezuela_parroquias(id_parroquia) ON UPDATE CASCADE ON DELETE SET NULL,
    id_ciudad            INTEGER             REFERENCES venezuela_ciudades(id_ciudad) ON UPDATE CASCADE ON DELETE SET NULL,
    direccion_detallada  TEXT,
    estado               estado_usuario_enum NOT NULL DEFAULT 'activo',
    creado_en            TIMESTAMPTZ         NOT NULL DEFAULT NOW(),
    actualizado_en       TIMESTAMPTZ         NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_usuarios_documento UNIQUE (tipo_documento, numero_documento)
);

CREATE INDEX IF NOT EXISTS idx_usuarios_numero_documento ON usuarios(numero_documento);
CREATE INDEX IF NOT EXISTS idx_usuarios_rol              ON usuarios(id_rol);
CREATE INDEX IF NOT EXISTS idx_usuarios_parroquia        ON usuarios(id_parroquia);
CREATE INDEX IF NOT EXISTS idx_usuarios_estado           ON usuarios(estado);
CREATE INDEX IF NOT EXISTS idx_usuarios_bloqueado_hasta  ON usuarios(bloqueado_hasta);


CREATE TABLE IF NOT EXISTS intentos_login (
    id_intento        BIGSERIAL    PRIMARY KEY,
    correo_intentado  VARCHAR(120) NOT NULL,
    id_usuario        UUID         NULL REFERENCES usuarios(id_usuario) ON UPDATE CASCADE ON DELETE SET NULL,
    direccion_ip      INET         NOT NULL,
    exitoso           BOOLEAN      NOT NULL,
    user_agent        TEXT         NULL,
    registrado_en     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_intentos_login_correo  ON intentos_login(correo_intentado);
CREATE INDEX IF NOT EXISTS idx_intentos_login_usuario ON intentos_login(id_usuario);
CREATE INDEX IF NOT EXISTS idx_intentos_login_fecha   ON intentos_login(registrado_en DESC);


CREATE TABLE IF NOT EXISTS sesiones_usuario (
    id_sesion        VARCHAR(128) PRIMARY KEY,
    id_usuario       UUID         NOT NULL REFERENCES usuarios(id_usuario) ON UPDATE CASCADE ON DELETE CASCADE,
    token_csrf       VARCHAR(64)  NOT NULL,
    direccion_ip     INET         NULL,
    ultimo_acceso    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    expira_en        TIMESTAMPTZ  NOT NULL,
    creado_en        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sesiones_usuario ON sesiones_usuario(id_usuario);
CREATE INDEX IF NOT EXISTS idx_sesiones_expira  ON sesiones_usuario(expira_en);


CREATE TABLE IF NOT EXISTS usuario_telefonos (
    id_usuario    UUID        NOT NULL REFERENCES usuarios(id_usuario) ON UPDATE CASCADE ON DELETE CASCADE,
    telefono      VARCHAR(20) NOT NULL,
    etiqueta      VARCHAR(30) NOT NULL DEFAULT 'Principal',
    es_principal  BOOLEAN     NOT NULL DEFAULT FALSE,
    PRIMARY KEY (id_usuario, telefono)
);

CREATE TABLE IF NOT EXISTS usuario_correos_adicionales (
    id_usuario  UUID         NOT NULL REFERENCES usuarios(id_usuario) ON UPDATE CASCADE ON DELETE CASCADE,
    correo      VARCHAR(120) NOT NULL,
    PRIMARY KEY (id_usuario, correo)
);


CREATE TABLE IF NOT EXISTS direcciones_envio (
    id_direccion         UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    id_usuario           UUID         NOT NULL REFERENCES usuarios(id_usuario) ON UPDATE CASCADE ON DELETE CASCADE,
    alias                VARCHAR(50)  NOT NULL DEFAULT 'Casa',
    id_parroquia         INTEGER      NOT NULL REFERENCES venezuela_parroquias(id_parroquia) ON UPDATE CASCADE ON DELETE RESTRICT,
    id_ciudad            INTEGER      NOT NULL REFERENCES venezuela_ciudades(id_ciudad) ON UPDATE CASCADE ON DELETE RESTRICT,
    direccion_detallada  TEXT         NOT NULL,
    punto_referencia     VARCHAR(150),
    es_predeterminada    BOOLEAN      NOT NULL DEFAULT FALSE,
    creado_en            TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_direcciones_usuario ON direcciones_envio(id_usuario);


CREATE OR REPLACE FUNCTION fn_validar_coherencia_territorial()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_estado_parroquia INTEGER;
    v_estado_ciudad    INTEGER;
BEGIN
    IF NEW.id_parroquia IS NOT NULL AND NEW.id_ciudad IS NOT NULL THEN
        SELECT m.id_estado INTO v_estado_parroquia
        FROM venezuela_parroquias p
        JOIN venezuela_municipios m ON m.id_municipio = p.id_municipio
        WHERE p.id_parroquia = NEW.id_parroquia;

        SELECT c.id_estado INTO v_estado_ciudad
        FROM venezuela_ciudades c
        WHERE c.id_ciudad = NEW.id_ciudad;

        IF v_estado_parroquia IS DISTINCT FROM v_estado_ciudad THEN
            RAISE EXCEPTION 'Inconsistencia territorial: la parroquia (%) y la ciudad (%) pertenecen a estados diferentes.',
                NEW.id_parroquia, NEW.id_ciudad;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_usuarios_validar_territorio ON usuarios;
CREATE TRIGGER trg_usuarios_validar_territorio
BEFORE INSERT OR UPDATE OF id_parroquia, id_ciudad ON usuarios
FOR EACH ROW EXECUTE FUNCTION fn_validar_coherencia_territorial();

DROP TRIGGER IF EXISTS trg_direcciones_validar_territorio ON direcciones_envio;
CREATE TRIGGER trg_direcciones_validar_territorio
BEFORE INSERT OR UPDATE OF id_parroquia, id_ciudad ON direcciones_envio
FOR EACH ROW EXECUTE FUNCTION fn_validar_coherencia_territorial();


CREATE OR REPLACE VIEW vw_ubicacion_completa_venezuela AS
SELECT
    p.id_parroquia,
    p.nombre AS parroquia,
    m.id_municipio,
    m.nombre AS municipio,
    e.id_estado,
    e.nombre AS estado,
    e.iso_3166_2
FROM venezuela_parroquias p
JOIN venezuela_municipios m ON m.id_municipio = p.id_municipio
JOIN venezuela_estados e    ON e.id_estado = m.id_estado;

COMMIT;