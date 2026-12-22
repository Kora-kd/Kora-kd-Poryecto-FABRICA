"""Lectura segura y escritura atómica de imágenes."""

import hashlib
import io
import os
import uuid

import numpy as np
from PIL import Image, ImageCms, ImageOps

EXTENSIONES = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}


class ImagenInvalida(ValueError):
    """El archivo no es una imagen aceptable; el mensaje es para el usuario."""


def abrir_foto(datos, max_pixeles, lado_minimo):
    """Decodifica una foto subida. Devuelve (imagen RGB/RGBA en sRGB, formato)."""
    try:
        # Solo estos decodificadores: el contenido manda, no la extensión.
        with Image.open(io.BytesIO(datos), formats=list(EXTENSIONES)) as cabecera:
            formato = cabecera.format
            ancho, alto = cabecera.size
            if ancho * alto > max_pixeles:
                raise ImagenInvalida(
                    f"La imagen supera el máximo de {max_pixeles // 1_000_000} megapíxeles."
                )
            if min(ancho, alto) < lado_minimo:
                raise ImagenInvalida(f"Cada lado debe medir al menos {lado_minimo} píxeles.")
            if getattr(cabecera, "n_frames", 1) > 1:
                raise ImagenInvalida("No se admiten imágenes animadas.")
            cabecera.load()
            imagen = ImageOps.exif_transpose(cabecera)
    except ImagenInvalida:
        raise
    except Exception as error:
        raise ImagenInvalida("El archivo no es una imagen JPG, PNG o WebP válida.") from error

    transparente = "A" in imagen.getbands() or "transparency" in imagen.info
    perfil = imagen.info.get("icc_profile")
    if perfil and imagen.mode in ("RGB", "RGBA"):
        try:
            imagen = ImageCms.profileToProfile(
                imagen, ImageCms.ImageCmsProfile(io.BytesIO(perfil)),
                ImageCms.createProfile("sRGB"),
            )
        except ImageCms.PyCMSError:
            pass  # Perfil dañado: se interpreta como sRGB.
    return imagen.convert("RGBA" if transparente else "RGB"), formato


def reducir(imagen, lado_maximo):
    copia = imagen.copy()
    copia.thumbnail((lado_maximo, lado_maximo), Image.Resampling.LANCZOS)
    return copia


def huella(datos):
    return hashlib.sha256(datos).hexdigest()


def escribir(ruta, datos):
    """Escribe de una vez: nadie llega a leer un archivo a medias."""
    ruta.parent.mkdir(parents=True, exist_ok=True)
    temporal = ruta.with_name(f".{ruta.name}.{uuid.uuid4().hex}.tmp")
    try:
        temporal.write_bytes(datos)
        os.replace(temporal, ruta)
    finally:
        temporal.unlink(missing_ok=True)


def codificar(imagen, formato, **opciones):
    salida = io.BytesIO()
    imagen.save(salida, format=formato, **opciones)
    return salida.getvalue()


def webp(imagen, sin_perdida=False):
    if sin_perdida:
        return codificar(imagen, "WEBP", lossless=True, exact=True, quality=60, method=3)
    return codificar(imagen, "WEBP", quality=90, method=4)


def guardar_mascara(ruta, matriz):
    datos = codificar(Image.fromarray(matriz), "PNG", optimize=True)
    escribir(ruta, datos)
    return {"sha256": huella(datos), "cobertura": round(float(matriz.mean()) / 255.0, 6)}


def leer_mascara(datos, tamano):
    """Lee una máscara PNG en gris con el tamaño (ancho, alto) exacto de la foto."""
    try:
        with Image.open(io.BytesIO(datos), formats=["PNG"]) as imagen:
            if imagen.size != tuple(tamano):
                raise ImagenInvalida("La máscara no tiene el tamaño de la fotografía.")
            return np.asarray(imagen.convert("L"), dtype=np.uint8).copy()
    except ImagenInvalida:
        raise
    except Exception as error:
        raise ImagenInvalida("La máscara no es un PNG válido.") from error
