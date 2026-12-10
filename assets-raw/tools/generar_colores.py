"""Prepara recortes limpios y genera las variantes de color de Bodyloveu."""

import json
import sys
from pathlib import Path

import numpy as np
import pymupdf
from PIL import Image, ImageDraw, ImageFilter


RAIZ = Path(__file__).resolve().parents[2]
FRONTEND = RAIZ / "frontend"
ASSETS_RAW = RAIZ / "assets-raw"
COLORES = [
    ("negro", "Negro", "#000000"),
    ("vinotinto", "Vinotinto", "#650404"),
    ("rojo", "Rojo", "#B90F0F"),
    ("blanco", "Blanco", "#FFFFFF"),
    ("verde_militar", "Verde militar", "#03341C"),
    ("azul_rey", "Azul rey", "#1700AC"),
    ("marron", "Marrón", "#371515"),
    ("beige", "Beige", "#B5826A"),
]
FONDO_CATALOGO = np.array([255, 224, 237], dtype=np.int16)
TOLERANCIA_FONDO = 23


def buscar_catalogo():
    """Localiza la copia del catálogo solicitada, sin elegir el informe."""
    ubicaciones = [RAIZ, Path.home() / "Downloads"]
    candidatos = []
    for carpeta in ubicaciones:
        candidatos.extend(carpeta.glob("Copy of CATA*BODYLOVEU 2026*.pdf"))

    candidatos = [ruta for ruta in candidatos if ruta.name.endswith("2026.pdf")]
    if not candidatos:
        raise FileNotFoundError(
            "Copia 'Copy of CATÁLOGO BODYLOVEU 2026.pdf' a Descargas o a la raíz del proyecto."
        )
    return candidatos[0]


def extraer_fotos():
    """Extrae las fotos incrustadas de las páginas 3 a 10 a img/original."""
    carpeta = FRONTEND / "img" / "original"
    carpeta.mkdir(parents=True, exist_ok=True)
    documento = pymupdf.open(buscar_catalogo())

    if documento.page_count < 10:
        raise ValueError("El catálogo debe tener por lo menos 10 páginas.")

    for numero, indice_pagina in enumerate(range(2, 10), start=1):
        imagenes = documento[indice_pagina].get_images(full=True)
        if not imagenes:
            raise ValueError("No se encontró una foto en la página {}.".format(indice_pagina + 1))

        xref = max(imagenes, key=lambda imagen: imagen[2] * imagen[3])[0]
        pixmap = pymupdf.Pixmap(documento, xref)
        if pixmap.n > 4:
            pixmap = pymupdf.Pixmap(pymupdf.csRGB, pixmap)
        destino = carpeta / "vestido-{:03d}.png".format(numero)
        if not destino.exists():
            pixmap.save(str(destino))


def llenar_componente(candidato, inicio, llenos):
    """Rellena una zona conectada usando líneas horizontales, sin modelos extra."""
    alto, ancho = candidato.shape
    pila = [inicio]

    while pila:
        x, y = pila.pop()
        if x < 0 or x >= ancho or y < 0 or y >= alto:
            continue
        if not candidato[y, x] or llenos[y, x]:
            continue

        izquierda = x
        while izquierda > 0 and candidato[y, izquierda - 1] and not llenos[y, izquierda - 1]:
            izquierda -= 1
        derecha = x
        while derecha + 1 < ancho and candidato[y, derecha + 1] and not llenos[y, derecha + 1]:
            derecha += 1
        llenos[y, izquierda:derecha + 1] = True

        for fila_vecina in (y - 1, y + 1):
            if fila_vecina < 0 or fila_vecina >= alto:
                continue
            columna = izquierda
            while columna <= derecha:
                if candidato[fila_vecina, columna] and not llenos[fila_vecina, columna]:
                    pila.append((columna, fila_vecina))
                    while (
                        columna <= derecha
                        and candidato[fila_vecina, columna]
                        and not llenos[fila_vecina, columna]
                    ):
                        columna += 1
                columna += 1
    return llenos


def pixeles_conectados_al_borde(candidato):
    """Marca solo el rosa parecido al fondo que llega hasta el borde."""
    alto, ancho = candidato.shape
    fondo = np.zeros((alto, ancho), dtype=bool)
    bordes = (
        [(x, 0) for x in range(ancho)]
        + [(x, alto - 1) for x in range(ancho)]
        + [(0, y) for y in range(1, alto - 1)]
        + [(ancho - 1, y) for y in range(1, alto - 1)]
    )
    for punto in bordes:
        x, y = punto
        if candidato[y, x] and not fondo[y, x]:
            llenar_componente(candidato, punto, fondo)
    return fondo


def componente_mas_grande(mascara):
    """Conserva la zona conectada de mayor tamaño y descarta motas."""
    alto, ancho = mascara.shape
    centro_x = int(ancho * 0.5)
    centro_y = int(alto * 0.65)
    zona_central = mascara[
        int(alto * 0.20):int(alto * 0.95),
        int(ancho * 0.15):int(ancho * 0.85),
    ]
    posiciones = np.argwhere(zona_central)
    if not len(posiciones):
        raise ValueError("No se pudo encontrar la figura en una de las fotos.")

    posiciones[:, 0] += int(alto * 0.20)
    posiciones[:, 1] += int(ancho * 0.15)
    distancia = (
        (posiciones[:, 1] - centro_x) ** 2
        + (posiciones[:, 0] - centro_y) ** 2
    )
    y, x = posiciones[np.argmin(distancia)]
    return llenar_componente(mascara, (int(x), int(y)), np.zeros_like(mascara))


def rellenar_huecos(mascara):
    """Rellena huecos cerrados: el fondo exterior ya se identificó aparte."""
    alto, ancho = mascara.shape
    exterior = np.zeros((alto, ancho), dtype=bool)
    bordes = (
        [(x, 0) for x in range(ancho)]
        + [(x, alto - 1) for x in range(ancho)]
        + [(0, y) for y in range(1, alto - 1)]
        + [(ancho - 1, y) for y in range(1, alto - 1)]
    )
    for punto in bordes:
        x, y = punto
        if not mascara[y, x] and not exterior[y, x]:
            llenar_componente(~mascara, punto, exterior)
    return ~exterior


def recortar_modelo(
    origen,
    limpiar_fondo_interior=False,
    tolerancia_hueco=TOLERANCIA_FONDO,
    tolerancia_fondo=TOLERANCIA_FONDO,
    rellenar_huecos_cerrados=True,
):
    """Quita el fondo conectado, limpia huecos y suaviza el borde."""
    imagen = Image.open(origen).convert("RGB")
    rgb = np.asarray(imagen, dtype=np.int16)
    diferencia = np.max(np.abs(rgb - FONDO_CATALOGO), axis=2)
    candidato_fondo = diferencia <= tolerancia_fondo
    fondo = pixeles_conectados_al_borde(candidato_fondo)
    if limpiar_fondo_interior:
        candidato_hueco = diferencia <= tolerancia_hueco
        exterior_huecos = pixeles_conectados_al_borde(candidato_hueco)
        fondo_interior = candidato_hueco & ~exterior_huecos

    figura = ~fondo
    # Cierra cortes de uno o dos píxeles antes de quitar artefactos aislados.
    mascara = Image.fromarray(figura.astype(np.uint8) * 255, mode="L")
    mascara = mascara.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
    figura = np.asarray(mascara) > 0
    if rellenar_huecos_cerrados:
        figura = rellenar_huecos(figura)
    figura = componente_mas_grande(figura)

    # Una erosión corta retira el halo claro del borde sin deformar la silueta.
    alfa = Image.fromarray(figura.astype(np.uint8) * 255, mode="L")
    alfa = alfa.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))

    resultado = imagen.convert("RGBA")
    if limpiar_fondo_interior:
        pixeles = np.asarray(resultado).copy()
        pixeles[fondo_interior, :3] = 255
        resultado = Image.fromarray(pixeles, mode="RGBA")
    resultado.putalpha(alfa)
    return resultado


def quitar_contaminacion_fondo(imagen):
    """Neutraliza el rosa residual en el borde del recorte."""
    rgba = np.asarray(imagen.convert("RGBA"), dtype=np.uint8).copy()
    alfa = rgba[:, :, 3]
    transparencia = Image.fromarray((alfa == 0).astype(np.uint8) * 255)
    borde = np.asarray(transparencia.filter(ImageFilter.MaxFilter(9))) > 0
    rojo, verde, azul = (
        rgba[:, :, 0].astype(np.int16),
        rgba[:, :, 1].astype(np.int16),
        rgba[:, :, 2].astype(np.int16),
    )
    contaminacion_rosa = (
        borde
        & (alfa > 0)
        & (rojo - verde > 8)
        & (azul - verde > 5)
    )
    rgba[contaminacion_rosa, :3] = 255
    color = rgba[:, :, :3].astype(np.int16)
    diferencia_fondo = np.max(np.abs(color - FONDO_CATALOGO), axis=2)
    fondo_residual = (
        (alfa > 0)
        & (diferencia_fondo <= 28)
        & (rojo - verde > 8)
        & (azul - verde > 5)
    )
    rgba[fondo_residual, 3] = 0
    alfa = rgba[:, :, 3]
    transparencia = Image.fromarray((alfa == 0).astype(np.uint8) * 255)
    borde_actual = np.asarray(transparencia.filter(ImageFilter.MaxFilter(9))) > 0
    rojo, verde, azul = (
        rgba[:, :, 0].astype(np.int16),
        rgba[:, :, 1].astype(np.int16),
        rgba[:, :, 2].astype(np.int16),
    )
    rosa_residual = borde_actual & (alfa > 0) & (rojo - verde > 8) & (azul - verde > 5)
    rgba[rosa_residual, :3] = 255
    alto, ancho = alfa.shape
    fila, columna = np.ogrid[:alto, :ancho]
    halo_cabello = (
        (columna < ancho * 0.45)
        & (fila > alto * 0.35)
        & (fila < alto * 0.65)
        & (rojo > 80)
        & (rojo - verde > 8)
        & (azul - verde > 5)
    )
    rgba[halo_cabello, :3] = np.repeat(verde[halo_cabello, None], 3, axis=1)
    rgba[alfa == 0, :3] = 255
    return Image.fromarray(rgba, mode="RGBA")


def generar_recortes(solo_numero=None):
    """Crea los recortes seleccionados y deja intactas las fuentes."""
    carpeta_fuentes = FRONTEND / "img" / "original"
    carpeta_salida = FRONTEND / "img" / "recortes"
    carpeta_salida.mkdir(parents=True, exist_ok=True)
    numeros = (solo_numero,) if solo_numero is not None else range(1, 9)
    for numero in numeros:
        origen = carpeta_fuentes / "vestido-{:03d}.png".format(numero)
        destino = carpeta_salida / "vestido-{:03d}.png".format(numero)
        if not origen.exists():
            raise FileNotFoundError("Falta la foto original: {}".format(origen))
        tolerancia_hueco = (
            40 if numero == 2 else 30 if numero == 3 else TOLERANCIA_FONDO
        )
        recorte = recortar_modelo(
            origen,
            limpiar_fondo_interior=(numero in (1, 2, 3)),
            tolerancia_hueco=tolerancia_hueco,
            tolerancia_fondo=28 if numero == 4 else TOLERANCIA_FONDO,
            rellenar_huecos_cerrados=(numero != 4),
        )
        if recorte.height > 900:
            nuevo_ancho = round(recorte.width * 900 / recorte.height)
            recorte = recorte.resize(
                (nuevo_ancho, 900),
                Image.Resampling.LANCZOS,
            )
        if numero == 4:
            recorte = quitar_contaminacion_fondo(recorte)
        recorte.save(destino, optimize=True)
        print("Recorte creado:", destino.relative_to(RAIZ))


def coordenadas_poligono(puntos, ancho, alto):
    """Convierte puntos relativos (0 a 1) a píxeles de la foto."""
    return [(round(x * (ancho - 1)), round(y * (alto - 1))) for x, y in puntos]


def crear_mascaras(solo_numero=None):
    """Dibuja límites por vestido y excluye piel, cabello y accesorios."""
    ajustes = json.loads(
        (ASSETS_RAW / "config" / "mascaras.json").read_text(encoding="utf-8")
    )
    carpeta_salida = FRONTEND / "img" / "mascaras"
    carpeta_salida.mkdir(parents=True, exist_ok=True)

    numeros = (solo_numero,) if solo_numero is not None else range(1, 9)
    for numero in numeros:
        clave = "vestido-{:03d}".format(numero)
        configuracion = ajustes[clave]
        foto = Image.open(FRONTEND / "img" / "recortes" / (clave + ".png")).convert("RGBA")
        ancho, alto = foto.size
        dibujo_mascara = Image.new("L", (ancho, alto), 0)
        dibujo = ImageDraw.Draw(dibujo_mascara)

        for poligono in configuracion["poligonos"]:
            dibujo.polygon(coordenadas_poligono(poligono, ancho, alto), fill=255)
        for poligono in configuracion.get("exclusiones", []):
            dibujo.polygon(coordenadas_poligono(poligono, ancho, alto), fill=0)

        rgba = np.asarray(foto, dtype=np.uint8)
        rgb = rgba[:, :, :3].astype(np.int16)
        alpha_figura = rgba[:, :, 3] > 16
        mascara = np.asarray(dibujo_mascara) > 0
        piel = np.zeros_like(mascara)

        if configuracion.get("excluir_piel", False):
            rojo, verde, azul = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
            umbral_piel = float(configuracion.get("umbral_piel", 1.18))
            umbral_azul = float(configuracion.get("umbral_azul_piel", 1.20))
            if configuracion.get("piel_suave", False):
                umbral_piel = 1.05
                umbral_azul = 1.05
            piel = (
                (rojo > 90)
                & (verde > 45)
                & (azul > 20)
                & (rojo > verde * umbral_piel)
                & (rojo > azul * umbral_azul)
                & (rojo - verde > 8)
            )
            mascara &= ~piel

        if configuracion.get("excluir_oscuros", False):
            umbral = int(configuracion.get("umbral_oscuros", 90))
            brillo = np.max(rgb, axis=2)
            oscuros = brillo <= umbral
            if "umbral_croma_oscuros" in configuracion:
                croma = brillo - np.min(rgb, axis=2)
                oscuros &= croma <= int(configuracion["umbral_croma_oscuros"])
            mascara &= ~oscuros

        if configuracion.get("inclusiones"):
            mascara_inclusiones = Image.new("L", (ancho, alto), 0)
            dibujo_inclusiones = ImageDraw.Draw(mascara_inclusiones)
            for poligono in configuracion["inclusiones"]:
                dibujo_inclusiones.polygon(
                    coordenadas_poligono(poligono, ancho, alto),
                    fill=255,
                )
            mascara |= (np.asarray(mascara_inclusiones) > 0) & alpha_figura

        if "tolerancia_fondo_mascara" in configuracion:
            diferencia_fondo = np.max(
                np.abs(rgb - FONDO_CATALOGO),
                axis=2,
            )
            mascara &= diferencia_fondo > int(
                configuracion["tolerancia_fondo_mascara"]
            )

        mascara &= alpha_figura
        mascara_dura = Image.fromarray(mascara.astype(np.uint8) * 255, mode="L")
        # Desenfoca únicamente el borde para evitar contornos duros.
        mascara_suave = mascara_dura.filter(ImageFilter.GaussianBlur(0.8))
        if numero == 4 and configuracion.get("excluir_piel", False):
            mascara_suave_array = np.asarray(mascara_suave).copy()
            mascara_suave_array[piel] = 0
            mascara_suave = Image.fromarray(mascara_suave_array, mode="L")
        salida = carpeta_salida / "mascara-{:03d}.png".format(numero)
        mascara_suave.save(salida, optimize=True)
        print("Máscara creada:", salida.relative_to(RAIZ))


def rgb_desde_hex(color_hex):
    """Convierte un color #RRGGBB a valores RGB."""
    return np.array(
        [int(color_hex[posicion:posicion + 2], 16) for posicion in (1, 3, 5)],
        dtype=np.float32,
    )


def recolorear(foto, mascara, color_hex):
    """Aplica color a la tela usando la luz original para conservar pliegues."""
    rgba = np.asarray(foto.convert("RGBA"), dtype=np.uint8)
    original = rgba[:, :, :3].astype(np.float32)
    mask = np.asarray(mascara.convert("L"), dtype=np.float32) / 255.0
    luminancia = (
        0.2126 * original[:, :, 0]
        + 0.7152 * original[:, :, 1]
        + 0.0722 * original[:, :, 2]
    )

    zonas = mask > 0.35
    if not np.any(zonas):
        raise ValueError("La máscara de tela está vacía.")
    inferior, superior = np.percentile(luminancia[zonas], [3, 97])
    escala = max(float(superior - inferior), 1.0)
    pliegue = np.clip((luminancia - inferior) / escala, 0.0, 1.0)
    rgb_nuevo = rgb_desde_hex(color_hex)

    if color_hex == "#000000":
        # El negro recibe reflejos grises discretos para que se lean los pliegues.
        tela = np.repeat((7.0 + 48.0 * np.power(pliegue, 1.15))[:, :, None], 3, axis=2)
    elif color_hex == "#FFFFFF":
        ganancia = 0.62 + 0.37 * pliegue
        tela = rgb_nuevo[None, None, :] * ganancia[:, :, None]
    elif color_hex in ("#650404", "#371515", "#03341C"):
        ganancia = 0.55 + 0.78 * pliegue
        tela = rgb_nuevo[None, None, :] * ganancia[:, :, None]
    elif color_hex == "#B5826A":
        ganancia = 0.72 + 0.52 * pliegue
        tela = rgb_nuevo[None, None, :] * ganancia[:, :, None]
    else:
        ganancia = 0.58 + 0.68 * pliegue
        tela = rgb_nuevo[None, None, :] * ganancia[:, :, None]

    peso = mask[:, :, None]
    resultado = rgba.copy()
    resultado[:, :, :3] = np.clip(
        original * (1.0 - peso) + tela * peso,
        0,
        255,
    ).astype(np.uint8)
    return Image.fromarray(resultado, mode="RGBA")


def generar_colores(solo_numero=None):
    """Genera las variantes de color seleccionadas."""
    carpeta = FRONTEND / "img" / "colores"
    carpeta.mkdir(parents=True, exist_ok=True)

    numeros = (solo_numero,) if solo_numero is not None else range(1, 9)
    for numero in numeros:
        clave = "vestido-{:03d}".format(numero)
        foto = Image.open(FRONTEND / "img" / "recortes" / (clave + ".png")).convert("RGBA")
        mascara = Image.open(
            FRONTEND / "img" / "mascaras" / ("mascara-{:03d}.png".format(numero))
        ).convert("L")
        for slug, _, color_hex in COLORES:
            destino = carpeta / "{}-{}.png".format(clave, slug.replace("_", "-"))
            recolorear(foto, mascara, color_hex).save(destino, optimize=True)
    print("Variantes de color creadas.")


def generar_datos_js():
    """Actualiza las rutas de imágenes del catálogo sin cambiar sus precios."""
    lineas = ["const PRENDAS = ["]
    colores = [(slug, slug.replace("_", "-")) for slug, _, _ in COLORES]
    for numero in range(1, 9):
        vestido = "vestido-{:03d}".format(numero)
        lineas.extend([
            "  {",
            '    id: "vestido_{:03d}",'.format(numero),
            '    nombre: "Vestido {:03d}",'.format(numero),
            '    categoria: "dama",',
            "    precioDetal: 15,",
            "    imagenes: {",
        ])
        for indice, (color_id, color_archivo) in enumerate(colores):
            coma = "," if indice < len(colores) - 1 else ""
            ruta = "img/colores/{}-{}.png".format(vestido, color_archivo)
            lineas.append('      "{}": "{}"{}'.format(color_id, ruta, coma))
        lineas.extend(["    }", "  }" + ("," if numero < 8 else "")])
    lineas.append("];")
    (FRONTEND / "js" / "prendas.js").write_text(
        "\n".join(lineas) + "\n",
        encoding="utf-8",
    )


def generar_revision_html():
    """Crea una página de control con la matriz de ocho vestidos por ocho colores."""
    filas = []
    for numero in range(1, 9):
        vestido = "vestido-{:03d}".format(numero)
        tarjetas = []
        for slug, nombre, _ in COLORES:
            archivo = "{}-{}.png".format(vestido, slug.replace("_", "-"))
            tarjetas.append(
                '<figure><img src="img/colores/{}" alt="{} en {}">'
                "<figcaption>{}</figcaption></figure>".format(
                    archivo, vestido.replace("-", " ").title(), nombre, nombre
                )
            )
        filas.append(
            '<section class="fila"><h2>Vestido {:03d}</h2><div class="variantes">{}</div></section>'.format(
                numero, "\n".join(tarjetas)
            )
        )

    contenido = """<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Revisión de colores | Bodyloveu</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:24px;background:#fff;color:#3B1A2A;font:14px Arial,sans-serif}
h1{color:#8E1046}h2{font-size:16px;margin:0 0 8px}.fila{margin:20px 0;padding-bottom:14px;border-bottom:1px solid #eadde3}
.variantes{display:grid;grid-template-columns:repeat(8,minmax(120px,1fr));gap:8px;overflow-x:auto}
figure{margin:0;min-width:120px;padding:6px;border:1px solid #eee;border-radius:8px;background:#fff}
img{display:block;width:100%;height:210px;object-fit:contain;background:#fff}figcaption{text-align:center;padding:5px;font-weight:bold}
@media(max-width:700px){body{padding:14px}.variantes{grid-template-columns:repeat(8,120px)}}
</style></head><body><h1>Revisión visual · 64 combinaciones</h1>
<p>Fondo blanco · Ocho vestidos × ocho colores.</p>
{filas}</body></html>""".replace("{filas}", "\n".join(filas))
    revision = RAIZ / "docs" / "revisiones" / "revision-colores.html"
    revision.parent.mkdir(parents=True, exist_ok=True)
    revision.write_text(
        contenido.replace('src="img/', 'src="../../frontend/img/'),
        encoding="utf-8",
    )


def main():
    modo = sys.argv[1] if len(sys.argv) > 1 else "--todo"
    if modo == "--vestido-001":
        print("Limpiando el recorte de Vestido 001...")
        generar_recortes(1)
        print("Creando su máscara de tela...")
        crear_mascaras(1)
        print("Generando sus colores...")
        generar_colores(1)
        return
    if modo == "--vestido-002":
        print("Limpiando el recorte de Vestido 002...")
        generar_recortes(2)
        print("Creando su máscara de tela...")
        crear_mascaras(2)
        print("Generando sus colores...")
        generar_colores(2)
        return
    if modo == "--vestido-003":
        print("Limpiando el recorte de Vestido 003...")
        generar_recortes(3)
        print("Creando su máscara de tela...")
        crear_mascaras(3)
        print("Generando sus colores...")
        generar_colores(3)
        return
    if modo == "--vestido-004":
        print("Limpiando el recorte de Vestido 004...")
        generar_recortes(4)
        print("Creando su máscara de tela...")
        crear_mascaras(4)
        print("Generando sus colores...")
        generar_colores(4)
        return
    if modo not in ("--recortes", "--todo"):
        raise ValueError(
            "Usa: python generar_colores.py "
            "[--recortes | --todo | --vestido-001 | --vestido-002 | "
            "--vestido-003 | --vestido-004]"
        )

    print("Extrayendo las fotos originales del catálogo...")
    extraer_fotos()
    print("Limpiando los recortes...")
    generar_recortes()

    if modo == "--todo":
        print("Creando máscaras de tela...")
        crear_mascaras()
        print("Generando colores...")
        generar_colores()
        generar_datos_js()
        generar_revision_html()
        print("Listo: abre revision-colores.html para revisar las 64 imágenes.")


if __name__ == "__main__":
    main()
