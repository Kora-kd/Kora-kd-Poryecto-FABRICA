import io
import shutil
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from app import proveedores
from conftest import en_bytes, foto_vestido

ORIGINALES = Path(__file__).resolve().parents[2] / "frontend/img/original"


def ingresar(cliente, almacen, datos, nombre="foto"):
    (almacen / "tmp").mkdir(parents=True, exist_ok=True)
    (almacen / f"tmp/{nombre}.bin").write_bytes(datos)
    return cliente.post("/fotos", json={
        "entrada": f"tmp/{nombre}.bin", "original": f"p/originales/{nombre}",
        "base": f"p/base/{nombre}.webp", "miniatura": f"p/miniaturas/{nombre}.webp"})


def poner_mascara(cliente, almacen, imagen, foto, nombre):
    (almacen / f"tmp/{nombre}.bin").write_bytes(en_bytes(imagen))
    return cliente.post("/mascaras", json={
        "entrada": f"tmp/{nombre}.bin", "base": f"p/base/{foto}.webp", "destino": f"p/mascaras/{nombre}.png"})


def abrir(almacen, relativa):
    return np.asarray(Image.open(almacen / relativa).convert("RGB")).astype(int)


def test_exige_token(cliente):
    assert cliente.post("/fotos", json={}, headers={"X-Procesador-Token": "malo"}).status_code == 401
    assert cliente.get("/salud").json()["segmentacion"]["asistida"]


@pytest.mark.parametrize("formato", ["PNG", "JPEG", "WEBP"])
def test_acepta_fotos_y_conserva_el_original(cliente, almacen, formato):
    datos = en_bytes(foto_vestido()[0], formato)
    cuerpo = ingresar(cliente, almacen, datos).json()
    assert cuerpo["formato"] == formato
    assert (almacen / cuerpo["original"]).read_bytes() == datos


def test_reduce_fotos_de_alta_resolucion(cliente, almacen):
    cuerpo = ingresar(cliente, almacen, en_bytes(foto_vestido(4000, 6000)[0], "JPEG")).json()
    assert (cuerpo["ancho_original"], cuerpo["alto_original"]) == (4000, 6000)
    assert max(cuerpo["ancho"], cuerpo["alto"]) == 1600


def test_respeta_la_orientacion_del_telefono(cliente, almacen):
    exif = Image.Exif()
    exif[0x0112] = 6
    cuerpo = ingresar(cliente, almacen, en_bytes(foto_vestido(900, 600)[0], "JPEG", exif=exif)).json()
    assert cuerpo["alto"] > cuerpo["ancho"]


def animada():
    cuadros = [Image.new("RGB", (400, 400), c) for c in ("red", "blue")]
    return en_bytes(cuadros[0], "WEBP", save_all=True, append_images=cuadros[1:])


@pytest.mark.parametrize("datos", [
    b"", b"no soy una imagen", b"<svg xmlns='http://www.w3.org/2000/svg'/>",
    b"\x89PNG\r\n\x1a\n" + b"\0" * 200,
    en_bytes(Image.new("RGB", (500, 500)), "GIF"),
    en_bytes(foto_vestido()[0], "PNG")[:3000],
    en_bytes(Image.new("RGB", (100, 900))),
    en_bytes(Image.new("1", (9000, 9000))),
    animada(),
], ids=["vacia", "texto", "svg", "png-falso", "gif", "truncada", "pequena", "enorme", "animada"])
def test_rechaza_imagenes_invalidas(cliente, almacen, datos):
    respuesta = ingresar(cliente, almacen, datos, "mala")
    assert respuesta.status_code == 422 and respuesta.json()["error"]
    assert not list((almacen / "p/base").glob("mala*"))


@pytest.mark.parametrize("mala", [
    "../fuera.webp", "/etc/passwd", "p/../../x.webp", "p/base/foto.webp/../x.png", "p\\x.webp", "x.txt", "p//x.png"])
def test_impide_salir_del_almacen(cliente, mala):
    respuesta = cliente.post("/variantes", json={"base": mala, "capas": [{"mascara": "a.png"}], "destino": "p/v.webp"})
    assert respuesta.status_code == 422


def fondo_complejo(imagen, silueta):
    ruido = np.random.default_rng(3).integers(0, 255, (45, 30, 3), np.uint8)
    fondo = Image.fromarray(ruido).resize(imagen.size, Image.Resampling.BICUBIC)
    fondo.paste(imagen, mask=silueta)
    return fondo


def con_luz(imagen):
    degradado = np.linspace(0.35, 1.1, imagen.width)[None, :, None]
    return Image.fromarray(np.clip(np.asarray(imagen) * degradado, 0, 255).astype(np.uint8))


ESCENAS = {
    "claro": lambda: foto_vestido(tela=(240, 236, 230), fondo=(120, 130, 140)),
    "oscuro": lambda: foto_vestido(tela=(28, 26, 30)),
    "estampado": lambda: foto_vestido(estampado=True),
    "fondo-complejo": lambda: (lambda f, s: (fondo_complejo(f, s), s))(*foto_vestido()),
    "luz-lateral": lambda: (lambda f, s: (con_luz(f), s))(*foto_vestido()),
}


@pytest.mark.parametrize("escena", ESCENAS)
def test_recolorea_solo_la_prenda(cliente, almacen, escena):
    foto, silueta = ESCENAS[escena]()
    assert ingresar(cliente, almacen, en_bytes(foto), escena).status_code == 200
    assert poner_mascara(cliente, almacen, silueta, escena, escena).status_code == 200
    pedido = {"base": f"p/base/{escena}.webp", "destino": f"p/variantes/{escena}.webp",
              "miniatura": f"p/miniaturas/v-{escena}.webp",
              "capas": [{"mascara": f"p/mascaras/{escena}.png", "color": "#1F6F78"}]}
    assert cliente.post("/variantes", json=pedido).status_code == 200
    antes, despues = abrir(almacen, pedido["base"]), abrir(almacen, pedido["destino"])
    # Lejos del borde: WebP mezcla color entre píxeles vecinos.
    lejos = np.asarray(silueta.filter(__import__("PIL.ImageFilter", fromlist=["x"]).MaxFilter(35))) == 0
    dentro = np.asarray(silueta) == 255
    assert np.abs(antes - despues)[lejos].mean() < 4
    # La tela toma el color y mantiene el relieve.
    r, g, b = despues[dentro].mean(axis=0)
    assert r < g and r < b
    assert np.corrcoef(antes[dentro].mean(axis=1), despues[dentro].mean(axis=1))[0, 1] > 0.85


def test_rechaza_mascara_ajena_y_color_invalido(cliente, almacen):
    foto, silueta = foto_vestido()
    ingresar(cliente, almacen, en_bytes(foto))
    assert poner_mascara(cliente, almacen, silueta.resize((10, 10)), "foto", "m").status_code == 422
    poner_mascara(cliente, almacen, silueta, "foto", "m")
    respuesta = cliente.post("/variantes", json={
        "base": "p/base/foto.webp", "destino": "p/v.webp",
        "capas": [{"mascara": "p/mascaras/m.png", "color": "url(x)"}]})
    assert respuesta.status_code == 422


def test_conserva_la_transparencia(cliente, almacen):
    foto, silueta = foto_vestido()
    foto.putalpha(silueta)
    ingresar(cliente, almacen, en_bytes(foto), "alfa")
    poner_mascara(cliente, almacen, silueta, "alfa", "alfa")
    cliente.post("/variantes", json={"base": "p/base/alfa.webp", "destino": "p/alfa.webp",
                                     "capas": [{"mascara": "p/mascaras/alfa.png", "color": "#123456"}]})
    assert np.array_equal(np.asarray(Image.open(almacen / "p/alfa.webp"))[:, :, 3], np.asarray(silueta))


def iou(a, b):
    return (a & b).sum() / (a | b).sum()


def test_grabcut_sigue_la_silueta(cliente, almacen):
    foto, silueta = foto_vestido()
    ingresar(cliente, almacen, en_bytes(foto), "gc")
    respuesta = cliente.post("/segmentar/asistida", json={
        "base": "p/base/gc.webp", "destino": "p/mascaras/gc.png", "proveedor": "grabcut",
        "caja": [.2, .1, .8, .95], "puntos": [{"x": .5, "y": .5}]})
    assert respuesta.status_code == 200, respuesta.text
    obtenida = np.asarray(Image.open(almacen / "p/mascaras/gc.png")) > 127
    assert iou(obtenida, np.asarray(silueta) > 127) > 0.95


@pytest.mark.parametrize("cuerpo", [{}, {"caja": [.5, .5, .2, .9]}, {"puntos": [{"x": .5, "y": .5, "incluir": False}]}, {"puntos": [{"x": 4, "y": .5}]}])
def test_rechaza_selecciones_incompletas(cliente, cuerpo):
    assert cliente.post("/segmentar/asistida", json={"base": "p/b.webp", "destino": "p/m.png", **cuerpo}).status_code == 422


sin_sam = pytest.mark.skipif("sam2" not in proveedores.disponibles()["asistida"], reason="SAM 2.1 no instalado")
sin_multi = pytest.mark.skipif(not proveedores.disponibles()["automatica"], reason="MediaPipe no instalado")


@sin_sam
def test_sam2_no_incluye_la_pierna_de_la_modelo(cliente, almacen):
    ingresar(cliente, almacen, (ORIGINALES / "vestido-003.png").read_bytes(), "sam")
    respuesta = cliente.post("/segmentar/asistida", json={
        "base": "p/base/sam.webp", "destino": "p/mascaras/sam.png", "proveedor": "sam2",
        "puntos": [{"x": .48, "y": .6}]})
    assert respuesta.json()["proveedor"] == "sam2"
    mascara = np.asarray(Image.open(almacen / "p/mascaras/sam.png"))
    alto, ancho = mascara.shape
    assert mascara[int(.6 * alto), int(.48 * ancho)] == 255
    assert mascara[int(.68 * alto), int(.54 * ancho)] == 0  # pierna
    assert mascara[int(.1 * alto), int(.1 * ancho)] == 0  # fondo


@sin_multi
def test_automatica_separa_vestido_y_piel(cliente, almacen):
    ingresar(cliente, almacen, (ORIGINALES / "vestido-003.png").read_bytes(), "auto")
    regiones = {r["clase"]: r for r in cliente.post("/segmentar/automatica", json={
        "base": "p/base/auto.webp", "prefijo": "p/mascaras/auto"}).json()["regiones"]}
    assert {"tela", "piel", "cabello", "fondo"} <= regiones.keys()
    assert regiones["piel"]["protegida"] and not regiones["tela"]["protegida"]
    piel = np.asarray(Image.open(almacen / regiones["piel"]["ruta"]))
    alto, ancho = piel.shape
    assert piel[int(.68 * alto), int(.54 * ancho)] > 200


@sin_multi
def test_automatica_sin_ropa_no_inventa_capas(cliente, almacen):
    ingresar(cliente, almacen, en_bytes(Image.new("RGB", (400, 400), "white")), "nada")
    assert cliente.post("/segmentar/automatica", json={
        "base": "p/base/nada.webp", "prefijo": "p/mascaras/nada"}).json()["regiones"] == []


def teardown_module():
    from app import config
    shutil.rmtree(config.ALMACEN, ignore_errors=True)
