import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { fixture, adminToken } from './fixtures.mjs';
import { createApp } from '../server/app.mjs';
import { VISTAS } from '../server/evaluacion.mjs';

const require = createRequire(import.meta.url);
const E = require('../server/evaluacion-estadistica.cjs');
const datos = require('../server/datos/evaluacion.json');

test('Evaluation page (/evaluacion, /resultados): served under the CSP with every asset, no inline scripts, old asset paths still answer', async () => {
  const f = await fixture();
  const server = createApp({ study: f.study, db: f.db, audioRoot: f.directory, distRoot: path.resolve('dist'), adminToken }).listen(0, '127.0.0.1');
  await once(server, 'listening'); const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const [ruta, vista] of [['/evaluacion', 'procedimiento'], ['/resultados', 'escucha']]) {
      const r = await fetch(base + ruta); assert.equal(r.status, 200, ruta); assert.match(r.headers.get('content-type'), /text\/html/);
      const body = await r.text();
      assert.match(body, new RegExp(`name="evaluacion-vista" content="${vista}"`)); assert.match(body, /Resultados de la prueba de escucha/); assert.match(body, /Objetivo específico 3/);
      assert.doesNotMatch(body, /<script>[^<]/); assert.match(r.headers.get('content-security-policy') || '', /script-src 'self'/);
      for (const [id] of VISTAS) assert.match(body, new RegExp(`data-vista="${id}"`), id);
    }
    for (const asset of ['/evaluacion/app.js', '/evaluacion/estadistica.js', '/evaluacion/chart.js', '/evaluacion/estilo.css', '/evaluacion/fuentes.css', '/evaluacion/datos.json', '/evaluacion/recursos/ucuenca_logo_azul.svg', '/evaluacion/recursos/FiraSans-400.woff2', '/resultados/app.js', '/resultados/chart.js', '/resultados/estilo.css']) {
      const r = await fetch(base + asset); assert.equal(r.status, 200, asset);
    }
    assert.equal((await fetch(base + '/evaluacion/recursos/..%2Fdatos%2Fevaluacion.json')).status, 404);
    assert.equal((await fetch(base + '/evaluacion/recursos/no-existe.svg')).status, 404);
    const d = await (await fetch(base + '/evaluacion/datos.json')).json();
    assert.ok(d.curvas_tesis.length >= 6 && d.por_audio.voz_es.ids.length === 132 && d.tablas.veredictos_4e.filas.length >= 16);
    const api = await (await fetch(base + '/api/resultados')).json();
    assert.equal(api.study.version, f.study.version); assert.equal(api.totals.complete, 0);
  } finally { await new Promise(r => server.close(r)); await f.cleanup(); }
});

test('Statistics of the evaluation procedure: paired differences, bootstrap by group, permutation, Holm, TOST, equivalent bitrate', () => {
  const g = ['a', 'a', 'b', 'b', 'c', 'c', 'd', 'd', 'e', 'e', 'f', 'f'];
  const propio = [3.6, 3.7, 3.5, 3.8, 3.65, 3.6, 3.7, 3.55, 3.6, 3.7, 3.62, 3.68];
  const ref = propio.map(v => v - 0.5);
  const c = E.comparar(propio, ref, g, 'alto', 0.1, 2000);
  assert.equal(c.n, 12); assert.equal(c.grupos, 6); assert.ok(Math.abs(c.media - 0.5) < 1e-9); assert.equal(c.gana, 1);
  assert.ok(c.exacta && c.sorteos === 64 && Math.abs(c.p - 2 / 64) < 1e-12); // all-positive signs: only the two extreme sign patterns
  assert.ok(c.ic95[0] <= 0.5 && c.ic95[1] >= 0.5); assert.equal(c.equivalente, false);
  assert.equal(E.veredicto(c, c.p), 'propio'); assert.equal(E.veredicto(c, 0.2), 'no concluyente');
  const lower = E.comparar(propio, ref, g, 'bajo', 0.1, 500); assert.ok(Math.abs(lower.media + 0.5) < 1e-9); // lower-is-better flips the sign
  const same = E.comparar(propio, propio.map((v, i) => v + (i % 2 ? 0.002 : -0.002)), g, 'alto', 0.1, 2000); // ruido sin sesgo
  assert.ok(same.p > 0.5);
  assert.equal(same.equivalente, true); assert.equal(E.veredicto(same, same.p), 'equivalentes');
  const rel = E.comparar([1, 1, 1, 1], [1.01, 1.0, 0.99, 1.0], ['a', 'b', 'c', 'd'], 'bajo', '2%', 500); assert.ok(Math.abs(rel.delta - 0.02) < 1e-12);
  assert.deepEqual(E.holm([0.01, 0.04, 0.03, 0.2]).map(p => Math.round(p * 1000) / 1000), [0.04, 0.09, 0.09, 0.2]);
  const curva = [{ kbps: 6, media: 2.66 }, { kbps: 8, media: 3.3 }, { kbps: 12, media: 4.0 }];
  assert.ok(Math.abs(E.tasaEquivalente(curva, 3.61, 'alto').kbps - 9.57) < 0.02);
  assert.equal(E.tasaEquivalente(curva, 4.5, 'alto').fuera, 'mayor'); assert.equal(E.tasaEquivalente(curva, 2.0, 'alto').fuera, 'menor');
  assert.equal(E.tasaEquivalente([{ kbps: 1.5, media: 1.6 }, { kbps: 3, media: 1.42 }], 1.5, 'bajo').kbps > 1.5, true);
  assert.ok(Math.abs(E.spearman([1, 2, 3, 4], [10, 20, 30, 25]) - 0.8) < 1e-12);
  assert.ok(Number.isNaN(E.spearman([1, 2], [1, 2])));
  const r1 = E.rng(5), r2 = E.rng(5); assert.equal(r1(), r2()); // deterministic
});

test('The shipped data reproduce the thesis: own codec vs EnCodec at 6 kbps in Spanish speech (+0,51 PESQ) and FMA mel (+3 %)', () => {
  const v = datos.por_audio.voz_es, f = (c, k) => v.medidas.find(m => m.codec === c && m.kbps === k);
  const c = E.comparar(f('3c', 6).pesq, f('encodec', 6).pesq, v.grupos, 'alto', 0.1, 2000);
  assert.equal(c.grupos, 44); assert.ok(Math.abs(c.media - 0.51) < 0.02); assert.ok(c.p < 0.01); assert.equal(E.veredicto(c, c.p), 'propio');
  const m = datos.por_audio.musica_fma, fm = (c, k) => m.medidas.find(x => x.codec === c && x.kbps === k);
  const q = E.comparar(fm('3c', 6).mel, fm('encodec', 6).mel, m.grupos, 'bajo', '2%', 2000);
  assert.equal(q.n, 80); assert.ok(q.media / E.mean(fm('3c', 6).mel) > 0.02 && q.media / E.mean(fm('3c', 6).mel) < 0.04);
  const curva = datos.curvas_tesis.find(c => c.conjunto === 'voz_es' && c.metrica === 'pesq');
  assert.ok(Math.abs(curva.series['3c'].find(p => p.kbps === 6).media - 3.61) < 0.01);
  assert.ok(Math.abs(curva.series.dac.find(p => p.kbps === 24).media - 4.51) < 0.01);
  for (const c of datos.curvas_tesis) for (const s of Object.values(c.series)) for (const p of s) assert.ok(p.ic_bajo <= p.media && p.media <= p.ic_alto);
  const opus = E.tasaEquivalente(curva.series.opus, curva.series['3c'].find(p => p.kbps === 6).media, 'alto');
  assert.ok(Math.abs(opus.kbps - 9.5) < 0.2); // Tabla de tasa equivalente de la tesis: Opus 9,5 kbps
});
