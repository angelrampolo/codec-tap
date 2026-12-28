import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { fixture, adminToken } from './fixtures.mjs';
import { createApp } from '../server/app.mjs';
import { tamanoCod, codecDir, createCodecWorker } from '../server/codec.mjs';

test('Codec: .tap size formula matches codec04 (header 24 B + packed 10-bit codes per frame)', () => {
  assert.equal(tamanoCod(240000, 8), 24 + 750 * 8 * 10 / 8);
  assert.equal(tamanoCod(1, 1), 24 + 2);
  assert.equal(tamanoCod(24000 * 30, 16), 24 + Math.ceil(2250 * 16 * 10 / 8));
});

test('Codec routes: page has the view, assets are served, and without the Python worker the API answers 503/422 instead of crashing', async () => {
  process.env.CODEC_DISABLED = '1';
  const f = await fixture();
  const server = createApp({ study: f.study, db: f.db, audioRoot: f.directory, distRoot: path.resolve('dist'), adminToken }).listen(0, '127.0.0.1');
  await once(server, 'listening'); const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const body = await (await fetch(base + '/evaluacion')).text();
    assert.match(body, /data-vista="codec"/); assert.match(body, /\/evaluacion\/codec\.js/); assert.doesNotMatch(body, /<script>[^<]/);
    assert.equal((await fetch(base + '/evaluacion/codec.js')).status, 200);
    const info = await fetch(base + '/api/codec/info'); assert.equal(info.status, 503); assert.equal((await info.json()).disponible, false);
    const ej = await (await fetch(base + '/api/codec/ejemplos')).json(); assert.ok(Array.isArray(ej.ejemplos));
    if (fs.existsSync(path.join(codecDir, 'ejemplos', 'voz_es.wav'))) assert.equal((await fetch(base + '/evaluacion/ejemplos/voz_es.wav')).headers.get('content-type'), 'audio/wav');
    assert.equal((await fetch(base + '/evaluacion/ejemplos/..%2Fmodelo%2Finfo.json')).status, 404);
    const pcm = new Int16Array(24000); const r = await fetch(base + '/api/codec/comprimir?kbps=6', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from(pcm.buffer) });
    assert.equal(r.status, 503);
    assert.equal((await fetch(base + '/api/codec/comprimir?kbps=5', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from(pcm.buffer) })).status, 422);
    assert.equal((await fetch(base + '/api/codec/comprimir?kbps=6', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.alloc(100) })).status, 422);
    assert.equal((await fetch(base + '/api/codec/descomprimir', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from('no es cod') })).status, 422);
    const tap = Buffer.concat([Buffer.from('C3C\0', 'latin1'), Buffer.alloc(40)]);
    assert.equal((await fetch(base + '/api/codec/parcial?nq=2', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: tap })).status, 503);
    assert.equal((await fetch(base + '/api/codec/parcial?nq=0', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: tap })).status, 422);
    assert.equal((await fetch(base + '/api/codec/banda?banda=1', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from(pcm.buffer) })).status, 503);
    assert.equal((await fetch(base + '/api/codec/banda?banda=4', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from(pcm.buffer) })).status, 422);
  } finally { server.close(); await f.close?.(); delete process.env.CODEC_DISABLED; }
});

const python = process.env.CODEC_PYTHON;
test('Codec worker: real round trip (only when CODEC_PYTHON points to a Python with torch and the model is present)', { skip: !python || !fs.existsSync(path.join(codecDir, 'modelo', 'info.json')) }, async () => {
  const worker = createCodecWorker({ python, log: () => {} });
  try {
    const info = await worker.arrancar(); assert.equal(info.n_q, 32);
    const n = 24000; const pcm = new Int16Array(n); for (let i = 0; i < n; i++) pcm[i] = Math.round(8000 * Math.sin(2 * Math.PI * 440 * i / 24000));
    const r = await worker.pedir({ op: 'comprimir', kbps: 6, pcm_b64: Buffer.from(pcm.buffer).toString('base64') });
    assert.equal(r.ok, true); assert.equal(r.nq, 8); assert.equal(r.tramas, 75); assert.equal(r.bytes_cod, tamanoCod(n, 8));
    assert.equal(Buffer.from(r.pcm_b64, 'base64').length, 2 * n); assert.equal(Buffer.from(r.codigos_b64, 'base64').length, 2 * 8 * 75);
    const d = await worker.pedir({ op: 'descomprimir', cod_b64: r.cod_b64 }); assert.equal(d.ok, true); assert.equal(d.muestras, n);
    const parcial = await worker.pedir({ op: 'parcial', nq: 1, cod_b64: r.cod_b64 }); assert.equal(parcial.ok, true); assert.equal(parcial.nq, 1); assert.equal(parcial.muestras, n);
    const banda = await worker.pedir({ op: 'banda', banda: 0, pcm_b64: Buffer.from(pcm.buffer).toString('base64') }); assert.equal(banda.ok, true); assert.ok(banda.fraccion_energia > 0.5);
    assert.ok(Array.isArray(r.rvq_residuo) && r.rvq_residuo.length === r.nq + 1 && r.rvq_residuo[0] === 1);
  } finally { worker.detener(); }
});
