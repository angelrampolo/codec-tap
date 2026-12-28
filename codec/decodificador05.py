"""
Etapa 5 — decodificador ESPECTRAL (iSTFT) para el codificador de la 3c.

La 3c genera la onda muestra a muestra (convoluciones que suben de 75 tramas/s a 24 000 muestras/s, y síntesis PQMF).
Dos defectos que salen de ahí:
  - tonos agudos "emborronados": la red no tiene ninguna tendencia natural a producir oscilaciones estables;
  - zumbido en 3/6/9 kHz: los bordes de las subbandas PQMF no se cancelan del todo al recombinarlas.

Aquí el decodificador predice directamente el ESPECTRO de cada trama (magnitud y fase en n_fft/2+1 frecuencias
lineales) y la onda sale de una iSTFT:
  - un tono estable es un pico fijo en una casilla de frecuencia (18,75 Hz con n_fft 1280): fácil de producir;
  - no hay síntesis PQMF, así que no hay bordes de subbanda: el zumbido desaparece por construcción;
  - toda la red trabaja a la tasa de tramas (75 o 150 por segundo), no a 24 kHz: mucho más barata en CPU.

El codificador y el RVQ de la 3c NO cambian (se congelan): los códigos y el archivo .cod de la etapa 4 son los mismos,
y un .cod ya guardado se puede decodificar con este decodificador. Idea emparentada: Vocos (Siuzdak, 2023), que
decodifica los códigos de EnCodec con una iSTFT; aquí con nuestros bloques residuales dilatados (los de la 3c) sobre el
codificador PQMF propio.

    latente (B, 128, T)  [T = 75 tramas/s]
      -> Conv1d 7 -> C canales
      -> (h160: repetir ×2 + Conv1d 5 -> 150 tramas/s)
      -> N_GRUPOS × [bloques residuales con dilatación 1, 3, 9]   (C03.BloqueResidual + LayerNorm por trama)
      -> LayerNorm -> ELU -> Conv1d 1 -> 2·(n_fft/2+1): log-magnitud y fase
      -> espectro = exp(log-mag) · (cos fase + i·sen fase) -> iSTFT "same" (ventana Hann, solape 75 %)
      -> audio (B, 1, T·320)
"""

import math

import torch
import torch.nn as nn
import torch.nn.functional as F

import codec03 as C

CONFIGS = {                       # variante -> (n_fft, hop): hop · (tramas STFT por trama latente) = 320
    "h320": (1280, 320),          # una trama STFT por código: 18,75 Hz de resolución, ventana de 53 ms
    "h160": (640, 160),           # dos por código: 37,5 Hz, ventana de 27 ms (mejor para golpes y transitorios)
    "post": (1280, 320),          # post-filtro de magnitud sobre la salida de la 3c (la fase es la de la 3c)
}
CANALES = 384
N_GRUPOS = 3
MAG_MAX = 1e2


def istft_same(espectro, n_fft, hop, ventana):
    """iSTFT con relleno "same": T tramas -> T·hop muestras; la trama t queda centrada en t·hop + hop/2.
    (torch.istft con center=True exige más tramas de las que hay en los extremos; esto evita el problema.)"""
    _, _, T = espectro.shape
    tramas = torch.fft.irfft(espectro, n=n_fft, dim=1) * ventana[None, :, None]          # (B, n_fft, T)
    largo = (T - 1) * hop + n_fft
    y = F.fold(tramas, output_size=(1, largo), kernel_size=(1, n_fft), stride=(1, hop))[:, 0, 0]
    env = F.fold(ventana.square()[None, :, None].expand(1, -1, T), output_size=(1, largo),
                 kernel_size=(1, n_fft), stride=(1, hop))[0, 0, 0]
    pad = (n_fft - hop) // 2
    return y[:, pad:largo - pad] / env[pad:largo - pad].clamp(min=1e-11)


def stft_same(x, n_fft, hop, ventana):
    """STFT con las MISMAS tramas que istft_same: (B, L = T·hop) -> (B, n_fft/2+1, T). istft_same(stft_same(x)) = x."""
    pad = (n_fft - hop) // 2
    return torch.stft(F.pad(x, (pad, pad)), n_fft, hop, window=ventana, center=False, return_complex=True)


def _anti_enrollado(d):
    """|d| llevado a [0, π]: la fase es circular (π y −π son lo mismo). APNet (Ai y Ling, 2023)."""
    return (d - 2 * math.pi * torch.round(d / (2 * math.pi))).abs()


def _media_pond(err, w):
    return (err * w).sum() / w.sum().clamp(min=1e-8)


def errores_fase(fase_est, fase_ref, peso):
    """Errores de fase anti-enrollados y ponderados (B, F, T): fase instantánea (IP), retardo de grupo (GD, diferencia
    entre frecuencias vecinas) y frecuencia instantánea (IAF, avance de la fase entre tramas: la coherencia de los
    tonos estables). El peso (magnitud comprimida del original) quita importancia a la fase de lo que es silencio."""
    ip = _media_pond(_anti_enrollado(fase_est - fase_ref), peso)
    gd = _media_pond(_anti_enrollado(torch.diff(fase_est, dim=1) - torch.diff(fase_ref, dim=1)),
                     torch.sqrt(peso[:, 1:] * peso[:, :-1]))
    iaf = _media_pond(_anti_enrollado(torch.diff(fase_est, dim=2) - torch.diff(fase_ref, dim=2)),
                      torch.sqrt(peso[:, :, 1:] * peso[:, :, :-1]))
    return ip, gd, iaf


def error_fase_audio(x, y, n_fft=1280, hop=320):
    """Para validar cualquier códec (también la 3c): errores de fase entre la STFT de la salida y la del original."""
    ventana = torch.hann_window(n_fft, device=x.device)
    n = min(x.shape[-1], y.shape[-1]) // hop * hop
    X, Y = stft_same(x[..., :n], n_fft, hop, ventana), stft_same(y[..., :n], n_fft, hop, ventana)
    return errores_fase(torch.angle(Y), torch.angle(X), X.abs().sqrt())


class NormaCanales(nn.Module):
    """LayerNorm sobre los canales de cada trama por separado (no mezcla tramas: el proceso por bloques de la
    etapa 4 sigue dando lo mismo que el archivo entero)."""

    def __init__(self, canales):
        super().__init__()
        self.ln = nn.LayerNorm(canales)

    def forward(self, x):
        return self.ln(x.transpose(1, 2)).transpose(1, 2)


class BloqueResidualNorm(nn.Module):
    """El bloque residual de la 3c con una LayerNorm a la entrada de la rama (como Vocos). Sin normalizar, 9 bloques
    seguidos a la tasa de tramas con salida exponencial divergieron hacia el paso 4800 (1.er completo del h320)."""

    def __init__(self, canales, dilatacion):
        super().__init__()
        self.norma = NormaCanales(canales)
        self.rama = C.BloqueResidual(canales, dilatacion).bloque

    def forward(self, x):
        return x + self.rama(self.norma(x))


class DecodificadorISTFT(nn.Module):
    def __init__(self, variante="h320", lat=128, canales=CANALES, grupos=N_GRUPOS):
        super().__init__()
        self.n_fft, self.hop = CONFIGS[variante]
        self.factor = C.SUB_TOTAL // self.hop
        capas = [nn.Conv1d(lat, canales, 7, padding=3)]
        if self.factor > 1:
            capas += [nn.Upsample(scale_factor=self.factor, mode="nearest"),
                      nn.Conv1d(canales, canales, 2 * self.factor + 1, padding=self.factor)]
        for _ in range(grupos):
            capas += [BloqueResidualNorm(canales, d) for d in C.DILATACIONES]
        capas += [NormaCanales(canales), nn.ELU(), nn.Conv1d(canales, self.n_fft + 2, 1)]
        self.red = nn.Sequential(*capas)
        self.register_buffer("ventana", torch.hann_window(self.n_fft), persistent=False)
        self.guardar_espectro = False
        self.ultimo = None

    def espectro(self, z):
        """-> (log-magnitud ya recortada, fase), (B, n_fft/2+1, T)."""
        h = self.red(z)
        n = self.n_fft // 2 + 1
        # Tope de la magnitud con recorte "straight-through": hacia delante limita a MAG_MAX (y exp nunca da inf),
        # pero el gradiente pasa como si no hubiera recorte. Con un clamp normal, una frecuencia que supera el tope
        # recibe gradiente 0 y se queda ahí para siempre (ruido fuerte; 1.er completo: NaN cuando exp desbordó).
        log_mag = h[:, :n]
        tope = math.log(MAG_MAX)
        self.saturacion = (log_mag.detach() > tope).float().mean()       # fracción de casillas en el tope
        return log_mag + (log_mag.clamp(max=tope) - log_mag).detach(), h[:, n:]

    def forward(self, z):
        log_mag, fase = self.espectro(z)
        if self.training and self.guardar_espectro:      # para las pérdidas espectrales del entrenamiento
            self.ultimo = (log_mag, fase)
        mag = torch.exp(log_mag)
        espectro = torch.complex(mag * torch.cos(fase), mag * torch.sin(fase))
        return istft_same(espectro, self.n_fft, self.hop, self.ventana)[:, None]

    def perdidas_espectrales(self, x, y):
        """Pérdidas sobre la rejilla STFT del propio decodificador (las de la última llamada en modo entrenamiento).
        La mel es ciega a la fase: sin esto, la única que enseña la fase es el GAN, que no lo consigue (suena metálico
        y el discriminador gana). x, y: (B, L). -> dict con mag, ip, gd, iaf, cons."""
        log_mag, fase = self.ultimo
        self.ultimo = None               # no retener el grafo (y que el módulo se pueda copiar)
        S = stft_same(x, self.n_fft, self.hop, self.ventana)
        mag_ref = S.abs()
        piso = math.log(1e-5)
        l_mag = (log_mag.clamp(min=piso) - torch.log(mag_ref.clamp(min=1e-5))).abs().mean()
        ip, gd, iaf = errores_fase(fase, torch.angle(S), mag_ref.sqrt())
        # consistencia: el espectro predicho debe ser el de una señal real (el de la onda que sale de la iSTFT)
        mag = torch.exp(log_mag)
        S_est = torch.complex(mag * torch.cos(fase), mag * torch.sin(fase))
        S_y = stft_same(y, self.n_fft, self.hop, self.ventana)
        cons = (S_est - S_y).abs().mean() / mag_ref.mean().clamp(min=1e-5)
        return {"mag": l_mag, "ip": ip, "gd": gd, "iaf": iaf, "cons": cons}


class PostFiltro(nn.Module):
    """Post-filtro de MAGNITUD sobre la salida de la 3c. Lección de la etapa 5: la magnitud se aprende bien (solo con
    mel la Δplanitud quedaba en ~0) pero la fase no (v3: 0,98 rad frente a 0,74 de la 3c; con GAN el discriminador
    gana). Aquí la fase no se predice: es la de la 3c, que es la más coherente que medimos.

        códigos -> latente -> decodificador 3c (congelado) -> audio 3c -> STFT (n_fft 1280, hop 320: una trama por código)
        [log|STFT 3c| ; latente] -> red pequeña -> ganancia por casilla, acotada a ±GANANCIA_MAX (en nepers)
        espectro = STFT 3c · ganancia  (misma fase) -> iSTFT -> audio

    La última capa empieza en cero: al principio la ganancia es 1 y la salida es EXACTAMENTE la de la 3c
    (istft_same(stft_same(y)) = y), así que el entrenamiento parte de la calidad de la 3c y solo puede corregirla.
    Lo que puede arreglar: el zumbido de 3/6/9 kHz (exceso de magnitud en frecuencias fijas) y los tonos agudos
    emborronados (subir el pico y bajar sus vecinas). Campo receptivo: ±81 tramas + ±30 del decodificador de la 3c."""

    GANANCIA_MAX = 3.0            # ±3 nepers = ±26 dB

    def __init__(self, base, canales=256, grupos=2):
        super().__init__()
        self.n_fft, self.hop = CONFIGS["post"]
        self.dec3c, self.pqmf = base.decoder, base.pqmf          # los de la 3c, congelados (los mismos objetos)
        n = self.n_fft // 2 + 1
        capas = [nn.Conv1d(n + base.rvq.codebooks[0].emb.shape[1], canales, 7, padding=3)]
        for _ in range(grupos):
            capas += [BloqueResidualNorm(canales, d) for d in C.DILATACIONES]
        capas += [NormaCanales(canales), nn.ELU(), nn.Conv1d(canales, n, 1)]
        nn.init.zeros_(capas[-1].weight); nn.init.zeros_(capas[-1].bias)
        self.red = nn.Sequential(*capas)
        self.register_buffer("ventana", torch.hann_window(self.n_fft), persistent=False)
        self.guardar_espectro = False
        self.saturacion = torch.zeros(())                         # no hay tope de magnitud (la ganancia ya está acotada)

    def train(self, modo=True):
        super().train(modo)
        self.dec3c.eval(); self.pqmf.eval()
        return self

    def forward(self, z):
        with torch.no_grad():
            y3 = self.pqmf.sintesis(self.dec3c(z)).squeeze(1)                    # (B, T·320)
            S3 = stft_same(y3, self.n_fft, self.hop, self.ventana)               # (B, 641, T)
            log_mag = torch.log(S3.abs().clamp(min=1e-5))
        g = self.GANANCIA_MAX * torch.tanh(self.red(torch.cat([log_mag / 5, z], 1)) / self.GANANCIA_MAX)
        self.ganancia_media_db = (g.detach().abs().mean() * 20 / math.log(10))    # para el log: cuánto corrige
        return istft_same(S3 * torch.exp(g), self.n_fft, self.hop, self.ventana)[:, None]

    def perdidas_espectrales(self, x, y):
        """Log-magnitud en la rejilla fina (18,75 Hz) de la salida: los picos tonales que la mel agrupa en los agudos."""
        S, Sy = (stft_same(v, self.n_fft, self.hop, self.ventana).abs().clamp(min=1e-5) for v in (x, y))
        return {"mag": (torch.log(Sy) - torch.log(S)).abs().mean()}


class Codec05(nn.Module):
    """Codificador PQMF + RVQ de la 3c (congelados, siempre en eval) + decodificador iSTFT nuevo.
    Misma interfaz que C.Codec: forward(x, nq) -> (audio, commit (0), códigos); codificar / decodificar."""

    def __init__(self, base, variante="h320"):
        super().__init__()
        self.base = base
        for p in self.base.parameters():
            p.requires_grad_(False)
        self.dec = (PostFiltro(base) if variante == "post"
                    else DecodificadorISTFT(variante, lat=base.rvq.codebooks[0].emb.shape[1]))
        self.rvq = base.rvq
        self.train(False)

    def train(self, modo=True):
        super().train(modo)
        self.base.eval()                 # el RVQ no debe actualizar sus codebooks (EMA) ni cambiar nada
        return self

    def encode(self, x):
        return self.base.encode(x)

    def decode(self, z):
        return self.dec(z)

    def codificar(self, x, nq):
        return self.base.codificar(x, nq)

    def decodificar(self, codigos):
        return self.dec(self.base.rvq.desde_codigos(codigos))

    def forward(self, x, nq=None):
        with torch.no_grad():
            z = self.base.encode(x)
            zq, codigos, _ = self.base.rvq(z, self.base.rvq.n_q if nq is None else nq)
        return self.dec(zq), z.new_zeros(()), codigos


# =====================================================================
# Discriminador de la v4: la receta de Vocos (Siuzdak, 2023) para decodificadores iSTFT
# =====================================================================
RESOLUCIONES_MRD = ((2048, 512), (1024, 256), (512, 128))     # (n_fft, hop), ventana = n_fft (UnivNet / Vocos)


class DiscResolucion(nn.Module):
    """Discriminador de una resolución (MRD de UnivNet, el que usa Vocos): ve SOLO la magnitud de la STFT.
    El MS-STFT de la 3c ve la parte real e imaginaria: frente a un decodificador iSTFT, una fase incoherente se
    detecta trivialmente y el discriminador gana enseguida (v1/v2: D 3,9 -> 1,5 y |grad| ~700). Aquí la fase mala
    solo se ve de forma indirecta (emborrona la magnitud en las otras resoluciones): una señal que sí se aprende."""

    def __init__(self, n_fft, hop, c=32):
        super().__init__()
        self.n_fft, self.hop = n_fft, hop
        self.convs = nn.ModuleList([C.wn(nn.Conv2d(1, c, (3, 9), padding=(1, 4)))]
                                   + [C.wn(nn.Conv2d(c, c, (3, 9), stride=(1, 2), padding=(1, 4))) for _ in range(3)]
                                   + [C.wn(nn.Conv2d(c, c, (3, 3), padding=(1, 1)))])
        self.post = C.wn(nn.Conv2d(c, 1, (3, 3), padding=(1, 1)))
        self.register_buffer("ventana", torch.hann_window(n_fft), persistent=False)

    def forward(self, x):
        S = torch.stft(x.squeeze(1), self.n_fft, self.hop, window=self.ventana, return_complex=True).abs()
        x = S.transpose(1, 2)[:, None]                                    # (B, 1, tramas, frecuencias)
        feats = []
        for conv in self.convs:
            x = F.leaky_relu(conv(x), 0.1)
            feats.append(x)
        return self.post(x), feats


class DiscriminadorVocos(nn.Module):
    """MPD (el de la 3c) + MRD de solo magnitud. con_mpd=False (post-filtro): solo MRD. El MPD mira la forma de onda y
    detectaría los defectos de fase de la 3c, que el post-filtro no puede tocar; el MRD ve solo la magnitud, que es
    justo lo que el post-filtro controla."""

    def __init__(self, con_mpd=True):
        super().__init__()
        self.n_mpd = len(C.MPD_PERIODOS) if con_mpd else 0
        self.mpd = nn.ModuleList([C.DiscPeriodo(p) for p in C.MPD_PERIODOS] if con_mpd else [])
        self.mrd = nn.ModuleList([DiscResolucion(n, h) for n, h in RESOLUCIONES_MRD])

    def forward(self, x):
        return [d(x) for d in self.mpd] + [d(x) for d in self.mrd]


def _por_grupo(valores, n_mpd):
    """Media dentro de MPD y dentro de MRD, y la suma de las dos (Vocos normaliza por el número de discriminadores)."""
    return (sum(valores[:n_mpd]) / n_mpd if n_mpd else 0) + sum(valores[n_mpd:]) / (len(valores) - n_mpd)


def perdida_d_hinge(salidas_real, salidas_falso, n_mpd=len(C.MPD_PERIODOS)):
    return _por_grupo([F.relu(1 - r).mean() + F.relu(1 + f).mean()
                       for (r, _), (f, _) in zip(salidas_real, salidas_falso)], n_mpd)


def perdida_g_hinge(salidas_real, salidas_falso, n_mpd=len(C.MPD_PERIODOS)):
    adv = _por_grupo([F.relu(1 - f).mean() for f, _ in salidas_falso], n_mpd)
    fm = _por_grupo([sum(F.l1_loss(ff, fr.detach()) for fr, ff in zip(fs_r, fs_f))
                     for (_, fs_r), (_, fs_f) in zip(salidas_real, salidas_falso)], n_mpd)
    return adv, fm
