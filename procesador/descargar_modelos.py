"""Descarga los modelos opcionales de IA y comprueba su huella SHA-256.

    python descargar_modelos.py            # muestra lo disponible
    python descargar_modelos.py sam2       # selección asistida (155 MB)
    python descargar_modelos.py multiclase # detección automática (16 MB)
"""

import hashlib
import sys
import urllib.request

from app.config import MODELOS

HF = "https://huggingface.co/{}/resolve/{}/{}"
SAM = ("onnx-community/sam2.1-hiera-tiny-ONNX", "b9034919d2d898944252ac8984061e0efa48ed21")
MULTI = ("litert-community/MediaPipe-ImageSegmenter-Selfie-Multiclass", "c7b7e9e0f1e73c10a12114379077b5257e60c25c")
CATALOGO = {
    "sam2": [
        (SAM, "onnx/vision_encoder.onnx", "4f30aacd3aaefbca81a0b7fe4c1fc96345570ea0a6f80ced599493d1b3be2e8c"),
        (SAM, "onnx/vision_encoder.onnx_data", "e83df9866a5afe68ea7f0f721f18f65137fc3acbf0da1c74e946d363e09c69cc"),
        (SAM, "onnx/prompt_encoder_mask_decoder.onnx", "874414704c5d686db7d206a35f6e15d26563d50c8c4468fccc6739bd7e491dcf"),
        (SAM, "onnx/prompt_encoder_mask_decoder.onnx_data", "e9874d900dd4134ed60eab1e97910327c2419e0b2954485d8fd6e7f1a1470f47"),
    ],
    "multiclase": [
        (MULTI, "selfie_multiclass_256x256.tflite", "c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0"),
    ],
}


def huella(ruta):
    with open(ruta, "rb") as archivo:
        return hashlib.file_digest(archivo, "sha256").hexdigest()


def descargar(nombre):
    carpeta = MODELOS / nombre
    carpeta.mkdir(parents=True, exist_ok=True)
    for (repo, revision), archivo, esperada in CATALOGO[nombre]:
        destino = carpeta / archivo.rsplit("/", 1)[-1]
        if destino.exists() and huella(destino) == esperada:
            print("Ya estaba:", destino.name)
            continue
        print("Descargando", destino.name, "…")
        temporal = destino.with_suffix(destino.suffix + ".parcial")
        urllib.request.urlretrieve(HF.format(repo, revision, archivo), temporal)
        if huella(temporal) != esperada:
            temporal.unlink()
            raise SystemExit(f"La huella de {destino.name} no coincide; se descartó.")
        temporal.replace(destino)
    print("Listo:", nombre)


if __name__ == "__main__":
    pedidos = sys.argv[1:]
    if not pedidos or any(p not in CATALOGO for p in pedidos):
        raise SystemExit(__doc__)
    for pedido in pedidos:
        descargar(pedido)
