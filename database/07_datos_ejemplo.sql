BEGIN;

INSERT INTO colores (codigo, nombre, hex) VALUES
    ('negro', 'Negro', '#000000'),
    ('vinotinto', 'Vinotinto', '#650404'),
    ('rojo', 'Rojo', '#B90F0F'),
    ('blanco', 'Blanco', '#FFFFFF'),
    ('verde_militar', 'Verde militar', '#03341C'),
    ('azul_rey', 'Azul rey', '#1700AC'),
    ('marron', 'Marrón', '#371515'),
    ('beige', 'Beige', '#B5826A')
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO prendas (codigo, nombre, categoria, precio_detal) VALUES
    ('vestido_001', 'Vestido 001', 'dama', 15),
    ('vestido_002', 'Vestido 002', 'dama', 15),
    ('vestido_003', 'Vestido 003', 'dama', 15),
    ('vestido_004', 'Vestido 004', 'dama', 15),
    ('vestido_005', 'Vestido 005', 'dama', 15),
    ('vestido_006', 'Vestido 006', 'dama', 15),
    ('vestido_007', 'Vestido 007', 'dama', 15),
    ('vestido_008', 'Vestido 008', 'dama', 15)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO prenda_colores (id_prenda, id_color, imagen_url)
SELECT
    p.id_prenda,
    c.id_color,
    format(
        'img/colores/%s-%s.png',
        replace(p.codigo, '_', '-'),
        replace(c.codigo, '_', '-')
    )
FROM prendas p
CROSS JOIN colores c
ON CONFLICT (id_prenda, id_color) DO NOTHING;

COMMIT;
