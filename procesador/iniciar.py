"""Arranca el procesador en 127.0.0.1. Lee la configuración de backend/.env."""

import os
from pathlib import Path

RAIZ = Path(__file__).resolve().parent
CLAVES = ("PROCESADOR_", "ALMACEN_DIR", "MODELOS_DIR")


def cargar_env(archivo):
    if not archivo.exists():
        return
    for linea in archivo.read_text(encoding="utf-8").splitlines():
        clave, igual, valor = linea.partition("=")
        clave = clave.strip()
        if igual and clave.startswith(CLAVES) and valor.strip():
            os.environ.setdefault(clave, valor.strip().strip("\"'"))


if __name__ == "__main__":
    cargar_env(RAIZ.parent / "backend" / ".env")
    if len(os.environ.get("PROCESADOR_TOKEN", "")) < 32:
        raise SystemExit("Define PROCESADOR_TOKEN (32 caracteres o más) en backend/.env.")
    import uvicorn

    os.chdir(RAIZ)
    uvicorn.run("app.api:app", host=os.environ.get("PROCESADOR_HOST", "127.0.0.1"),
                port=int(os.environ.get("PROCESADOR_PUERTO", "8090")), log_level="warning")
