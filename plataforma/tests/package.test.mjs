import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fixture, adminToken, wav } from './fixtures.mjs';
import { createApp } from '../server/app.mjs';
import { packagePath } from '../server/management.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
test('Stimulus package: upload keeps relative paths, never overwrites, verifies checksums and validates draft audio', async () => {
  const f = await fixture(), server = createApp({ study: f.study, db: f.db, audioRoot: f.directory, studyFile: f.file, distRoot: path.resolve('dist'), adminToken }).listen(0, '127.0.0.1');
  await once(server, 'listening'); const base = `http://127.0.0.1:${server.address().port}`, auth = { Authorization: `Bearer ${adminToken}` };
  const upload = (p, body) => fetch(`${base}/api/admin/audio/file?path=${encodeURIComponent(p)}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'audio/wav' }, body });
  const json = (url, body) => fetch(base + url, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.throws(() => packagePath('../x.wav')); assert.throws(() => packagePath('/etc/x.wav')); assert.throws(() => packagePath('f01/x.mp3'));
    assert.equal(packagePath('audio/f01/c01.wav'), 'f01/c01.wav');
    const ref = wav({ seconds: 9, sampleRate: 48000 }), cond = wav({ seconds: 9, sampleRate: 48000, frequency: 300 });
    assert.equal((await fetch(`${base}/api/admin/audio/file?path=f01/original.wav`, { method: 'POST', body: ref, headers: { 'Content-Type': 'audio/wav' } })).status, 401);
    assert.equal((await upload('../fuera.wav', ref)).status, 422);
    assert.equal((await upload('f01/original.wav', ref)).status, 201);
    for (const name of ['c01', 'ancla35', 'ancla70']) assert.equal((await upload(`f01/${name}.wav`, cond)).status, 201);
    assert.deepEqual(await readFile(path.join(f.directory, 'f01/original.wav')), ref);
    assert.equal((await (await upload('f01/original.wav', ref)).json()).status, 'already_present');
    assert.equal((await upload('f01/original.wav', cond)).status, 409);
    assert.deepEqual(await readFile(path.join(f.directory, 'f01/original.wav')), ref);
    assert.equal((await upload('f01/roto.wav', Buffer.from('no es un wav'))).status, 422);
    const lines = `${sha(ref)}  f01/original.wav\n${sha(cond)} *audio/f01/c01.wav\n${sha(ref)}  f01/c01.wav\n${sha(ref)}  f01/falta.wav\n`;
    const check = await (await json('/api/admin/audio/verify', { checksums: lines })).json();
    assert.equal(check.ok, false); assert.deepEqual(check.results.map(r => r.status), ['OK', 'OK', 'FAILED', 'FALTA']);
    assert.equal((await (await json('/api/admin/audio/verify', { checksums: `${sha(ref)}  f01/original.wav` })).json()).ok, true);
    const trial = { id: 'f01', title: 'Fragmento 1', category: 'Voz', reference: 'f01/original.wav', conditions: [
      { id: 'c01', systemId: '3c-post', label: '3c post', role: 'codec', file: 'f01/c01.wav', bitrate: 6 },
      { id: 'a35', label: 'Ancla 3,5', role: 'anchor35', file: 'f01/ancla35.wav' }, { id: 'a70', label: 'Ancla 7', role: 'anchor70', file: 'f01/ancla70.wav' }] };
    const draft = { ...f.config, status: 'draft', contact: '', retentionPolicy: '', protocolReviewed: false, training: null, trials: [trial] };
    const good = await (await json('/api/admin/config/validate', draft)).json();
    assert.equal(good.audioChecked, true); assert.equal(good.files, 4); assert.deepEqual(good.warnings, []);
    assert.equal((await json('/api/admin/config/validate', { ...draft, trials: [{ ...trial, reference: 'f01/falta.wav' }] })).status, 422);
    const legacy = await (await json('/api/admin/config/validate', { ...draft, trials: [{ ...trial, reference: 'sample.wav', conditions: trial.conditions.map(c => ({ ...c, file: 'sample.wav' })) }] })).json();
    assert.ok(legacy.warnings.some(w => /48000/.test(w)) && legacy.warnings.some(w => /entre 8 y 10/.test(w)));
    assert.equal((await json('/api/admin/invitations', { count: 501 })).status, 422);
    for (let i = 0; i < 40; i++) assert.notEqual((await fetch(base + '/api/admin/config/hash', { headers: auth })).status, 429);
    let limited = false; for (let i = 0; i < 40; i++) if ((await fetch(base + '/api/admin/config/hash', { headers: { Authorization: 'Bearer wrong' } })).status === 429) limited = true;
    assert.ok(limited);
  } finally { await new Promise(resolve => server.close(resolve)); await f.cleanup(); }
});
