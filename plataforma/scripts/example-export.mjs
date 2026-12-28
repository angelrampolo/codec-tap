// Documentation only: no database, no participants, no audio files.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAssignment } from '../server/study.mjs';
import { buildAnalysisBundle } from '../server/analysis.mjs';
import { writeAnalysisExport } from './export-analysis.mjs';

const audio = { sampleRate: 48000, channels: 2, bits: 16, encoding: 1, frames: 480000, duration: 10, sha256: '1'.repeat(64) };
const trial = id => ({ id, title: 'Fragmento de ejemplo simulado', category: 'Voz', reference: 'ejemplo/original.wav', duration: 10, audio,
  conditions: [
    { id: 'codec-01', systemId: 'codec-ejemplo', label: 'Códec simulado', role: 'codec', file: 'ejemplo/codec.wav', bitrate: 64, audio: { ...audio, sha256: '2'.repeat(64) } },
    { id: 'anchor-35', label: 'Ancla 3,5 kHz', role: 'anchor35', file: 'ejemplo/ancla35.wav', audio: { ...audio, sha256: '3'.repeat(64) } },
    { id: 'anchor-70', label: 'Ancla 7 kHz', role: 'anchor70', file: 'ejemplo/ancla70.wav', audio: { ...audio, sha256: '4'.repeat(64) } }
  ] });
const study = { id: 'ejemplo-simulado', version: 'simulado-1', manifestSha256: '0'.repeat(64), minListenSeconds: 2, retentionPolicy: 'Ejemplo artificial de documentación.', contact: 'Contacto simulado', training: trial('practica'), trials: [trial('voz-01')] };
const assignment = createAssignment(study, { seed: 'ejemplo-simulado-reproducible', ordinal: 0 });
const answer = t => ({ trialId: t.id, scores: Object.fromEntries(t.conditions.map(c => [c.token, { codec: 82, anchor35: 20, anchor70: 48, hiddenReference: 100 }[c.role]])), listened: Object.fromEntries(t.conditions.map(c => [c.token, 4])), referenceListened: 4, elapsed: 30, playCounts: Object.fromEntries(t.conditions.map(c => [c.token, 2])), referencePlayCount: 2, audioContextSampleRate: 48000, coverage: Object.fromEntries([t.reference.token,...t.conditions.map(c=>c.token)].map(token=>[token,[[0,4]]])), events: [{ seq:0,at:1,type:'play',token:t.reference.token }, { seq:1,at:5,type:'volume',value:65 }], eventsDropped: 0 });
const row = { session_id: '11111111-1111-4111-8111-111111111111', study_version: study.version, consent_version: '1', profile: { consent: true, adult: true, headphones: true, quiet: true, experience: 'habitual', environment: { viewportClass: 'wide', pointer: 'fine' } }, assignment, started_at: '2026-11-04T12:00:00.000Z', submitted_at: '2026-11-04T12:01:00.000Z', response_id: '22222222-2222-4222-8222-222222222222', payload: { training: answer(assignment.training), answers: assignment.trials.map(answer) } };
const incomplete = { ...row, session_id: '33333333-3333-4333-8333-333333333333', response_id: null, submitted_at: null, payload: null };
const target = await writeAnalysisExport(buildAnalysisBundle([row, incomplete]), process.argv[2] || 'docs/ejemplo-exportacion-simulada');
await writeFile(path.join(target, 'SIMULADO.txt'), 'Datos totalmente simulados para explicar las columnas. UUID, fechas, puntuaciones y huellas no proceden de oyentes ni WAV reales. No utilizar como resultados de investigación.\n');
console.log(`Ejemplo simulado guardado en ${target}`);
