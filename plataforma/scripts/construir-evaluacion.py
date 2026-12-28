#!/usr/bin/env python3
"""Construye server/datos/evaluacion.json: los datos de la evaluación objetiva y del costo computacional
que muestra la página /evaluacion (objetivo específico 3 de la tesis).

Fuente: la carpeta Verificacion/ del proyecto (copia del 10-dic-2026 de la máquina de Fernando), sin modificarla:
  - etapa03_hpc/resultados_4e_completo/detalle.csv: la evaluación objetiva unificada (etapa 4e), audio por audio,
    ocho códecs, nueve conjuntos, PESQ, STOI, ViSQOL, mel, SI-SDR y LSD por bandas. De aquí salen las curvas
    (media e IC 95 % por bootstrap por grupos) y los valores con los que la página repite el contraste pareado.
  - .../resultados_4e_completo/estadistica/estadistica.csv y equivalencias.csv: los veredictos y la tasa equivalente
    calculados por estadistica_etapa04e.py (los mismos del capítulo 4).
  - .../resultados_4e_completo/resumen.csv: medias por condición (tabla a 24 kbps, post-filtro, cruce con la escucha).
  - etapa04/resultados_4_completo/4f/costo.csv y bloques.csv: costo computacional y latencia por bloque (etapa 4f).

Uso: python3 scripts/construir-evaluacion.py <carpeta Verificacion> [salida]
"""
import csv, json, math, os, sys
import numpy as np

ENTRADA = sys.argv[1]
SALIDA = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', 'server', 'datos', 'evaluacion.json')
E4 = os.path.join(ENTRADA, 'etapa03_hpc', 'resultados_4e_completo')
F4 = os.path.join(ENTRADA, 'etapa04', 'resultados_4_completo', '4f')
METRICAS = ['pesq', 'stoi', 'visqol', 'mel', 'si_sdr_db', 'lsd_6-12kHz']
CODECS = ['3c', '3c-post', 'encodec', 'dac', 'opus', 'mp3', 'aac-lc', 'he-aac']
VOZ = {'voz_es', 'voz_en', 'librispeech'}
B = 2000  # remuestreos del bootstrap por grupos para los IC de las curvas (semilla fija)


def grupo(conjunto, id_):
    """Unidad de muestreo del bootstrap y la permutación (Sección 3.5): hablante en voz, clip en música."""
    if conjunto == 'voz_es':
        return '_'.join(id_.split('_')[:2])
    if conjunto == 'voz_en':
        return id_.split('_')[0]
    if conjunto == 'librispeech':
        return id_.split('-')[0]
    return id_


def num(v):
    try:
        x = float(v)
        return None if math.isnan(x) or math.isinf(x) else x
    except (TypeError, ValueError):
        return None


def kb(v):
    x = float(v)
    return int(x) if x == int(x) else x


def leer(ruta):
    with open(ruta, encoding='utf-8') as f:
        return list(csv.DictReader(f))


def ic_bootstrap(valores, grupos, rng):
    """Media e IC 95 % percentil remuestreando grupos enteros (hablantes o clips)."""
    v = np.array(valores, dtype=float)
    g = np.array(grupos)
    unicos = np.unique(g)
    idx = [np.flatnonzero(g == u) for u in unicos]
    medias = np.empty(B)
    for b in range(B):
        sel = rng.integers(0, len(unicos), len(unicos))
        medias[b] = v[np.concatenate([idx[s] for s in sel])].mean()
    return float(v.mean()), float(np.percentile(medias, 2.5)), float(np.percentile(medias, 97.5))


# ---------------------------------------------------------------- valores por audio (etapa 4e)
detalle = [r for r in leer(os.path.join(E4, 'detalle.csv')) if r['kbps'] not in ('', 'sc')]
conjuntos = {}
for r in detalle:
    c = conjuntos.setdefault(r['conjunto'], {'ids': [], 'grupos': [], 'medidas': {}})
    if r['id'] not in c['ids']:
        c['ids'].append(r['id']); c['grupos'].append(grupo(r['conjunto'], r['id']))
for r in detalle:
    c = conjuntos[r['conjunto']]
    i = c['ids'].index(r['id'])
    clave = f"{r['codec']}|{kb(r['kbps'])}"
    m = c['medidas'].setdefault(clave, {'codec': r['codec'], 'kbps': kb(r['kbps']), 'etapa': '4e', 'kbps_real': [],
                                        **{k: [None] * len(c['ids']) for k in METRICAS}})
    kr = num(r.get('kbps_real'))
    if kr is not None:
        m['kbps_real'].append(kr)
    for k in METRICAS:
        x = num(r.get(k))
        if x is not None:
            m[k][i] = round(x, 4 if k == 'stoi' else 3)
for c in conjuntos.values():
    for m in c['medidas'].values():
        m['kbps_real'] = round(sum(m['kbps_real']) / len(m['kbps_real']), 2) if m['kbps_real'] else None
        for k in METRICAS:
            if all(v is None for v in m[k]):
                del m[k]
    c['medidas'] = sorted(c['medidas'].values(), key=lambda m: (CODECS.index(m['codec']), m['kbps']))

# ---------------------------------------------------------------- curvas calidad frente a tasa (media e IC 95 %)
rng = np.random.default_rng(0)
curvas = []
for conjunto, c in conjuntos.items():
    for k in METRICAS:
        if k in ('pesq', 'stoi') and conjunto not in VOZ:
            continue
        series = {}
        for m in c['medidas']:
            if k not in m:
                continue
            pares = [(v, g) for v, g in zip(m[k], c['grupos']) if v is not None]
            if len(pares) < 3:
                continue
            media, lo, hi = ic_bootstrap([p[0] for p in pares], [p[1] for p in pares], rng)
            series.setdefault(m['codec'], []).append({'kbps': m['kbps'], 'media': round(media, 4), 'ic_bajo': round(lo, 4), 'ic_alto': round(hi, 4), 'n': len(pares)})
        if series:
            curvas.append({'conjunto': conjunto, 'metrica': k, 'fuente': 'etapa 4e, detalle.csv (bootstrap por grupos, 2000 remuestreos)',
                           'n': len(c['ids']), 'series': series})

# ---------------------------------------------------------------- veredictos (estadistica_etapa04e.py)
TASAS = [0.75, 1.5, 3, 6, 12, 24]
VER = {'3c': 'propio', 'rival': 'referencia', 'equivalentes': 'equivalentes', 'no concluyente': 'no concluyente'}
est = leer(os.path.join(E4, 'estadistica', 'estadistica.csv'))
filas_v = {}
for r in est:
    k = (r['conjunto'], r['metrica'], r['B'])
    f = filas_v.setdefault(k, {'conjunto': r['conjunto'], 'metrica': r['metrica'], 'referencia': r['B'], 'celdas': [None] * len(TASAS)})
    t = kb(r['kbps'])
    if t in TASAS:
        valor = num(r['mejora_A_pct']) if r['metrica'] == 'mel' else num(r['mejora_A'])
        f['celdas'][TASAS.index(t)] = [VER[r['veredicto']], round(valor, 3), round(num(r['ic95_inf']), 3), round(num(r['ic95_sup']), 3),
                                        num(r['p_holm']), int(r['n_audios']), int(r['n_grupos']), round(num(r['gana_A_pct']), 1)]
orden_m = ['pesq', 'stoi', 'visqol', 'mel']
orden_c = list(conjuntos.keys())
filas_v = sorted(filas_v.values(), key=lambda f: (orden_c.index(f['conjunto']), orden_m.index(f['metrica']), CODECS.index(f['referencia'])))

# ---------------------------------------------------------------- tasa equivalente (equivalencias.csv)
eq = leer(os.path.join(E4, 'estadistica', 'equivalencias.csv'))
equiv = {}
for r in eq:
    v = num(r['kbps_rival'])
    equiv[(r['conjunto'], r['metrica'], kb(r['kbps_3c']), r['rival'])] = None if v is None else [round(v, 2), round(num(r['ic95_inf']) or v, 2), round(num(r['ic95_sup']) or v, 2)]
cols6 = [['voz_es', 'pesq'], ['voz_es', 'visqol'], ['musica_fma', 'mel'], ['musica_fma', 'visqol']]
tasa6 = {c: [equiv.get((cj, m, 6, c)) for cj, m in cols6] for c in CODECS if c != '3c'}
equiv_lista = [{'conjunto': k[0], 'metrica': k[1], 'kbps': k[2], 'referencia': k[3], 'tasa': v} for k, v in equiv.items()]

# ---------------------------------------------------------------- medias por condición (resumen.csv): 24 kbps, post-filtro, cruce
resumen = {}
for r in leer(os.path.join(E4, 'resumen.csv')):
    resumen[(r['conjunto'], r['codec'], 'sc' if r['kbps'] in ('', 'sc') else kb(r['kbps']))] = {k: num(r.get(k)) for k in METRICAS}
def med(conjunto, codec, kbps, metrica):
    v = resumen.get((conjunto, codec, kbps))
    return None if v is None or v.get(metrica) is None else round(v[metrica], 3)
cols24 = [('voz_es', 'pesq'), ('voz_es', 'stoi'), ('voz_es', 'visqol'), ('musica_fma', 'mel'), ('musica_fma', 'visqol'), ('librispeech', 'pesq')]
filas24 = [['tap, 12 kbps'] + [med(c, '3c', 12, m) for c, m in cols24], ['tap, 24 kbps'] + [med(c, '3c', 24, m) for c, m in cols24],
           ['tap sin cuantizar'] + [med(c, '3c', 'sc', m) for c, m in cols24]]
for codec, nombre in (('encodec', 'EnCodec'), ('dac', 'DAC'), ('opus', 'Opus'), ('mp3', 'MP3'), ('aac-lc', 'AAC-LC'), ('he-aac', 'HE-AAC')):
    filas24.append([nombre] + [med(c, codec, 24, m) for c, m in cols24])
post_filas = []
for conjunto, metrica in (('voz_es', 'pesq'), ('voz_en', 'pesq'), ('librispeech', 'pesq'), ('musica_fma', 'mel'), ('musdb_mezcla', 'mel')):
    post_filas.append([conjunto, metrica] + [[med(conjunto, '3c', t, metrica), med(conjunto, '3c-post', t, metrica)] for t in (3, 6, 12)])

NIVELES = {'bajo': {'3c': 6, '3c-post': 6, 'encodec': 6, 'dac': 6, 'opus': 6, 'mp3': 16, 'he-aac': 16},
           'alto': {'3c': 12, '3c-post': 12, 'encodec': 12, 'dac': 12, 'opus': 12, 'mp3': 24, 'he-aac': 24}}
cruce = []
for nivel, tasas in NIVELES.items():
    for codec, kbps in tasas.items():
        fila = {'nivel': nivel, 'sistema': codec, 'kbps': kbps}
        for conjunto, mets in (('voz_es', ('pesq', 'visqol', 'stoi')), ('musica_fma', ('mel', 'visqol'))):
            for m in mets:
                fila[f'{conjunto}|{m}'] = med(conjunto, codec, kbps, m)
        cruce.append(fila)

# ---------------------------------------------------------------- costo computacional (etapa 4f)
costo_filas = leer(os.path.join(F4, 'costo.csv'))
PARAMS = {'3c': 23.1, 'encodec': 14.9, 'dac': 74}
def costo_de(variante):
    base = {'cod': None, 'dec': None, 'ida': None, 'J': None, 'ida4': None, 'W': None, 'memMB': 0, 'cod4': None, 'dec4': None, 'J4': None}
    for r in costo_filas:
        if r['variante'] != variante:
            continue
        rtf = num(r['rtf_sin_arranque']) or num(r['rtf'])
        h = int(r['hilos']); op = r['op']
        base['memMB'] = max(base['memMB'], num(r['mem_pico_total_mb']) or 0)
        if h == 1:
            base[op] = round(rtf, 2)
            if op == 'ida':
                base['J'] = round(num(r['j_por_s_audio_neto']), 3); base['W'] = round(num(r['potencia_w']), 1)
        else:
            base[op + '4'] = round(rtf, 2)
            if op == 'ida':
                base['J4'] = round(num(r['j_por_s_audio_neto']), 3)
    base['memMB'] = round(base['memMB'])
    base['kbps'] = kb(next(r['kbps'] for r in costo_filas if r['variante'] == variante))
    return base
costo = {c: {**costo_de(c), 'parametrosM': PARAMS.get(c)} for c in ['3c', 'encodec', 'dac', 'opus', 'mp3', 'aac-lc', 'he-aac']}
aceleradas = {v: costo_de(v) for v in ['3c-polif', '3c-rapido', 'encodec-rapido', 'dac-rapido']}
info4f = json.load(open(os.path.join(F4, 'info.json'), encoding='utf-8'))
bl = leer(os.path.join(F4, 'bloques.csv'))
bloques = []
for r in bl:
    if r['hilos'] != '1':
        continue
    r4 = next((x for x in bl if x['hilos'] == '4' and x['bloque_tramas'] == r['bloque_tramas']), None)
    bloques.append([round(num(r['bloque_s']), 2), round(num(r['latencia_algoritmica_s']), 2), round(num(r['computo_extra_pct'])),
                    round(num(r['rtf_ida']), 2), round(num(r4['rtf_ida']), 2) if r4 else None])

tablas = {
    'veredictos_4e': {
        'descripcion': 'Contraste estadístico de la etapa 4e (estadistica_etapa04e.py): veredicto del códec propio frente a cada referencia a la misma tasa, mejora media del propio (en la distancia mel, en porcentaje), IC 95 % por bootstrap por grupos, valor p de permutación corregido por Holm, audios, grupos y porcentaje de audios donde gana el propio.',
        'tasas': TASAS, 'filas': filas_v},
    'tasa_equivalente_6k': {
        'descripcion': 'Tasa (kbps) que necesita cada referencia para igualar la calidad media del códec propio a 6 kbps, con su IC 95 % por bootstrap (equivalencias.csv de la etapa 4e). null = no la alcanza en ninguna de las tasas evaluadas.',
        'columnas': cols6, 'filas': tasa6},
    'tasa_equivalente': {'descripcion': 'Todas las tasas equivalentes calculadas en la etapa 4e (conjunto, métrica, tasa del propio, referencia).', 'filas': equiv_lista},
    'a_24_kbps': {
        'descripcion': 'El códec propio a 12 y 24 kbps y sin cuantizar (techo del decodificador) frente a las referencias a 24 kbps (resumen.csv de la etapa 4e).',
        'columnas': [f'{c} {m}' for c, m in cols24], 'filas': filas24},
    'archivo_real': {
        'descripcion': 'Tasa real del archivo .cod frente a la nominal (media de 40 audios de prueba, capítulo 4); razón de compresión respecto del PCM de 16 bits a 24 kHz (384 kbps).',
        'filas': [[0.75, 1, 0.775, 3.3], [1.5, 2, 1.525, 1.7], [3, 4, 3.026, 0.9], [6, 8, 6.028, 0.5], [12, 16, 12.032, 0.3]]},
    'costo': {
        'descripcion': f"Costo en la CPU del portátil ({info4f['cpu'].replace('(R)', '').replace('(TM)', '').replace('  ', ' ')}, perfil {info4f['perfil_energia']}, mediana de {info4f['argumentos']['repeticiones']} repeticiones; etapa 4f): velocidad en veces el tiempo real con 1 hilo (codificar, decodificar, ida y vuelta) y con 4 hilos, energía neta en J por segundo de audio en ida y vuelta, potencia media en W y pico de memoria. Neuronales y Opus a 6 kbps; MP3, AAC-LC y HE-AAC a 16 kbps.",
        'filas': costo, 'aceleradas': aceleradas},
    'bloques': {
        'descripcion': 'Latencia y velocidad de ida y vuelta del códec propio según el tamaño de bloque (bloques.csv de la etapa 4f); el cómputo adicional es la fracción de tramas que se procesan dos veces por el margen.',
        'filas': bloques},
    'post_filtro': {'descripcion': 'Efecto del post-filtro (sin / con), medias de la etapa 4e.', 'filas': post_filas, 'tasas': [3, 6, 12]},
}

salida = {
    'generado': 'construir-evaluacion.py (etapas 4e y 4f, copia de Verificacion/ del 10-dic-2026)',
    'conjuntos_nombres': {'voz_es': 'Voz en español', 'voz_en': 'Voz en inglés (VCTK)', 'librispeech': 'LibriSpeech (16 kHz)', 'musica_fma': 'Música FMA',
                          'musdb_mezcla': 'MUSDB mezcla', 'musdb_voz': 'MUSDB voz cantada', 'musdb_bateria': 'MUSDB batería', 'musdb_bajo': 'MUSDB bajo', 'musdb_otros': 'MUSDB otros'},
    'metricas': {'pesq': {'nombre': 'PESQ', 'mejor': 'alto', 'margen': 0.1, 'origen_margen': 'tesis', 'rango': [1, 4.6], 'solo_voz': True},
                 'stoi': {'nombre': 'STOI', 'mejor': 'alto', 'margen': 0.01, 'origen_margen': 'tesis', 'rango': [0.7, 1], 'solo_voz': True},
                 'visqol': {'nombre': 'ViSQOL', 'mejor': 'alto', 'margen': 0.1, 'origen_margen': 'tesis', 'rango': [1, 5]},
                 'mel': {'nombre': 'Distancia mel', 'mejor': 'bajo', 'margen': '2%', 'origen_margen': 'tesis', 'log': True},
                 'si_sdr_db': {'nombre': 'SI-SDR (dB)', 'mejor': 'alto', 'margen': 0.5, 'origen_margen': 'aplicación'},
                 'lsd_6-12kHz': {'nombre': 'LSD 6–12 kHz (dB)', 'mejor': 'bajo', 'margen': 0.5, 'origen_margen': 'aplicación'}},
    'codecs': {'3c': {'nombre': 'tap', 'grupo': 'propio'}, '3c-post': {'nombre': 'tap + post-filtro', 'grupo': 'propio'},
               'encodec': {'nombre': 'EnCodec', 'grupo': 'neuronal'}, 'dac': {'nombre': 'DAC', 'grupo': 'neuronal'},
               'opus': {'nombre': 'Opus', 'grupo': 'convencional'}, 'mp3': {'nombre': 'MP3', 'grupo': 'convencional'},
               'aac-lc': {'nombre': 'AAC-LC', 'grupo': 'convencional'}, 'he-aac': {'nombre': 'HE-AAC', 'grupo': 'convencional'}},
    'curvas_tesis': curvas,
    'por_audio': conjuntos,
    'tablas': tablas,
    'cruce': cruce,
    'niveles_escucha': NIVELES,
    'fuentes': ['Etapa 4e (evaluación objetiva unificada, 29-nov-2026): detalle.csv, resumen.csv, estadistica.csv y equivalencias.csv',
                'Etapa 4f (costo computacional en CPU, 29-nov-2026): costo.csv, bloques.csv, info.json',
                'Tabla de archivo real del capítulo 4'],
}
os.makedirs(os.path.dirname(SALIDA), exist_ok=True)
json.dump(salida, open(SALIDA, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('conjuntos:', {k: (len(v['ids']), len(v['medidas'])) for k, v in conjuntos.items()})
print('curvas:', len(curvas), 'veredictos filas:', len(filas_v), 'equivalencias:', len(equiv_lista))
print('costo 3c:', costo['3c']); print('bloques:', bloques)
print('cruce[0]:', cruce[0]); print('24k:', filas24[0], filas24[4])
print('bytes:', os.path.getsize(SALIDA))
