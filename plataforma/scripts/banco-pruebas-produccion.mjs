// Banco de pruebas contra la convocatoria desplegada (producción o local).
// Comprueba, de punta a punta, que lo que recibirá cada oyente es exactamente el paquete de estímulos
// verificado y que la configuración cubre todo lo que la tesis evalúa (O.E.3).
//
// Uso:
//   node --env-file=.env.railway scripts/banco-pruebas-produccion.mjs <carpeta-paquete-servidor> [--enviar] [--prefijo v1b-20261117]
//   <carpeta-paquete-servidor> contiene HUELLAS.sha256 (rutas tal como están en AUDIO_ROOT) y
//   condiciones_paquete.csv (del paquete entregado; rutas sin prefijo).
//   --enviar: además completa una sesión de prueba (espera el tiempo mínimo de escucha, ~5 min), la envía
//   con la referencia oculta puntuada baja a propósito, para que el filtro de calidad la excluya del
//   análisis, y comprueba la exportación (§6.2.4). Sin --enviar solo crea sesiones incompletas.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const args = process.argv.slice(2);
const packageDir = args.find(a => !a.startsWith('--'));
const send = args.includes('--enviar');
const prefix = (args[args.indexOf('--prefijo') + 1] && args.includes('--prefijo')) ? args[args.indexOf('--prefijo') + 1].replace(/\/$/, '') + '/' : '';
const base = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const token = process.env.ADMIN_TOKEN || '';
const expectedVersion = process.env.EXPECTED_VERSION || 'v1b-20261117';
// Fragmentos esperados (EXPECTED_TRIALS=f01,f02,…); por defecto los 12 del paquete. EXPECTED_VOICE: cuántos son de voz.
const expectedTrials = (process.env.EXPECTED_TRIALS || Array.from({ length: 12 }, (_, i) => `f${String(i + 1).padStart(2, '0')}`).join(',')).split(',');
const N = expectedTrials.length, expectedVoice = Number(process.env.EXPECTED_VOICE || 6);
if (!packageDir || !base || token.length < 32) { console.error('Uso: ADMIN_TOKEN=… PUBLIC_URL=… node scripts/banco-pruebas-produccion.mjs <carpeta> [--enviar] [--prefijo vX]'); process.exit(2); }

const SYSTEMS = ['3c', '3c-post', 'encodec-24k', 'dac-24k', 'opus', 'mp3-lame', 'he-aac'];
const LOW = { '3c': 6, '3c-post': 6, 'encodec-24k': 6, 'dac-24k': 6, opus: 6, 'mp3-lame': 16, 'he-aac': 16 };
const HIGH = { '3c': 12, '3c-post': 12, 'encodec-24k': 12, 'dac-24k': 12, opus: 12, 'mp3-lame': 24, 'he-aac': 24 };
const MARK = 'BANCO-DE-PRUEBAS (sesion de verificacion: excluir del analisis)';

const results = [];
let section = '';
function check(name, ok, detail = '') { results.push({ section, name, ok: !!ok, detail }); console.log(`${ok ? 'OK  ' : 'FALLA'} ${name}${detail ? ' · ' + detail : ''}`); }
function head(title) { section = title; console.log(`\n== ${title}`); }
const sha = b => createHash('sha256').update(b).digest('hex');
async function api(url, init = {}, auth) {
  const res = await fetch(base + url, { ...init, headers: { ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...(init.headers || {}) } });
  const text = await res.text(); let body; try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body, headers: res.headers };
}
const json = (url, method, data, auth) => api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }, auth);

// --- Paquete de referencia ---------------------------------------------------------------------
const huellasText = await fs.readFile(path.join(packageDir, 'HUELLAS.sha256'), 'utf8');
// Un mismo extracto aparece en los dos niveles (f0N y f0N+6), así que original y anclas se repiten byte a byte:
// una huella puede corresponder a varias rutas.
const hashToPaths = new Map(), pathToHash = new Map();
for (const line of huellasText.split(/\r?\n/)) { const m = line.match(/^([0-9a-f]{64})  (.+)$/); if (m) { hashToPaths.set(m[1], [...(hashToPaths.get(m[1]) || []), m[2]]); pathToHash.set(m[2], m[1]); } }
const hashToPath = { has: h => hashToPaths.has(h), size: hashToPaths.size };
const pathFor = (h, trialId) => (hashToPaths.get(h) || []).find(p => p.startsWith(`${prefix}${trialId}/`)) || (hashToPaths.get(h) || [])[0];
const condCsv = await fs.readFile(path.join(packageDir, 'condiciones_paquete.csv'), 'utf8');
const [header, ...rows] = condCsv.trim().split(/\r?\n/);
const cols = header.split(',');
const col = n => cols.indexOf(n);
const pathInfo = new Map(); // ruta con prefijo -> { system, role, kbps, fragmento }
for (const row of rows) {
  const cells = []; let cur = '', q = false;
  for (const ch of row) { if (ch === '"') q = !q; else if (ch === ',' && !q) { cells.push(cur); cur = ''; } else cur += ch; } cells.push(cur);
  pathInfo.set(prefix + cells[col('archivo')], { system: cells[col('system_id')], role: cells[col('rol')], kbps: Number(cells[col('kbps_nominal')]) || null, fragmento: cells[col('fragmento')] });
}
console.log(`Paquete: ${hashToPath.size} huellas, ${pathInfo.size} condiciones descritas, prefijo "${prefix || '(ninguno)'}"`);

function parseWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  let p = 12, fmt = null, data = null, chunks = [];
  while (p + 8 <= buf.length) {
    const id = buf.toString('ascii', p, p + 4), size = buf.readUInt32LE(p + 4); chunks.push(id);
    if (id === 'fmt ') fmt = { encoding: buf.readUInt16LE(p + 8), channels: buf.readUInt16LE(p + 10), sampleRate: buf.readUInt32LE(p + 12), bits: buf.readUInt16LE(p + 22) };
    if (id === 'data') data = size;
    p += 8 + size + (size % 2);
  }
  if (!fmt || data == null) return null;
  return { ...fmt, frames: data / (fmt.channels * fmt.bits / 8), chunks };
}

// --- 1. Servidor y convocatoria -----------------------------------------------------------------
head('1. Servidor y convocatoria pública');
const health = await api('/api/health');
check('Servidor responde y la base de datos contesta', health.status === 200 && health.body.ok === true, JSON.stringify(health.body));
check('Dominio público con HTTPS', base.startsWith('https://'), base);
const study = (await api('/api/study')).body;
check('Convocatoria activa y disponible para oyentes', study.status === 'active' && study.available === true);
check(`Versión de la convocatoria = ${expectedVersion}`, study.version === expectedVersion, study.version);
check(`${N} fragmentos por sesión (trialsPerSession = null)`, study.count === N && study.protocol.trialsPerSession === null);
check('Escucha mínima por versión = 2 s', study.minListenSeconds === 2);
check('Protocolo: listenMode minimum, require100 false, storeTraining true', study.protocol.listenMode === 'minimum' && study.protocol.require100 === false && study.protocol.storeTraining === true);
check('Acceso abierto (sin código) para difusión masiva', study.protocol.accessMode === 'open');
check('Aleatorización shuffle (fragmentos y versiones barajados por sesión)', study.protocol.randomization === 'shuffle');
check('Filtro de calidad BS.1534-3 declarado: referencia oculta ≥ 90 en al menos 85 % de los fragmentos', study.protocol.quality?.enabled === true && study.protocol.quality.referenceMinimum === 90 && study.protocol.quality.maximumLowFraction === 0.15);
check('Conservación: 365 días y política escrita', study.protocol.retentionDays === 365 && (study.retentionPolicy || '').length > 40);
check('Contacto institucional sin correos personales', (study.contact || '').length > 20 && !/@/.test(study.contact));
check('Consentimiento informado presente (≥ 300 caracteres) y versión 1', (study.consentText || '').length >= 300 && study.consentVersion === '1');

// --- 2. Manifiesto cargado ----------------------------------------------------------------------
head('2. Manifiesto activo (lo que define qué se evalúa)');
const cfg = (await api('/api/admin/config', {}, token)).body;
const c = cfg.configuration;
check('Protocolo marcado como revisado (protocolReviewed)', c.protocolReviewed === true);
check('Práctica presente, con 9 condiciones', c.training && c.training.conditions.length === 9);
check(`${N} fragmentos de evaluación: ${expectedTrials.join(' ')}`, c.trials.length === N && c.trials.map(t => t.id).join() === expectedTrials.join());
check('Títulos neutros ("Fragmento N") y categorías Voz/Música', c.trials.every(t => t.title === `Fragmento ${Number(t.id.slice(1))}` && ['Voz', 'Música'].includes(t.category)));
const voz = c.trials.filter(t => t.category === 'Voz').length;
check(`Reparto esperado: ${expectedVoice} voz / ${N - expectedVoice} música`, voz === expectedVoice, `${voz} voz, ${c.trials.length - voz} música`);
let anchorsOk = true, systemsOk = true, bitratesOk = true, pathsOk = true, postOk = true;
for (const [i, t] of [c.training, ...c.trials].entries()) {
  const isTrial = i > 0, idx = isTrial ? Number(t.id.slice(1)) : 0; // número del fragmento
  const a35 = t.conditions.filter(x => x.role === 'anchor35').length, a70 = t.conditions.filter(x => x.role === 'anchor70').length;
  const codecs = t.conditions.filter(x => x.role === 'codec');
  if (a35 !== 1 || a70 !== 1 || codecs.length !== 7) anchorsOk = false;
  const ids = codecs.map(x => x.systemId).sort().join();
  if (ids !== [...SYSTEMS].sort().join()) systemsOk = false;
  const level = !isTrial || idx <= 6 ? LOW : HIGH;
  if (!codecs.every(x => x.bitrate === level[x.systemId])) bitratesOk = false;
  for (const f of [t.reference, ...t.conditions.map(x => x.file)]) if (!f.startsWith(prefix) || !pathToHash.has(f)) pathsOk = false;
  if (!(codecs.some(x => x.systemId === '3c') && codecs.some(x => x.systemId === '3c-post'))) postOk = false;
}
check('Cada pantalla: 7 códecs + ancla 3,5 kHz + ancla 7 kHz (9 declaradas, 10 con la referencia oculta)', anchorsOk);
check(`Los 7 sistemas de la tesis en todas las pantallas: ${SYSTEMS.join(', ')}`, systemsOk);
check('Nivel bajo en f01–f06 (6 kbps; MP3/AAC 16) y nivel alto en f07–f12 (12 kbps; MP3/AAC 24)', bitratesOk);
check('3c con y sin post-filtro en cada pantalla (misma trama .cod, solo cambia el decodificador)', postOk);
check('Todas las rutas del manifiesto están en HUELLAS.sha256 y llevan la carpeta de versión', pathsOk);
const byId = Object.fromEntries(c.trials.map(t => [t.id, t]));
const sameExtract = c.trials.every(t => { const n = Number(t.id.slice(1)); const pair = byId[`f${String(n <= 6 ? n + 6 : n - 6).padStart(2, '0')}`]; return pair && pair.category === t.category; });
check('Cada extracto aparece en los dos niveles (f0N y f0N+6 presentes y de la misma categoría)', sameExtract);

// --- 3. Integridad del audio en el servidor ------------------------------------------------------
head('3. Integridad de los audios en el volumen del servidor');
const verify = await json('/api/admin/audio/verify', 'POST', { checksums: huellasText }, token);
check(`sha256sum -c en AUDIO_ROOT: ${verify.body.checked} comprobadas, ${verify.body.failed} fallidas`, verify.status === 200 && verify.body.ok && verify.body.checked === 130);
const validate = await json('/api/admin/config/validate', 'POST', c, token);
check('El manifiesto activo valida contra los WAV cargados sin avisos', validate.status === 200 && validate.body.valid && (validate.body.warnings || []).length === 0, `${validate.body.files} WAV`);

// --- 4. Sesión real: lo que recibe un oyente ------------------------------------------------------
head('4. Sesión real creada por la API: anonimato y entrega de audio');
const profile = { consent: true, adult: true, headphones: true, quiet: true, experience: 'audio', headphonesModel: MARK, environment: { viewportClass: 'wide', pointer: 'fine', userAgent: 'banco-pruebas/1.0', platform: 'node', language: 'es' } };
const bad = await json('/api/sessions', 'POST', { ...profile, consent: false });
check('Sin consentimiento no se crea sesión (422)', bad.status === 422);
const created = await json('/api/sessions', 'POST', profile);
check('Se crea una sesión con acceso abierto (201)', created.status === 201, `estado ${created.status}`);
const s = created.body; const createdAt = Date.now();
const screens = [s.training, ...s.trials];
check(`La sesión trae práctica + ${N} fragmentos`, s.training && s.trials.length === N);
check('Cada pantalla trae 10 versiones (9 declaradas + referencia oculta) con letras A–J únicas', screens.every(t => t.conditions.length === 10 && new Set(t.conditions.map(x => x.alias)).size === 10 && t.conditions.every(x => /^[A-J]$/.test(x.alias))));
// Solo palabras con letras fuera de a-f: los tokens son hexadecimales y contendrían 'aac', 'dac' o '3c' por azar.
const leak = JSON.stringify(s).match(/systemId|"label"|"file"|\.wav|kbps|encodec|opus|mp3|lame|he-aac|ancla|anchor|bitrate|post-filtro/i);
check('El navegador no recibe sistema, bitrate, etiqueta ni ruta de archivo', !leak, leak ? `fuga: ${leak[0]}` : 'solo tokens y letras');
check('Los fragmentos llegan barajados (el orden no es el del manifiesto)', s.trials.map(t => t.id).join() !== c.trials.map(t => t.id).join(), s.trials.map(t => t.id).join(' '));
const auth = s.accessKey;
check('Sin clave de sesión el servidor niega el acceso (401)', (await api(`/api/sessions/${s.id}`)).status === 401);
check('Con una clave falsa también (401)', (await api(`/api/sessions/${s.id}`, {}, 'f'.repeat(64))).status === 401);
check('Un token de audio que no pertenece a la sesión da 404', (await api(`/api/sessions/${s.id}/audio/${'0'.repeat(32)}`, {}, auth)).status === 404);

const audioInfo = new Map(); // token -> {hash, wav, path}
let downloads = 0, headersOk = true, wavOk = true, inHuellas = true;
for (const t of screens) {
  const tokens = [t.reference, ...t.conditions.map(x => x.token)];
  for (let i = 0; i < tokens.length; i += 4) {
    await Promise.all(tokens.slice(i, i + 4).map(async tk => {
      const res = await fetch(`${base}/api/sessions/${s.id}/audio/${tk}`, { headers: { Authorization: `Bearer ${auth}` } });
      const buf = Buffer.from(await res.arrayBuffer());
      if (res.status !== 200) { headersOk = false; return; }
      downloads++;
      if (res.headers.get('etag') || res.headers.get('last-modified') || !/no-store/.test(res.headers.get('cache-control') || '') || !/audio\/wav/.test(res.headers.get('content-type') || '')) headersOk = false;
      const h = sha(buf), wav = parseWav(buf);
      if (!wav || wav.sampleRate !== 48000 || wav.channels !== 1 || wav.bits !== 16 || wav.encoding !== 1 || wav.chunks.some(id => !['fmt ', 'data'].includes(id))) wavOk = false;
      if (!hashToPath.has(h)) inHuellas = false;
      audioInfo.set(tk, { hash: h, wav, path: pathFor(h, t.id) });
    }));
  }
}
check(`Descarga de los ${screens.length * 11} audios de la sesión (200)`, downloads === screens.length * 11, `${downloads} descargados`);
check('Cabeceras: audio/wav, sin ETag ni Last-Modified, Cache-Control no-store', headersOk);
check('Todos los WAV: PCM 16 bits, mono, 48 000 Hz, solo bloques fmt y data (§3.1)', wavOk);
check('Cada audio entregado coincide byte a byte con una huella del paquete', inHuellas);
let hiddenOk = true, mappingOk = true, framesOk = true, durationOk = true, coverageOk = true;
const hiddenToken = new Map();
for (const t of screens) {
  const ref = audioInfo.get(t.reference); const conds = t.conditions.map(x => audioInfo.get(x.token));
  const hidden = conds.filter(x => x.hash === ref.hash);
  if (hidden.length !== 1) hiddenOk = false; else hiddenToken.set(t.id, t.conditions[conds.indexOf(hidden[0])].token);
  const expectedHashes = new Set([...pathToHash].filter(([p]) => p.startsWith(`${prefix}${t.id}/`)).map(([, h]) => h));
  const gotHashes = new Set([ref.hash, ...conds.map(x => x.hash)]);
  if (expectedHashes.size !== 10 || [...expectedHashes].some(h => !gotHashes.has(h)) || gotHashes.size !== 10) mappingOk = false;
  if (![ref, ...conds].every(x => x.wav.frames === ref.wav.frames)) framesOk = false;
  const dur = ref.wav.frames / 48000; if (dur < 8 || dur > 10.01) durationOk = false;
  const systems = conds.map(x => pathInfo.get(x.path)).filter(Boolean);
  const got = new Set(systems.map(x => x.role === 'codec' ? x.system : x.role));
  if (!SYSTEMS.every(sy => got.has(sy)) || !got.has('anchor35') && !got.has('anchor-35') && !got.has('anchor35')) { if (![...got].some(r => /35/.test(r)) || ![...got].some(r => /70/.test(r))) coverageOk = false; else if (!SYSTEMS.every(sy => got.has(sy))) coverageOk = false; }
}
check('En cada pantalla exactamente una versión es la referencia oculta (idéntica al original)', hiddenOk);
check('Las 10 versiones de cada pantalla son exactamente los 10 archivos de ese fragmento del paquete (ni uno más, ni uno menos, ni de otro fragmento)', mappingOk);
check('Misma longitud en muestras dentro de cada fragmento (sin saltos al cambiar de versión)', framesOk);
check('Duración de cada fragmento entre 8 y 10 s', durationOk);
check('Cobertura por pantalla según condiciones_paquete.csv: los 7 sistemas y las 2 anclas', coverageOk);

// --- 5. Aleatorización entre sesiones -----------------------------------------------------------
head('5. Aleatorización entre oyentes');
const second = (await json('/api/sessions', 'POST', profile)).body;
const order1 = s.trials.map(t => t.id).join(), order2 = second.trials.map(t => t.id).join();
check('Dos sesiones reciben órdenes de fragmentos distintos', order1 !== order2, `${order1} | ${order2}`);
check('Los tokens de audio son distintos en cada sesión (no se pueden compartir ni reutilizar)', s.training.reference !== second.training.reference);

// --- 6. Envío: guardas del servidor y, con --enviar, sesión completa ---------------------------------
head('6. Guardas de envío' + (send ? ' y sesión de prueba completa' : ''));
check('Exportación sin clave de administrador: 401', (await api('/api/admin/export?format=bundle')).status === 401);
check('Configuración sin clave de administrador: 401', (await api('/api/admin/config')).status === 401);
check('Un envío vacío se rechaza (422)', (await json(`/api/sessions/${s.id}/responses`, 'POST', {}, auth)).status === 422);
function answer(t, hiddenScore) {
  const scores = {}, listened = {}, playCounts = {};
  for (const x of t.conditions) {
    const info = pathInfo.get(audioInfo.get(x.token).path) || {};
    scores[x.token] = x.token === hiddenToken.get(t.id) ? hiddenScore : info.role === 'anchor35' ? 15 : info.role === 'anchor70' ? 40 : 70;
    listened[x.token] = 2.6; playCounts[x.token] = 1;
  }
  return { trialId: t.id, scores, listened, referenceListened: 3.1, elapsed: 26, playCounts, referencePlayCount: 1, audioContextSampleRate: 48000 };
}
const payload = { training: answer(s.training, 100), answers: s.trials.map(t => answer(t, 55)) };
const early = await json(`/api/sessions/${s.id}/responses`, 'POST', payload, auth);
check('Un envío antes del tiempo mínimo de escucha se rechaza (422)', early.status === 422, early.body?.error || '');
const training = await json(`/api/sessions/${s.id}/training`, 'POST', payload.training, auth);
check('La práctica se valida y se registra (práctica completada)', training.status === 200 && training.body.completed === true);
if (send) {
  const required = screens.reduce((n, t) => n + (t.conditions.length + 1) * study.minListenSeconds, 0) + 8;
  const waitMs = Math.max(0, createdAt + required * 1000 - Date.now());
  console.log(`Esperando ${Math.ceil(waitMs / 1000)} s para cumplir el tiempo mínimo de escucha (${required - 8} s)…`);
  await new Promise(r => setTimeout(r, waitMs));
  const sent = await json(`/api/sessions/${s.id}/responses`, 'POST', payload, auth);
  check('Envío completo aceptado (201) con recibo', sent.status === 201 && sent.body.receipt, sent.body?.error || sent.body?.receipt);
  const again = await json(`/api/sessions/${s.id}/responses`, 'POST', payload, auth);
  check('Reenviar devuelve el mismo recibo (sin duplicar respuestas)', again.body?.receipt === sent.body?.receipt);
  const bundle = (await api('/api/admin/export?format=bundle', {}, token)).body;
  const row = bundle.tables.sessions.find(r => r.session_id === s.id);
  check('Exportación bundle 3.0 con las cinco tablas', bundle.export_version === '3.0' && ['sessions', 'trials', 'conditions', 'ratings', 'events'].every(k => Array.isArray(bundle.tables[k])));
  check('La sesión de prueba aparece como complete, versión v1b y con marca BANCO-DE-PRUEBAS', row && row.status === 'complete' && row.study_version === expectedVersion && row.headphones_model === MARK);
  check(`El filtro de calidad la excluye del análisis (referencia oculta < 90 en ${N} de ${N})`, row && row.analysis_included === false && row.exclusion_reason === 'hidden_reference_policy' && row.hidden_reference_low_count === N, `${row?.exclusion_reason} · bajas ${row?.hidden_reference_low_count}`);
  const ratings = bundle.tables.ratings.filter(r => r.session_id === s.id);
  check(`${N * 10} puntuaciones de evaluación (${N} × 10) y ninguna de la práctica`, ratings.length === N * 10 && ratings.every(r => r.trial_id !== 'practica'));
  check('Cada puntuación lleva system_id, rol y bitrate para el análisis', ratings.every(r => r.system_id && r.role && (r.role !== 'codec' || r.bitrate_kbps > 0)));
  const conds = bundle.tables.conditions.filter(r => r.study_version === expectedVersion);
  check('condiciones.csv: todas las source_sha256 están en HUELLAS.sha256 (§6.2.4)', conds.length > 0 && conds.every(r => hashToPath.has(r.source_sha256)), `${conds.length} filas`);
  const trials = bundle.tables.trials.filter(r => r.session_id === s.id && r.phase === 'evaluation');
  check('fragmentos.csv: audio_context_sample_rate_hz = 48000 y browser_resampled = false', trials.length === N && trials.every(r => r.audio_context_sample_rate_hz === 48000 && r.browser_resampled === false));
  check('Anclas identificables en fragmentos.csv (anchor35_score, anchor70_score)', trials.every(r => r.anchor35_score === 15 && r.anchor70_score === 40));
  check('manifest_sha256 único para toda la versión', new Set(bundle.tables.sessions.filter(r => r.study_version === expectedVersion).map(r => r.manifest_sha256)).size === 1);
  const progress = await json(`/api/sessions/${s.id}/progress`, 'PUT', { revision: 0, stage: 'compare', index: 0, answers: [], volume: 50, savedAt: Date.now() }, auth);
  check('Tras enviar, la sesión queda cerrada a cambios (409)', progress.status === 409, `estado ${progress.status}`);
}

// --- Resumen --------------------------------------------------------------------------------------
const failed = results.filter(r => !r.ok);
console.log(`\nRESULTADO: ${results.length - failed.length} de ${results.length} comprobaciones en verde${failed.length ? `; FALLAN ${failed.length}` : ''}.`);
for (const f of failed) console.log(`  FALLA · ${f.section} · ${f.name} ${f.detail}`);
console.log(`Sesiones de prueba creadas: ${s.id}${send ? ' (completa, excluida por filtro)' : ' (incompleta)'}, ${second.id} (incompleta). Marca: "${MARK}".`);
process.exit(failed.length ? 1 : 0);
