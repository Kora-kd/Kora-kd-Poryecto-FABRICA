from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from motor.capas import Capa, componer, pesos_efectivos
from motor.color import CURVAS, curva_para, mapa_pliegues, rgb_desde_hex

FRONTEND = Path(__file__).resolve().parents[2] / "frontend"
COLORES = {
    "negro": "#000000", "vinotinto": "#650404", "rojo": "#B90F0F",
    "blanco": "#FFFFFF", "verde-militar": "#03341C", "azul-rey": "#1700AC",
    "marron": "#371515", "beige": "#B5826A",
}


def cargar(numero):
    foto = np.asarray(Image.open(FRONTEND / f"img/recortes/vestido-{numero:03d}.png").convert("RGBA"))
    mascara = np.asarray(Image.open(FRONTEND / f"mascaras/mascara-{numero:03d}.png").convert("L"))
    return foto, mascara


def tela_sintetica(brillo, contraste, alto=120, ancho=90):
    onda = np.sin(np.linspace(0, 12, ancho))[None, :] * contraste
    gris = np.clip(brillo + np.repeat(onda, alto, axis=0), 0, 255).astype(np.uint8)
    rgba = np.dstack([gris, gris, gris, np.full_like(gris, 255)])
    mascara = np.zeros((alto, ancho), np.uint8)
    mascara[20:100, 15:75] = 255
    return rgba, mascara


@pytest.mark.parametrize("numero", range(1, 9))
def test_reproduce_las_imagenes_del_catalogo_actual(numero):
    foto, mascara = cargar(numero)
    for slug, color in COLORES.items():
        esperado = np.asarray(Image.open(
            FRONTEND / f"img/colores/vestido-{numero:03d}-{slug}.png").convert("RGBA"))
        obtenido = componer(foto, [Capa(mascara, color=color)])
        distintos = np.abs(obtenido.astype(int) - esperado.astype(int)).max(axis=2) > 1
        # Los PNG guardados del 002 difieren en un 0,1 % incluso del algoritmo
        # original: se generaron con un recorte anterior.
        tolerancia = 0.002 if numero == 2 else 0
        assert distintos.mean() <= tolerancia, (numero, slug, distintos.mean())


def test_fuera_de_la_mascara_no_cambia_ni_un_pixel():
    foto, mascara = cargar(3)
    resultado = componer(foto, [Capa(mascara, color="#12AB9F")])
    assert np.array_equal(resultado[mascara == 0], foto[mascara == 0])
    assert np.array_equal(resultado[:, :, 3], foto[:, :, 3])
    assert not np.array_equal(resultado[mascara == 255], foto[mascara == 255])


def test_la_capa_protegida_gana_aunque_este_debajo():
    foto, mascara = tela_sintetica(120, 40)
    protegida = np.zeros_like(mascara)
    protegida[40:60, 30:50] = 255
    resultado = componer(foto, [
        Capa(mascara, orden=9, color="#B90F0F"),
        Capa(protegida, orden=0, protegida=True),
    ])
    assert np.array_equal(resultado[protegida == 255], foto[protegida == 255])


def test_capas_solapadas_no_mezclan_colores():
    foto, mascara = tela_sintetica(120, 40)
    cinturon = np.zeros_like(mascara)
    cinturon[50:60, 15:75] = 255
    solo = componer(foto, [Capa(cinturon, color="#1700AC")])
    ambas = componer(foto, [Capa(mascara, orden=1, color="#B90F0F"), Capa(cinturon, orden=2, color="#1700AC")])
    assert np.array_equal(ambas[cinturon == 255], solo[cinturon == 255])
    total = sum(peso for _, peso in pesos_efectivos(
        [Capa(mascara, 1), Capa(cinturon, 2)], mascara.shape))
    assert total.max() <= 1.0


def test_capa_sin_color_conserva_la_tela_original_y_tapa_a_la_inferior():
    foto, mascara = tela_sintetica(120, 40)
    encaje = np.zeros_like(mascara)
    encaje[30:40, 20:40] = 255
    resultado = componer(foto, [Capa(mascara, 1, "#B90F0F"), Capa(encaje, 2)])
    assert np.array_equal(resultado[encaje == 255], foto[encaje == 255])


@pytest.mark.parametrize("brillo", [25, 130, 235], ids=["oscuro", "medio", "claro"])
@pytest.mark.parametrize("color", ["#E8D5F2", "#14532D", "#F59E0B", "#101010"])
def test_conserva_pliegues_en_telas_claras_y_oscuras(brillo, color):
    foto, mascara = tela_sintetica(brillo, 15)
    resultado = componer(foto, [Capa(mascara, color=color)])
    zona = mascara == 255
    antes = foto[:, :, :3].mean(axis=2)[zona]
    despues = resultado[:, :, :3].mean(axis=2)[zona]
    assert np.corrcoef(antes, despues)[0, 1] > 0.9


def test_encaje_con_intensidad_parcial_deja_ver_la_piel():
    foto = np.zeros((40, 40, 4), np.uint8)
    foto[:] = (200, 150, 120, 255)
    tenue = np.full((40, 40), 77, np.uint8)
    resultado = componer(foto, [Capa(tenue, color="#000000")])
    assert (resultado[:, :, 0] > 120).all() and (resultado[:, :, 0] < 200).all()


def test_no_amplifica_el_ruido_de_una_tela_lisa():
    ruido = np.random.default_rng(1).normal(200, 1, (60, 60)).astype(np.float32)
    assert mapa_pliegues(ruido, np.ones((60, 60), np.float32)).std() < 0.15


def test_curvas_continuas_entre_colores_parecidos():
    for ancla in CURVAS:
        r, g, b = rgb_desde_hex(ancla).astype(int)
        vecino = "#{:02X}{:02X}{:02X}".format(abs(r - 1), g, b)
        assert np.allclose(curva_para(vecino), CURVAS[ancla], atol=0.05)


@pytest.mark.parametrize("malo", ["rojo", "#FFF", "#GG0000", "#1234567", "", None, "#000000\n"])
def test_rechaza_colores_invalidos(malo):
    with pytest.raises(ValueError):
        rgb_desde_hex(malo)


def test_rechaza_mascara_vacia_o_de_otro_tamano():
    foto, mascara = tela_sintetica(120, 10)
    with pytest.raises(ValueError):
        componer(foto, [Capa(mascara[:10], color="#B90F0F")])
    # Vacía: no hay nada que teñir y la foto vuelve igual.
    assert np.array_equal(componer(foto, [Capa(mascara * 0, color="#B90F0F")]), foto)
