"""Selección asistida con SAM 2.1 hiera-tiny (Apache 2.0) en ONNX, sobre CPU."""

from collections import OrderedDict

import cv2
import numpy as np

from .grabcut import suavizar

LADO = 1024
MEDIA = np.array([0.485, 0.456, 0.406], np.float32)
DESVIO = np.array([0.229, 0.224, 0.225], np.float32)


class Sam2:
    def __init__(self, carpeta, hilos):
        import onnxruntime

        opciones = onnxruntime.SessionOptions()
        opciones.intra_op_num_threads = hilos
        abrir = lambda nombre: onnxruntime.InferenceSession(  # noqa: E731
            str(carpeta / nombre), opciones, providers=["CPUExecutionProvider"])
        self.codificador = abrir("vision_encoder.onnx")
        self.decodificador = abrir("prompt_encoder_mask_decoder.onnx")
        # Codificar la foto es lo costoso: se hace una vez mientras se corrige.
        self.recientes = OrderedDict()

    def _codificar(self, rgb, clave):
        if clave not in self.recientes:
            entrada = cv2.resize(rgb, (LADO, LADO), interpolation=cv2.INTER_AREA)
            entrada = ((entrada.astype(np.float32) / 255.0 - MEDIA) / DESVIO).transpose(2, 0, 1)[None]
            salidas = self.codificador.run(None, {"pixel_values": entrada})
            self.recientes[clave] = {
                f"image_embeddings.{i}": salida for i, salida in enumerate(salidas)}
            while len(self.recientes) > 2:
                self.recientes.popitem(last=False)
        self.recientes.move_to_end(clave)
        return self.recientes[clave]

    def segmentar(self, rgb, puntos, caja, clave):
        coordenadas = [(x * LADO, y * LADO) for x, y, _ in puntos]
        etiquetas = [int(incluir) for *_, incluir in puntos]
        if caja:  # SAM representa la caja como dos puntos con etiquetas 2 y 3.
            x0, y0, x1, y1 = caja
            coordenadas = [(x0 * LADO, y0 * LADO), (x1 * LADO, y1 * LADO)] + coordenadas
            etiquetas = [2, 3] + etiquetas
        calidad, mascaras, _ = self.decodificador.run(None, {
            "input_points": np.array(coordenadas, np.float32)[None, None],
            "input_labels": np.array(etiquetas, np.int64)[None, None],
            "input_boxes": np.zeros((1, 0, 4), np.float32),
            **self._codificar(rgb, clave),
        })
        mejor = mascaras[0, 0, int(np.argmax(calidad[0, 0]))]
        alto, ancho = rgb.shape[:2]
        return suavizar(cv2.resize(mejor, (ancho, alto), interpolation=cv2.INTER_CUBIC) > 0)
