# Instalación, despliegue y reversión

## Requisitos

- Node.js 18 o superior, PostgreSQL con `pgcrypto` y Python 3.11 o superior (probado con 3.14).
- No hace falta GPU. Medido en un Mac con Apple Silicon: el procesador ocupa unos 640 MB con los dos modelos de IA cargados. Reserva 1,5 GB de RAM libre para fotos de alta resolución.
- Disco: 170 MB para los modelos opcionales, más las fotos y variantes.

## 1. Base de datos

Haz primero una copia de seguridad:

```bash
pg_dump "$DATABASE_URL" -Fc -f antes-de-personalizacion.dump
```

Instalación nueva: ejecuta `database/01_…sql` a `database/10_modulo_personalizacion.sql`, en orden. Si la base ya existe, solo la 10:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/10_modulo_personalizacion.sql
```

La migración 10 solo agrega tablas y columnas, conserva las prendas, colores y existencias, y se puede repetir.

> La migración 09 original tenía un error de sintaxis y no llegaba a aplicarse. Si tu base se creó con ella, ejecuta antes la versión corregida.

## 2. Configuración

Copia `backend/.env.example` a `backend/.env` y define `DATABASE_URL` y `PROCESADOR_TOKEN`. Genera el token con:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Los dos servicios leen ese mismo archivo. No lo subas a git.

## 3. Procesador de imágenes

macOS o Linux, dentro de `procesador/`:

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
```

```bash
.venv/bin/python iniciar.py
```

Windows (no probado en este trabajo):

```powershell
py -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python iniciar.py
```

Escucha solo en `127.0.0.1:8090`. No lo expongas a internet.

### IA opcional

Sin este paso funciona la selección con GrabCut y la edición manual.

```bash
.venv/bin/pip install -r requirements-ia.txt
```

```bash
.venv/bin/python descargar_modelos.py sam2
```

```bash
.venv/bin/python descargar_modelos.py multiclase
```

La descarga comprueba la huella SHA-256. `PROCESADOR_IA=no` desactiva los modelos aunque estén instalados.

## 4. Servidor

Dentro de `backend/`:

```bash
npm install
```

```bash
npm start
```

Con el procesador encendido, lleva las 8 prendas anteriores al panel para poder editarlas. No cambia lo que ve la tienda y se puede repetir:

```bash
npm run importar-catalogo
```

## 5. Cuenta de administradora

La aplicación no tiene alta de personal. Registra la cuenta desde la página y asígnale el rol en la base de datos:

```sql
UPDATE usuarios SET id_rol = (SELECT id_rol FROM roles WHERE nombre = 'Administradora')
WHERE correo_principal = 'correo@ejemplo.com';
```

## Producción

- Mantén los dos procesos con un supervisor (systemd, PM2 o un servicio de Windows).
- Usa HTTPS delante de Node.
- Incluye `storage/` y la base de datos **en la misma copia de seguridad**: una sin la otra no sirve.
- Programa una vez por semana `npm run limpiar-medios`, que retira archivos que ya no usa ningún producto.
- El límite de vistas previas es por dirección IP. Detrás de un proxy inverso, configura `trust proxy` en Express; si no, todas las clientas compartirán el mismo límite.

## Reversión

1. Detén los dos servicios y haz una copia de la base de datos y de `storage/`.
2. Vuelve al código anterior.
3. Opcional: elimina las tablas nuevas. El código anterior funciona sin este paso, porque `prenda_colores` se mantiene al día.

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reversion/10_revertir_personalizacion.sql
```

Ese script **borra** las capas, máscaras, variantes por talla y trabajos. Conserva las prendas, los pedidos y el resumen de colores. Se comprobó la secuencia aplicar → aplicar → revertir → aplicar → revertir sin cambios en las 64 filas de colores y existencias originales.

Las prendas creadas con el panel siguen en la tabla `prendas`, pero sus imágenes están en `/media`, que el código anterior no sirve: retíralas de la tienda antes de revertir.
