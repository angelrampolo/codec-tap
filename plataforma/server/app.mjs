import express from 'express';
import path from 'node:path';
import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { profileSchema, createAssignment, publicAssignment, validateSubmission, safeAudioPath, readAudio, answerSchema, validateAnswer } from './study.mjs';
import { defaults, consentSnapshot } from './protocol.mjs';
import { parseProgress } from './progress.mjs';
import { managementRoutes } from './management.mjs';
import { buildAnalysisBundle, dictionary, tableCsv } from './analysis.mjs';
import { evaluacionRoutes } from './evaluacion.mjs';
import { codecRoutes } from './codec.mjs';

const hash = s => createHash('sha256').update(s).digest('hex');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createApp({ study, db = null, audioRoot, distRoot, adminToken = '', publicUrl = '', trustProxy = false, studyFile = '' }) {
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  const matchesStudy = s => s.study_version === study.version && (!s.assignment.context?.manifestSha256 || s.assignment.context.manifestSha256 === study.manifestSha256) && (!s.assignment.context?.studyId || s.assignment.context.studyId === study.id);
  if (trustProxy) app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'microphone=(), camera=(), geolocation=()', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });
    next();
  });
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use(express.json({ limit: '4mb' }));
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (req.method !== 'GET' && origin && origin !== (publicUrl ? new URL(publicUrl).origin : `${req.protocol}://${req.get('host')}`)) return res.status(403).json({ error: 'Origen no permitido.' });
    next();
  });
  const limits = new Map();
  const isAdmin = req => { const got = (req.get('authorization') || '').replace(/^Bearer /, ''); return adminToken.length >= 32 && timingSafeEqual(Buffer.from(hash(got)), Buffer.from(hash(adminToken))); };
  const rateLimit = (req, res, next) => {
    // A valid admin key is not throttled (package upload sends ~130 files); wrong keys still count.
    if (isAdmin(req)) return next();
    const now = Date.now();
    for (const [key, val] of limits) if (val.until < now) limits.delete(key);
    const key = req.ip; const entry = limits.get(key) || { count: 0, until: now + 60_000 };
    if (++entry.count > 30 || limits.size > 10000) return res.status(429).json({ error: 'Espera un minuto antes de volver a intentarlo.' });
    limits.set(key, entry); next();
  };
  const authenticate = (req, res, next) => { const got = (req.get('authorization') || '').replace(/^Bearer /, ''); if (adminToken.length < 32 || !timingSafeEqual(Buffer.from(hash(got)), Buffer.from(hash(adminToken)))) return res.status(401).json({ error: 'Acceso no autorizado.' }); next(); };
  managementRoutes(app, { study, db, audioRoot, studyFile, publicUrl, authenticate, rateLimit });
  app.get('/api/health', async (_req, res) => {
    try { if (db) await db.query('SELECT 1'); res.json({ ok: true, mode: study.status }); }
    catch { res.status(503).json({ ok: false }); }
  });
  app.get('/api/study', (_req, res) => res.json({ id: study.id, version: study.version, title: study.title, status: study.status, available: study.status === 'active' && !!db, contact: study.contact, retentionPolicy: study.retentionPolicy, consentVersion: study.consentVersion, count: study.protocol?.trialsPerSession || study.trials.length, protocol: study.protocol || defaults, consentText: consentSnapshot(study), minListenSeconds: study.minListenSeconds }));
  app.post('/api/sessions', rateLimit, async (req, res) => {
    if (study.status !== 'active' || !db) return res.status(409).json({ error: 'El estudio aún no está abierto. Puedes explorar la demostración.' });
    const { participantCode, ...profile } = profileSchema.parse(req.body);
    const snapshot = structuredClone(study);
    let participantHash = null;
    if (snapshot.protocol?.accessMode === 'invitation') {
      participantHash = hash((participantCode || '').trim().toUpperCase());
      const invitation = await db.query('SELECT code_hash FROM listening_invitations WHERE study_id=$1 AND study_version=$2 AND code_hash=$3', [snapshot.id, snapshot.version, participantHash]);
      if (!invitation.rows.length) return res.status(403).json({ error: 'El código de participación no es válido para esta convocatoria.' });
    }
    const ordinal = Number((await db.query("SELECT nextval('listening_assignment_ordinal') AS ordinal")).rows[0].ordinal) - 1;
    const id = randomUUID(), accessKey = randomBytes(32).toString('hex'), assignment = createAssignment(snapshot, { ordinal });
    const deleteAfter = snapshot.protocol?.retentionDays ? new Date(Date.now() + snapshot.protocol.retentionDays * 86400000).toISOString() : null;
    const inserted = await db.query('INSERT INTO listening_sessions (id, access_hash, study_version, consent_version, profile, assignment, study_id, participant_hash, delete_after) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id', [id, hash(accessKey), snapshot.version, snapshot.consentVersion, profile, assignment, snapshot.id, participantHash, deleteAfter]);
    if (!inserted.rows.length) return res.status(409).json({ error: 'Este código ya inició una sesión. Usa su código de recuperación para continuar.' });
    if (participantHash) await db.query('DELETE FROM listening_invitations WHERE study_id=$1 AND study_version=$2 AND code_hash=$3', [snapshot.id, snapshot.version, participantHash]);
    res.status(201).json({ id, accessKey, version: snapshot.version, studyId: snapshot.id, progressRevision: 0, trainingCompleted: false, ...publicAssignment(assignment) });
  });
  async function session(req, res, next) {
    if (!db || !uuid.test(req.params.id)) return res.status(404).json({ error: 'Sesión no disponible.' });
    const token = (req.get('authorization') || '').replace(/^Bearer /, '');
    if (!/^[a-f0-9]{64}$/.test(token)) return res.status(401).json({ error: 'Sesión no válida.' });
    const result = await db.query('SELECT * FROM listening_sessions WHERE id=$1 AND access_hash=$2 AND expires_at > now() AND (delete_after IS NULL OR delete_after > now())', [req.params.id, hash(token)]);
    if (!result.rows[0]) return res.status(401).json({ error: 'La sesión ha caducado. Vuelve al inicio.' });
    req.studySession = result.rows[0]; next();
  }
  app.get('/api/sessions/:id', session, async (req, res) => {
    const result = await db.query('SELECT id FROM listening_responses WHERE session_id=$1', [req.params.id]);
    res.json({ id: req.params.id, version: req.studySession.study_version, studyId: req.studySession.assignment.context?.studyId, receipt: result.rows[0]?.id, progress: req.studySession.progress, progressRevision: req.studySession.progress_revision, trainingCompleted: req.studySession.training_completed, ...publicAssignment(req.studySession.assignment) });
  });
  app.put('/api/sessions/:id/progress', session, async (req, res) => {
    if (study.status !== 'active' || !matchesStudy(req.studySession)) return res.status(409).json({ error: 'La convocatoria cambió o está cerrada.' });
    let progress;
    try { progress = parseProgress(req.body, req.studySession.assignment); }
    catch { return res.status(422).json({ error: 'El avance contiene datos inválidos.' }); }
    const result = await db.query('UPDATE listening_sessions SET progress=$1, progress_revision=progress_revision+1 WHERE id=$2 AND progress_revision=$3 AND NOT EXISTS (SELECT 1 FROM listening_responses WHERE session_id=$2) RETURNING progress_revision', [progress, req.params.id, progress.revision]);
    if (!result.rows.length) return res.status(409).json({ error: 'El avance cambió en otra pestaña/dispositivo, o ya fue enviado. Recarga y retoma la sesión antes de continuar.' });
    res.json({ revision: result.rows[0].progress_revision });
  });
  app.post('/api/sessions/:id/training', session, async (req, res) => {
    if (study.status !== 'active' || !matchesStudy(req.studySession)) return res.status(409).json({ error: 'La convocatoria cambió o está cerrada.' });
    try { validateAnswer(answerSchema.parse(req.body), req.studySession.assignment.training, study.minListenSeconds, req.studySession.assignment.context?.protocol || defaults); }
    catch (error) { return res.status(422).json({ error: error.message }); }
    await db.query('UPDATE listening_sessions SET training_completed=true WHERE id=$1', [req.params.id]);
    res.json({ completed: true });
  });
  app.get('/api/sessions/:id/audio/:token', session, async (req, res) => {
    if (study.status !== 'active' || !matchesStudy(req.studySession)) return res.status(409).json({ error: 'El estudio ha cambiado. Vuelve al inicio.' });
    const a = req.studySession.assignment;
    const clips = [a.training, ...a.trials].flatMap(t => [t.reference, ...t.conditions]);
    const clip = clips.find(c => c.token === req.params.token);
    if (!clip) return res.status(404).json({ error: 'Audio no disponible.' });
    const bytes = await readAudio(await safeAudioPath(audioRoot, clip.file));
    if (!clip.audio?.sha256 || createHash('sha256').update(bytes).digest('hex') !== clip.audio.sha256) return res.status(409).json({ error: 'Los audios cambiaron después de validar el estudio. El equipo debe revisar y reiniciar la convocatoria.' });
    // Deliver exactly the bytes checked above; expose no original filename or mtime.
    res.set({ 'Content-Type': 'audio/wav', 'Cache-Control': 'private, no-store, no-transform' });
    res.send(bytes);
  });
  app.post('/api/sessions/:id/responses', rateLimit, session, async (req, res) => {
    // Idempotence survives a lost network response and a later study closure.
    const existing = await db.query('SELECT id FROM listening_responses WHERE session_id=$1', [req.params.id]);
    if (existing.rows[0]) return res.json({ receipt: existing.rows[0].id });
    if (study.status !== 'active' || !matchesStudy(req.studySession)) return res.status(409).json({ error: 'El estudio ha cambiado o está cerrado. No se guardaron respuestas nuevas.' });
    let payload;
    try { payload = validateSubmission(req.body, req.studySession.assignment, study.minListenSeconds, req.studySession.training_completed); }
    catch { return res.status(422).json({ error: 'Revisa que todas las versiones estén escuchadas y puntuadas. No se guardaron respuestas incompletas.' }); }
    const elapsed = (Date.now() - new Date(req.studySession.created_at).getTime()) / 1000;
    const required = [req.studySession.assignment.training, ...req.studySession.assignment.trials].reduce((n, t) => n + (t.conditions.length + 1) * study.minListenSeconds, 0);
    if (elapsed < required) return res.status(422).json({ error: 'La sesión no registra suficiente tiempo para completar la escucha.' });
    if (req.studySession.assignment.context?.protocol?.storeTraining === false) delete payload.training;
    const id = randomUUID(), revision = payload.revision; delete payload.revision;
    await db.query('WITH claimed AS (UPDATE listening_sessions SET progress_revision=progress_revision+1 WHERE id=$2 AND ($4::integer IS NULL OR progress_revision=$4) AND NOT EXISTS (SELECT 1 FROM listening_responses WHERE session_id=$2) RETURNING id) INSERT INTO listening_responses (id, session_id, payload) SELECT $1,id,$3 FROM claimed ON CONFLICT (session_id) DO NOTHING', [id, req.params.id, payload, revision ?? null]);
    const result = await db.query('SELECT id FROM listening_responses WHERE session_id=$1', [req.params.id]);
    if (!result.rows.length) return res.status(409).json({ error: 'El avance cambió en otra pestaña/dispositivo. Recarga para recuperar la última versión.' });
    await db.query('UPDATE listening_sessions SET progress=NULL WHERE id=$1', [req.params.id]);
    res.status(201).json({ receipt: result.rows[0].id });
  });
  app.get('/api/admin/export', rateLimit, async (req, res) => {
    const got = (req.get('authorization') || '').replace(/^Bearer /, '');
    if (adminToken.length < 32 || !timingSafeEqual(Buffer.from(hash(got)), Buffer.from(hash(adminToken)))) return res.status(401).json({ error: 'Acceso no autorizado.' });
    const format = req.query.format || 'json', table = req.query.table || 'ratings';
    if (!['json', 'csv', 'bundle', 'dictionary'].includes(format) || !Object.hasOwn(dictionary.tables, table)) return res.status(400).json({ error: 'Formato o tabla de exportación no válido.' });
    if (format === 'dictionary') return res.attachment('diccionario.json').json(dictionary);
    if (!db) return res.status(503).json({ error: 'No hay base de datos configurada.' });
    const rows = (await db.query(`SELECT s.id AS session_id, s.study_version, s.consent_version, s.profile, s.assignment, s.training_completed, s.progress_revision, s.delete_after, s.created_at AS started_at, r.id AS response_id, r.payload, r.created_at AS submitted_at FROM listening_sessions s LEFT JOIN listening_responses r ON r.session_id=s.id ORDER BY s.created_at`)).rows;
    if (format === 'json') return res.attachment('escucha-sesiones.json').json(rows);
    const bundle = buildAnalysisBundle(rows);
    res.set('X-Export-Version', bundle.export_version);
    if (format === 'bundle') return res.attachment('escucha-analisis.json').json(bundle);
    res.attachment(dictionary.tables[table].filename).type('text/csv').send(tableCsv(table, bundle.tables[table]));
  });
  // Resultados en curso, públicos y agregados (/resultados). Sesiones conservadas o del equipo: ids completos separados por coma.
  const idList = v => new Set(String(v || '').split(',').map(x => x.trim()).filter(Boolean));
  codecRoutes(app, { rateLimit });
  evaluacionRoutes(app, { study, db, rateLimit, buildAnalysisBundle, conservadas: idList(process.env.RESULTADOS_CONSERVADAS), equipo: idList(process.env.RESULTADOS_EQUIPO) });
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Ruta no disponible.' }));
  app.use(express.static(distRoot, { index: false }));
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(distRoot, 'index.html')));
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'La solicitud es demasiado grande.' });
    if (err.name === 'ZodError' || err.type === 'entity.parse.failed') return res.status(422).json({ error: 'Revisa los campos de la respuesta.' });
    // Do not log participant data, authorization headers, database URLs or query parameters.
    console.error('Fallo de solicitud:', err.code || err.name || 'Error');
    res.status(500).json({ error: 'No pudimos completar la solicitud. Tus respuestas siguen en este dispositivo; vuelve a intentarlo.' });
  });
  return app;
}
