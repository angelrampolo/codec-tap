"""
Codifica un audio con el códec de la 3c y lo guarda como archivo comprimido .tap (formato en codec04.py).

    python codificar.py entrada.wav salida.tap --kbps 6
    python codificar.py cancion.mp3 cancion.tap --kbps 1.5 --hilos 2

Acepta WAV, FLAC, OGG y (con ffmpeg) MP3, M4A, etc. Lo pasa a mono y a 24 kHz. Bitrates: múltiplos de 0,75 kbps
de 0,75 a 12 (cada 0,75 kbps es un codebook más).
"""

import os
import sys
import time
import argparse

import torch

import codec04 as K


def main():
    ap = argparse.ArgumentParser(description="Códec 3c: audio -> .tap")
    ap.add_argument("entrada")
    ap.add_argument("salida")
    ap.add_argument("--kbps", type=float, default=6.0, help="0,75 · 1,5 · 3 · 6 · 12 (· 24 con el modelo de la 3g), o cualquier múltiplo de 0,75")
    ap.add_argument("--modelo", default=K.MODELO_POR_DEFECTO, help="carpeta con info.json y modelo_3c_<ancho>.pt")
    ap.add_argument("--hilos", type=int, default=0, help="hilos de CPU (0 = los que decida torch)")
    a = ap.parse_args()
    if a.hilos:
        torch.set_num_threads(a.hilos)

    red, info, huella = K.cargar_modelo(a.modelo)
    try:
        nq = K.nq_de_kbps(a.kbps, info["n_q"])
    except ValueError as e:
        sys.exit(str(e))
    x, sr_ori = K.leer_audio(a.entrada)
    if not len(x):
        sys.exit("el audio está vacío")
    pico = float(abs(x).max())
    t0 = time.perf_counter()
    cod = K.codificar_senal(red, x, nq)
    t = time.perf_counter() - t0
    datos = K.a_bytes(cod, len(x), huella)
    with open(a.salida, "wb") as f:
        f.write(datos)
    dur = len(x) / K.C.SR
    print(f"{a.entrada} ({dur:.2f} s{'' if sr_ori in (None, K.C.SR) else f', remuestreado de {sr_ori} Hz'}) -> "
          f"{a.salida}: {len(datos)} bytes = {len(datos) * 8 / dur / 1000:.3f} kbps reales "
          f"({nq} codebooks, {a.kbps:g} kbps nominales) · {t:.2f} s ({dur / t:.1f}x tiempo real)")
    if pico > 1.0:
        print(f"AVISO: el audio pasa de 1,0 (pico {pico:.2f}); el códec se entrenó con audio dentro de [-1, 1]")


if __name__ == "__main__":
    main()
