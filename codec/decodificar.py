"""
Decodifica un archivo .tap del códec de la 3c a WAV (24 kHz, mono, PCM 16 bits).

    python decodificar.py entrada.tap salida.wav
"""

import os
import sys
import time
import argparse

import torch

import codec04 as K


def main():
    ap = argparse.ArgumentParser(description="Códec 3c: .tap -> WAV")
    ap.add_argument("entrada")
    ap.add_argument("salida")
    ap.add_argument("--modelo", default=K.MODELO_POR_DEFECTO, help="carpeta con info.json y modelo_3c_<ancho>.pt")
    ap.add_argument("--hilos", type=int, default=0, help="hilos de CPU (0 = los que decida torch)")
    ap.add_argument("--ignorar-huella", action="store_true", help="decodificar aunque el modelo no sea el del archivo")
    a = ap.parse_args()
    if a.hilos:
        torch.set_num_threads(a.hilos)

    try:
        d = K.desde_bytes(open(a.entrada, "rb").read())
    except ValueError as e:
        sys.exit(f"{a.entrada}: {e}")
    red, info, huella = K.cargar_modelo(a.modelo)
    if d["huella"] != huella and not a.ignorar_huella:
        sys.exit(f"{a.entrada} se codificó con otro modelo (huella {d['huella'].hex()}, este es {huella.hex()}); "
                 "usa --modelo con el correcto o --ignorar-huella")
    t0 = time.perf_counter()
    y = K.decodificar_codigos(red, d["codigos"], d["muestras"])
    t = time.perf_counter() - t0
    K.escribir_wav(a.salida, y)
    dur = d["muestras"] / K.C.SR
    print(f"{a.entrada} ({d['nq']} codebooks = {d['nq'] * K.KBPS_CODEBOOK:g} kbps) -> {a.salida}: {dur:.2f} s · "
          f"{t:.2f} s ({dur / t:.1f}x tiempo real)")


if __name__ == "__main__":
    main()
