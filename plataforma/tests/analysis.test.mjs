import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fixture } from './fixtures.mjs';
import { createAssignment } from '../server/study.mjs';
import { buildAnalysisBundle, dictionary, tableCsv } from '../server/analysis.mjs';
import { writeAnalysisExport } from '../scripts/export-analysis.mjs';

const exec = promisify(execFile);
function row(study, complete, codecScore = 0) {
  const assignment = createAssignment(study);
  const answer = t => ({ trialId: t.id, scores: Object.fromEntries(t.conditions.map(c=>[c.token, c.role === 'codec' ? codecScore : c.role === 'hiddenReference' ? 100 : 25])), listened: Object.fromEntries(t.conditions.map(c=>[c.token,2.55555])), referenceListened: 2.5, elapsed: 20 });
  return { session_id: randomUUID(), study_version: study.version, consent_version: '1', profile: { experience: 'habitual', adult: true, headphones: true, quiet: true, environment: { viewportClass: 'compact', pointer: 'coarse' } }, assignment,
    started_at: new Date('2026-10-31T10:00:00Z'), response_id: complete ? randomUUID() : null, submitted_at: complete ? new Date('2026-10-31T10:01:00Z') : null,
    payload: complete ? { training: answer(assignment.training), answers: assignment.trials.map(answer) } : null };
}

test('Analysis exports preserve zero, distinguish missing data, keep practice separate and retain the exact stimulus fingerprints', async()=>{
  const f = await fixture();
  try {
    const r = row(f.study, true), unfinished = row(f.study, false), bundle = buildAnalysisBundle([r, unfinished]);
    assert.equal(bundle.tables.ratings.length, 8);
    assert.equal(bundle.tables.trials.length, 4);
    assert.equal(bundle.tables.conditions.length, 8); // two phases × four conditions; shared across sessions
    assert.equal(bundle.tables.ratings.find(a=>a.session_id===r.session_id && a.role==='codec').score,0);
    assert.ok(bundle.tables.ratings.filter(a=>a.session_id===unfinished.session_id).every(a=>a.score===null));
    assert.ok(bundle.tables.ratings.every(a=>a.trial_id!=='training'));
    assert.ok(bundle.tables.conditions.every(c=>c.source_sha256?.length===64));
    assert.equal(bundle.tables.sessions[0].wall_seconds,60);
    assert.equal(bundle.tables.sessions[0].viewport_class,'compact');
    assert.equal(bundle.tables.sessions[0].hidden_reference_low_fraction,0);
    assert.equal(bundle.tables.sessions[1].hidden_reference_low_fraction,null);
    assert.equal(bundle.tables.sessions[1].ratings_submitted,0);
    assert.equal(bundle.tables.ratings[0].listened_seconds,2.556);
    for (const [name, records] of Object.entries(bundle.tables)) {
      const fields=dictionary.tables[name].columns.map(c=>c.name).sort();
      for(const record of records) assert.deepEqual(Object.keys(record).sort(),fields);
    }
    const old = structuredClone(r); delete old.assignment.context; delete old.profile.environment;
    const legacy = buildAnalysisBundle([old]);
    assert.equal(legacy.tables.sessions[0].study_id,null);
    assert.equal(legacy.tables.sessions[0].viewport_class,null);
    const csv=tableCsv('ratings',bundle.tables.ratings); assert.ok(csv.startsWith('\uFEFF')); assert.match(csv, /"0"/);
  } finally { await f.cleanup(); }
});

test('One coherent export feeds the Python summary without mixing controls, missing scores or unequal counts per session',async()=>{
  const f=await fixture();
  try {
    const a=row(f.study,true,0), b=row(f.study,true,100), incomplete=row(f.study,false);
    // A session with two excerpts must not count twice as much as another session.
    const t=structuredClone(a.assignment.trials[0]); t.id='second-voice'; a.assignment.trials.push(t);
    const response=structuredClone(a.payload.answers[0]); response.trialId=t.id;
    response.scores[t.conditions.find(c=>c.role==='codec').token]=100; a.payload.answers.push(response);
    const bundle=buildAnalysisBundle([a,b,incomplete]);
    const output=path.join(f.directory,'export'); await writeAnalysisExport(bundle,output);
    await assert.rejects(writeAnalysisExport(bundle,output),/EEXIST/);
    const original=await readFile(path.join(output,'puntuaciones.csv'),'utf8');
    const analysis=path.join(f.directory,'summary');
    await exec('python3',['scripts/analizar.py',output,'--out',analysis]);
    assert.equal(await readFile(path.join(output,'puntuaciones.csv'),'utf8'),original);
    const summary=await readFile(path.join(analysis,'descriptivos.csv'),'utf8');
    assert.match(summary,/75(?:\.0)?/); // mean of session means: (50 + 100) / 2
    const audit=JSON.parse(await readFile(path.join(analysis,'lectura.json'),'utf8'));
    assert.equal(audit.incomplete_rows_omitted,4);
    assert.equal(audit.control_rows_omitted_from_codec_summary,9);
    assert.equal(audit.automatic_quality_exclusions,0);
    const empty=path.join(f.directory,'empty'); await writeAnalysisExport(buildAnalysisBundle([]),empty);
    await exec('python3',['scripts/analizar.py',empty,'--out',path.join(f.directory,'empty-summary')]);
    assert.equal((await readFile(path.join(f.directory,'empty-summary','descriptivos.csv'),'utf8')).trim().split('\n').length,1);
  } finally { await f.cleanup(); }
});
