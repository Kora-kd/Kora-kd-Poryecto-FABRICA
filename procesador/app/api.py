"""API interna de procesamiento. Solo la usa el backend de Bodyloveu.

Trabaja con rutas relativas al almacén; no conoce usuarios ni base de datos.
"""

import hmac
import logging
import re
import threading
from pathlib import Path

import cv2
import numpy as np
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from PIL import Image
from pydantic import BaseModel, Field, model_validator

from motor.capas import Capa, componer
from motor.imagenes import (
    EXTENSIONES, ImagenInvalida, abrir_foto, escribir, guardar_mascara, huella,
    leer_mascara, reducir, webp,
)

from . import config, proveedores

VERSION_MOTOR = "1"
# El límite se comprueba al leer la cabecera, antes de decodificar (motor/imagenes.py).
Image.MAX_IMAGE_PIXELS = None
cv2.setNumThreads(config.HILOS)
registro = logging.getLogger("procesador")

RUTA_SEGURA = re.compile(r"[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*\.(?:png|jpg|webp|bin)")
# Una imagen a la vez: el consumo de CPU y memoria queda acotado.
turno = threading.Semaphore(1)


def exigir_token(x_procesador_token: str = Header(default="")):
    if not config.TOKEN or not hmac.compare_digest(
            x_procesador_token.encode(), config.TOKEN.encode()):
        raise HTTPException(401, "No autorizado.")


def reservar_turno():
    if not turno.acquire(timeout=60):
        raise HTTPException(503, "El procesador está ocupado; inténtalo de nuevo.")
    try:
        yield
    finally:
        turno.release()


app = FastAPI(title="Procesador Bodyloveu", docs_url=None, redoc_url=None, openapi_url=None)


@app.exception_handler(ValueError)
def datos_invalidos(_: Request, error: ValueError):
    return JSONResponse({"error": str(error)}, 422)


@app.exception_handler(HTTPException)
def error_http(_: Request, error: HTTPException):
    return JSONResponse({"error": error.detail}, error.status_code)


@app.exception_handler(Exception)
def error_interno(_: Request, error: Exception):
    registro.error("Error procesando la imagen", exc_info=error)
    return JSONResponse({"error": "El procesador no pudo completar la operación."}, 500)


def ruta(relativa: str) -> Path:
    if not RUTA_SEGURA.fullmatch(relativa):
        raise ValueError("Ruta de archivo no válida.")
    completa = (config.ALMACEN / relativa).resolve()
    if not completa.is_relative_to(config.ALMACEN):
        raise ValueError("Ruta de archivo no válida.")
    return completa


def leer(relativa: str) -> bytes:
    archivo = ruta(relativa)
    if not archivo.is_file():
        raise ValueError(f"No existe el archivo {relativa}.")
    return archivo.read_bytes()


def leer_base(relativa: str) -> Image.Image:
    with Image.open(ruta(relativa)) as imagen:
        return imagen.convert("RGBA")


def rgb_opaco(imagen: Image.Image) -> np.ndarray:
    """RGB sobre blanco, para que lo transparente no confunda a la segmentación."""
    fondo = Image.new("RGBA", imagen.size, "white")
    return np.asarray(Image.alpha_composite(fondo, imagen).convert("RGB"))


class Ingreso(BaseModel):
    entrada: str
    original: str = Field(description="Ruta sin extensión")
    base: str
    miniatura: str


class Mascara(BaseModel):
    entrada: str
    base: str
    destino: str


class CapaPedida(BaseModel):
    mascara: str
    orden: int = 0
    color: str | None = None
    protegida: bool = False


class Variante(BaseModel):
    base: str
    capas: list[CapaPedida] = Field(min_length=1, max_length=40)
    destino: str
    miniatura: str | None = None


class Punto(BaseModel):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    incluir: bool = True


class Asistida(BaseModel):
    base: str
    destino: str
    puntos: list[Punto] = Field(default=[], max_length=60)
    caja: tuple[float, float, float, float] | None = None
    proveedor: str | None = None

    @model_validator(mode="after")
    def comprobar(self):
        if self.caja:
            x0, y0, x1, y1 = self.caja
            if not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
                raise ValueError("La caja no es válida.")
        elif not any(punto.incluir for punto in self.puntos):
            raise ValueError("Marca la prenda con un punto o una caja.")
        return self


class Automatica(BaseModel):
    base: str
    prefijo: str


@app.get("/salud")
def salud():
    return {"estado": "ok", "motor": VERSION_MOTOR, "segmentacion": proveedores.disponibles()}


interno = [Depends(exigir_token), Depends(reservar_turno)]


@app.post("/fotos", dependencies=interno)
def ingresar_foto(pedido: Ingreso):
    datos = leer(pedido.entrada)
    imagen, formato = abrir_foto(datos, config.MAX_PIXELES, config.LADO_MINIMO)
    original = f"{pedido.original}.{EXTENSIONES[formato]}"
    base = reducir(imagen, config.LADO_BASE)
    miniatura = reducir(base, config.ALTO_MINIATURA)
    escribir(ruta(original), datos)
    escribir(ruta(pedido.base), webp(base, sin_perdida=True))
    escribir(ruta(pedido.miniatura), webp(miniatura))
    return {
        "original": original, "formato": formato, "sha256": huella(datos), "bytes": len(datos),
        "ancho_original": imagen.width, "alto_original": imagen.height,
        "ancho": base.width, "alto": base.height,
    }


@app.post("/mascaras", dependencies=interno)
def guardar(pedido: Mascara):
    with Image.open(ruta(pedido.base)) as base:
        tamano = base.size
    matriz = leer_mascara(leer(pedido.entrada), tamano)
    return guardar_mascara(ruta(pedido.destino), matriz)


@app.post("/variantes", dependencies=interno)
def generar_variante(pedido: Variante):
    base = leer_base(pedido.base)
    capas = [
        Capa(leer_mascara(leer(c.mascara), base.size), c.orden, c.color, c.protegida)
        for c in pedido.capas
    ]
    imagen = Image.fromarray(componer(np.asarray(base), capas))
    if imagen.getextrema()[3][0] == 255:
        imagen = imagen.convert("RGB")
    datos = webp(imagen)
    escribir(ruta(pedido.destino), datos)
    if pedido.miniatura:
        escribir(ruta(pedido.miniatura), webp(reducir(imagen, config.ALTO_MINIATURA)))
    return {"sha256": huella(datos), "bytes": len(datos)}


@app.post("/segmentar/asistida", dependencies=interno)
def segmentar_asistida(pedido: Asistida):
    rgb = rgb_opaco(leer_base(pedido.base))
    puntos = [(p.x, p.y, p.incluir) for p in pedido.puntos]
    metodo, mascara = proveedores.asistida(
        pedido.proveedor, rgb, puntos, pedido.caja, pedido.base)
    return {"proveedor": metodo, **guardar_mascara(ruta(pedido.destino), mascara)}


@app.post("/segmentar/automatica", dependencies=interno)
def segmentar_automatica(pedido: Automatica):
    regiones = []
    for clase, nombre, protegida, mascara in proveedores.automatica(
            rgb_opaco(leer_base(pedido.base))):
        destino = f"{pedido.prefijo}-{clase}.png"
        regiones.append({
            "clase": clase, "nombre": nombre, "protegida": protegida, "ruta": destino,
            **guardar_mascara(ruta(destino), mascara),
        })
    return {"proveedor": "multiclase", "regiones": regiones}
