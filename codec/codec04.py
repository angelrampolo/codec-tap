"""
Etapa 4 — el códec de la 3c como códec DE VERDAD: archivo comprimido .tap, proceso por bloques y lectura de cualquier
formato de audio. Lo usan codificar.py / decodificar.py y los scripts de medición etapa04a/b/c.

Formato .tap (versión 1), todo little-endian:
    cabecera de 24 bytes
        4 B  "C3C\\0"     identificador
        1 B  versión     (1)
        1 B  nq          codebooks usados (1..n_q del modelo: 16, o 32 con la extensión 3g) -> nq · 0,75 kbps
        1 B  bits        bits por código (10: codebooks de 1024)
        1 B  reservado   (0)
        4 B  sr          tasa de muestreo del códec (24000)
        4 B  muestras    largo del audio original a 24 kHz (para recortar el relleno al decodificar)
        8 B  huella      primeros 8 bytes del SHA-256 del modelo: no se decodifica con un modelo distinto
    carga útil: los códigos empaquetados a `bits` bits exactos, trama por trama (los nq códigos de la trama 0, luego
    los de la trama 1, ...), así un decodificador en flujo podría empezar sin tener el archivo entero.
Tamaño = 24 + ceil(tramas · nq · bits / 8) bytes, con 75 tramas/s.

Proceso por bloques: la red no es causal y ve ±23 tramas (codificador) y ±30 (decodificador) alrededor de cada trama
(medido con un impulso). Cada bloque de 10 s se procesa con MARGEN tramas de contexto a cada lado que luego se
descartan: con MARGEN = 32 el resultado es el mismo que procesando el archivo entero (salvo redondeo de coma flotante),
sin fundidos ni costuras, y la memoria no depende del largo del archivo.
"""

import os
import sys
import math
import json
import struct
import hashlib
import subprocess

import numpy as np
import torch

DIR_ETAPA03 = os.path.dirname(os.path.abspath(__file__))   # codec03.py está en esta misma carpeta
sys.path.insert(0, os.path.abspath(DIR_ETAPA03))
import codec03 as C  # noqa: E402

MODELO_POR_DEFECTO = os.path.join(DIR_ETAPA03, "modelo")   # modelo final con la extensión de la 3g (32 codebooks)
MAGIA = b"C3C\x00"
VERSION = 1
CABECERA = struct.Struct("<4sBBBBII8s")
MUESTRAS_TRAMA = C.SUB_TOTAL            # 320
BLOQUE_TRAMAS = 750                     # 10 s por bloque
MARGEN_TRAMAS = 32                      # > campo receptivo (23 codificador, 30 decodificador)
KBPS_CODEBOOK = C.kbps(1)               # 0,75

# =====================================================================
# 1. Modelo
# =====================================================================

def huella_archivo(ruta):
    h = hashlib.sha256()
    with open(ruta, "rb") as f:
        for trozo in iter(lambda: f.read(1 << 20), b""):
            h.update(trozo)
    return h.digest()[:8]


def cargar_modelo(carpeta=MODELO_POR_DEFECTO, dispositivo="cpu"):
    """-> (red en modo eval, info.json, huella de 8 bytes)."""
    info = json.load(open(os.path.join(carpeta, "info.json")))
    ruta = os.path.join(carpeta, f"modelo_3c_{info['ancho']}.pt")
    red = C.Codec(C.ANCHOS[info["ancho"]], lat=info["lat"], n_q=info["n_q"])
    red.load_state_dict(torch.load(ruta, map_location="cpu"))
    return red.to(dispositivo).eval(), info, huella_archivo(ruta)


def nq_de_kbps(kbps, n_q_max=16):
    nq = int(round(kbps / KBPS_CODEBOOK))
    if nq < 1 or nq > n_q_max or abs(nq * KBPS_CODEBOOK - kbps) > 1e-6:
        validos = ", ".join(f"{n * KBPS_CODEBOOK:g}" for n in range(1, n_q_max + 1))
        raise ValueError(f"{kbps} kbps no es posible: elige un múltiplo de 0,75 ({validos})")
    return nq

# =====================================================================
# 2. Codificar / decodificar por bloques
#    enc(x (1,1,N)) -> z (1,lat,N/320) y dec(z) -> (1,1,N) se pueden cambiar (TorchScript, ONNX: etapa 4b)
# =====================================================================

def _bloques(n_tramas, bloque, margen):
    for t0 in range(0, n_tramas, bloque):
        t1 = min(t0 + bloque, n_tramas)
        yield t0, t1, max(0, t0 - margen), min(n_tramas, t1 + margen)


@torch.inference_mode()
def codificar_senal(red, x, nq, enc=None, bloque=BLOQUE_TRAMAS, margen=MARGEN_TRAMAS):
    """x: numpy float32 mono a 24 kHz -> códigos (nq, tramas) int16."""
    enc = enc or red.encode
    n_tramas = max(1, math.ceil(len(x) / MUESTRAS_TRAMA))
    xp = np.zeros(n_tramas * MUESTRAS_TRAMA, dtype=np.float32)
    xp[:len(x)] = x
    salida = []
    for t0, t1, a, b in _bloques(n_tramas, bloque, margen):
        z = enc(torch.from_numpy(xp[a * MUESTRAS_TRAMA:b * MUESTRAS_TRAMA])[None, None])
        cod = red.rvq(z[..., t0 - a:t1 - a], nq)[1]                       # (1, nq, t1-t0)
        salida.append(cod[0].numpy().astype(np.int16))
    return np.concatenate(salida, axis=1)


@torch.inference_mode()
def decodificar_codigos(red, codigos, n_muestras=None, dec=None, bloque=BLOQUE_TRAMAS, margen=MARGEN_TRAMAS):
    """códigos (nq, tramas) -> numpy float32 mono a 24 kHz (recortado a n_muestras)."""
    dec = dec or red.decode
    n_tramas = codigos.shape[1]
    cod = torch.from_numpy(codigos.astype(np.int64))[None]
    salida = []
    for t0, t1, a, b in _bloques(n_tramas, bloque, margen):
        y = dec(red.rvq.desde_codigos(cod[..., a:b]))
        salida.append(y[0, 0, (t0 - a) * MUESTRAS_TRAMA:(t1 - a) * MUESTRAS_TRAMA].numpy())
    y = np.concatenate(salida)
    return y[:n_muestras] if n_muestras is not None else y

# =====================================================================
# 3. Archivo .tap
# =====================================================================

def empaquetar(codigos, bits=C.BITS_CODEBOOK):
    plano = codigos.T.reshape(-1).astype(np.uint16)                    # trama por trama
    b = ((plano[:, None] >> np.arange(bits - 1, -1, -1, dtype=np.uint16)) & 1).astype(np.uint8)
    return np.packbits(b.reshape(-1)).tobytes()


def desempaquetar(datos, nq, n_tramas, bits=C.BITS_CODEBOOK):
    n = nq * n_tramas
    b = np.unpackbits(np.frombuffer(datos, dtype=np.uint8))[:n * bits].reshape(n, bits).astype(np.uint16)
    plano = (b << np.arange(bits - 1, -1, -1, dtype=np.uint16)).sum(1).astype(np.int16)
    return plano.reshape(n_tramas, nq).T.copy()


def a_bytes(codigos, n_muestras, huella, bits=C.BITS_CODEBOOK):
    nq = codigos.shape[0]
    return CABECERA.pack(MAGIA, VERSION, nq, bits, 0, C.SR, n_muestras, huella) + empaquetar(codigos, bits)


def desde_bytes(datos):
    """-> dict(codigos, nq, bits, sr, muestras, huella)."""
    if len(datos) < CABECERA.size:
        raise ValueError("archivo demasiado corto para ser un .tap")
    magia, version, nq, bits, _, sr, n_muestras, huella = CABECERA.unpack_from(datos)
    if magia != MAGIA:
        raise ValueError("no es un archivo .tap (identificador incorrecto)")
    if version != VERSION:
        raise ValueError(f"versión {version} del formato no soportada (esta es la {VERSION})")
    n_tramas = max(1, math.ceil(n_muestras / MUESTRAS_TRAMA))
    esperado = CABECERA.size + math.ceil(n_tramas * nq * bits / 8)
    if len(datos) != esperado:
        raise ValueError(f"archivo truncado o dañado: {len(datos)} bytes, se esperaban {esperado}")
    return {"codigos": desempaquetar(datos[CABECERA.size:], nq, n_tramas, bits), "nq": nq, "bits": bits,
            "sr": sr, "muestras": n_muestras, "huella": huella}


def tamano_cod(n_muestras, nq, bits=C.BITS_CODEBOOK):
    return CABECERA.size + math.ceil(max(1, math.ceil(n_muestras / MUESTRAS_TRAMA)) * nq * bits / 8)

# =====================================================================
# 4. Leer cualquier audio -> mono, 24 kHz, float32
# =====================================================================

def leer_audio(ruta):
    """WAV/FLAC/OGG con soundfile; cualquier otra cosa (MP3, M4A, ...) con ffmpeg. -> (señal 24 kHz mono, sr original)."""
    try:
        import soundfile as sf
        x, sr = sf.read(ruta, dtype="float32", always_2d=True)
        x = x.mean(1)
    except Exception:
        r = subprocess.run(["ffmpeg", "-v", "error", "-i", ruta, "-ac", "1", "-ar", str(C.SR), "-f", "f32le", "-"],
                           capture_output=True)
        if r.returncode != 0:
            raise ValueError(f"no pude leer {ruta}: {r.stderr.decode(errors='ignore').strip()}")
        return np.frombuffer(r.stdout, dtype=np.float32).copy(), None
    if sr != C.SR:
        x = C.remuestrear(x, sr, C.SR)
    return np.ascontiguousarray(x, dtype=np.float32), sr


def escribir_wav(ruta, x, sr=C.SR):
    import soundfile as sf
    sf.write(ruta, np.clip(x, -1.0, 1.0), sr, subtype="PCM_16")

# =====================================================================
# 5. Audios de test desde los FLAC de la 3a (datasets/etapa03_flac), en el portátil
# =====================================================================

def audios_flac(dir_flac, fuente, particion="test", n=None, pista=None):
    """[(señal, metadatos, id)] de una fuente; en MUSDB, solo la pista pedida (por defecto la mezcla).
    n: como mucho n audios repartidos de forma uniforme (los mismos cada vez)."""
    import soundfile as sf
    base = os.path.join(os.path.expanduser(dir_flac), fuente, particion)
    indice = json.load(open(os.path.join(base, "indice.json")))
    if fuente == "musdb":
        indice = [m for m in indice if m["pista"] == (pista or "mezcla")]
    if n and len(indice) > n:
        indice = [indice[j] for j in np.linspace(0, len(indice) - 1, n).astype(int)]
    salida = []
    for m in indice:
        s, _ = sf.read(os.path.join(base, f"bloque_{m['bloque']:03d}.flac"), start=m["inicio"],
                       stop=m["inicio"] + m["largo"], dtype="float32")
        ident = m.get("archivo", m.get("cancion", m.get("pista")))
        salida.append((s, m, str(ident)))
    return salida
