import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomInt, randomUUID, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { protocolSchema, defaults, baseConsent, consentSnapshot, seededInt, coveredSeconds } from './protocol.mjs';

const condition = z.object({ id: z.string().regex(/^[a-z0-9_-]+$/), systemId: z.string().regex(/^[a-z0-9_-]+$/).optional(), label: z.string().min(1), role: z.enum(['codec', 'anchor35', 'anchor70']), file: z.string().min(1), bitrate: z.number().positive().optional() }).strict();
const trial = z.object({ id: z.string().regex(/^[a-z0-9_-]+$/), title: z.string().min(1), category: z.string().min(1), reference: z.string().min(1), conditions: z.array(condition).min(3).max(9) }).strict();
export const schema = z.object({ id: z.string().min(1), version: z.string().min(1), status: z.enum(['draft', 'active', 'closed']), title: z.string().min(1), contact: z.string(), retentionPolicy: z.string().default(''), consentText: z.string().min(30).max(12000).default(baseConsent), protocol: protocolSchema, consentVersion: z.string().min(1), protocolReviewed: z.boolean(), minListenSeconds: z.number().min(1).max(10), training: trial.nullable(), trials: z.array(trial).max(12) }).strict();
export const MAX_AUDIO_BYTES = 16 * 1024 * 1024;

export async function readAudio(file) {
  if ((await fs.stat(file)).size > MAX_AUDIO_BYTES) throw Error('Cada WAV debe ocupar como máximo 16 MiB.');
  const buffer = await fs.readFile(file);
  if (buffer.length > MAX_AUDIO_BYTES) throw Error('Cada WAV debe ocupar como máximo 16 MiB.');
  return buffer;
}

export function shuffle(items, draw = randomInt) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) { const j = draw(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

export async function safeAudioPath(root, file) {
  const base = await fs.realpath(root);
  const target = path.resolve(base, file);
  if (!target.startsWith(base + path.sep) || path.extname(target).toLowerCase() !== '.wav') throw Error('El audio debe ser un WAV dentro de AUDIO_ROOT.');
  const actual = await fs.realpath(target);
  if (!actual.startsWith(base + path.sep)) throw Error('El audio está fuera de AUDIO_ROOT.');
  return actual;
}

export async function inspectWav(file) {
  const buf = await readAudio(file);
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw Error('Se requiere WAV RIFF.');
  if (buf.readUInt32LE(4) + 8 !== buf.length) throw Error('Longitud RIFF incorrecta.');
  let format, bytes, factFrames; const ignoredChunks = [];
  for (let p = 12; p < buf.length;) {
    if (p + 8 > buf.length) throw Error('Cabecera de bloque WAV truncada.');
    const id = buf.toString('ascii', p, p + 4), len = buf.readUInt32LE(p + 4);
    if (p + 8 + len + (len % 2) > buf.length) throw Error('WAV truncado.');
    if (id === 'fmt ') {
      if (format || ![16, 18].includes(len) || (len === 18 && buf.readUInt16LE(p + 24) !== 0)) throw Error('Se requiere un único fmt PCM/float estándar, sin extensiones.');
      format = { encoding: buf.readUInt16LE(p + 8), channels: buf.readUInt16LE(p + 10), sampleRate: buf.readUInt32LE(p + 12), byteRate: buf.readUInt32LE(p + 16), blockAlign: buf.readUInt16LE(p + 20), bits: buf.readUInt16LE(p + 22) };
    } else if (id === 'data') {
      if (bytes !== undefined) throw Error('El WAV contiene varios bloques data.');
      bytes = len;
    } else if (id === 'fact') {
      if (factFrames !== undefined || len !== 4) throw Error('Bloque fact no admitido.');
      factFrames = buf.readUInt32LE(p + 8);
    } else if ((id !== 'JUNK' && id !== 'PAD ') || buf.subarray(p + 8, p + 8 + len).some(v => v !== 0)) {
      throw Error('El WAV contiene metadatos o bloques no admitidos. Expórtalo sin etiquetas para mantener anónimas las versiones.');
    } else ignoredChunks.push(id.trim());
    p += 8 + len + (len % 2);
  }
  if (!format || !bytes || ![1, 3].includes(format.encoding) || ![1, 2].includes(format.channels) || ![16, 24, 32].includes(format.bits) || (format.encoding === 3 && format.bits !== 32) || format.sampleRate < 16000 || format.sampleRate > 96000 || format.byteRate !== format.sampleRate * format.channels * format.bits / 8) throw Error('Formato WAV no admitido (PCM16/24/32 o float32, mono/estéreo).');
  if (format.blockAlign !== format.channels * format.bits / 8 || bytes % format.blockAlign !== 0) throw Error('Alineación de muestras WAV incorrecta.');
  const frames = bytes / format.blockAlign;
  if (factFrames !== undefined && factFrames !== frames) throw Error('Número de muestras fact incorrecto.');
  const result = { ...format, frames, duration: bytes / format.byteRate, sizeBytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex') };
  // Not enumerable: informative only, so it never changes the manifest hash or the stored assignment.
  Object.defineProperty(result, 'ignoredChunks', { value: ignoredChunks });
  return result;
}

// Delivery agreement (CONTRATO_PAQUETE_ESTIMULOS §3.1, §3.2): PCM16 mono 48 kHz, 8–10 s, no extra chunks.
// These are warnings, not errors: the platform accepts a wider range, the stimulus validator is the primary check.
export function agreementWarnings(where, info, isReference) {
  const out = [];
  if (info.encoding !== 1 || info.bits !== 16) out.push(`${where}: no es PCM de 16 bits.`);
  if (info.channels !== 1) out.push(`${where}: no es mono.`);
  if (info.sampleRate !== 48000) out.push(`${where}: frecuencia ${info.sampleRate} Hz, el acuerdo fija 48000 Hz.`);
  if (info.ignoredChunks?.length) out.push(`${where}: contiene bloques ${info.ignoredChunks.join(', ')}; el acuerdo no admite bloques adicionales.`);
  if (isReference && (info.duration < 8 || info.duration > 10)) out.push(`${where}: dura ${info.duration.toFixed(3)} s, el acuerdo fija entre 8 y 10 s.`);
  return out;
}

// checkAudio: inspect the WAV files of a draft too (admin validation, study:check), without
// requiring the contact/consent fields that only an active study needs.
export async function loadStudy(file, audioRoot, { checkAudio = false } = {}) {
  const study = schema.parse(JSON.parse(await fs.readFile(file, 'utf8')));
  const active = study.status === 'active', warnings = [];
  if (!active && !checkAudio) return study;
  if (active && (!study.protocolReviewed || !study.contact.trim() || !study.retentionPolicy.trim() || !study.training || !study.trials.length)) throw Error('Estudio activo incompleto: falta revisión del protocolo, contacto, conservación de datos, práctica o fragmentos.');
  if (study.protocol.trialsPerSession && study.protocol.trialsPerSession > study.trials.length) throw Error('trialsPerSession supera el número de fragmentos disponibles.');
  const uniqueFiles = new Map();
  const all = [study.training, ...study.trials].filter(Boolean);
  const ids = all.map(t => t.id);
  if (new Set(ids).size !== ids.length) throw Error('Los identificadores de fragmento deben ser únicos.');
  for (const t of all) {
    if (new Set(t.conditions.map(c => c.id)).size !== t.conditions.length || t.conditions.some(c => c.id === 'reference')) throw Error('Identificadores de condición duplicados o reservados.');
    for (const role of ['anchor35', 'anchor70']) if (t.conditions.filter(c => c.role === role).length !== 1) throw Error(`Falta un ancla única ${role} en ${t.id}.`);
    if (!t.conditions.some(c => c.role === 'codec')) throw Error('Falta una condición de códec.');
    const ref = await inspectWav(await safeAudioPath(audioRoot, t.reference));
    if (ref.duration < study.minListenSeconds || ref.duration > 12) throw Error(`Duración no admitida en ${t.id}: mínimo de escucha–12 s.`);
    t.duration = ref.duration;
    t.audio = ref; uniqueFiles.set(t.reference, ref.sizeBytes);
    warnings.push(...agreementWarnings(`${t.id}/referencia (${t.reference})`, ref, true));
    for (const c of t.conditions) {
      const info = await inspectWav(await safeAudioPath(audioRoot, c.file));
      if (info.frames !== ref.frames || info.sampleRate !== ref.sampleRate || info.channels !== ref.channels) throw Error(`Duración, canales o frecuencia diferentes: ${t.id}/${c.id}.`);
      if (info.encoding !== ref.encoding || info.bits !== ref.bits) throw Error(`Todas las versiones deben usar la misma codificación PCM/float y profundidad: ${t.id}/${c.id}.`);
      c.audio = info; uniqueFiles.set(c.file, info.sizeBytes);
      if (c.file !== t.reference) warnings.push(...agreementWarnings(`${t.id}/${c.id} (${c.file})`, info, false));
    }
  }
  if ([...uniqueFiles.values()].reduce((n, size) => n + size, 0) > 512 * 1024 * 1024) throw Error('El conjunto de WAV supera 512 MiB.');
  study.manifestSha256 = createHash('sha256').update(JSON.stringify(study)).digest('hex');
  Object.defineProperty(study, 'warnings', { value: [...new Set(warnings)] });
  return study;
}

export function assignTrial(t, draw = randomInt, rotation = null) {
  let conditions = [...t.conditions, { id: 'reference', label: 'Referencia oculta', role: 'hiddenReference', file: t.reference, audio: t.audio }];
  if (rotation === null) conditions = shuffle(conditions, draw); else { const offset = rotation % conditions.length; conditions = [...conditions.slice(offset), ...conditions.slice(0, offset)]; }
  return { id: t.id, title: t.title, category: t.category, duration: t.duration, audio: t.audio, reference: { token: randomUUID(), file: t.reference, audio: t.audio }, conditions: conditions.map((c, i) => ({ ...c, token: randomUUID(), alias: String.fromCharCode(65 + i) })) };
}

export function createAssignment(study, { seed = randomBytes(16).toString('hex'), ordinal = 0 } = {}) {
  const protocol = study.protocol || defaults, draw = seededInt(seed);
  let trials = protocol.randomization === 'latin' ? [...study.trials.slice(ordinal % study.trials.length), ...study.trials.slice(0, ordinal % study.trials.length)] : shuffle(study.trials, draw);
  trials = trials.slice(0, protocol.trialsPerSession || trials.length);
  return { context: { studyId: study.id, version: study.version, manifestSha256: study.manifestSha256, minListenSeconds: study.minListenSeconds, retentionPolicy: study.retentionPolicy, contact: study.contact, consentText: consentSnapshot(study), protocol, seed, ordinal }, training: assignTrial(study.training, draw), trials: trials.map(t => assignTrial(t, draw, protocol.randomization === 'latin' ? ordinal : null)) };
}

export function publicAssignment(assignment) {
  const clean = t => ({ id: t.id, title: t.title, category: t.category, duration: t.duration, sampleRate: t.audio?.sampleRate, reference: t.reference.token, conditions: t.conditions.map(c => ({ token: c.token, alias: c.alias })) });
  return { protocol: assignment.context?.protocol || defaults, training: clean(assignment.training), trials: assignment.trials.map(clean) };
}

export const profileSchema = z.object({ consent: z.literal(true), adult: z.literal(true), headphones: z.literal(true), quiet: z.literal(true), experience: z.enum(['habitual', 'musica', 'audio', 'prefiero-no-decir']), participantCode: z.string().max(64).optional(), ageRange: z.enum(['18-24','25-34','35-44','45-54','55-64','65+','prefiero-no-decir']).optional(), language: z.string().max(80).optional(), headphonesModel: z.string().max(120).optional(), environment: z.object({ viewportClass: z.enum(['compact', 'medium', 'wide']), pointer: z.enum(['coarse', 'fine', 'none']), userAgent: z.string().max(600).optional(), platform: z.string().max(100).optional(), language: z.string().max(80).optional() }).strict().optional() }).strict();
const seconds = z.number().min(0).max(7 * 86400);
export const eventSchema = z.object({ seq: z.number().int().min(0), at: z.number().min(0).max(7 * 86400), type: z.enum(['play','pause','seek','volume','region','loop','score','visibility']), token: z.string().max(64).optional(), value: z.number().optional(), end: z.number().optional() }).strict();
export const answerSchema = z.object({ trialId: z.string(), scores: z.record(z.string(), z.number().int().min(0).max(100)), listened: z.record(z.string(), seconds), referenceListened: seconds, elapsed: seconds, playCounts: z.record(z.string(), z.number().int().min(0).max(1000000)).optional(), referencePlayCount: z.number().int().min(0).max(1000000).optional(), audioContextSampleRate: z.number().int().min(8000).max(384000).optional(), coverage: z.record(z.string(), z.array(z.tuple([z.number().min(0), z.number().min(0)])).max(256)).optional(), events: z.array(eventSchema).max(500).optional(), eventsDropped: z.number().int().min(0).optional(), playback: z.object({ position: z.number().min(0), loop: z.boolean(), start: z.number().min(0), end: z.number().min(0), token: z.string().max(64) }).strict().optional() }).strict();
const submission = z.object({ revision: z.number().int().min(0).optional(), training: answerSchema.optional(), answers: z.array(answerSchema).min(1).max(12) }).strict();

export function validateAnswer(a, t, minSeconds, protocol = defaults, complete = true) {
  if (a.trialId !== t.id) throw Error('El fragmento no corresponde a esta sesión.');
  const tokens = t.conditions.map(c => c.token), audioTokens = [t.reference.token, ...tokens];
  for (const k of ['scores', 'listened', 'playCounts']) {
    if (!a[k]) continue;
    if (Object.keys(a[k]).some(token => !tokens.includes(token)) || (complete && tokens.some(token => !(token in a[k])))) throw Error('Hay versiones sin evaluar o respuestas ajenas a la sesión.');
  }
  for (const [token, ranges] of Object.entries(a.coverage || {})) if (!audioTokens.includes(token) || ranges.some(([x, y]) => x > y || y > t.duration + 0.001)) throw Error('Cobertura de escucha inválida.');
  if (a.events?.some((e, i) => (e.token && !audioTokens.includes(e.token)) || (i && e.seq <= a.events[i-1].seq))) throw Error('Registro de eventos inválido.');
  if (a.playback && (!audioTokens.includes(a.playback.token) || a.playback.position > t.duration || a.playback.end > t.duration || a.playback.end - a.playback.start < 0.5)) throw Error('Estado del reproductor inválido.');
  if (!complete) return a;
  if (a.referenceListened < minSeconds || tokens.some(token => a.listened[token] < minSeconds)) throw Error('Escucha el original y todas las versiones antes de enviar.');
  if (a.elapsed < minSeconds * (tokens.length + 1)) throw Error('El tiempo de escucha registrado no es suficiente.');
  if (protocol.require100 && !Object.values(a.scores).includes(100)) throw Error('El protocolo requiere al menos una puntuación de 100.');
  if (protocol.listenMode === 'full' && audioTokens.some(token => coveredSeconds(a.coverage?.[token]) < t.duration - 0.02)) throw Error('El protocolo requiere cubrir el fragmento completo en cada versión y en el original.');
  return a;
}
export function validateSubmission(payload, assignment, minSeconds, trainingCompleted = false) {
  const parsed = submission.parse(payload), protocol = assignment.context?.protocol || defaults;
  if (parsed.training) validateAnswer(parsed.training, assignment.training, minSeconds, protocol);
  else if (protocol.storeTraining || !trainingCompleted) throw Error('Falta completar la práctica.');
  if (parsed.answers.length !== assignment.trials.length) throw Error('Faltan fragmentos.');
  parsed.answers.forEach((a, i) => validateAnswer(a, assignment.trials[i], minSeconds, protocol));
  return parsed;
}

export function csvCell(value) { const s = String(value ?? ''); return '"' + (/^[=+\-@\t\r]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"'; }
