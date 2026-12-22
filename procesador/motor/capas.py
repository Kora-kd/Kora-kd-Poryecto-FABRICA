"""Composición de capas: qué color recibe cada píxel y qué no se toca."""

from dataclasses import dataclass

import numpy as np

from .color import luminancia, mapa_pliegues, tenir


@dataclass
class Capa:
    """Región de la prenda. `mascara` es una matriz uint8 (alto, ancho)."""

    mascara: np.ndarray
    orden: int = 0
    color: str | None = None
    protegida: bool = False


def pesos_efectivos(capas, forma):
    """Reparte cada píxel entre capas sin solapes.

    Las protegidas ganan siempre; entre las demás manda la de mayor orden.
    La suma de pesos de un píxel nunca supera 1.
    """
    libre = np.ones(forma, dtype=np.float32)
    for capa in capas:
        if capa.mascara.shape != tuple(forma):
            raise ValueError("La máscara no tiene el tamaño de la fotografía.")
        if capa.protegida:
            libre *= 1.0 - capa.mascara.astype(np.float32) / 255.0

    pesos = []
    editables = [capa for capa in capas if not capa.protegida]
    for capa in sorted(editables, key=lambda item: item.orden, reverse=True):
        mascara = capa.mascara.astype(np.float32) / 255.0
        pesos.append((capa, mascara * libre))
        libre = libre * (1.0 - mascara)
    return pesos


def componer(rgba, capas):
    """Recolorea las capas con color; el resto de la foto queda idéntico."""
    if rgba.dtype != np.uint8 or rgba.ndim != 3 or rgba.shape[2] != 4:
        raise ValueError("La fotografía debe ser RGBA de 8 bits.")
    original = rgba[:, :, :3].astype(np.float32)
    luz = luminancia(original)
    salida = original.copy()
    tocado = np.zeros(rgba.shape[:2], dtype=bool)

    for capa, peso in pesos_efectivos(capas, rgba.shape[:2]):
        if not capa.color or not peso.any():
            continue
        tela = tenir(mapa_pliegues(luz, peso), capa.color)
        # Los pesos no se solapan, así que sumar diferencias equivale a mezclar.
        salida += (tela - original) * peso[:, :, None]
        tocado |= peso > 0

    resultado = rgba.copy()
    resultado[tocado, :3] = np.clip(salida[tocado], 0, 255).astype(np.uint8)
    return resultado
