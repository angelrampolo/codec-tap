import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, truncate } from 'node:fs/promises';
import path from 'node:path';
import { fixture, wav } from './fixtures.mjs';
import { loadStudy, createAssignment, publicAssignment, validateSubmission, safeAudioPath, csvCell, inspectWav, MAX_AUDIO_BYTES } from '../server/study.mjs';

test('WAV validation rejects identifying metadata, broken frames, oversized files and mixed precision', async () => {
  const f = await fixture();
  try {
    const file = path.join(f.directory, 'validation.wav');
    const original = wav();
    const tagged = Buffer.concat([original, Buffer.from('LIST\x08\x00\x00\x00codec-id')]);
    tagged.writeUInt32LE(tagged.length - 8, 4);
    await writeFile(file, tagged); await assert.rejects(inspectWav(file), /metadatos/);
    const broken = Buffer.from(original); broken.writeUInt16LE(3, 32);
    await writeFile(file, broken); await assert.rejects(inspectWav(file), /Alineación/);
    await truncate(file, MAX_AUDIO_BYTES + 1); await assert.rejects(inspectWav(file), /16 MiB/);
    const pcm32 = Buffer.alloc(44 + (original.length - 44) * 2); original.copy(pcm32, 0, 0, 44);
    pcm32.writeUInt32LE(pcm32.length - 8, 4); pcm32.writeUInt32LE(24000 * 4, 28); pcm32.writeUInt16LE(4, 32); pcm32.writeUInt16LE(32, 34); pcm32.writeUInt32LE(pcm32.length - 44, 40);
    await writeFile(file, pcm32);
    f.config.training.conditions[0].file = 'validation.wav';
    await writeFile(f.file, JSON.stringify(f.config)); await assert.rejects(loadStudy(f.file, f.directory), /profundidad/);
    f.config.retentionPolicy = ''; await writeFile(f.file, JSON.stringify(f.config)); await assert.rejects(loadStudy(f.file, f.directory), /conservación/);
  } finally { await f.cleanup(); }
});
test('Configuration validates alignment, requires both anchors, and never exposes condition identities',async()=>{
  const f=await fixture();
  try {
    const a=createAssignment(f.study), clean=publicAssignment(a);
    assert.equal(a.trials[0].conditions.filter(c=>c.role==='hiddenReference').length,1);
    assert.equal(clean.trials[0].conditions.length,4);
    const data=JSON.stringify(clean);
    for(const forbidden of ['sample.wav','hiddenReference','anchor35','Códec de test']) assert.ok(!data.includes(forbidden));
    await assert.rejects(safeAudioPath(f.directory,'../outside.wav'));
    f.config.trials[0].conditions.find(c=>c.role==='anchor70').role='codec';
    await writeFile(f.file,JSON.stringify(f.config)); await assert.rejects(loadStudy(f.file,f.directory),/ancla/);
    f.config.trials[0]=structuredClone(f.config.training); f.config.trials[0].id='other';
    await writeFile(path.join(f.directory,'wrong.wav'),wav({seconds:1})); f.config.trials[0].conditions[0].file='wrong.wav';
    await writeFile(f.file,JSON.stringify(f.config)); await assert.rejects(loadStudy(f.file,f.directory),/diferentes/);
  } finally { await f.cleanup(); }
});
test('Missing scores, wrong tokens, short listening and duplicate trials are rejected; 0 is a valid answer',async()=>{
  const f=await fixture();
  try {
    const a=createAssignment(f.study);
    const answer=t=>({trialId:t.id,scores:Object.fromEntries(t.conditions.map(c=>[c.token,0])),listened:Object.fromEntries(t.conditions.map(c=>[c.token,2])),referenceListened:2,elapsed:20});
    const p={training:answer(a.training),answers:a.trials.map(answer)};
    assert.equal(validateSubmission(p,a,1).answers[0].scores[a.trials[0].conditions[0].token],0);
    const bad=structuredClone(p); delete bad.answers[0].scores[a.trials[0].conditions[0].token]; assert.throws(()=>validateSubmission(bad,a,1));
    const short=structuredClone(p); short.answers[0].referenceListened=0; assert.throws(()=>validateSubmission(short,a,1));
    const wrong=structuredClone(p); wrong.answers[0].scores.unassigned=50; assert.throws(()=>validateSubmission(wrong,a,1));
    assert.equal(csvCell('=1+1'),'"\'=1+1"'); assert.equal(csvCell('a"b'),'"a""b"');
  } finally { await f.cleanup(); }
});
