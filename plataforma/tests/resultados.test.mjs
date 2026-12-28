import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { once } from 'node:events';
import { fixture, adminToken } from './fixtures.mjs';
import { createApp } from '../server/app.mjs';
import { summarize } from '../server/resultados.mjs';

test('Public results page and summary: served under the CSP, aggregated, anonymized, and the conserved-session rule', async () => {
  const f = await fixture();
  process.env.RESULTADOS_CONSERVADAS = ''; process.env.RESULTADOS_EQUIPO = '';
  const server = createApp({ study: f.study, db: f.db, audioRoot: f.directory, distRoot: path.resolve('dist'), adminToken }).listen(0, '127.0.0.1');
  await once(server, 'listening'); const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const html = await fetch(base + '/resultados');
    assert.equal(html.status, 200); assert.match(html.headers.get('content-type'), /text\/html/);
    const body = await html.text();
    assert.match(body, /Resultados de la prueba de escucha/); assert.doesNotMatch(body, /<script>[^<]/); // no inline scripts: CSP script-src 'self'
    assert.match(html.headers.get('content-security-policy') || '', /script-src 'self'/);
    for (const asset of ['/resultados/app.js', '/resultados/chart.js', '/resultados/estilo.css']) assert.equal((await fetch(base + asset)).status, 200, asset);
    const empty = await (await fetch(base + '/api/resultados')).json();
    assert.equal(empty.totals.complete, 0); assert.equal(empty.cells.length, 0); assert.equal(empty.study.version, f.study.version);
    // A complete session through the real API, then the summary must aggregate it without exposing identities.
    const post = (url, data, token) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data) });
    const s = await (await post('/api/sessions', { consent: true, adult: true, headphones: true, quiet: true, experience: 'habitual', headphonesModel: 'Modelo privado' })).json();
    const answer = t => ({ trialId: t.id, scores: Object.fromEntries(t.conditions.map(c => [c.token, 75])), listened: Object.fromEntries(t.conditions.map(c => [c.token, 2])), referenceListened: 2, elapsed: 20 });
    await f.db.query("UPDATE listening_sessions SET created_at=now()-interval '60 seconds' WHERE id=$1", [s.id]);
    assert.equal((await post(`/api/sessions/${s.id}/responses`, { training: answer(s.training), answers: s.trials.map(answer) }, s.accessKey)).status, 201);
    await new Promise(r => setTimeout(r, 30));
    const fresh = createApp({ study: f.study, db: f.db, audioRoot: f.directory, distRoot: path.resolve('dist'), adminToken }).listen(0, '127.0.0.1');
    await once(fresh, 'listening');
    try {
      const d = await (await fetch(`http://127.0.0.1:${fresh.address().port}/api/resultados`)).json();
      assert.equal(d.totals.complete, 1);
      assert.ok(['incluida', 'excluida'].includes(d.sessions[0].state)); // depends on the fixture's quality policy
      assert.equal(d.totals.inAnalysis, 1); // all complete sessions enter the public page
      assert.ok(!JSON.stringify(d).includes('Modelo privado') && !JSON.stringify(d).includes(s.id) && !JSON.stringify(d).includes(s.accessKey));
    } finally { await new Promise(r => fresh.close(r)); }
    // The conserved-session rule, applied directly on the bundle.
    const rows = (await f.db.query('SELECT s.id AS session_id, s.study_version, s.consent_version, s.profile, s.assignment, s.training_completed, s.progress_revision, s.delete_after, s.created_at AS started_at, r.id AS response_id, r.payload, r.created_at AS submitted_at FROM listening_sessions s LEFT JOIN listening_responses r ON r.session_id=s.id')).rows;
    const { buildAnalysisBundle } = await import('../server/analysis.mjs');
    const bundle = buildAnalysisBundle(rows);
    for (const row of bundle.tables.sessions) { row.analysis_included = false; row.exclusion_reason = 'hidden_reference_policy'; } // simulate a listener the filter rejects
    assert.equal(summarize(bundle, {}).totals.inAnalysis, 1); // the public page includes every complete session
    assert.equal(summarize(bundle, {}).sessions[0].state, 'excluida');
    const kept = summarize(bundle, { conservadas: new Set([s.id]), equipo: new Set() });
    assert.equal(kept.sessions[0].state, 'conservada'); assert.equal(kept.totals.inAnalysis, 1);
    assert.ok(kept.cells.some(c => c.system === 'reference' && c.level === 'bajo' && c.mean === 75));
    const strict = summarize(bundle, { conservadas: new Set([s.id]), soloFiltro: true });
    assert.equal(strict.totals.inAnalysis, 0);
  } finally { await new Promise(r => server.close(r)); await f.cleanup(); }
});
