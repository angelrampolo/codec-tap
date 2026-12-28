#!/usr/bin/env python3
"""Resumen descriptivo reproducible. Solo biblioteca estándar; no modifica datos crudos."""
import argparse
import csv
import json
import math
import statistics
from collections import defaultdict
from pathlib import Path


GROUP = ['study_id', 'study_version', 'manifest_sha256', 'system_id', 'bitrate_kbps', 'category']


def summarize(source, output):
    output.mkdir(parents=True, exist_ok=False)
    with (source / 'puntuaciones.csv').open(encoding='utf-8-sig', newline='') as stream:
        reader = csv.DictReader(stream)
        required = set(GROUP + ['session_id', 'trial_id', 'condition_id', 'status', 'role', 'score'])
        if not required.issubset(reader.fieldnames or []):
            raise ValueError('El CSV no tiene las columnas de exportación 2.x.')
        rows = list(reader)
    seen, per_session, trial_ids = set(), defaultdict(list), defaultdict(set)
    incomplete = controls = missing = 0
    excluded = set()
    for row in rows:
        identity = (row['session_id'], row['trial_id'], row['condition_id'])
        if identity in seen:
            raise ValueError(f'Fila repetida: {identity}. No se eliminan duplicados silenciosamente.')
        seen.add(identity)
        if row['status'] != 'complete':
            incomplete += 1
            continue
        if row.get('analysis_included', 'true') == 'false':
            excluded.add(row['session_id'])
            continue
        if row['role'] != 'codec':
            controls += 1
            continue
        if row['score'] == '':
            missing += 1
            continue
        value = float(row['score'])
        if not math.isfinite(value) or value != int(value) or not 0 <= value <= 100:
            raise ValueError('Puntuación no válida: se esperaba entero 0–100.')
        group = tuple(row[k] for k in GROUP)
        per_session[(group, row['session_id'])].append(value)
        trial_ids[group].add(row['trial_id'])
    sessions, grouped = [], defaultdict(list)
    for (group, session), values in sorted(per_session.items()):
        mean = statistics.mean(values)
        grouped[group].append((mean, len(values)))
        sessions.append(dict(zip(GROUP, group)) | {'session_id': session, 'n_puntuaciones': len(values), 'media_sesion': mean})
    summaries = []
    for group, entries in sorted(grouped.items()):
        values = [v for v, _ in entries]
        summaries.append(dict(zip(GROUP, group)) | {
            'n_sesiones': len(values), 'n_puntuaciones': sum(n for _, n in entries),
            'n_fragmentos': len(trial_ids[group]), 'media_entre_sesiones': statistics.mean(values),
            'mediana_entre_sesiones': statistics.median(values),
            'desviacion_entre_sesiones': statistics.stdev(values) if len(values) > 1 else '',
            'min_media_sesion': min(values), 'max_media_sesion': max(values),
        })
    def write(name, records, fields):
        with (output / name).open('w', encoding='utf-8-sig', newline='') as stream:
            writer = csv.DictWriter(stream, fieldnames=fields)
            writer.writeheader()
            writer.writerows(records)
    write('medias_por_sesion.csv', sessions, GROUP + ['session_id', 'n_puntuaciones', 'media_sesion'])
    write('descriptivos.csv', summaries, GROUP + ['n_sesiones', 'n_puntuaciones', 'n_fragmentos', 'media_entre_sesiones', 'mediana_entre_sesiones', 'desviacion_entre_sesiones', 'min_media_sesion', 'max_media_sesion'])
    write('sesiones_excluidas.csv', [{'session_id': s} for s in sorted(excluded)], ['session_id'])
    (output / 'lectura.json').write_text(json.dumps({
        'source': str(source.resolve()), 'input_rows': len(rows), 'incomplete_rows_omitted': incomplete,
        'control_rows_omitted_from_codec_summary': controls, 'missing_scores_omitted': missing,
        'automatic_quality_exclusions': len(excluded),
        'note': 'Primero se promedia por sesión, sistema, bitrate y categoría. No se mezclan versiones ni huellas. Sesiones no equivale a personas únicas. No se producen pruebas de significación ni intervalos de confianza. Revisar diseño y exclusiones predefinidas antes de inferir resultados.'
    }, ensure_ascii=False, indent=2), encoding='utf-8')
    return len(sessions), len(summaries)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('exportacion', type=Path, help='Carpeta con puntuaciones.csv')
    parser.add_argument('--out', type=Path, required=True, help='Carpeta nueva para resultados; nunca se sobrescribe')
    args = parser.parse_args()
    try:
        counts = summarize(args.exportacion, args.out)
        print(f'Listo: {counts[0]} medias por sesión; {counts[1]} grupos descriptivos. Datos originales conservados.')
    except (OSError, ValueError) as error:
        parser.exit(1, f'No se completó el análisis: {error}\n')
