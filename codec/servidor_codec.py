"""
Trabajador del códec propio (3c) para la aplicación interactiva.

Lo lanza el servidor de Node una sola vez y conversan por la entrada y salida estándar con una línea JSON por
mensaje. El modelo se carga al arrancar (una vez) y cada pedido se atiende en orden.

Pedidos (una línea JSON cada uno, con un campo "id" que se devuelve tal cual):
    {"op": "info"}
    {"op": "comprimir", "kbps": 6, "post": false, "pcm_b64": "<int16 LE, mono, 24 kHz>"}
    {"op": "descomprimir", "post": false, "cod_b64": "<archivo .tap>"}
    {"op": "parcial", "nq": 2, "cod_b64": "<archivo .tap>"}      -> audio con solo los primeros nq codebooks
    {"op": "banda", "banda": 0, "pcm_b64": "<int16 LE 24 kHz>"}  -> audio de una sola subbanda PQMF

Respuestas: {"id": ..., "ok": true, ...} o {"id": ..., "ok": false, "error": "..."}.
Los arreglos binarios van en base64 (b64) con el tipo indicado en el nombre del campo.
Todo lo que no sea una respuesta se escribe en stderr.
"""

import base64
import json
import math
import os
import sys
import time

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
os.environ.setdefault("ETAPA03", AQUI)

import numpy as np   # noqa: E402
import torch         # noqa: E402

import codec04 as K  # noqa: E402

C = K.C
SR = C.SR
HILOS = int(os.environ.get("CODEC_HILOS", "0")) or min(4, os.cpu_count() or 1)
MAX_S = float(os.environ.get("CODEC_MAX_S", "30"))
DIR_MODELO = os.environ.get("CODEC_MODELO", os.path.join(AQUI, "modelo"))
RUTA_POST = os.environ.get("CODEC_POSTFILTRO", os.path.join(AQUI, "postfiltro", "decodificador_5_post.pt"))
N_MEL = 64


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def b64(arr):
    return base64.b64encode(np.ascontiguousarray(arr).tobytes()).decode("ascii")


def desde_b64(s, dtype):
    return np.frombuffer(base64.b64decode(s), dtype=dtype)


class Trabajador:
    def __init__(self):
        torch.set_num_threads(HILOS)
        t0 = time.perf_counter()
        self.red, self.info, self.huella = K.cargar_modelo(DIR_MODELO)
        self.post = None
        if os.path.exists(RUTA_POST):
            try:
                import decodificador05 as D05
                m5 = D05.Codec05(self.red, "post")
                m5.dec.load_state_dict(torch.load(RUTA_POST, map_location="cpu"))
                self.post = m5.eval()
            except Exception as e:  # el post-filtro es opcional: la aplicación sigue sin él
                log("post-filtro no disponible:", e)
        self.t_carga = time.perf_counter() - t0
        self.mel = C.banco_mel(1024, N_MEL)
        log(f"modelo {self.info['ancho']} cargado en {self.t_carga:.1f} s, {HILOS} hilos, "
            f"post-filtro {'sí' if self.post else 'no'}")

    # ---------------------------------------------------------------- utilidades
    def info_publica(self):
        i = self.info
        return {
            "ancho": i["ancho"], "parametros": i["parametros"], "n_q": i["n_q"], "kbps_por_codebook": K.KBPS_CODEBOOK,
            "sr": SR, "muestras_por_trama": K.MUESTRAS_TRAMA, "tramas_por_s": i["tramas_latentes_por_s"],
            "bandas": i["bandas"], "lat": i["lat"], "post_disponible": self.post is not None,
            "post_n_q_max": 16, "max_s": MAX_S, "hilos": HILOS, "huella": self.huella.hex(),
            "t_carga_s": round(self.t_carga, 2),
            "kbps_opciones": [n * K.KBPS_CODEBOOK for n in (1, 2, 4, 8, 16, 32) if n <= i["n_q"]],
            "arquitectura": self.arquitectura(),
        }

    def arquitectura(self):
        """Formas reales de la red por segundo de audio: muestras temporales y canales en cada etapa."""
        strides = list(C.STRIDES)
        canales = list(self.info["canales"])
        t = SR // C.N_BANDAS                      # tras el PQMF: 6000 muestras/s por banda
        enc = [{"nombre": "PQMF análisis", "tipo": "pqmf", "canales": C.N_BANDAS, "muestras_s": t, "factor": C.N_BANDAS},
               {"nombre": "Conv de entrada", "tipo": "conv", "nucleo": 7, "canales": canales[0], "muestras_s": t, "factor": 1}]
        for i, s in enumerate(strides):
            t //= s
            enc.append({"nombre": f"Etapa {i + 1}", "tipo": "res+stride", "stride": s, "nucleo": 2 * s,
                        "dilataciones": list(C.DILATACIONES), "canales": canales[i + 1], "muestras_s": t, "factor": s})
        enc.append({"nombre": "A latente", "tipo": "conv", "nucleo": 3, "canales": self.info["lat"], "muestras_s": t, "factor": 1})
        dec = [{"nombre": "De latente", "tipo": "conv", "nucleo": 7, "canales": canales[-1], "muestras_s": t, "factor": 1}]
        for i, s in enumerate(reversed(strides)):
            t *= s
            dec.append({"nombre": f"Etapa {i + 1}", "tipo": "upsample+conv", "stride": s, "nucleo": 2 * s + 1,
                        "canales": canales[len(strides) - i - 1], "muestras_s": t, "factor": s})
        dec.append({"nombre": "Conv de salida", "tipo": "conv", "nucleo": 7, "canales": C.N_BANDAS, "muestras_s": t, "factor": 1})
        dec.append({"nombre": "PQMF síntesis", "tipo": "pqmf", "canales": 1, "muestras_s": SR, "factor": C.N_BANDAS})
        return {"sr": SR, "bandas_hz": [list(b) for b in C.BANDAS_HZ], "strides": strides, "submuestreo_total": C.SUB_TOTAL,
                "tramas_s": C.TRAMAS_S, "lat": self.info["lat"], "codebook_tam": C.TAM_CODEBOOK, "bits": C.BITS_CODEBOOK,
                "codificador": enc, "decodificador": dec, "parametros": self.info["parametros"]}

    def espectrograma(self, x):
        """log-mel (N_MEL bandas) a una columna por trama latente, uint8 de 0 (-80 dB) a 255 (0 dB del máximo)."""
        xt = torch.from_numpy(np.ascontiguousarray(x, dtype=np.float32))
        S = torch.stft(xt, 1024, K.MUESTRAS_TRAMA, window=torch.hann_window(1024), center=True,
                       return_complex=True).abs().pow(2)
        M = torch.matmul(self.mel if self.mel.shape[1] == S.shape[0] else self.mel.T, S)
        T = math.ceil(len(x) / K.MUESTRAS_TRAMA)                                      # una columna por trama latente
        M = torch.nn.functional.pad(M, (0, max(0, T - M.shape[1])))[:, :T]
        db = 10 * torch.log10(M + 1e-10)
        db = db - db.max()
        return ((db.clamp(-80, 0) + 80) / 80 * 255).round().to(torch.uint8).numpy()

    def bandas_pqmf(self, x):
        """Energía (dB relativos) de las 4 subbandas PQMF por trama latente: (4, T) uint8."""
        with torch.inference_mode():
            sb = self.red.pqmf.analisis(torch.from_numpy(x)[None, None])[0]          # (4, N/4)
        T = math.ceil(len(x) / K.MUESTRAS_TRAMA)
        por_trama = K.MUESTRAS_TRAMA // C.N_BANDAS
        sb = torch.nn.functional.pad(sb, (0, T * por_trama - sb.shape[1]))
        e = sb.reshape(C.N_BANDAS, T, por_trama).pow(2).mean(2)
        db = 10 * torch.log10(e + 1e-10)
        db = db - db.max()
        return ((db.clamp(-60, 0) + 60) / 60 * 255).round().to(torch.uint8).numpy()

    def metricas(self, x, y):
        with torch.inference_mode():
            xt, yt = torch.from_numpy(x)[None], torch.from_numpy(y)[None]
            si_sdr = float(C.si_sdr_db(xt, yt)[0])
            lsd = C.lsd_por_banda(x, y)
        return {"si_sdr_db": round(si_sdr, 2), "lsd_bandas_db": [round(v, 2) for v in lsd],
                "lsd_media_db": round(float(np.mean(lsd)), 2), "bandas": C.nombres_bandas()}

    def pcm_a_float(self, pcm_b64):
        pcm = desde_b64(pcm_b64, np.int16)
        if len(pcm) == 0:
            raise ValueError("el audio está vacío")
        if len(pcm) > MAX_S * SR:
            raise ValueError(f"el audio supera los {MAX_S:g} s permitidos")
        return (pcm.astype(np.float32) / 32768.0).copy()

    def decodificar(self, codigos, n_muestras, post):
        if post:
            if self.post is None:
                raise ValueError("el post-filtro no está disponible en este servidor")
            if codigos.shape[0] > 16:
                raise ValueError("el post-filtro se entrenó hasta 12 kbps (16 codebooks)")
            with torch.inference_mode():
                cod = torch.from_numpy(codigos.astype(np.int64))[None]
                y = self.post.decodificar(cod)[0, 0, :n_muestras].float().numpy()
            return y
        return K.decodificar_codigos(self.red, codigos, n_muestras)

    def latente(self, x):
        """Primeras 16 dimensiones del latente antes de cuantizar, en uint8, y la norma por trama (uint8)."""
        with torch.inference_mode():
            z = self.red.encode(torch.from_numpy(x)[None, None])[0]                     # (128, T')
        T = math.ceil(len(x) / K.MUESTRAS_TRAMA)
        z = z[:, :T]
        norma = z.norm(dim=0)
        z16 = z[:16]
        lim = z16.abs().max().clamp(min=1e-6)
        return (((z16 / lim) + 1) / 2 * 255).round().to(torch.uint8).numpy(), \
            (norma / norma.max().clamp(min=1e-6) * 255).round().to(torch.uint8).numpy()

    def rvq_detalle(self, x, codigos):
        """Qué hace el RVQ de verdad en esta señal: energía del residuo que queda tras cada codebook (media sobre
        tramas, relativa al latente), la misma curva para la trama de mayor energía, el latente cuantizado (16 dims)
        y cuántos códigos distintos usó cada codebook."""
        with torch.inference_mode():
            T = codigos.shape[1]
            xp = np.pad(x, (0, T * K.MUESTRAS_TRAMA - len(x)))                         # misma longitud que codificó el servidor
            z = self.red.encode(torch.from_numpy(xp)[None, None])[0][:, :T]             # (128, T)
            if z.shape[1] < T:
                z = torch.nn.functional.pad(z, (0, T - z.shape[1]))
            cods = torch.from_numpy(codigos.astype(np.int64))                           # (nq, T)
            resto = z.clone()
            e0 = float(z.pow(2).sum())
            j = int(z.norm(dim=0).argmax())
            e0_j = float(z[:, j].pow(2).sum())
            curva, curva_trama = [1.0], [1.0]
            for i in range(codigos.shape[0]):
                q = self.red.rvq.codebooks[i].emb[cods[i]].T                           # (128, T)
                resto = resto - q
                curva.append(float(resto.pow(2).sum()) / max(e0, 1e-12))
                curva_trama.append(float(resto[:, j].pow(2).sum()) / max(e0_j, 1e-12))
            zq = self.red.rvq.desde_codigos(cods[None])[0][:, :T]                       # (128, T)
            lim = z[:16].abs().max().clamp(min=1e-6)
            zq16 = (((zq[:16] / lim).clamp(-1, 1) + 1) / 2 * 255).round().to(torch.uint8).numpy()
            usados = [int(np.unique(codigos[i]).size) for i in range(codigos.shape[0])]
            # el latente de la trama j antes y después de cuantizar, en 128 dims (para dibujar el vector real)
            vec = z[:, j]; lim_v = vec.abs().max().clamp(min=1e-6)
            v128 = (((vec / lim_v) + 1) / 2 * 255).round().to(torch.uint8).numpy()
            vq128 = (((zq[:, j] / lim_v).clamp(-1, 1) + 1) / 2 * 255).round().to(torch.uint8).numpy()
        return {"rvq_residuo": [round(v, 5) for v in curva], "rvq_residuo_trama": [round(v, 5) for v in curva_trama],
                "rvq_trama_ejemplo": j, "rvq_codigos_usados": usados, "latente_q_b64": b64(zq16),
                "vector_b64": b64(v128), "vector_q_b64": b64(vq128)}

    def bandas_de(self, y):
        return self.bandas_pqmf(np.ascontiguousarray(y, dtype=np.float32))

    # ---------------------------------------------------------------- operaciones
    def comprimir(self, p):
        kbps = float(p.get("kbps", 6))
        post = bool(p.get("post", False))
        nq = K.nq_de_kbps(kbps, self.info["n_q"])
        if post and nq > 16:
            raise ValueError("con post-filtro la tasa máxima es 12 kbps")
        x = self.pcm_a_float(p["pcm_b64"])
        dur = len(x) / SR
        t0 = time.perf_counter()
        codigos = K.codificar_senal(self.red, x, nq)
        t_cod = time.perf_counter() - t0
        datos = K.a_bytes(codigos, len(x), self.huella)
        t0 = time.perf_counter()
        y = self.decodificar(codigos, len(x), post)
        t_dec = time.perf_counter() - t0
        y = np.clip(y, -1.0, 1.0).astype(np.float32)
        pcm_y = (y * 32767.0).round().astype(np.int16)
        bytes_pcm = 44 + 2 * len(x)
        z16, norma = self.latente(x)
        detalle = self.rvq_detalle(x, codigos)
        extra = {}
        if post:                                                   # misma señal sin post-filtro, para ver qué corrige
            y0 = np.clip(K.decodificar_codigos(self.red, codigos, len(x)), -1.0, 1.0).astype(np.float32)
            extra = {"espectro_y_sin_post_b64": b64(self.espectrograma(y0)), "metricas_sin_post": self.metricas(x, y0)}
        return {
            **detalle, **extra,
            "bandas_y_b64": b64(self.bandas_de(y)),                 # (4, tramas) uint8 de la señal reconstruida
            "nq": nq, "kbps_nominal": nq * K.KBPS_CODEBOOK, "kbps_real": round(len(datos) * 8 / dur / 1000, 3),
            "duracion_s": round(dur, 3), "muestras": len(x), "tramas": int(codigos.shape[1]), "bits_codigo": C.BITS_CODEBOOK,
            "bytes_cod": len(datos), "bytes_pcm16": bytes_pcm, "razon": round(bytes_pcm / len(datos), 1),
            "t_cod_s": round(t_cod, 3), "t_dec_s": round(t_dec, 3),
            "veces_tiempo_real_cod": round(dur / max(t_cod, 1e-6), 1), "veces_tiempo_real_dec": round(dur / max(t_dec, 1e-6), 1),
            "post": post, "cod_b64": base64.b64encode(datos).decode("ascii"), "pcm_b64": b64(pcm_y),
            "codigos_b64": b64(codigos.astype(np.int16)),            # (nq, tramas) int16, fila por codebook
            "bandas_b64": b64(self.bandas_pqmf(x)),                   # (4, tramas) uint8
            "latente_b64": b64(z16), "latente_norma_b64": b64(norma),  # (16, tramas) uint8 y (tramas,) uint8
            "espectro_x_b64": b64(self.espectrograma(x)), "espectro_y_b64": b64(self.espectrograma(y)),
            "n_mel": N_MEL, "metricas": self.metricas(x, y),
        }

    def descomprimir(self, p):
        datos = base64.b64decode(p["cod_b64"])
        d = K.desde_bytes(datos)
        if d["huella"] != self.huella:
            raise ValueError("este archivo .cod se creó con otro modelo; no se puede decodificar aquí")
        if d["muestras"] > MAX_S * SR:
            raise ValueError(f"el archivo supera los {MAX_S:g} s permitidos")
        post = bool(p.get("post", False))
        t0 = time.perf_counter()
        y = self.decodificar(d["codigos"], d["muestras"], post)
        t_dec = time.perf_counter() - t0
        y = np.clip(y, -1.0, 1.0).astype(np.float32)
        dur = d["muestras"] / SR
        return {
            "nq": d["nq"], "kbps_nominal": d["nq"] * K.KBPS_CODEBOOK, "kbps_real": round(len(datos) * 8 / dur / 1000, 3),
            "duracion_s": round(dur, 3), "muestras": d["muestras"], "tramas": int(d["codigos"].shape[1]),
            "bytes_cod": len(datos), "bytes_pcm16": 44 + 2 * d["muestras"], "razon": round((44 + 2 * d["muestras"]) / len(datos), 1),
            "t_dec_s": round(t_dec, 3), "veces_tiempo_real_dec": round(dur / max(t_dec, 1e-6), 1), "post": post,
            "pcm_b64": b64((y * 32767.0).round().astype(np.int16)), "codigos_b64": b64(d["codigos"].astype(np.int16)),
            "espectro_y_b64": b64(self.espectrograma(y)), "n_mel": N_MEL,
        }

    def parcial(self, p):
        """Reconstrucción con solo los primeros nq codebooks de un archivo ya codificado (RVQ progresivo)."""
        datos = base64.b64decode(p["cod_b64"])
        d = K.desde_bytes(datos)
        if d["huella"] != self.huella:
            raise ValueError("este archivo se creó con otro modelo")
        if d["muestras"] > MAX_S * SR:
            raise ValueError(f"el archivo supera los {MAX_S:g} s permitidos")
        nq = int(p.get("nq", 1))
        if not 1 <= nq <= d["nq"]:
            raise ValueError(f"nq debe estar entre 1 y {d['nq']}")
        codigos = d["codigos"][:nq]
        t0 = time.perf_counter()
        y = np.clip(K.decodificar_codigos(self.red, codigos, d["muestras"]), -1.0, 1.0).astype(np.float32)
        t_dec = time.perf_counter() - t0
        return {"nq": nq, "kbps_nominal": nq * K.KBPS_CODEBOOK, "muestras": d["muestras"], "t_dec_s": round(t_dec, 3),
                "pcm_b64": b64((y * 32767.0).round().astype(np.int16)),
                "espectro_y_b64": b64(self.espectrograma(y)), "n_mel": N_MEL}

    def banda(self, p):
        """Qué contiene una subbanda PQMF: análisis, se anulan las otras tres, síntesis. Es lo que oye el codificador en ese carril."""
        x = self.pcm_a_float(p["pcm_b64"])
        i = int(p.get("banda", 0))
        if not 0 <= i < C.N_BANDAS:
            raise ValueError(f"banda debe estar entre 0 y {C.N_BANDAS - 1}")
        with torch.inference_mode():
            sb = self.red.pqmf.analisis(torch.from_numpy(x)[None, None])           # (1, 4, N/4)
            solo = torch.zeros_like(sb)
            solo[:, i] = sb[:, i]
            y = self.red.pqmf.sintesis(solo)[0, 0, :len(x)].numpy()
        y = np.clip(y, -1.0, 1.0).astype(np.float32)
        e = float(np.mean(y ** 2)) / max(float(np.mean(x ** 2)), 1e-12)
        return {"banda": i, "hz": list(C.BANDAS_HZ[i]), "muestras": len(x), "fraccion_energia": round(e, 4),
                "pcm_b64": b64((y * 32767.0).round().astype(np.int16))}

    def atender(self, p):
        op = p.get("op")
        if op == "info":
            return self.info_publica()
        if op == "comprimir":
            return self.comprimir(p)
        if op == "descomprimir":
            return self.descomprimir(p)
        if op == "parcial":
            return self.parcial(p)
        if op == "banda":
            return self.banda(p)
        raise ValueError(f"operación desconocida: {op}")


def main():
    try:
        t = Trabajador()
    except Exception as e:
        print(json.dumps({"id": None, "ok": False, "error": f"no se pudo cargar el modelo: {e}"}), flush=True)
        sys.exit(1)
    print(json.dumps({"id": None, "ok": True, "listo": True, **t.info_publica()}), flush=True)
    for linea in sys.stdin:
        linea = linea.strip()
        if not linea:
            continue
        try:
            p = json.loads(linea)
        except json.JSONDecodeError:
            print(json.dumps({"id": None, "ok": False, "error": "JSON inválido"}), flush=True)
            continue
        ident = p.get("id")
        try:
            r = t.atender(p)
            print(json.dumps({"id": ident, "ok": True, **r}), flush=True)
        except Exception as e:
            log("error en", p.get("op"), ":", repr(e))
            print(json.dumps({"id": ident, "ok": False, "error": str(e)}), flush=True)


if __name__ == "__main__":
    main()
