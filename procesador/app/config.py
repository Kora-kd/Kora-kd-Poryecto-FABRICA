"""Configuración del procesador, tomada solo de variables de entorno."""

import os
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]


def entero(nombre, defecto, minimo, maximo):
    valor = int(os.environ.get(nombre, defecto))
    if not minimo <= valor <= maximo:
        raise ValueError(f"{nombre} debe estar entre {minimo} y {maximo}.")
    return valor


ALMACEN = Path(os.environ.get("ALMACEN_DIR") or RAIZ.parent / "storage").resolve()
MODELOS = Path(os.environ.get("MODELOS_DIR") or RAIZ / "modelos").resolve()
TOKEN = os.environ.get("PROCESADOR_TOKEN", "")
IA_ACTIVA = os.environ.get("PROCESADOR_IA", "auto").lower() != "no"
HILOS = entero("PROCESADOR_HILOS", 2, 1, 64)
MAX_PIXELES = entero("PROCESADOR_MAX_MEGAPIXELES", 40, 1, 200) * 1_000_000
LADO_BASE = entero("PROCESADOR_LADO_BASE", 1600, 600, 4000)
LADO_MINIMO = 300
ALTO_MINIATURA = 600
