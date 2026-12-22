"""Modelos opcionales: se cargan la primera vez que se usan."""

import importlib.util
from functools import lru_cache

from segmentacion import grabcut

from . import config

_SAM = config.MODELOS / "sam2"
_MULTI = config.MODELOS / "multiclase" / "selfie_multiclass_256x256.tflite"


def _instalado(modulo):
    return importlib.util.find_spec(modulo) is not None


def disponibles():
    sam = config.IA_ACTIVA and _instalado("onnxruntime") and all(
        (_SAM / nombre).exists() for nombre in (
            "vision_encoder.onnx", "vision_encoder.onnx_data",
            "prompt_encoder_mask_decoder.onnx", "prompt_encoder_mask_decoder.onnx_data"))
    automatica = config.IA_ACTIVA and _instalado("ai_edge_litert") and _MULTI.exists()
    return {
        "asistida": ["sam2", "grabcut"] if sam else ["grabcut"],
        "automatica": ["multiclase"] if automatica else [],
    }


@lru_cache(maxsize=1)
def _sam2():
    from segmentacion.sam2 import Sam2
    return Sam2(_SAM, config.HILOS)


@lru_cache(maxsize=1)
def _multiclase():
    from segmentacion.multiclase import Multiclase
    return Multiclase(_MULTI, config.HILOS)


def asistida(proveedor, rgb, puntos, caja, clave):
    opciones = disponibles()["asistida"]
    elegido = proveedor or opciones[0]
    if elegido not in opciones:
        raise ValueError("Ese método de selección no está instalado.")
    if elegido == "sam2":
        return elegido, _sam2().segmentar(rgb, puntos, caja, clave)
    return elegido, grabcut.segmentar(rgb, puntos, caja)


def automatica(rgb):
    if not disponibles()["automatica"]:
        raise ValueError("La detección automática no está instalada.")
    return _multiclase().segmentar(rgb)
