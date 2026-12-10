-- Bodyloveu E-Commerce - PostgreSQL DDL/DML
-- PostgreSQL 15+

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;

CREATE TABLE roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(50) NOT NULL UNIQUE,
    description text,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE permissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code varchar(100) NOT NULL UNIQUE,
    description text,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE role_permissions (
    role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email varchar(254) NOT NULL UNIQUE,
    password_hash_md5_x3 varchar(32) NOT NULL
        CHECK (password_hash_md5_x3 ~ '^[a-f0-9]{32}$'),
    full_name varchar(150) NOT NULL,
    phone varchar(30) NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- password_hash_md5_x3 is MD5(MD5(MD5(password))) as required by the project.
-- The application must never store or log the plaintext password.
CREATE TABLE user_roles (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    assigned_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, role_id)
);

CREATE TABLE password_recovery_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash varchar(64) NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code varchar(30) NOT NULL UNIQUE,
    name varchar(100) NOT NULL,
    is_active boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE garments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id uuid REFERENCES categories(id),
    code varchar(20) NOT NULL UNIQUE,
    name varchar(150) NOT NULL,
    slug varchar(150) NOT NULL UNIQUE,
    detail_price_usd numeric(12,2) NOT NULL CHECK (detail_price_usd >= 0),
    wholesale_price_usd numeric(12,2) NOT NULL CHECK (wholesale_price_usd >= 0),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE garment_colors (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code varchar(30) NOT NULL UNIQUE,
    name varchar(60) NOT NULL,
    hex_color varchar(7) NOT NULL UNIQUE
        CHECK (hex_color ~ '^#[0-9A-Fa-f]{6}$'),
    is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE garment_variants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    garment_id uuid NOT NULL REFERENCES garments(id) ON DELETE CASCADE,
    color_id uuid NOT NULL REFERENCES garment_colors(id),
    stock_quantity integer NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
    real_photo_url text,
    visual_overlay_enabled boolean NOT NULL DEFAULT true,
    stock_note text,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (garment_id, color_id)
);

CREATE TABLE variant_images (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    variant_id uuid NOT NULL REFERENCES garment_variants(id) ON DELETE CASCADE,
    image_url text NOT NULL,
    alt_text varchar(180),
    display_order integer NOT NULL DEFAULT 1 CHECK (display_order > 0),
    is_primary boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (variant_id, display_order)
);

CREATE TABLE carts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE cart_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    cart_id uuid NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    variant_id uuid NOT NULL REFERENCES garment_variants(id),
    quantity integer NOT NULL CHECK (quantity > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (cart_id, variant_id)
);

CREATE TABLE system_settings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    key varchar(100) NOT NULL UNIQUE,
    value_text text,
    value_numeric numeric(18,6),
    value_boolean boolean,
    description text,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE exchange_rates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    fetched_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    effective_date date NOT NULL,
    bs_per_usd numeric(18,6) NOT NULL CHECK (bs_per_usd > 0),
    source varchar(255),
    source_status varchar(30) NOT NULL
        CHECK (source_status IN ('success', 'fallback', 'failed')),
    is_valid boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE payment_methods (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code varchar(30) NOT NULL UNIQUE,
    name varchar(60) NOT NULL,
    is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE payment_accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_method_id uuid NOT NULL REFERENCES payment_methods(id),
    label varchar(100) NOT NULL,
    account_value text,
    is_active boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE delivery_methods (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code varchar(40) NOT NULL UNIQUE,
    name varchar(100) NOT NULL,
    is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE order_statuses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code varchar(40) NOT NULL UNIQUE,
    name varchar(100) NOT NULL,
    sort_order integer NOT NULL UNIQUE CHECK (sort_order > 0),
    is_terminal boolean NOT NULL DEFAULT false
);

CREATE TABLE orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number varchar(30) NOT NULL UNIQUE,
    customer_id uuid NOT NULL REFERENCES users(id),
    status_id uuid NOT NULL REFERENCES order_statuses(id),
    delivery_method_id uuid NOT NULL REFERENCES delivery_methods(id),
    indicative_exchange_rate_id uuid REFERENCES exchange_rates(id),
    confirmed_exchange_rate_id uuid REFERENCES exchange_rates(id),
    wholesale_applied boolean NOT NULL DEFAULT false,
    subtotal_usd numeric(12,2) NOT NULL CHECK (subtotal_usd >= 0),
    shipping_cost_usd numeric(12,2) NOT NULL DEFAULT 0 CHECK (shipping_cost_usd >= 0),
    total_usd numeric(12,2) NOT NULL CHECK (total_usd >= 0),
    recipient_name varchar(150) NOT NULL,
    recipient_phone varchar(30) NOT NULL,
    shipping_address text,
    shipping_city varchar(100),
    shipping_state varchar(100),
    shipping_cost_confirmed_by_advisor boolean NOT NULL DEFAULT false,
    incident_note text,
    confirmed_at timestamptz,
    confirmed_by_user_id uuid REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE order_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    variant_id uuid NOT NULL REFERENCES garment_variants(id),
    quantity integer NOT NULL CHECK (quantity > 0),
    unit_price_usd numeric(12,2) NOT NULL CHECK (unit_price_usd >= 0),
    line_subtotal_usd numeric(12,2) NOT NULL CHECK (line_subtotal_usd >= 0),
    snapshot_garment_name varchar(150) NOT NULL,
    snapshot_garment_code varchar(20) NOT NULL,
    snapshot_color_name varchar(60) NOT NULL,
    snapshot_hex_color varchar(7) NOT NULL,
    UNIQUE (order_id, variant_id)
);

CREATE TABLE payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    payment_method_id uuid NOT NULL REFERENCES payment_methods(id),
    reference_last4 varchar(4) NOT NULL
        CHECK (reference_last4 ~ '^[0-9]{4}$'),
    status varchar(30) NOT NULL DEFAULT 'Reported'
        CHECK (status IN ('Reported', 'Verified', 'Rejected')),
    reported_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    verified_at timestamptz,
    verified_by_user_id uuid REFERENCES users(id)
);

CREATE TABLE order_status_history (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    from_status_id uuid REFERENCES order_statuses(id),
    to_status_id uuid NOT NULL REFERENCES order_statuses(id),
    changed_by_user_id uuid REFERENCES users(id),
    note text,
    changed_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE stock_movements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    variant_id uuid NOT NULL REFERENCES garment_variants(id),
    order_id uuid REFERENCES orders(id),
    movement_type varchar(30) NOT NULL
        CHECK (movement_type IN (
            'order_confirmation',
            'manual_replenishment',
            'manual_adjustment',
            'manual_correction'
        )),
    quantity_change integer NOT NULL,
    quantity_before integer NOT NULL CHECK (quantity_before >= 0),
    quantity_after integer NOT NULL CHECK (quantity_after >= 0),
    reason text,
    created_by_user_id uuid REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (order_id, variant_id)
);

CREATE TABLE color_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id uuid NOT NULL REFERENCES users(id),
    garment_id uuid REFERENCES garments(id),
    requested_color_name varchar(100) NOT NULL,
    requested_hex_color varchar(7)
        CHECK (requested_hex_color IS NULL OR requested_hex_color ~ '^#[0-9A-Fa-f]{6}$'),
    details text,
    status varchar(30) NOT NULL DEFAULT 'Pending'
        CHECK (status IN ('Pending', 'In_review', 'Approved', 'Rejected')),
    advisor_response text,
    reviewed_by_user_id uuid REFERENCES users(id),
    reviewed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE delivery_notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    note_number varchar(30) NOT NULL UNIQUE,
    recipient_name varchar(150) NOT NULL,
    recipient_phone varchar(30) NOT NULL,
    shipping_address text,
    shipping_city varchar(100),
    shipping_state varchar(100),
    payment_reference_last4 varchar(4),
    generated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE non_fiscal_invoices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    invoice_number varchar(30) NOT NULL UNIQUE,
    wholesale_applied boolean NOT NULL,
    subtotal_usd numeric(12,2) NOT NULL CHECK (subtotal_usd >= 0),
    shipping_cost_usd numeric(12,2) NOT NULL CHECK (shipping_cost_usd >= 0),
    total_usd numeric(12,2) NOT NULL CHECK (total_usd >= 0),
    exchange_rate_bs_per_usd numeric(18,6) CHECK (exchange_rate_bs_per_usd > 0),
    total_bs numeric(18,2),
    generated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_garments_category ON garments(category_id);
CREATE INDEX idx_garment_variants_garment ON garment_variants(garment_id);
CREATE INDEX idx_garment_variants_stock ON garment_variants(stock_quantity);
CREATE INDEX idx_cart_items_cart ON cart_items(cart_id);
CREATE INDEX idx_cart_items_variant ON cart_items(variant_id);
CREATE INDEX idx_orders_customer ON orders(customer_id);
CREATE INDEX idx_orders_status ON orders(status_id);
CREATE INDEX idx_orders_created ON orders(created_at);
CREATE INDEX idx_order_items_variant ON order_items(variant_id);
CREATE INDEX idx_payments_order ON payments(order_id);
CREATE INDEX idx_status_history_order ON order_status_history(order_id);
CREATE INDEX idx_stock_movements_variant ON stock_movements(variant_id);
CREATE INDEX idx_stock_movements_order ON stock_movements(order_id);
CREATE INDEX idx_exchange_rates_valid_date ON exchange_rates(is_valid, effective_date DESC);
CREATE INDEX idx_color_requests_status ON color_requests(status);
CREATE UNIQUE INDEX idx_variant_images_primary
    ON variant_images(variant_id)
    WHERE is_primary = true;

CREATE TRIGGER users_updated_at BEFORE UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER garments_updated_at BEFORE UPDATE ON garments
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER garment_variants_updated_at BEFORE UPDATE ON garment_variants
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER carts_updated_at BEFORE UPDATE ON carts
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER cart_items_updated_at BEFORE UPDATE ON cart_items
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER orders_updated_at BEFORE UPDATE ON orders
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER color_requests_updated_at BEFORE UPDATE ON color_requests
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO roles (name, description) VALUES
    ('Cliente', 'Catálogo, carrito, pedidos y solicitudes'),
    ('Asesora de ventas', 'Pagos, pedidos, envíos y solicitudes'),
    ('Administradora', 'Catálogo, variantes, stock, pedidos y reportes'),
    ('Super administrador', 'Acceso total y configuración técnica');

INSERT INTO permissions (code, description) VALUES
    ('account.manage', 'Gestionar los datos propios de la cuenta'),
    ('catalog.view', 'Ver catálogo activo'),
    ('catalog.manage', 'Gestionar prendas y variantes'),
    ('stock.manage', 'Editar y reponer stock'),
    ('order.create', 'Crear pedidos desde el carrito'),
    ('order.view', 'Ver pedidos'),
    ('payment.report_reference', 'Registrar la referencia de pago'),
    ('document.view', 'Ver notas de entrega y facturas no fiscales'),
    ('order.confirm_payment', 'Confirmar pagos y pedidos'),
    ('order.manage_incidents', 'Gestionar incidencias de stock'),
    ('color_request.submit', 'Enviar solicitudes de color'),
    ('color_request.review', 'Evaluar solicitudes de color'),
    ('report.view', 'Ver reportes de ventas'),
    ('settings.manage', 'Gestionar parámetros técnicos'),
    ('user.manage', 'Gestionar usuarios y roles');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'account.manage',
    'catalog.view',
    'order.create',
    'order.view',
    'payment.report_reference',
    'document.view',
    'color_request.submit'
)
WHERE r.name = 'Cliente';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'catalog.view',
    'order.view',
    'order.confirm_payment',
    'order.manage_incidents',
    'stock.manage',
    'document.view',
    'color_request.review'
)
WHERE r.name = 'Asesora de ventas';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'catalog.view',
    'catalog.manage',
    'stock.manage',
    'order.view',
    'order.confirm_payment',
    'order.manage_incidents',
    'color_request.review',
    'report.view',
    'settings.manage'
)
WHERE r.name = 'Administradora';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.name = 'Super administrador';

INSERT INTO categories (code, name, is_active)
VALUES ('female', 'Vestidos femeninos', true);

INSERT INTO garments (
    category_id, code, name, slug,
    detail_price_usd, wholesale_price_usd, is_active
)
SELECT c.id, v.code, v.name, v.slug, 15.00, 11.50, true
FROM categories c
CROSS JOIN (
    VALUES
        ('Vestido 001', 'Vestido 001', 'vestido-001'),
        ('Vestido 002', 'Vestido 002', 'vestido-002'),
        ('Vestido 003', 'Vestido 003', 'vestido-003'),
        ('Vestido 004', 'Vestido 004', 'vestido-004'),
        ('Vestido 005', 'Vestido 005', 'vestido-005'),
        ('Vestido 006', 'Vestido 006', 'vestido-006'),
        ('Vestido 007', 'Vestido 007', 'vestido-007'),
        ('Vestido 008', 'Vestido 008', 'vestido-008')
) AS v(code, name, slug)
WHERE c.code = 'female';

INSERT INTO garment_colors (code, name, hex_color) VALUES
    ('NEGRO', 'Negro', '#000000'),
    ('VINOTINTO', 'Vinotinto', '#650404'),
    ('ROJO', 'Rojo', '#B90F0F'),
    ('BLANCO', 'Blanco', '#FFFFFF'),
    ('VERDE_MILITAR', 'Verde militar', '#03341C'),
    ('AZUL_REY', 'Azul rey', '#1700AC'),
    ('MARRON', 'Marrón', '#371515'),
    ('BEIGE', 'Beige', '#B5826A');

INSERT INTO garment_variants (
    garment_id, color_id, stock_quantity,
    real_photo_url, visual_overlay_enabled, stock_note
)
SELECT g.id, c.id, 0, NULL, true,
       'PLACEHOLDER_PENDIENTE_03'
FROM garments g
CROSS JOIN garment_colors c;

INSERT INTO system_settings (
    key, value_text, value_numeric, value_boolean, description
) VALUES
    (
        'wholesale_minimum_quantity',
        NULL,
        6,
        NULL,
        'Cantidad mínima editable para activar precio mayorista'
    ),
    (
        'wholesale_rule_scope',
        NULL,
        NULL,
        NULL,
        'PENDIENTE-02: definir si el mínimo suma prendas variadas o se calcula por modelo'
    ),
    (
        'wholesale_prices_equal_by_model',
        NULL,
        NULL,
        NULL,
        'PENDIENTE-02: confirmar si todos los modelos usan los mismos precios mayoristas'
    ),
    (
        'bcv_api_endpoint',
        NULL,
        NULL,
        NULL,
        'PENDIENTE-04: endpoint público BCV por configurar'
    ),
    (
        'instagram_handle',
        '@bodyloveu_',
        NULL,
        NULL,
        'Usuario público de Instagram'
    ),
    (
        'color_request_rejection_response',
        NULL,
        NULL,
        NULL,
        'PENDIENTE-05: definir el mensaje o flujo si una solicitud de color es rechazada'
    );

INSERT INTO payment_methods (code, name, is_active) VALUES
    ('PAGO_MOVIL', 'Pago Móvil', true),
    ('BINANCE', 'Binance', true);

INSERT INTO payment_accounts (
    payment_method_id, label, account_value, is_active
)
SELECT id,
       'PENDIENTE-01: datos exactos por configurar',
       NULL,
       false
FROM payment_methods
WHERE code = 'BINANCE';

INSERT INTO delivery_methods (code, name, is_active) VALUES
    ('MRW_NACIONAL', 'MRW nacional', true),
    ('ENVIO_REGIONAL', 'Envío regional', true),
    ('DELIVERY', 'Delivery', true),
    ('TIENDA_FISICA', 'Retiro en tienda física', true);

INSERT INTO order_statuses (code, name, sort_order, is_terminal) VALUES
    ('PENDING_PAYMENT', 'Pendiente de pago', 1, false),
    ('PAID_CONFIRMED', 'Pagado / Confirmado', 2, false),
    ('STOCK_INCIDENT', 'Incidencia de stock', 3, false),
    ('SHIPPED', 'Enviado', 4, false),
    ('DELIVERED', 'Entregado', 5, true),
    ('CANCELLED', 'Cancelado', 6, true);

CREATE OR REPLACE VIEW latest_valid_exchange_rate AS
SELECT *
FROM exchange_rates
WHERE is_valid = true
ORDER BY effective_date DESC, fetched_at DESC
LIMIT 1;

CREATE OR REPLACE VIEW confirmed_paid_orders AS
SELECT o.*
FROM orders o
JOIN order_statuses s ON s.id = o.status_id
WHERE s.code = 'PAID_CONFIRMED';

CREATE OR REPLACE VIEW garment_sales_confirmed AS
SELECT
    g.id AS garment_id,
    g.code AS garment_code,
    g.name AS garment_name,
    SUM(oi.quantity)::integer AS quantity_sold,
    SUM(oi.line_subtotal_usd) AS sales_usd
FROM confirmed_paid_orders o
JOIN order_items oi ON oi.order_id = o.id
JOIN garment_variants gv ON gv.id = oi.variant_id
JOIN garments g ON g.id = gv.garment_id
GROUP BY g.id, g.code, g.name;

CREATE OR REPLACE FUNCTION garment_sales_by_period(
    p_start_at timestamptz,
    p_end_at timestamptz
)
RETURNS TABLE(
    garment_id uuid,
    garment_code varchar,
    garment_name varchar,
    quantity_sold integer,
    sales_usd numeric
)
LANGUAGE sql
STABLE
AS $$
    SELECT
        g.id,
        g.code,
        g.name,
        SUM(oi.quantity)::integer,
        SUM(oi.line_subtotal_usd)
    FROM orders o
    JOIN order_statuses s ON s.id = o.status_id
    JOIN order_items oi ON oi.order_id = o.id
    JOIN garment_variants gv ON gv.id = oi.variant_id
    JOIN garments g ON g.id = gv.garment_id
    WHERE s.code = 'PAID_CONFIRMED'
      AND o.confirmed_at >= p_start_at
      AND o.confirmed_at < p_end_at
    GROUP BY g.id, g.code, g.name
    ORDER BY SUM(oi.quantity) DESC, g.code;
$$;

CREATE OR REPLACE FUNCTION user_has_role(p_user_id uuid, p_role_name text)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM user_roles ur
        JOIN roles r ON r.id = ur.role_id
        WHERE ur.user_id = p_user_id
          AND r.name = p_role_name
          AND r.name IN (
              'Asesora de ventas',
              'Administradora',
              'Super administrador'
          )
    );
$$;

CREATE OR REPLACE FUNCTION change_order_status(
    p_order_id uuid,
    p_to_status_code varchar,
    p_actor_user_id uuid,
    p_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
    v_from_status_id uuid;
    v_to_status_id uuid;
BEGIN
    SELECT status_id INTO v_from_status_id
    FROM orders
    WHERE id = p_order_id
    FOR UPDATE;

    SELECT id INTO v_to_status_id
    FROM order_statuses
    WHERE code = p_to_status_code;

    UPDATE orders
    SET status_id = v_to_status_id,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = p_order_id;

    INSERT INTO order_status_history (
        order_id, from_status_id, to_status_id,
        changed_by_user_id, note
    )
    VALUES (
        p_order_id, v_from_status_id, v_to_status_id,
        p_actor_user_id, p_note
    );
END;
$$;

CREATE OR REPLACE FUNCTION confirm_paid_order(
    p_order_id uuid,
    p_actor_user_id uuid
)
RETURNS TABLE(successful boolean, message text)
LANGUAGE plpgsql
AS $$
DECLARE
    v_pending_status_id uuid;
    v_paid_status_id uuid;
    v_incident_status_id uuid;
    v_status_id uuid;
    v_variant_id uuid;
    v_requested integer;
    v_before integer;
    v_after integer;
    v_valid_rate_id uuid;
    v_payment_status varchar(30);
BEGIN
    IF NOT user_has_role(p_actor_user_id, 'Asesora de ventas')
       AND NOT user_has_role(p_actor_user_id, 'Administradora')
       AND NOT user_has_role(p_actor_user_id, 'Super administrador') THEN
        RETURN QUERY SELECT false, 'El usuario no puede confirmar pagos';
        RETURN;
    END IF;

    SELECT status_id INTO v_status_id
    FROM orders
    WHERE id = p_order_id
    FOR UPDATE;

    SELECT id INTO v_pending_status_id
    FROM order_statuses WHERE code = 'PENDING_PAYMENT';
    SELECT id INTO v_paid_status_id
    FROM order_statuses WHERE code = 'PAID_CONFIRMED';
    SELECT id INTO v_incident_status_id
    FROM order_statuses WHERE code = 'STOCK_INCIDENT';

    IF v_status_id IS DISTINCT FROM v_pending_status_id THEN
        RETURN QUERY SELECT false, 'La orden no está pendiente de pago';
        RETURN;
    END IF;

    SELECT status INTO v_payment_status
    FROM payments
    WHERE order_id = p_order_id;

    IF v_payment_status IS NULL OR v_payment_status = 'Rejected' THEN
        RETURN QUERY SELECT false,
            'La orden no tiene una referencia de pago disponible para confirmar';
        RETURN;
    END IF;

    SELECT id INTO v_valid_rate_id
    FROM latest_valid_exchange_rate;

    IF v_valid_rate_id IS NULL THEN
        RETURN QUERY SELECT false,
            'No existe una tasa BCV válida para confirmar el pago';
        RETURN;
    END IF;

    FOR v_variant_id, v_requested IN
        SELECT oi.variant_id, SUM(oi.quantity)::integer
        FROM order_items oi
        WHERE oi.order_id = p_order_id
        GROUP BY oi.variant_id
        ORDER BY oi.variant_id
    LOOP
        SELECT stock_quantity
        INTO v_before
        FROM garment_variants
        WHERE id = v_variant_id
        FOR UPDATE;

        IF v_before < v_requested THEN
            UPDATE orders
            SET status_id = v_incident_status_id,
                incident_note = 'Stock insuficiente al confirmar el pago',
                updated_at = CURRENT_TIMESTAMP
            WHERE id = p_order_id;

            INSERT INTO order_status_history (
                order_id, from_status_id, to_status_id,
                changed_by_user_id, note
            )
            VALUES (
                p_order_id, v_pending_status_id, v_incident_status_id,
                p_actor_user_id, 'Stock insuficiente al confirmar el pago'
            );

            RETURN QUERY SELECT false, 'Incidencia de stock';
            RETURN;
        END IF;
    END LOOP;

    FOR v_variant_id, v_requested IN
        SELECT oi.variant_id, SUM(oi.quantity)::integer
        FROM order_items oi
        WHERE oi.order_id = p_order_id
        GROUP BY oi.variant_id
        ORDER BY oi.variant_id
    LOOP
        SELECT stock_quantity
        INTO v_before
        FROM garment_variants
        WHERE id = v_variant_id
        FOR UPDATE;

        v_after := v_before - v_requested;

        UPDATE garment_variants
        SET stock_quantity = v_after,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = v_variant_id;

        INSERT INTO stock_movements (
            variant_id, order_id, movement_type,
            quantity_change, quantity_before, quantity_after,
            reason, created_by_user_id
        )
        VALUES (
            v_variant_id, p_order_id, 'order_confirmation',
            -v_requested, v_before, v_after,
            'Descuento al confirmar pago manual',
            p_actor_user_id
        );
    END LOOP;

    UPDATE orders
    SET status_id = v_paid_status_id,
        confirmed_at = CURRENT_TIMESTAMP,
        confirmed_by_user_id = p_actor_user_id,
        confirmed_exchange_rate_id = v_valid_rate_id,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = p_order_id;

    UPDATE payments
    SET status = 'Verified',
        verified_at = CURRENT_TIMESTAMP,
        verified_by_user_id = p_actor_user_id
    WHERE order_id = p_order_id;

    INSERT INTO order_status_history (
        order_id, from_status_id, to_status_id,
        changed_by_user_id, note
    )
    VALUES (
        p_order_id, v_pending_status_id, v_paid_status_id,
        p_actor_user_id, 'Pago verificado manualmente'
    );

    RETURN QUERY SELECT true, 'Pedido pagado y confirmado';
END;
$$;

COMMIT;
