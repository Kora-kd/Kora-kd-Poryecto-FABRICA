"""Detección automática con MediaPipe Selfie Multiclass (Apache 2.0), sobre CPU."""

import cv2
import numpy as np

from .grabcut import refinar, suavizar

LADO = 256
# Índices del modelo: 0 fondo, 1 cabello, 2 piel, 3 rostro, 4 ropa, 5 accesorios.
REGIONES = (
    ("tela", "Tela principal", (4,), False),
    ("accesorios", "Accesorios", (5,), True),
    ("piel", "Piel", (2, 3), True),
    ("cabello", "Cabello", (1,), True),
    ("fondo", "Fondo", (0,), True),
)
COBERTURA_MINIMA = 0.002


class Multiclase:
    def __init__(self, ruta, hilos):
        from ai_edge_litert.interpreter import Interpreter

        self.modelo = Interpreter(str(ruta), num_threads=hilos)
        self.modelo.allocate_tensors()
        self.entrada = self.modelo.get_input_details()[0]["index"]
        self.salida = self.modelo.get_output_details()[0]["index"]

    def segmentar(self, rgb):
        """Devuelve [(clase, nombre, protegida, máscara)] de lo que encuentre."""
        alto, ancho = rgb.shape[:2]
        chica = cv2.resize(rgb, (LADO, LADO), interpolation=cv2.INTER_AREA)
        self.modelo.set_tensor(self.entrada, (chica.astype(np.float32) / 127.5 - 1.0)[None])
        self.modelo.invoke()
        grande = cv2.resize(self.modelo.get_tensor(self.salida)[0], (ancho, alto),
                            interpolation=cv2.INTER_LINEAR)
        clases = grande.argmax(axis=2)

        ropa = clases == 4
        if ropa.mean() < COBERTURA_MINIMA:
            return []
        tela = refinar(rgb, ropa)
        resultado = [("tela", "Tela principal", False, tela)]
        for clave, nombre, indices, protegida in REGIONES[1:]:
            # El borde del modelo es grueso: la tela ya ajustada tiene prioridad.
            region = np.isin(clases, indices) & (tela < 128)
            if region.mean() >= COBERTURA_MINIMA:
                mascara = np.minimum(suavizar(region), 255 - tela)
                resultado.append((clave, nombre, protegida, mascara))
        return resultado
