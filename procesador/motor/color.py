"""Recolorización de tela conservando pliegues, sombras y textura.

Es el algoritmo de assets-raw/tools/generar_colores.py sin dependencias del
vestido ni de una lista cerrada de colores.
"""

import re

import numpy as np

HEX_VALIDO = re.compile(r"#[0-9A-Fa-f]{6}")
# Menos de este contraste (0-255) es ruido de la foto: no se amplifica.
CONTRASTE_MINIMO = 12.0

# Curvas calibradas a mano para la paleta oficial: (piso, rango, base, reflejo).
# tela = color * (piso + rango * pliegue) + base + reflejo * pliegue^1.15
CURVAS = {
    "#000000": (0.58, 0.68, 7.0, 48.0),
    "#FFFFFF": (0.62, 0.37, 0.0, 0.0),
    "#650404": (0.55, 0.78, 0.0, 0.0),
    "#371515": (0.55, 0.78, 0.0, 0.0),
    "#03341C": (0.55, 0.78, 0.0, 0.0),
    "#B5826A": (0.72, 0.52, 0.0, 0.0),
    "#B90F0F": (0.58, 0.68, 0.0, 0.0),
    "#1700AC": (0.58, 0.68, 0.0, 0.0),
}


def rgb_desde_hex(color_hex):
    """Convierte #RRGGBB en valores RGB y rechaza cualquier otro formato."""
    if not isinstance(color_hex, str) or not HEX_VALIDO.fullmatch(color_hex):
        raise ValueError("El color debe tener el formato #RRGGBB.")
    return np.array(
        [int(color_hex[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32
    )


def curva_para(color_hex):
    """Curva de luz del color: la calibrada o una mezcla de las más cercanas."""
    clave = color_hex.upper()
    if clave in CURVAS:
        return CURVAS[clave]
    rgb = rgb_desde_hex(clave)
    pesos = np.array([
        1.0 / float(np.sum((rgb_desde_hex(ancla) - rgb) ** 2)) ** 2
        for ancla in CURVAS
    ])
    pesos /= pesos.sum()
    return tuple(float(v) for v in pesos @ np.array(list(CURVAS.values())))


def luminancia(rgb):
    return 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]


def mapa_pliegues(luz, mascara):
    """Normaliza la luz de la tela a 0-1 sin convertir el ruido en arrugas."""
    maximo = float(mascara.max()) if mascara.size else 0.0
    if maximo <= 0.0:
        raise ValueError("La máscara de tela está vacía.")
    # El umbral es relativo para admitir encajes marcados con poca intensidad.
    zona = mascara > 0.35 * maximo
    inferior, superior = np.percentile(luz[zona], [3, 97])
    escala = float(superior - inferior)
    if escala < CONTRASTE_MINIMO:
        centro = (inferior + superior) / 2.0
        return np.clip(0.5 + (luz - centro) / CONTRASTE_MINIMO, 0.0, 1.0)
    return np.clip((luz - inferior) / escala, 0.0, 1.0)


def tenir(pliegue, color_hex):
    """Devuelve la tela teñida (float32, sin recortar) para un mapa de pliegues."""
    piso, rango, base, reflejo = curva_para(color_hex)
    tela = rgb_desde_hex(color_hex)[None, None, :] * (
        piso + rango * pliegue
    )[:, :, None]
    if base or reflejo:
        tela = tela + (base + reflejo * np.power(pliegue, 1.15))[:, :, None]
    return tela
