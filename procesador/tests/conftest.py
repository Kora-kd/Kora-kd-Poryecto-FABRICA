import io
import os
import tempfile

os.environ["ALMACEN_DIR"] = tempfile.mkdtemp(prefix="bodyloveu-pruebas-")
os.environ["PROCESADOR_TOKEN"] = "t" * 40

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app import config
from app.api import app


def en_bytes(imagen, formato="PNG", **opciones):
    salida = io.BytesIO()
    imagen.save(salida, formato, **opciones)
    return salida.getvalue()


def foto_vestido(ancho=600, alto=900, tela=(180, 40, 60), fondo=(255, 255, 255), estampado=False):
    """Vestido dibujado, sin modelo humana, con pliegues y opcionalmente estampado."""
    imagen = Image.new("RGB", (ancho, alto), fondo)
    silueta = Image.new("L", (ancho, alto), 0)
    ImageDraw.Draw(silueta).polygon(
        [(ancho * x, alto * y) for x, y in ((.38, .15), (.62, .15), (.58, .45), (.75, .9), (.25, .9), (.42, .45))], fill=255)
    ondas = 0.8 + 0.2 * np.sin(np.linspace(0, 40, ancho))[None, :, None]
    textura = np.clip(np.ones((alto, ancho, 3)) * np.array(tela) * ondas, 0, 255)
    if estampado:
        ys, xs = np.mgrid[:alto, :ancho]
        textura[((xs // 20 + ys // 20) % 2) == 0] *= 0.55
    imagen.paste(Image.fromarray(textura.astype(np.uint8)), mask=silueta)
    return imagen, silueta


@pytest.fixture
def almacen():
    return config.ALMACEN


@pytest.fixture
def cliente():
    with TestClient(app, headers={"X-Procesador-Token": "t" * 40}, raise_server_exceptions=False) as c:
        yield c
