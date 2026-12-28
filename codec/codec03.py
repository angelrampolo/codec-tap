"""
Etapa 3 — piezas comunes del códec UNIVERSAL (voz + música, 24 kHz mono). Lo importan la 3b (barrido de
capacidad) y la 3c (entrenamiento con RVQ + GAN), para que las dos usen exactamente la misma red, pérdidas y datos.

Igual que la etapa 2 (PQMF de 4 bandas + codificador/decodificador V6 + RVQ EMA + mel multiescala + MPD/MS-STFT),
con estos cambios:
  - 24 kHz y submuestreo x320: PQMF x4 · strides (2, 4, 5, 2) -> 75 tramas/s (como EnCodec 24 kHz).
    Con codebooks de 1024 (10 bits): 0,75 kbps por codebook.
  - Strides impares (5): el relleno del Conv1d que submuestrea es asimétrico para que T/stride sea exacto.
  - Datos: mezcla de 4 fuentes en cada lote (Mezclador), leída de los memmap de construir_memmap_etapa03.py.
Sin torchaudio (no está en el HPC). Python 3.11 + torch 2.5.1.
"""

import os
import json
import math
import random

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.data import IterableDataset

SR = 24000
N_BANDAS = 4                     # PQMF
STRIDES = (2, 4, 5, 2)           # x PQMF 4 = x320
SUB_TOTAL = N_BANDAS * int(np.prod(STRIDES))
TRAMAS_S = SR / SUB_TOTAL        # 75 tramas latentes por segundo
FRAME_LEN = 16000                # muestras por trama de entrenamiento (0,67 s; múltiplo de 320)
DILATACIONES = (1, 3, 9)
BITS_CODEBOOK = 10
TAM_CODEBOOK = 2 ** BITS_CODEBOOK
EMA_DECAY = 0.99
UMBRAL_MUERTO = 0.02
MEL_VENTANAS = (32, 64, 128, 256, 512, 1024, 2048)
MEL_BANDAS = (5, 10, 20, 40, 80, 160, 320)
MPD_PERIODOS = (2, 3, 5, 7, 11)
MSSTFT_ESCALAS = (2048, 1024, 512)
BANDAS_HZ = ((0, 1500), (1500, 3000), (3000, 6000), (6000, 12000))
assert FRAME_LEN % SUB_TOTAL == 0

ANCHOS = {                       # canales tras el PQMF -> ... -> antes del latente (barrido de la 3b)
    "c32": (32, 64, 128, 256, 512),
    "c48": (48, 96, 192, 384, 512),
    "c64": (64, 128, 256, 512, 512),
    "c96": (96, 192, 384, 768, 768),
}
FUENTES = ("voz_es", "voz_en", "musica_fma", "musdb")
PROB_FUENTE = {"voz_es": 0.25, "voz_en": 0.25, "musica_fma": 0.35, "musdb": 0.15}   # 50 % voz · 50 % música
GANANCIA_DB = (-12.0, 0.0)       # ganancia al azar de cada trama
PROB_REMEZCLA = 0.5              # MUSDB: fracción de tramas remezcladas desde las pistas (el resto, la mezcla)
RMS_MIN_MUSICA = 1e-3            # tramas de música más silenciosas que esto (-60 dBFS) se vuelven a sortear


def kbps(nq):
    return TRAMAS_S * nq * BITS_CODEBOOK / 1000


def configurar_strides(strides):
    """Cambia el submuestreo de todo el módulo (por defecto x320) antes de crear modelos; p. ej. (2, 4, 5, 4) -> x640.
    Afecta a kbps(), a_tensor() y a C.SUB_TOTAL / C.TRAMAS_S. Hay que pasar strides=C.STRIDES al crear el Codec."""
    global STRIDES, SUB_TOTAL, TRAMAS_S
    STRIDES = tuple(int(s) for s in strides)
    SUB_TOTAL = N_BANDAS * int(np.prod(STRIDES))
    TRAMAS_S = SR / SUB_TOTAL
    assert FRAME_LEN % SUB_TOTAL == 0, f"FRAME_LEN={FRAME_LEN} no es múltiplo del submuestreo x{SUB_TOTAL}"

# =====================================================================
# 1. Datos (memmap de construir_memmap_etapa03.py)
# =====================================================================

def abrir(dir_datos, fuente, particion):
    """-> (memmap float16, índice (N, 2) [inicio, largo], metadatos)."""
    base = os.path.join(dir_datos, f"{fuente}_{particion}")
    datos = np.memmap(base + ".f16", dtype=np.float16, mode="r")
    return datos, np.load(base + "_indice.npy"), json.load(open(base + "_meta.json", encoding="utf-8"))


def canciones_musdb(indice, meta):
    """Agrupa las pistas de MUSDB train por canción -> lista de (largo, {pista: inicio}). Solo canciones completas."""
    grupos = {}
    for (ini, L), m in zip(indice, meta):
        grupos.setdefault(m["cancion"], {})[m["pista"]] = (int(ini), int(L))
    salida = []
    for pistas in grupos.values():
        if "mezcla" in pistas and len(pistas) == 5 and len({L for _, L in pistas.values()}) == 1:
            salida.append((next(iter(pistas.values()))[1], {p: i for p, (i, _) in pistas.items()}))
    return salida


class Mezclador(IterableDataset):
    """Tramas de train infinitas: cada una se sortea de una fuente según PROB_FUENTE y, dentro de la fuente,
    uniformemente en el tiempo (los audios largos salen más). Ganancia al azar de GANANCIA_DB. En MUSDB, la mitad de
    las tramas se remezclan desde las 4 pistas (cada pista con -9..0 dB y 80 % de probabilidad de estar)."""

    def __init__(self, dir_datos, semilla=0, frame=FRAME_LEN):
        self.dir, self.semilla, self.frame = dir_datos, semilla, frame
        self.tablas = {}
        for f in FUENTES:
            _, indice, meta = abrir(dir_datos, f, "train")
            if f == "musdb":
                cs = [c for c in canciones_musdb(indice, meta) if c[0] >= frame]
                self.tablas[f] = (np.cumsum([c[0] - frame + 1 for c in cs]), cs)
            else:
                ok = indice[indice[:, 1] >= frame]
                self.tablas[f] = (np.cumsum(ok[:, 1] - frame + 1), ok)
            if self.tablas[f][0].size == 0:
                raise RuntimeError(f"{f}: no hay audios de train de {frame} muestras o más")
        self.memmaps = None

    def resumen(self):
        return {f: len(t[1]) for f, t in self.tablas.items()}

    def _posicion(self, rng, fuente):
        acum, elementos = self.tablas[fuente]
        r = int(rng.integers(0, acum[-1]))
        k = int(np.searchsorted(acum, r, side="right"))
        return elementos[k], r - (int(acum[k - 1]) if k else 0)

    def _leer(self, fuente, ini, desp):
        return self.memmaps[fuente][ini + desp:ini + desp + self.frame].astype(np.float32)

    def _trama(self, rng, fuente):
        if fuente != "musdb":
            (ini, _), desp = self._posicion(rng, fuente)
            return self._leer(fuente, int(ini), desp)
        (_, pistas), desp = self._posicion(rng, fuente)
        if rng.random() >= PROB_REMEZCLA:
            return self._leer(fuente, pistas["mezcla"], desp)
        stems = [p for p in pistas if p != "mezcla"]
        usar = [p for p in stems if rng.random() < 0.8] or [stems[int(rng.integers(len(stems)))]]
        x = sum(self._leer(fuente, pistas[p], desp) * 10 ** (rng.uniform(-9.0, 0.0) / 20) for p in usar)
        pico = float(np.abs(x).max())
        return x * (0.99 / pico) if pico > 0.99 else x

    def __iter__(self):
        info = torch.utils.data.get_worker_info()
        wid = info.id if info is not None else 0
        rng = np.random.default_rng([self.semilla, wid])
        if self.memmaps is None:
            self.memmaps = {f: abrir(self.dir, f, "train")[0] for f in FUENTES}
        nombres, probs = list(PROB_FUENTE), np.array(list(PROB_FUENTE.values()))
        while True:
            fuente = nombres[int(rng.choice(len(nombres), p=probs / probs.sum()))]
            for _ in range(10):
                x = self._trama(rng, fuente)
                if fuente.startswith("voz") or float(np.sqrt(np.mean(x ** 2))) >= RMS_MIN_MUSICA:
                    break
            x = x * 10 ** (rng.uniform(*GANANCIA_DB) / 20)
            yield torch.from_numpy(np.ascontiguousarray(x, dtype=np.float32))[None]


def tramas_val(dir_datos, n_por_fuente=64, frame=FRAME_LEN):
    """{fuente: (n, 1, frame)} tramas fijas de validación, repartidas entre todos los audios (MUSDB: la mezcla)."""
    salida = {}
    for f in FUENTES:
        datos, indice, meta = abrir(dir_datos, f, "val")
        todas = [int(off) + k * frame for (off, L), m in zip(indice, meta) if f != "musdb" or m["pista"] == "mezcla"
                 for k in range(int(L) // frame)]
        elegidas = np.linspace(0, len(todas) - 1, min(n_por_fuente, len(todas))).astype(int)
        salida[f] = torch.from_numpy(np.stack([datos[todas[j]:todas[j] + frame].astype(np.float32) for j in elegidas]))[:, None]
    return salida


def audios(dir_datos, fuente, particion, n=None, solo_mezcla=True):
    """Lista de (señal float32, metadatos) de una fuente; en MUSDB, solo la mezcla salvo solo_mezcla=False."""
    datos, indice, meta = abrir(dir_datos, fuente, particion)
    sel = [k for k, m in enumerate(meta) if fuente != "musdb" or not solo_mezcla or m["pista"] == "mezcla"]
    if n is not None and len(sel) > n:
        sel = [sel[j] for j in np.linspace(0, len(sel) - 1, n).astype(int)]
    return [(np.asarray(datos[int(indice[k, 0]):int(indice[k, 0] + indice[k, 1])], dtype=np.float32), meta[k]) for k in sel]

# =====================================================================
# 2a. Banco de filtros PQMF de 4 bandas (igual que la etapa 2)
# =====================================================================

class PQMF(nn.Module):
    """Pseudo-QMF de casi reconstrucción perfecta. analisis: (B,1,T) -> (B,4,T/4); sintesis: al revés."""

    def __init__(self, bandas=N_BANDAS, taps=62, corte=0.142, beta=9.0):
        super().__init__()
        n = np.arange(taps + 1) - 0.5 * taps
        with np.errstate(invalid="ignore", divide="ignore"):
            proto = np.sin(np.pi * corte * n) / (np.pi * n)
        proto[taps // 2] = corte
        proto = proto * np.kaiser(taps + 1, beta)
        k = np.arange(bandas)[:, None]
        fase = (2 * k + 1) * (np.pi / (2 * bandas)) * n[None, :]
        signo = (-1) ** k * np.pi / 4
        h_ana = 2 * proto * np.cos(fase + signo)
        h_sin = 2 * proto * np.cos(fase - signo)
        self.bandas, self.pad = bandas, taps // 2
        self.register_buffer("h_ana", torch.tensor(h_ana, dtype=torch.float32)[:, None, :])
        self.register_buffer("h_sin", torch.tensor(h_sin, dtype=torch.float32)[None, :, :])
        diez = torch.zeros(bandas, bandas, bandas)
        for i in range(bandas):
            diez[i, i, 0] = 1.0
        self.register_buffer("diezmar", diez)

    def analisis(self, x):
        x = F.conv1d(F.pad(x, (self.pad, self.pad)), self.h_ana)
        return F.conv1d(x, self.diezmar, stride=self.bandas)

    def sintesis(self, x):
        x = F.conv_transpose1d(x, self.diezmar * self.bandas, stride=self.bandas)
        return F.conv1d(F.pad(x, (self.pad, self.pad)), self.h_sin)

# =====================================================================
# 2b. Codificador / decodificador (V6 sobre las subbandas)
# =====================================================================

class BloqueResidual(nn.Module):
    def __init__(self, canales, dilatacion):
        super().__init__()
        self.bloque = nn.Sequential(
            nn.ELU(),
            nn.Conv1d(canales, canales, 7, dilation=dilatacion, padding=3 * dilatacion),
            nn.ELU(),
            nn.Conv1d(canales, canales, 1),
        )

    def forward(self, x):
        return x + self.bloque(x)


def etapa_codificador(c_in, c_out, stride):
    # núcleo 2*stride: el relleno total es "stride"; con stride impar va asimétrico para que salga T/stride exacto
    return nn.Sequential(*[BloqueResidual(c_in, d) for d in DILATACIONES], nn.ELU(),
                         nn.ConstantPad1d((stride // 2, stride - stride // 2), 0.0),
                         nn.Conv1d(c_in, c_out, kernel_size=2 * stride, stride=stride))


def etapa_decodificador(c_in, c_out, stride):
    # repetir muestras + Conv1d (no ConvTranspose): evita el tono en los bordes de banda del PQMF (etapa 2)
    return nn.Sequential(nn.ELU(),
                         nn.Upsample(scale_factor=stride, mode="nearest"),
                         nn.Conv1d(c_in, c_out, kernel_size=2 * stride + 1, padding=stride),
                         *[BloqueResidual(c_out, d) for d in DILATACIONES])

# =====================================================================
# 2c. RVQ con codebooks EMA, k-means inicial y reemplazo de códigos muertos (igual que la etapa 2)
# =====================================================================

class Codebook(nn.Module):
    def __init__(self, dim, n=TAM_CODEBOOK):
        super().__init__()
        self.n = n
        self.register_buffer("inicializado", torch.tensor(False))
        self.register_buffer("emb", torch.randn(n, dim))
        self.register_buffer("tam_ema", torch.zeros(n))
        self.register_buffer("suma_ema", torch.zeros(n, dim))
        self.register_buffer("reemplazos", torch.tensor(0))

    def indices(self, x):
        d = x.pow(2).sum(1, keepdim=True) - 2 * x @ self.emb.t() + self.emb.pow(2).sum(1)[None]
        return d.argmin(1)

    @torch.no_grad()
    def _iniciar(self, x):
        elegidos = x[torch.randint(0, len(x), (self.n,), device=x.device)]
        if len(x) >= 2 * self.n:
            for _ in range(10):
                asign = ((x.pow(2).sum(1, keepdim=True) - 2 * x @ elegidos.t() + elegidos.pow(2).sum(1)[None])).argmin(1)
                cuenta = torch.bincount(asign, minlength=self.n).float()
                suma = torch.zeros_like(elegidos).index_add_(0, asign, x)
                vivos = cuenta > 0
                elegidos[vivos] = suma[vivos] / cuenta[vivos, None]
        self.emb.copy_(elegidos)
        self.suma_ema.copy_(elegidos)
        self.tam_ema.fill_(1.0)
        self.inicializado.fill_(True)

    @torch.no_grad()
    def _actualizar(self, x, idx):
        uno = F.one_hot(idx, self.n).type(x.dtype)
        self.tam_ema.mul_(EMA_DECAY).add_(uno.sum(0), alpha=1 - EMA_DECAY)
        self.suma_ema.mul_(EMA_DECAY).add_(uno.t() @ x, alpha=1 - EMA_DECAY)
        n_tot = self.tam_ema.sum()
        tam = (self.tam_ema + 1e-5) / (n_tot + self.n * 1e-5) * n_tot
        self.emb.copy_(self.suma_ema / tam[:, None])
        umbral = UMBRAL_MUERTO * len(x) / self.n
        muertos = self.tam_ema < umbral
        k = int(muertos.sum())
        if k:
            nuevos = x[torch.randint(0, len(x), (k,), device=x.device)]
            nuevos = nuevos + 1e-3 * nuevos.std() * torch.randn_like(nuevos)
            self.emb[muertos] = nuevos
            self.suma_ema[muertos] = nuevos * umbral * 2
            self.tam_ema[muertos] = umbral * 2
            self.reemplazos += k

    def forward(self, x):
        if self.training and not bool(self.inicializado):
            self._iniciar(x.detach())
        idx = self.indices(x.detach())
        if self.training:
            self._actualizar(x.detach(), idx)
        return self.emb[idx], idx

    def perplejidad(self):
        p = self.tam_ema / self.tam_ema.sum().clamp_min(1e-9)
        return float(torch.exp(-(p * torch.log(p.clamp_min(1e-12))).sum()))


class RVQ(nn.Module):
    def __init__(self, dim, n_q):
        super().__init__()
        self.n_q = n_q
        self.codebooks = nn.ModuleList([Codebook(dim) for _ in range(n_q)])

    def forward(self, z, nq):
        B, D, T = z.shape
        resto = z.permute(0, 2, 1).reshape(-1, D)
        total = torch.zeros_like(resto)
        codigos, commit = [], z.new_zeros(())
        for cb in self.codebooks[:nq]:
            q, idx = cb(resto)
            commit = commit + F.mse_loss(resto, q.detach())
            total = total + q
            resto = resto - q.detach()
            codigos.append(idx.view(B, T))
        zq = total.view(B, T, D).permute(0, 2, 1)
        zq = z + (zq - z).detach()
        return zq, torch.stack(codigos, 1), commit

    def desde_codigos(self, codigos):
        return sum(self.codebooks[i].emb[codigos[:, i]] for i in range(codigos.shape[1])).permute(0, 2, 1)


class Codec(nn.Module):
    """PQMF análisis -> codificador -> [RVQ] -> decodificador -> PQMF síntesis. n_q=0: sin cuantizar (3b)."""

    def __init__(self, canales, lat=128, n_q=0, strides=STRIDES):
        super().__init__()
        c = list(canales)
        assert len(c) == len(strides) + 1
        self.pqmf = PQMF()
        enc = [("entrada", nn.Conv1d(N_BANDAS, c[0], 7, padding=3))]
        enc += [(f"etapa{i + 1}", etapa_codificador(c[i], c[i + 1], s)) for i, s in enumerate(strides)]
        enc += [("a_latente", nn.Sequential(nn.ELU(), nn.Conv1d(c[-1], lat, 3, padding=1)))]
        self.encoder = nn.Sequential()
        for nombre, mod in enc:
            self.encoder.add_module(nombre, mod)
        self.rvq = RVQ(lat, n_q) if n_q else None
        ns = len(strides)
        dec = [("de_latente", nn.Conv1d(lat, c[-1], 7, padding=3))]
        dec += [(f"etapa{i + 1}", etapa_decodificador(c[ns - i], c[ns - i - 1], s)) for i, s in enumerate(reversed(strides))]
        dec += [("salida", nn.Sequential(nn.ELU(), nn.Conv1d(c[0], N_BANDAS, 7, padding=3)))]
        self.decoder = nn.Sequential()
        for nombre, mod in dec:
            self.decoder.add_module(nombre, mod)

    def encode(self, x):
        return self.encoder(self.pqmf.analisis(x))

    def decode(self, z):
        return self.pqmf.sintesis(self.decoder(z))

    def codificar(self, x, nq):
        return self.rvq(self.encode(x), nq)[1]

    def decodificar(self, codigos):
        return self.decode(self.rvq.desde_codigos(codigos))

    def forward(self, x, nq=None):
        """nq=None: todos los codebooks; nq=0 o sin RVQ: sin cuantizar. -> (audio, commit, códigos o None)."""
        z = self.encode(x)
        if self.rvq is None or nq == 0:
            return self.decode(z), z.new_zeros(()), None
        zq, codigos, commit = self.rvq(z, self.rvq.n_q if nq is None else nq)
        return self.decode(zq), commit, codigos

# =====================================================================
# 3. Pérdida mel, métricas y remuestreo
# =====================================================================

def banco_mel(n_fft, n_mels, sr=SR):
    mel = lambda f: 2595.0 * np.log10(1.0 + f / 700.0)              # noqa: E731
    hz = lambda m: 700.0 * (10 ** (m / 2595.0) - 1.0)               # noqa: E731
    f_bins = np.linspace(0, sr / 2, n_fft // 2 + 1)
    puntos = hz(np.linspace(mel(0.0), mel(sr / 2), n_mels + 2))
    fb = np.zeros((n_mels, len(f_bins)), dtype=np.float32)
    for i in range(n_mels):
        lo, c, hi = puntos[i], puntos[i + 1], puntos[i + 2]
        sube = (f_bins - lo) / max(c - lo, 1e-9)
        baja = (hi - f_bins) / max(hi - c, 1e-9)
        fb[i] = np.maximum(0.0, np.minimum(sube, baja))
    return torch.from_numpy(fb)


_cache = {}


def _recurso(clave, crear):
    if clave not in _cache:
        _cache[clave] = crear()
    return _cache[clave]


def perdida_mel(ref, est, reducir=True):
    """Suma sobre escalas de L1(log10 mel). ref, est: (B, T). reducir=False -> (B,) (una por audio)."""
    total = 0.0
    for win, n_mels in zip(MEL_VENTANAS, MEL_BANDAS):
        ventana = _recurso(("hann", win, ref.device), lambda: torch.hann_window(win, device=ref.device))
        fb = _recurso(("mel", win, n_mels, ref.device), lambda: banco_mel(win, n_mels).to(ref.device))
        R = torch.stft(ref, win, hop_length=win // 4, window=ventana, return_complex=True).abs()
        E = torch.stft(est, win, hop_length=win // 4, window=ventana, return_complex=True).abs()
        d = (torch.log10(torch.clamp(fb @ E, min=1e-5)) - torch.log10(torch.clamp(fb @ R, min=1e-5))).abs()
        total = total + (d.mean() if reducir else d.mean(dim=(1, 2)))
    return total


def si_sdr_db(x, y, eps=1e-8):
    x, y = x.flatten(1), y.flatten(1)
    x = x - x.mean(1, keepdim=True)
    y = y - y.mean(1, keepdim=True)
    a = (y * x).sum(1, keepdim=True) / (x.pow(2).sum(1, keepdim=True) + eps)
    obj = a * x
    return 10 * torch.log10((obj.pow(2).sum(1) + eps) / ((y - obj).pow(2).sum(1) + eps))


def lsd_por_banda(x, y, n_fft=1024, hop=256, hz_max=SR / 2):
    """LSD (dB) por cada banda de BANDAS_HZ; solo tramas donde la referencia tiene energía (> -80 dB del máximo).
    hz_max recorta las bandas cuando la referencia no tiene contenido arriba (LibriSpeech viene de 16 kHz)."""
    win = torch.hann_window(n_fft)
    X = torch.stft(torch.from_numpy(x), n_fft, hop, window=win, return_complex=True).abs().pow(2)
    Y = torch.stft(torch.from_numpy(y), n_fft, hop, window=win, return_complex=True).abs().pow(2)
    lx, ly = 10 * torch.log10(X + 1e-10), 10 * torch.log10(Y + 1e-10)
    activas = X.sum(0) > X.sum(0).max() * 1e-8
    f = np.linspace(0, SR / 2, n_fft // 2 + 1)
    res = []
    for lo, hi in BANDAS_HZ:
        sel = torch.from_numpy((f >= lo) & (f <= min(hi, hz_max)))
        res.append(torch.sqrt((lx[sel][:, activas] - ly[sel][:, activas]).pow(2).mean(dim=0)).mean().item())
    return res


def nombres_bandas():
    return [f"{lo / 1000:g}-{hi / 1000:g}kHz" for lo, hi in BANDAS_HZ]


_nucleos = {}


def remuestrear(x, sr_ori, sr_dest, ancho_filtro=64, rolloff=0.95):
    """Sinc con ventana de Hann (igual que preparar_datos_etapa03.py). Para PESQ: 24 -> 16 kHz."""
    if sr_ori == sr_dest:
        return x.astype(np.float32)
    g = math.gcd(sr_ori, sr_dest)
    ori, dest = sr_ori // g, sr_dest // g
    base = min(ori, dest) * rolloff
    ancho = math.ceil(ancho_filtro * ori / base)
    if (ori, dest) not in _nucleos:
        idx = torch.arange(-ancho, ancho + ori, dtype=torch.float64) / ori
        t = (torch.arange(0, -dest, -1, dtype=torch.float64)[:, None] / dest + idx[None, :]) * base
        t = t.clamp(-ancho_filtro, ancho_filtro)
        ventana = torch.cos(t * math.pi / ancho_filtro / 2) ** 2
        t = t * math.pi
        _nucleos[(ori, dest)] = (torch.where(t == 0, torch.ones_like(t), torch.sin(t) / t) * ventana
                                 * (base / ori)).float()[:, None, :]
    xt = F.pad(torch.from_numpy(np.ascontiguousarray(x, dtype=np.float32))[None, None], (ancho, ancho + ori))
    y = F.conv1d(xt, _nucleos[(ori, dest)], stride=ori)
    return y.transpose(1, 2).reshape(-1)[:math.ceil(dest * len(x) / ori)].numpy()

# =====================================================================
# 4. Discriminadores y pérdidas del GAN (iguales a la etapa 2)
# =====================================================================

def wn(capa):
    return nn.utils.parametrizations.weight_norm(capa)


class DiscPeriodo(nn.Module):
    def __init__(self, p, canales=(32, 128, 512, 512)):
        super().__init__()
        self.p = p
        c = (1,) + canales
        self.convs = nn.ModuleList([wn(nn.Conv2d(c[i], c[i + 1], (5, 1), (3, 1), padding=(2, 0))) for i in range(len(canales))]
                                   + [wn(nn.Conv2d(c[-1], c[-1], (5, 1), 1, padding=(2, 0)))])
        self.post = wn(nn.Conv2d(c[-1], 1, (3, 1), 1, padding=(1, 0)))

    def forward(self, x):
        b, _, t = x.shape
        if t % self.p:
            x = F.pad(x, (0, self.p - t % self.p), mode="reflect")
        x = x.view(b, 1, -1, self.p)
        feats = []
        for conv in self.convs:
            x = F.leaky_relu(conv(x), 0.1)
            feats.append(x)
        return self.post(x), feats


class DiscSTFT(nn.Module):
    def __init__(self, n_fft, c=32):
        super().__init__()
        self.n_fft = n_fft
        self.convs = nn.ModuleList([wn(nn.Conv2d(2, c, (3, 9), padding=(1, 4)))]
                                   + [wn(nn.Conv2d(c, c, (3, 9), stride=(1, 2), dilation=(d, 1), padding=(d, 4)))
                                      for d in (1, 2, 4)]
                                   + [wn(nn.Conv2d(c, c, (3, 3), padding=(1, 1)))])
        self.post = wn(nn.Conv2d(c, 1, (3, 3), padding=(1, 1)))

    def forward(self, x):
        ventana = _recurso(("hann", self.n_fft, x.device), lambda: torch.hann_window(self.n_fft, device=x.device))
        S = torch.stft(x.squeeze(1), self.n_fft, hop_length=self.n_fft // 4, window=ventana,
                       normalized=True, return_complex=True)
        x = torch.view_as_real(S).permute(0, 3, 2, 1)
        feats = []
        for conv in self.convs:
            x = F.leaky_relu(conv(x), 0.2)
            feats.append(x)
        return self.post(x), feats


class Discriminador(nn.Module):
    def __init__(self):
        super().__init__()
        self.subs = nn.ModuleList([DiscPeriodo(p) for p in MPD_PERIODOS] + [DiscSTFT(n) for n in MSSTFT_ESCALAS])

    def forward(self, x):
        return [d(x) for d in self.subs]


def perdida_d(salidas_real, salidas_falso):
    return sum(torch.mean((r - 1) ** 2) + torch.mean(f ** 2) for (r, _), (f, _) in zip(salidas_real, salidas_falso))


def perdida_g_adv_fm(salidas_real, salidas_falso):
    adv = sum(torch.mean((f - 1) ** 2) for f, _ in salidas_falso)
    fm = sum(F.l1_loss(ff, fr.detach()) for (_, fs_r), (_, fs_f) in zip(salidas_real, salidas_falso)
             for fr, ff in zip(fs_r, fs_f))
    return adv, fm

# =====================================================================
# 5. Utilidades de reconstrucción
# =====================================================================

def a_tensor(senal, dispositivo):
    """Rellena con ceros hasta un múltiplo del submuestreo total y da (1, 1, T)."""
    L = len(senal)
    x = np.zeros(max(SUB_TOTAL, math.ceil(L / SUB_TOTAL) * SUB_TOTAL), dtype=np.float32)
    x[:L] = senal
    return torch.from_numpy(x)[None, None].to(dispositivo)


def reconstruir(red, senal, dispositivo, nq=None):
    with torch.no_grad():
        y, _, codigos = red(a_tensor(senal, dispositivo), nq)
    return y[0, 0, :len(senal)].cpu().numpy(), (codigos[0].cpu().numpy() if codigos is not None else None)


def fijar_semillas(semilla):
    torch.manual_seed(semilla)
    np.random.seed(semilla)
    random.seed(semilla)

# =====================================================================
# 6. Evaluación sobre TEST (la comparten la 3c y la 3d: mismos audios, pilotos y métricas)
# =====================================================================

try:
    from pesq import pesq as _calc_pesq
except ImportError:
    _calc_pesq = None
try:
    from pystoi import stoi as _calc_stoi
except ImportError:
    _calc_stoi = None
HAY_PESQ_STOI = _calc_pesq is not None and _calc_stoi is not None
HZ_MAX_16K = 7600                # un original de 16 kHz (remuestreado) no tiene nada por encima de ~7,6 kHz


def pesq_stoi(ref16, est16):
    p = s = None
    if _calc_pesq is not None:
        try:
            p = float(_calc_pesq(16000, ref16, est16, "wb"))
        except Exception:
            pass
    if _calc_stoi is not None:
        try:
            s = float(_calc_stoi(ref16, est16, 16000, extended=False))
        except Exception:
            pass
    return p, s


def conjuntos_test(dir_datos, dir_e2, n=None, log=print):
    """[(nombre, [(señal 24 kHz, metadatos, id)], es_voz, originales a 16 kHz o None)].
    dir_e2: memmap de la etapa 2 (LibriSpeech); si no está, se omite ese conjunto."""
    out = []
    for f in ("voz_es", "voz_en", "musica_fma"):
        out.append((f, [(s, m, m.get("archivo", m.get("pista"))) for s, m in audios(dir_datos, f, "test", n=n)],
                    f.startswith("voz"), None))
    musdb = audios(dir_datos, "musdb", "test", solo_mezcla=False)
    for pista in ("mezcla", "voz", "bateria", "bajo", "otros"):
        lista = [(s, m, m["cancion"]) for s, m in musdb if m["pista"] == pista]
        if n:
            lista = lista[:n]
        out.append((f"musdb_{pista}", lista, False, None))
    d2 = os.path.expanduser(dir_e2)
    if os.path.isfile(os.path.join(d2, "test.f16")):
        datos = np.memmap(os.path.join(d2, "test.f16"), dtype=np.float16, mode="r")
        indice = np.load(os.path.join(d2, "test_indice.npy"))
        meta = json.load(open(os.path.join(d2, "test_meta.json")))
        lista, orig16 = [], []
        for k in range(min(60, len(meta), n or 60)):            # los mismos 60 audios que la etapa 2
            s16 = np.asarray(datos[indice[k, 0]:indice[k, 0] + indice[k, 1]], dtype=np.float32)
            lista.append((remuestrear(s16, 16000, SR), meta[k], os.path.basename(meta[k]["archivo"])))
            orig16.append(s16)
        out.append(("librispeech", lista, True, orig16))
    else:
        log(f"AVISO: no encontré {d2}/test.f16: se omite la comparación con LibriSpeech (etapa 2)")
    return out


def elegir_pilotos(nombre, lista):
    """Índices de los audios que se guardan para escuchar: variados (país, sexo, género) y pocos."""
    if nombre == "voz_es":                                       # uno por país (alternando sexo)
        vistos, sel = set(), []
        for k, (_, m, _) in enumerate(lista):
            if m["pais"] not in vistos:
                vistos.add(m["pais"]); sel.append(k)
        return sel
    if nombre == "voz_en":
        f = [k for k, (_, m, _) in enumerate(lista) if m["sexo"] == "F"]
        h = [k for k, (_, m, _) in enumerate(lista) if m["sexo"] == "M"]
        return sorted(f[::10][:2] + h[::10][:2])
    if nombre == "musica_fma":                                   # uno por género
        vistos, sel = set(), []
        for k, (_, m, _) in enumerate(lista):
            if m["genero"] not in vistos:
                vistos.add(m["genero"]); sel.append(k)
        return sel
    if nombre.startswith("musdb"):
        return list(range(0, min(len(lista), 50), 10)) if nombre == "musdb_mezcla" else [0, 20]
    return [0, 20, 40]


def casi_silencio(s):
    return float(np.sqrt(np.mean(s ** 2))) < RMS_MIN_MUSICA     # p. ej. una pista de voz sin voz en esos 30 s


def metricas(s, r, dispositivo, ref16=None, original_16k=False):
    """Métricas de un audio reconstruido r frente al original s (24 kHz). ref16: referencia a 16 kHz para PESQ/STOI
    (voz). original_16k (LibriSpeech): la LSD se mide solo hasta 7,6 kHz."""
    with torch.no_grad():
        mel = perdida_mel(torch.from_numpy(s)[None].to(dispositivo), torch.from_numpy(r)[None].to(dispositivo)).item()
    m = {"mel": mel, "si": si_sdr_db(torch.from_numpy(s)[None], torch.from_numpy(r)[None]).item(),
         "lsd": lsd_por_banda(s, r, hz_max=HZ_MAX_16K if original_16k else SR / 2), "pesq": None, "stoi": None}
    if ref16 is not None:
        r16 = remuestrear(r, SR, 16000)[:len(ref16)]
        m["pesq"], m["stoi"] = pesq_stoi(ref16[:len(r16)], r16)
    return m

# =====================================================================
# 7. Etapa 3e: precisión tonal en medios y agudos
#    (pérdida STFT lineal, discriminador STFT por bandas y métrica de planitud)
# =====================================================================
STFT_LINEAL_VENTANAS = (512, 1024, 2048, 4096)  # bins de 47 a 6 Hz: resuelven armónicos que la mel junta
MRD_ESCALAS = (2048, 1024, 512)
MRD_BANDAS = ((0.0, 0.1), (0.1, 0.25), (0.25, 0.5), (0.5, 0.75), (0.75, 1.0))   # de 12 kHz: 0-1,2-3-6-9-12 kHz
N_FFT_PLANITUD = 2048


def perdida_stft_lineal(ref, est):
    """Suma sobre resoluciones de L1(log10 |STFT|) + convergencia espectral, en frecuencia LINEAL. ref, est: (B, T).
    A diferencia de la mel, distingue un tono agudo de un ruido con la misma energía en esa banda."""
    total = 0.0
    for win in STFT_LINEAL_VENTANAS:
        ventana = _recurso(("hann", win, ref.device), lambda: torch.hann_window(win, device=ref.device))
        R = torch.stft(ref, win, hop_length=win // 4, window=ventana, return_complex=True).abs()
        E = torch.stft(est, win, hop_length=win // 4, window=ventana, return_complex=True).abs()
        log_l1 = (torch.log10(E.clamp(min=1e-5)) - torch.log10(R.clamp(min=1e-5))).abs().mean()
        conv = torch.linalg.norm(R - E, dim=(1, 2)) / torch.linalg.norm(R, dim=(1, 2)).clamp(min=1e-5)
        total = total + log_l1 + conv.mean()
    return total


class DiscSTFTBandas(nn.Module):
    """Discriminador STFT complejo dividido por bandas de frecuencia (como el MRD de DAC, Kumar et al. 2023):
    cada banda tiene sus propias convoluciones, así los agudos no quedan tapados por la energía de los graves."""

    def __init__(self, n_fft, c=32, bandas=MRD_BANDAS):
        super().__init__()
        self.n_fft = n_fft
        n_bins = n_fft // 2 + 1
        self.bandas = [(int(lo * n_bins), int(hi * n_bins)) for lo, hi in bandas]

        def pila():
            return nn.ModuleList([wn(nn.Conv2d(2, c, (3, 9), padding=(1, 4)))]
                                 + [wn(nn.Conv2d(c, c, (3, 9), stride=(1, 2), padding=(1, 4))) for _ in range(3)]
                                 + [wn(nn.Conv2d(c, c, (3, 3), padding=(1, 1)))])
        self.pilas = nn.ModuleList([pila() for _ in self.bandas])
        self.post = wn(nn.Conv2d(c, 1, (3, 3), padding=(1, 1)))

    def forward(self, x):
        ventana = _recurso(("hann", self.n_fft, x.device), lambda: torch.hann_window(self.n_fft, device=x.device))
        S = torch.stft(x.squeeze(1), self.n_fft, hop_length=self.n_fft // 4, window=ventana,
                       normalized=True, return_complex=True)
        S = torch.view_as_real(S).permute(0, 3, 2, 1)                     # (B, 2, tramas, bins)
        salidas, feats = [], []
        for (lo, hi), pila in zip(self.bandas, self.pilas):
            h = S[..., lo:hi]
            for conv in pila:
                h = F.leaky_relu(conv(h), 0.1)
                feats.append(h)
            salidas.append(h)
        return self.post(torch.cat(salidas, dim=-1)), feats


class DiscriminadorBandas(nn.Module):
    def __init__(self):
        super().__init__()
        self.subs = nn.ModuleList([DiscSTFTBandas(n) for n in MRD_ESCALAS])

    def forward(self, x):
        return [d(x) for d in self.subs]


def planitud_por_banda(x, n_fft=N_FFT_PLANITUD, ref=None, hz_max=SR / 2):
    """Planitud espectral (media geométrica / aritmética de la potencia) en cada banda de BANDAS_HZ, promediada sobre
    las tramas en que la banda tiene energía en la REFERENCIA (ref, o x si no se da): ~0 = tonal (notas, armónicos),
    ~1 = ruido. x, ref: señales numpy 1D o tensores (B, T). -> lista por banda (numpy) o tensor (B, bandas)."""
    es_np = isinstance(x, np.ndarray)
    xt = torch.from_numpy(x)[None] if es_np else x
    rt = xt if ref is None else (torch.from_numpy(ref)[None] if es_np else ref)
    ventana = torch.hann_window(n_fft, device=xt.device)
    P = torch.stft(xt, n_fft, n_fft // 4, window=ventana, return_complex=True).abs().pow(2) + 1e-12
    Pr = P if ref is None else torch.stft(rt, n_fft, n_fft // 4, window=ventana, return_complex=True).abs().pow(2)
    f = torch.linspace(0, SR / 2, n_fft // 2 + 1, device=xt.device)
    res = []
    for lo, hi in BANDAS_HZ:
        sel = (f >= lo) & (f <= min(hi, hz_max))
        p, pr = P[:, sel], Pr[:, sel]
        plan = torch.exp(torch.log(p).mean(1)) / p.mean(1)                    # (B, tramas)
        e = pr.sum(1)
        # la banda cuenta en una trama si tiene contenido de verdad: > -60 dB de su trama más fuerte y > -50 dB de
        # la energía total de esa trama (p. ej. el bajo de MUSDB a 3-6 kHz es solo ruido de fondo: no cuenta)
        activas = ((e > e.amax(dim=1, keepdim=True) * 1e-6) & (e > Pr.sum(1) * 1e-5)).float()
        n = activas.sum(1)
        res.append(torch.where(n > 0, (plan * activas).sum(1) / n.clamp(min=1), torch.full_like(n, float("nan"))))
    out = torch.stack(res, dim=1)
    return out[0].tolist() if es_np else out


def delta_planitud(s, r, hz_max=SR / 2):
    """Planitud de la reconstrucción menos la del original, por banda (mismas tramas). > 0: suena más a ruido que el
    original (tonos "emborronados"); 0: igual de tonal. None si la banda no tiene contenido en el original."""
    d = [a - b for a, b in zip(planitud_por_banda(r, ref=s, hz_max=hz_max), planitud_por_banda(s, hz_max=hz_max))]
    return [None if x != x else x for x in d]


# =====================================================================
# 8. Etapa 3e (segunda versión): zumbido en los bordes de la PQMF
#    La prueba de la 3e mostró un zumbido constante en 3, 6 y 12 kHz (los bordes de las subbandas PQMF) cuando el
#    original casi no tiene nada en esas bandas (p. ej. una pista de bajo sola): la red deja energía cerca de DC y de
#    Nyquist en las subbandas vacías. Ya estaba en el 3c (+4 dB) y el discriminador por bandas lo subió a +11 dB.
# =====================================================================
SUB_VENTANAS = (128, 256, 512)          # a 6 kHz por subbanda: bins de 47 a 12 Hz
BORDES_HZ = (3000.0, 6000.0, 9000.0)    # bordes entre subbandas (24 kHz / 2 / 4 bandas)
BORDES_ANCHO_HZ = 150.0


def perdida_subbandas(pqmf, ref, est):
    """MR-STFT sobre cada subbanda PQMF (como Multi-band MelGAN): log-L1 + convergencia espectral por audio y subbanda.
    La convergencia se normaliza con la energía de ESA subbanda, así que una subbanda casi vacía (los agudos de un
    bajo) pesa igual que una llena y lo que la red invente ahí (el zumbido de los bordes) se castiga fuerte.
    ref, est: (B, T). Subbandas por debajo de -80 dB de la más fuerte del audio (silencio digital) no cuentan."""
    r_s, e_s = pqmf.analisis(ref[:, None]), pqmf.analisis(est[:, None])
    b, k, t = r_s.shape
    r_s, e_s = r_s.reshape(b * k, t), e_s.reshape(b * k, t)
    total = 0.0
    for win in SUB_VENTANAS:
        ventana = _recurso(("hann", win, ref.device), lambda: torch.hann_window(win, device=ref.device))
        R = torch.stft(r_s, win, hop_length=win // 4, window=ventana, return_complex=True).abs()
        E = torch.stft(e_s, win, hop_length=win // 4, window=ventana, return_complex=True).abs()
        log_l1 = (torch.log10(E.clamp(min=1e-5)) - torch.log10(R.clamp(min=1e-5))).abs().mean()
        n_r = torch.linalg.norm(R, dim=(1, 2)).view(b, k)
        n_d = torch.linalg.norm(R - E, dim=(1, 2)).view(b, k)
        cuenta = (n_r > n_r.amax(dim=1, keepdim=True) * 1e-4) & (n_r > 1e-5)
        conv = (n_d / n_r.clamp(min=1e-5)).clamp(max=10.0)
        total = total + log_l1 + (conv * cuenta).sum() / cuenta.sum().clamp(min=1)
    return total


def exceso_bordes_db(x, y, hz_max=SR / 2, n_fft=4096):
    """Energía de y menos la de x (dB) en ±150 Hz alrededor de los bordes PQMF (3, 6, 9 kHz), en las tramas donde x
    tiene sonido. > 0: la reconstrucción tiene un zumbido en los bordes que el original no tiene.
    x, y: numpy 1D (devuelve un float) o tensores (B, T) (devuelve (B,))."""
    es_np = isinstance(x, np.ndarray)
    if es_np:
        x, y = torch.from_numpy(x)[None], torch.from_numpy(y)[None]
    n = min(x.shape[-1], y.shape[-1])
    ventana = _recurso(("hann", n_fft, x.device), lambda: torch.hann_window(n_fft, device=x.device))
    X = torch.stft(x[..., :n], n_fft, hop_length=n_fft // 4, window=ventana, return_complex=True).abs().pow(2)
    Y = torch.stft(y[..., :n], n_fft, hop_length=n_fft // 4, window=ventana, return_complex=True).abs().pow(2)
    f = torch.linspace(0, SR / 2, n_fft // 2 + 1, device=x.device)
    sel = torch.zeros_like(f, dtype=torch.bool)
    for borde in BORDES_HZ:
        if borde + BORDES_ANCHO_HZ <= hz_max:
            sel |= (f - borde).abs() < BORDES_ANCHO_HZ
    e = X.sum(1)
    activas = (e > e.amax(dim=1, keepdim=True) * 1e-5).float()
    ex = (X[:, sel].sum(1) * activas).sum(1)
    ey = (Y[:, sel].sum(1) * activas).sum(1)
    d = 10 * torch.log10((ey + 1e-10) / (ex + 1e-10))
    return float(d[0]) if es_np else d
