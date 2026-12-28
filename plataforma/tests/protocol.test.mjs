import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { once } from 'node:events';
import { fixture, adminToken, wav } from './fixtures.mjs';
import { createApp } from '../server/app.mjs';
import { createAssignment, validateSubmission, validateAnswer, publicAssignment } from '../server/study.mjs';
import { qualityDecision, coveredSeconds } from '../server/protocol.mjs';
import { purgeExpired } from '../server/progress.mjs';
import { buildAnalysisBundle } from '../server/analysis.mjs';
const answer = t => { const ref=typeof t.reference==='string'?t.reference:t.reference.token; return {trialId:t.id,scores:Object.fromEntries(t.conditions.map(c=>[c.token,100])),listened:Object.fromEntries(t.conditions.map(c=>[c.token,3])),referenceListened:3,elapsed:20,coverage:Object.fromEntries([ref,...t.conditions.map(c=>c.token)].map(token=>[token,[[0,t.duration]]])),events:[{seq:0,at:1,type:'play',token:ref}]}; };

test('Protocol rules require coverage, allow discarded practice, replay seeded order and preserve quality exclusions in raw data',async()=>{
 const f=await fixture();try {
  const study={...f.study,protocol:{...f.study.protocol,listenMode:'full',require100:true,storeTraining:false,quality:{enabled:true,referenceMinimum:90,maximumLowFraction:0.15}}};
  const a=createAssignment(study,{seed:'fixed',ordinal:4}), b=createAssignment(study,{seed:'fixed',ordinal:4});
  assert.deepEqual(a.trials.map(t=>t.conditions.map(c=>c.id)),b.trials.map(t=>t.conditions.map(c=>c.id)));
  assert.ok(!JSON.stringify(publicAssignment(a)).includes('fixed'));
  const good=answer(a.trials[0]);validateAnswer(good,a.trials[0],1,study.protocol);
  const missing=structuredClone(good);missing.coverage[a.trials[0].reference.token]=[[0,1],[0,1]];
  assert.throws(()=>validateAnswer(missing,a.trials[0],1,study.protocol),/completo/);
  const no100=structuredClone(good);Object.keys(no100.scores).forEach(k=>no100.scores[k]=90);assert.throws(()=>validateAnswer(no100,a.trials[0],1,study.protocol),/100/);
  assert.throws(()=>validateSubmission({answers:[good]},a,1),/práctica/);assert.ok(validateSubmission({answers:[good]},a,1,true));
  const row={session_id:'synthetic',assignment:a,payload:{answers:[good]},profile:{},study_version:'1',response_id:'synthetic-response'};
  assert.equal(qualityDecision(row).included,true);
  good.scores[a.trials[0].conditions.find(c=>c.role==='hiddenReference').token]=50;
  assert.equal(qualityDecision(row).reason,'hidden_reference_policy');
  const bundle=buildAnalysisBundle([row]);assert.equal(bundle.raw_sessions[0].payload.answers[0].scores[a.trials[0].conditions.find(c=>c.role==='hiddenReference').token],50);
  assert.ok(bundle.tables.ratings.every(r=>!r.analysis_included));assert.equal(bundle.tables.events[0].alias,'Original');
  assert.equal(coveredSeconds([[0,1],[0.5,1.5],[1.5,2]]),2);
  study.trials=[...study.trials,{...study.trials[0],id:'second'}];study.protocol.randomization='latin';study.protocol.trialsPerSession=1;
  assert.notEqual(createAssignment(study,{ordinal:0}).trials[0].id,createAssignment(study,{ordinal:1}).trials[0].id);
 }finally{await f.cleanup();}
});

test('Admin edits, invitations, resumable progress conflicts, discarded practice and retention work through HTTP and database',async()=>{
 const f=await fixture();const server=createApp({study:f.study,db:f.db,audioRoot:f.directory,studyFile:f.file,distRoot:path.resolve('dist'),adminToken,publicUrl:'http://localhost'}).listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${server.address().port}`;
 const request=async(url,method='GET',body,token=adminToken)=>fetch(base+url,{method,headers:{Authorization:`Bearer ${token}`,...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 try{
  assert.equal((await request('/api/admin/config','GET',undefined,'wrong')).status,401);
  const cfg=await(await request('/api/admin/config')).json();cfg.configuration.protocol={...f.study.protocol,accessMode:'invitation',storeTraining:false,retentionDays:1};cfg.configuration.version='test-2';
  assert.equal((await request('/api/admin/config','PUT',{expectedHash:'wrong',configuration:cfg.configuration})).status,409);
  assert.equal((await request('/api/admin/config/validate','POST',cfg.configuration)).status,200);
  assert.equal((await request('/api/admin/config','PUT',{expectedHash:cfg.hash,configuration:cfg.configuration})).status,200);
  const upload=await fetch(base+'/api/admin/audio',{method:'POST',headers:{Authorization:`Bearer ${adminToken}`,'Content-Type':'audio/wav'},body:wav()});assert.equal(upload.status,201);assert.match((await upload.json()).file,/^upload-.*\.wav$/);
  const codes=await(await request('/api/admin/invitations','POST',{count:1})).json();
  const profile={consent:true,adult:true,headphones:true,quiet:true,experience:'habitual',participantCode:codes.codes[0]};
  const s=await(await request('/api/sessions','POST',profile,'')).json();assert.ok(s.accessKey);
  assert.equal((await request('/api/sessions','POST',profile,'')).status,403);
  const progress={revision:0,stage:'training',index:0,answers:[],current:answer(s.training),volume:42,savedAt:Date.now()};
  assert.equal((await request(`/api/sessions/${s.id}/progress`,'PUT',progress,s.accessKey)).status,200);
  assert.equal((await request(`/api/sessions/${s.id}/progress`,'PUT',progress,s.accessKey)).status,409);
  let resumed=await(await request(`/api/sessions/${s.id}`,'GET',undefined,s.accessKey)).json();assert.equal(resumed.progress.current,undefined);assert.equal(resumed.progressRevision,1);
  assert.equal((await request(`/api/sessions/${s.id}/training`,'POST',answer(s.training),s.accessKey)).status,200);
  progress.stage='review';progress.revision=1;delete progress.current;progress.answers=s.trials.map(answer);
  assert.equal((await request(`/api/sessions/${s.id}/progress`,'PUT',progress,s.accessKey)).status,200);
  resumed=await(await request(`/api/sessions/${s.id}`,'GET',undefined,s.accessKey)).json();assert.equal(resumed.trainingCompleted,true);assert.equal(resumed.progress.answers.length,1);assert.equal(resumed.progress.volume,42);
  await f.db.query("UPDATE listening_sessions SET created_at=now()-interval '60 seconds' WHERE id=$1",[s.id]);
  assert.equal((await request(`/api/sessions/${s.id}/responses`,'POST',{answers:progress.answers,revision:1},s.accessKey)).status,409);
  assert.equal((await request(`/api/sessions/${s.id}/responses`,'POST',{answers:progress.answers,revision:2},s.accessKey)).status,201);
  assert.equal((await f.db.query('SELECT payload FROM listening_responses')).rows[0].payload.training,undefined);
  await f.db.query("UPDATE listening_sessions SET delete_after=now()-interval '1 second' WHERE id=$1",[s.id]);
  const purged=await purgeExpired(f.db);assert.deepEqual(purged,{responses:1,sessions:1});
  assert.equal((await request('/api/sessions','POST',profile,'')).status,403);
 }finally{await new Promise(resolve=>server.close(resolve));await f.cleanup();}
});
