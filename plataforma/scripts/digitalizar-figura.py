#!/usr/bin/env python3
"""Recupera los puntos exactos (media e IC 95 %) de las figuras vectoriales del capítulo 4
(calidad_4e.pdf, lsd_agudos_4e.pdf) a partir de su conversión a SVG con pdftocairo.

Las figuras las genera fig_resultados.py con matplotlib a partir de detalle.csv de la etapa 4e, que
no está en este equipo; el PDF conserva las coordenadas de cada vértice con precisión de centésimas
de punto, así que la lectura es exacta hasta la segunda cifra decimal de cada métrica.

Uso: python3 digitalizar-figura.py calidad_4e.svg salida.json --paneles "voz_es:pesq:1.5,2,2.5,3,3.5,4,4.5" ...
Cada panel se declara con conjunto:métrica:valores de las líneas horizontales de la cuadrícula (de abajo
arriba), en el orden en que aparecen los paneles (de izquierda a derecha y de arriba abajo).
Las líneas verticales de la cuadrícula son siempre 0,75 · 1,5 · 3 · 6 · 12 · 24 · 48 kbps.
"""
import json, math, re, sys

COLORES = {
    '3c': (16.47, 47.06, 83.92), 'encodec': (92.16, 40.78, 20.39), 'dac': (47.84, 36.08, 76.86),
    'opus': (10.59, 68.63, 47.84), 'mp3': (92.94, 63.14, 0.0), 'aac-lc': (90.98, 48.23, 64.31), 'he-aac': (72.16, 26.27, 18.43)}
GRID = (89.41, 89.02, 87.45)
XTICKS = [0.75, 1.5, 3, 6, 12, 24, 48]
NOMINALES = [0.75, 1.5, 3, 6, 8, 12, 16, 24, 32, 48]


def rgb(s):
    m = re.search(r'rgb\(([\d.]+)%,\s*([\d.]+)%,\s*([\d.]+)%\)', s or '')
    return tuple(round(float(v), 2) for v in m.groups()) if m else None


def cerca(a, b, tol=0.6):
    return a and b and all(abs(x - y) < tol for x, y in zip(a, b))


def transform(attr):
    m = re.search(r'matrix\(([^)]*)\)', attr or '')
    if not m:
        return (1, 0, 0, 1, 0, 0)
    return tuple(float(v) for v in m.group(1).split(','))


def puntos(d, t):
    a, _, _, dd, e, f = t
    out = []
    for cmd, xs, ys in re.findall(r'([ML])\s*([-\d.]+)\s+([-\d.]+)', d):
        out.append((a * float(xs) + e, dd * float(ys) + f))
    return out


def leer(svg):
    paths = []
    for m in re.finditer(r'<path([^>]*)/>', svg):
        attrs = m.group(1)
        if 'glyph' in attrs:
            continue
        g = lambda k: (re.search(k + r'="([^"]*)"', attrs) or [None, None])[1]
        d = g('d')
        if not d:
            continue
        paths.append({'stroke': rgb(g('stroke')), 'fill': rgb(g('fill')), 'fillop': g('fill-opacity'), 'sw': g('stroke-width'),
                      'pts': puntos(d, transform(g('transform')))})
    return paths


def paneles(paths):
    """Cada panel se reconoce por sus líneas de cuadrícula: 7 verticales (kbps) y n horizontales."""
    vert, horiz = [], []
    for p in paths:
        if cerca(p['stroke'], GRID) and len(p['pts']) == 2:
            (x0, y0), (x1, y1) = p['pts']
            if abs(x0 - x1) < 0.01:
                vert.append((x0, min(y0, y1), max(y0, y1)))
            elif abs(y0 - y1) < 0.01:
                horiz.append((y0, min(x0, x1), max(x0, x1)))
    cajas = {}
    for x, ya, yb in vert:
        cajas.setdefault((round(ya, 1), round(yb, 1)), []).append(x)
    out = []
    for (ya, yb), xs in cajas.items():
        xs = sorted(xs)
        # Paneles contiguos en la misma fila comparten alto: se separan por el hueco entre sus cuadrículas
        grupos, actual = [], [xs[0]]
        for x in xs[1:]:
            paso = actual[1] - actual[0] if len(actual) > 1 else 60
            if x - actual[-1] < paso * 1.3:
                actual.append(x)
            else:
                grupos.append(actual)
                actual = [x]
        grupos.append(actual)
        for g in grupos:
            hs = sorted({y for y, xa, xb in horiz if xa <= g[0] + 1 and xb >= g[-1] - 1 and ya - 1 <= y <= yb + 1})
            out.append({'x0': g[0], 'x1': g[-1], 'ya': ya, 'yb': yb, 'xticks': g, 'yticks': hs})
    out.sort(key=lambda c: (c['ya'], c['x0']))  # fila superior primero, luego izquierda a derecha
    return out


def main():
    svg = open(sys.argv[1], encoding='utf-8').read()
    salida = sys.argv[2]
    decl = sys.argv[sys.argv.index('--paneles') + 1:]
    paths = leer(svg)
    cajas = paneles(paths)
    if len(cajas) != len(decl):
        sys.exit(f'Se detectaron {len(cajas)} paneles y se declararon {len(decl)}: {cajas}')
    resultado = []
    for caja, dec in zip(cajas, decl):
        conjunto, metrica, vals = dec.split(':')
        yv = [float(v) for v in vals.split(',')]
        if len(yv) != len(caja['yticks']):
            sys.exit(f'Panel {conjunto}:{metrica}: {len(caja["yticks"])} líneas horizontales en el SVG, {len(yv)} valores declarados')
        logy = metrica in ('mel',)
        x0, x1 = caja['xticks'][0], caja['xticks'][-1]
        ys_svg = caja['yticks']  # de arriba (menor y svg) a abajo
        ys_val = sorted(yv, reverse=True)  # el valor mayor está arriba
        fy = (lambda v: math.log2(v)) if logy else (lambda v: v)
        inv = (lambda u: 2 ** u) if logy else (lambda u: u)
        def kbps(x):
            return 0.75 * 2 ** ((x - x0) / (x1 - x0) * 6)
        def valor(y):
            # interpolación lineal (en el espacio fy) con las dos líneas de cuadrícula extremas
            u = fy(ys_val[0]) + (y - ys_svg[0]) / (ys_svg[-1] - ys_svg[0]) * (fy(ys_val[-1]) - fy(ys_val[0]))
            return inv(u)
        dentro = lambda pts: all(x0 - 3 <= x <= x1 + 3 and caja['ya'] - 3 <= y <= caja['yb'] + 3 for x, y in pts)
        series = {}
        for codec, col in COLORES.items():
            medias = [p for p in paths if p['sw'] == '2' and cerca(p['stroke'], col) and dentro(p['pts']) and len(p['pts']) >= 2]
            bandas = [p for p in paths if p['fillop'] == '0.15' and cerca(p['fill'], col) and dentro(p['pts'])]
            if not medias:
                continue
            pts = medias[0]['pts']
            puntosc = []
            for x, y in pts:
                k = kbps(x)
                nominal = min(NOMINALES, key=lambda n: abs(math.log(n) - math.log(k)))
                if abs(math.log(nominal) - math.log(k)) > 0.03:
                    sys.exit(f'{conjunto} {codec}: kbps {k:.3f} no es nominal')
                puntosc.append({'kbps': nominal, 'media': round(valor(y), 4)})
            if bandas:
                b = bandas[0]['pts']
                for p, (x, y) in zip(puntosc, pts):
                    ys = [valor(yy) for xx, yy in b if abs(xx - x) < 0.5]
                    if ys:
                        p['ic_bajo'], p['ic_alto'] = round(min(ys), 4), round(max(ys), 4)
            series[codec] = puntosc
        resultado.append({'conjunto': conjunto, 'metrica': metrica, 'escala_y': 'log' if logy else 'lineal', 'series': series})
    json.dump({'fuente': sys.argv[1].split('/')[-1], 'paneles': resultado}, open(salida, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for p in resultado:
        print(p['conjunto'], p['metrica'], {c: [(q['kbps'], q['media']) for q in s] for c, s in p['series'].items()})


if __name__ == '__main__':
    main()
