"""Selección asistida sin IA: GrabCut de OpenCV, solo CPU."""

import cv2
import numpy as np

LADO = 640


def suavizar(binaria):
    """Quita motas y suaviza apenas el borde, como hacían las máscaras previas."""
    nucleo = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    limpia = cv2.morphologyEx(binaria.astype(np.uint8) * 255, cv2.MORPH_OPEN, nucleo)
    return cv2.GaussianBlur(limpia, (0, 0), 0.8)


def segmentar(rgb, puntos, caja):
    """puntos: [(x, y, incluir)] y caja: (x0, y0, x1, y1), todo de 0 a 1."""
    alto, ancho = rgb.shape[:2]
    escala = min(1.0, LADO / max(alto, ancho))
    chica = cv2.resize(rgb, None, fx=escala, fy=escala, interpolation=cv2.INTER_AREA)
    h, w = chica.shape[:2]
    marcas = np.full((h, w), cv2.GC_BGD if caja else cv2.GC_PR_BGD, np.uint8)
    radio = max(3, round(max(h, w) * 0.008))

    if caja:
        x0, y0, x1, y1 = caja
        marcas[int(y0 * h):max(int(y1 * h), int(y0 * h) + 2),
               int(x0 * w):max(int(x1 * w), int(x0 * w) + 2)] = cv2.GC_PR_FGD
    else:
        # Sin caja, se parte de lo que se parece al color de cada punto.
        lab = cv2.cvtColor(chica, cv2.COLOR_RGB2LAB).astype(np.float32)
        for x, y, incluir in puntos:
            if incluir:
                disco = np.zeros((h, w), np.uint8)
                cv2.circle(disco, (int(x * (w - 1)), int(y * (h - 1))), radio, 1, -1)
                distancia = np.linalg.norm(lab - lab[disco > 0].mean(axis=0), axis=2)
                marcas[distancia < 28] = cv2.GC_PR_FGD
    for x, y, incluir in puntos:
        cv2.circle(marcas, (int(x * (w - 1)), int(y * (h - 1))), radio,
                   cv2.GC_FGD if incluir else cv2.GC_BGD, -1)

    dentro = np.isin(marcas, (cv2.GC_FGD, cv2.GC_PR_FGD))
    if dentro.all():
        raise ValueError("La selección cubre toda la foto: deja fondo fuera de la caja.")
    cv2.setRNGSeed(7)  # Mismo resultado para la misma selección.
    cv2.grabCut(cv2.cvtColor(chica, cv2.COLOR_RGB2BGR), marcas, None,
                np.zeros((1, 65)), np.zeros((1, 65)), 5, cv2.GC_INIT_WITH_MASK)
    figura = np.isin(marcas, (cv2.GC_FGD, cv2.GC_PR_FGD)).astype(np.float32)

    # Conserva solo las zonas conectadas con lo que se marcó.
    positivos = [(x, y) for x, y, incluir in puntos if incluir]
    if positivos:
        _, etiquetas = cv2.connectedComponents((figura > 0).astype(np.uint8))
        elegidas = {etiquetas[int(y * (h - 1)), int(x * (w - 1))] for x, y in positivos} - {0}
        figura = np.isin(etiquetas, list(elegidas)).astype(np.float32)
    grande = cv2.resize(figura, (ancho, alto), interpolation=cv2.INTER_LINEAR)
    return suavizar(grande > 0.5)


def refinar(rgb, probable, margen=0.012):
    """Ajusta al contorno real una máscara gruesa, sin alejarse de ella."""
    alto, ancho = rgb.shape[:2]
    escala = min(1.0, LADO / max(alto, ancho))
    chica = cv2.resize(rgb, None, fx=escala, fy=escala, interpolation=cv2.INTER_AREA)
    h, w = chica.shape[:2]
    gruesa = (cv2.resize(probable.astype(np.float32), (w, h)) > 0.5).astype(np.uint8)
    lado = max(3, round(max(h, w) * margen) * 2 + 1)
    nucleo = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (lado, lado))
    seguro, amplio = cv2.erode(gruesa, nucleo), cv2.dilate(gruesa, nucleo)
    if not seguro.any() or amplio.all():
        return suavizar(probable > 0.5)
    marcas = np.full((h, w), cv2.GC_BGD, np.uint8)
    marcas[amplio > 0] = cv2.GC_PR_BGD
    marcas[gruesa > 0] = cv2.GC_PR_FGD
    marcas[seguro > 0] = cv2.GC_FGD
    cv2.setRNGSeed(7)
    cv2.grabCut(cv2.cvtColor(chica, cv2.COLOR_RGB2BGR), marcas, None,
                np.zeros((1, 65)), np.zeros((1, 65)), 2, cv2.GC_INIT_WITH_MASK)
    figura = np.isin(marcas, (cv2.GC_FGD, cv2.GC_PR_FGD)).astype(np.float32)
    return suavizar(cv2.resize(figura, (ancho, alto)) > 0.5)
