import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { fixture, adminToken } from './fixtures.mjs';
import { createApp } from '../server/app.mjs';

test('Progress sync: gzip bodies are accepted and a lost response can be reconciled from the session itself', async () => {
  const f = await fixture(), server = createApp({ study: f.study, db: f.db, audioRoot: f.directory, distRoot: path.resolve('dist'), adminToken }).listen(0, '127.0.0.1');
  await once(server, 'listening'); const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const s = await (await fetch(base + '/api/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ consent: true, adult: true, headphones: true, quiet: true, experience: 'habitual' }) })).json();
    const auth = { Authorization: `Bearer ${s.accessKey}` };
    const progress = (revision, savedAt) => ({ revision, stage: 'compare', index: 0, answers: [], volume: 50, savedAt });
    const put = (body, gzip) => fetch(`${base}/api/sessions/${s.id}/progress`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json', ...(gzip ? { 'Content-Encoding': 'gzip' } : {}) }, body: gzip ? gzipSync(JSON.stringify(body)) : JSON.stringify(body) });
    // 1. Compressed body (what phones send now): accepted, revision 0 -> 1.
    const first = await put(progress(0, 1000), true);
    assert.equal(first.status, 200); assert.equal((await first.json()).revision, 1);
    // 2. The client never saw that answer and resends with revision 0: conflict.
    const lost = await put(progress(0, 2000), false);
    assert.equal(lost.status, 409); assert.match((await lost.json()).error, /otra pestaña/);
    // 3. Reconciliation: the session shows the revision and the savedAt the same client sent, so it can adopt it and resend.
    const remote = await (await fetch(`${base}/api/sessions/${s.id}`, { headers: auth })).json();
    assert.equal(remote.progressRevision, 1); assert.equal(remote.progress.savedAt, 1000); assert.equal(remote.receipt, undefined);
    const retry = await put(progress(remote.progressRevision, 2000), true);
    assert.equal(retry.status, 200); assert.equal((await retry.json()).revision, 2);
    // Oversized compressed bodies are still refused by the 4 MB limit.
    const huge = await put({ ...progress(2, 3000), answers: [], padding: 'x'.repeat(5 * 1024 * 1024) }, true);
    assert.ok([413, 422].includes(huge.status));
  } finally { await new Promise(r => server.close(r)); await f.cleanup(); }
});
