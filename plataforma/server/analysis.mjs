import { createHash } from 'node:crypto';
import { csvCell } from './study.mjs';
import { qualityDecision, coveredSeconds } from './protocol.mjs';

export const exportVersion = '3.0';
const column = (name, type, description, unit = null) => ({ name, type, description, unit, missing: 'null en JSON; celda vacía en CSV. Nunca se imputa cero.' });
const identity = [
  column('study_id', 'string', 'Identificador del estudio; desconocido para sesiones anteriores a esta ampliación.'),
  column('study_version', 'string', 'Versión del protocolo y de los estímulos.'),
  column('manifest_sha256', 'string', 'Huella de configuración y archivos validada al arrancar el estudio.'),
];
const sessionKey = column('session_id', 'uuid', 'Sesión seudónima. No demuestra que cada sesión pertenezca a una persona diferente.');
const phase = column('phase', 'enum', 'training = práctica; evaluation = evaluación experimental.');
const trialKey = column('trial_id', 'string', 'Identificador estable del fragmento dentro de una versión.');
const status = column('status', 'enum', 'complete = envío confirmado; incomplete = sesión creada sin envío completo.');
export const dictionary = {
  export_version: exportVersion,
  conventions: { encoding: 'UTF-8 con BOM en CSV', delimiter: ',', decimal: '.', timestamps: 'ISO 8601 UTC', booleans: 'true/false', missing: 'null en JSON, vacío en CSV', score: 'Entero 0–100; 0 es una respuesta válida', exclusion: 'Ninguna automática. Las banderas son descriptivas y conservan todas las respuestas.', practice: 'No se incluye en ratings; sus indicadores están en trials y sus respuestas originales en raw-sessions.json.' },
  tables: {
    ratings: { filename: 'puntuaciones.csv', primary_key: ['session_id', 'trial_id', 'condition_id'], columns: [sessionKey, ...identity, status,
      column('response_id','uuid','Comprobante único del envío.'), trialKey, column('trial_order','integer','Posición del fragmento, empezando en 1.'),
      column('category','string','Tipo de audio definido por el investigador.'), column('condition_key','sha256','Clave para enlazar con conditions.'),
      column('condition_id','string','Identificador de condición dentro del fragmento.'), column('system_id','string','Identidad estable del sistema, sin depender de la letra visible.'),
      column('condition_label','string','Nombre del sistema o control, solo para el investigador.'), column('role','enum','codec, anchor35, anchor70 o hiddenReference.'),
      column('bitrate_kbps','number','Tasa nominal configurada para esta condición; no medida por el navegador.','kbps'), column('display_order','integer','Posición de la versión en la pantalla, desde 1.'),
      column('alias','string','Letra presentada al oyente.'), column('score','integer','Calidad indicada por el oyente, sin transformar.','0–100'),
      column('listened_seconds','number','Tiempo de reproducción acumulado de esta versión; puede incluir repeticiones. Autodeclarado por el navegador.','s'),
      column('play_count','integer','Activaciones de reproducción por el oyente; incluye reanudaciones, no vueltas automáticas del bucle. Ausente en sesiones antiguas.'),
      column('experience','enum','habitual, musica, audio o prefiero-no-decir.'), column('hidden_reference_below_90','boolean','La referencia oculta del fragmento recibió menos de 90. No implica exclusión automática.')
    ] },
    sessions: { filename: 'sesiones.csv', primary_key: ['session_id'], columns: [sessionKey, ...identity, status,
      column('response_id','uuid','Comprobante del envío completo.'), column('consent_version','string','Versión del consentimiento aceptado.'),
      column('started_at_utc','datetime','Creación de sesión en el servidor.'), column('submitted_at_utc','datetime','Primera recepción confirmada por el servidor.'),
      column('wall_seconds','number','Tiempo entre creación y envío; incluye pausas y ausencias, no solo escucha.','s'),
      column('experience','enum','Experiencia declarada opcional.'), column('adult_confirmed','boolean','Confirmación de 18 años o más.'), column('headphones_confirmed','boolean','Uso de audífonos autodeclarado; no prueba acústica.'), column('quiet_confirmed','boolean','Ambiente tranquilo autodeclarado.'),
      column('viewport_class','enum','compact <=600 px, medium <=1024 px, wide >1024 px, al iniciar. No identifica un dispositivo físico.'), column('pointer_type','enum','coarse, fine o none, al iniciar la sesión.'),
      column('trials_assigned','integer','Número de fragmentos experimentales asignados.'), column('trials_submitted','integer','Número de fragmentos experimentales en el envío recibido.'), column('ratings_submitted','integer','Cantidad de puntuaciones experimentales válidas recibidas.'), column('training_submitted','boolean','El envío incluye la práctica.'),
      column('hidden_reference_low_count','integer','Fragmentos enviados con referencia oculta inferior a 90.'), column('hidden_reference_low_fraction','number','Proporción de referencias ocultas inferiores a 90 entre las referencias evaluadas.','0–1'), column('constant_scores_trial_count','integer','Fragmentos con todas sus versiones puntuadas igual; bandera descriptiva.')
    ] },
    trials: { filename: 'fragmentos.csv', primary_key: ['session_id', 'phase', 'trial_id'], columns: [sessionKey, ...identity, phase, trialKey,
      column('trial_title','string','Título neutral del fragmento.'), column('category','string','Tipo de audio.'), column('trial_order','integer','Posición dentro de la fase, desde 1.'), column('condition_count','integer','Número de versiones, incluidos los controles ocultos.'), column('submitted','boolean','Hay respuesta recibida para este fragmento.'),
      column('duration_seconds','number','Duración del original.','s'), column('sample_rate_hz','integer','Frecuencia del WAV de referencia antes de cualquier remuestreo del navegador.','Hz'), column('channels','integer','Número de canales del original.'), column('reference_sha256','sha256','Huella del WAV original.'),
      column('elapsed_seconds','number','Tiempo de permanencia acumulado en la pantalla; incluye pausas.','s'), column('reference_listened_seconds','number','Reproducción acumulada del original explícito.','s'), column('versions_listened_seconds','number','Suma de reproducción acumulada de las versiones.','s'), column('minimum_listen_seconds','number','Umbral de interacción configurado, no prueba de atención.','s'),
      column('reference_play_count','integer','Activaciones del original; incluye reanudaciones, no vueltas del bucle.'), column('audio_context_sample_rate_hz','integer','Frecuencia real del AudioContext declarada por el navegador; no mide el DAC.','Hz'), column('browser_resampled','boolean','Frecuencia del AudioContext distinta de la del WAV; null si falta información.'),
      column('hidden_reference_score','integer','Puntuación de la copia oculta del original.','0–100'), column('hidden_reference_below_90','boolean','Referencia oculta inferior a 90.'), column('anchor35_score','integer','Puntuación del ancla de 3,5 kHz.','0–100'), column('anchor70_score','integer','Puntuación del ancla de 7 kHz.','0–100'), column('constant_scores','boolean','Todas las versiones puntuadas igual. No se descartan automáticamente.')
    ] },
    conditions: { filename: 'condiciones.csv', primary_key: ['condition_key'], columns: [column('condition_key','sha256','Identidad reproducible de condición y fragmento, independiente de la aleatorización.'), ...identity, phase, trialKey,
      column('condition_id','string','ID local de condición.'), column('system_id','string','Sistema estable entre fragmentos; por defecto, condition_id.'), column('condition_label','string','Nombre privado de la condición.'), column('role','enum','codec, anchor35, anchor70 o hiddenReference.'), column('bitrate_kbps','number','Tasa nominal declarada.','kbps'), column('source_sha256','sha256','Huella de los bytes WAV presentados para esta condición.'), column('sample_rate_hz','integer','Frecuencia del archivo WAV.','Hz'), column('channels','integer','Canales del WAV.'), column('frames','integer','Muestras por canal.'), column('duration_seconds','number','Duración del WAV.','s')
    ] }
  }
};

const eligibility = [column('analysis_included','boolean','Incluida en análisis por la política guardada al crear la sesión. Los datos crudos se conservan.'), column('exclusion_reason','string','incomplete, missing_hidden_reference o hidden_reference_policy; vacío si incluida.')];
dictionary.conventions.exclusion = 'Política opcional por estudio sobre referencia oculta; las exclusiones solo afectan análisis, nunca eliminan respuestas crudas.';
dictionary.conventions.practice = 'Práctica fuera de ratings. Si storeTraining=false solo se conserva su confirmación de finalización, sin respuestas ni eventos en servidor.';
dictionary.tables.ratings.columns.push(...eligibility, column('covered_seconds','number','Unión de tramos reproducidos con volumen positivo según el navegador. No acredita atención.','s'));
dictionary.tables.sessions.columns.push(...eligibility,
  column('age_range','string','Intervalo de edad opcional.'), column('language','string','Idioma declarado opcional.'), column('headphones_model','string','Modelo declarado opcional.'),
  column('browser_user_agent','string','Cadena userAgent declarada al iniciar.'), column('platform','string','Plataforma declarada por navegador.'), column('browser_language','string','Idioma del navegador.'),
  column('consent_text','string','Copia exacta del texto de consentimiento, contacto y conservación al crear la sesión.'), column('randomization_seed','string','Semilla privada para reproducir orden con el mismo algoritmo y manifiesto.'), column('assignment_ordinal','integer','Ordinal global de asignación del servidor; base cero.'),
  column('protocol_json','json','Reglas congeladas al iniciar, serializadas como JSON en esta columna.'), column('training_completed','boolean','Práctica validada, incluso si se descartaron sus notas.'), column('progress_revision','integer','Revisión persistida del avance.'), column('delete_after_utc','datetime','Fecha de eliminación configurada; null significa sin borrado automático.'));
dictionary.tables.trials.columns.push(column('reference_covered_seconds','number','Cobertura del original, sin sumar repeticiones.','s'), column('event_count','integer','Eventos guardados, máximo 500 por pantalla.'), column('events_dropped','integer','Eventos adicionales omitidos tras alcanzar el límite.'));
dictionary.tables.events = { filename: 'eventos.csv', primary_key: ['session_id','phase','trial_id','sequence'], columns: [sessionKey, ...identity, phase, trialKey,
  column('sequence','integer','Secuencia de evento en la pantalla; base cero.'), column('elapsed_seconds','number','Instante relativo a permanencia acumulada en pantalla.','s'), column('event_type','enum','play, pause, seek, volume, region, loop, score o visibility.'), column('alias','string','Letra visible o Original; null para eventos globales.'), column('condition_id','string','Condición privada o null para original/eventos globales.'), column('value','number','Nota 0–100, volumen 0–100, segundo de seek/inicio de región, o booleano 0/1 de loop/visibility según evento.'), column('end','number','Fin de región cuando corresponde.','s') ] };

const number = v => typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null;
const iso = v => v ? new Date(v).toISOString() : null;
const scoreFor = (a, t, role) => number(a?.scores?.[t.conditions.find(c => c.role === role)?.token]);
const lowReference = score => score === null ? null : score < 90;
const flatScores = (a, t) => {
  const scores = t.conditions.map(c => number(a?.scores?.[c.token]));
  return scores.some(s => s === null) ? null : new Set(scores).size === 1;
};

export function buildAnalysisBundle(rows, exportedAt = new Date().toISOString()) {
  const tables = { ratings: [], sessions: [], trials: [], conditions: [], events: [] }, conditions = new Map();
  for (const r of rows) {
    const context = r.assignment.context || {}, decision = qualityDecision(r);
    const inclusion = { analysis_included: decision.included, exclusion_reason: decision.reason }; 
    const ids = { study_id: context.studyId ?? null, study_version: r.study_version, manifest_sha256: context.manifestSha256 ?? null };
    const state = r.response_id && r.payload ? 'complete' : 'incomplete';
    const evaluation = r.assignment.trials.map(t => ({ t, a: r.payload?.answers?.find(a => a.trialId === t.id) }));
    const lowFlags = evaluation.map(({t,a}) => lowReference(scoreFor(a,t,'hiddenReference'))).filter(f => f !== null);
    const lowCount = lowFlags.filter(Boolean).length;
    const nRatings = evaluation.reduce((n,{t,a}) => n + t.conditions.filter(c => number(a?.scores?.[c.token]) !== null).length, 0);
    tables.sessions.push({ session_id: r.session_id, ...ids, status: state, response_id: r.response_id ?? null, consent_version: r.consent_version,
      started_at_utc: iso(r.started_at), submitted_at_utc: iso(r.submitted_at), wall_seconds: r.submitted_at ? number((new Date(r.submitted_at)-new Date(r.started_at))/1000) : null,
      experience: r.profile.experience, adult_confirmed: r.profile.adult, headphones_confirmed: r.profile.headphones, quiet_confirmed: r.profile.quiet,
      viewport_class: r.profile.environment?.viewportClass ?? null, pointer_type: r.profile.environment?.pointer ?? null,
      trials_assigned: r.assignment.trials.length, trials_submitted: evaluation.filter(({a})=>!!a).length, ratings_submitted: nRatings, training_submitted: !!r.payload?.training,
      hidden_reference_low_count: lowFlags.length ? lowCount : null, hidden_reference_low_fraction: lowFlags.length ? number(lowCount/lowFlags.length) : null,
      constant_scores_trial_count: r.payload ? evaluation.filter(({t,a})=>flatScores(a,t)===true).length : null, ...inclusion,
      age_range: r.profile.ageRange || null, language: r.profile.language || null, headphones_model: r.profile.headphonesModel || null, browser_user_agent: r.profile.environment?.userAgent ?? null, platform: r.profile.environment?.platform ?? null, browser_language: r.profile.environment?.language ?? null, consent_text: context.consentText ?? null, randomization_seed: context.seed ?? null, assignment_ordinal: context.ordinal ?? null, protocol_json: context.protocol ? JSON.stringify(context.protocol) : null, training_completed: r.training_completed ?? !!r.payload?.training, progress_revision: r.progress_revision ?? null, delete_after_utc: iso(r.delete_after)
    });
    const phases = [{ phase: 'training', items: [{ t: r.assignment.training, a: r.payload?.training }] }, { phase: 'evaluation', items: evaluation }];
    for (const { phase, items } of phases) items.forEach(({t,a}, ti) => {
      const hidden = scoreFor(a,t,'hiddenReference');
      for (const event of a?.events || []) { const c = t.conditions.find(c => c.token === event.token); tables.events.push({ session_id: r.session_id, ...ids, phase, trial_id: t.id, sequence: event.seq, elapsed_seconds: number(event.at), event_type: event.type, alias: event.token === t.reference.token ? 'Original' : c?.alias ?? null, condition_id: c?.id ?? null, value: number(event.value), end: number(event.end) }); }
      tables.trials.push({ session_id: r.session_id, ...ids, phase, trial_id: t.id, trial_title: t.title, category: t.category, trial_order: ti+1, condition_count: t.conditions.length, submitted: !!a,
        duration_seconds: number(t.duration), sample_rate_hz: t.audio?.sampleRate ?? null, channels: t.audio?.channels ?? null, reference_sha256: t.audio?.sha256 ?? null,
        elapsed_seconds: number(a?.elapsed), reference_listened_seconds: number(a?.referenceListened), versions_listened_seconds: a ? number(Object.values(a.listened).reduce((sum,n)=>sum+n,0)) : null,
        minimum_listen_seconds: number(context.minListenSeconds), hidden_reference_score: hidden, hidden_reference_below_90: lowReference(hidden), anchor35_score: scoreFor(a,t,'anchor35'), anchor70_score: scoreFor(a,t,'anchor70'), constant_scores: flatScores(a,t),
        reference_play_count: number(a?.referencePlayCount), audio_context_sample_rate_hz: number(a?.audioContextSampleRate), browser_resampled: a?.audioContextSampleRate && t.audio?.sampleRate ? a.audioContextSampleRate !== t.audio.sampleRate : null, reference_covered_seconds: a?.coverage ? number(coveredSeconds(a.coverage[t.reference.token])) : null, event_count: a?.events ? a.events.length : null, events_dropped: number(a?.eventsDropped)
      });
      t.conditions.forEach((c, ci) => {
        const condition = { ...ids, phase, trial_id: t.id, condition_id: c.id, system_id: c.systemId ?? c.id, condition_label: c.label, role: c.role, bitrate_kbps: number(c.bitrate), source_sha256: c.audio?.sha256 ?? null, sample_rate_hz: c.audio?.sampleRate ?? null, channels: c.audio?.channels ?? null, frames: c.audio?.frames ?? null, duration_seconds: number(c.audio?.duration) };
        const key = createHash('sha256').update(JSON.stringify(condition)).digest('hex');
        conditions.set(key, { condition_key: key, ...condition });
        if (phase !== 'evaluation') return;
        tables.ratings.push({ session_id: r.session_id, ...ids, status: state, response_id: r.response_id ?? null, trial_id: t.id, trial_order: ti+1, category: t.category, condition_key: key,
          condition_id: c.id, system_id: c.systemId ?? c.id, condition_label: c.label, role: c.role, bitrate_kbps: number(c.bitrate), display_order: ci+1, alias: c.alias, score: number(a?.scores?.[c.token]), listened_seconds: number(a?.listened?.[c.token]), play_count: number(a?.playCounts?.[c.token]), experience: r.profile.experience, hidden_reference_below_90: lowReference(hidden), ...inclusion, covered_seconds: a?.coverage ? number(coveredSeconds(a.coverage[c.token])) : null
        });
      });
    });
  }
  tables.conditions = [...conditions.values()];
  return { export_version: exportVersion, exported_at_utc: exportedAt, dictionary, tables, raw_sessions: rows };
}

export function tableCsv(name, records) {
  const schema = dictionary.tables[name];
  if (!schema) throw Error('Tabla de análisis desconocida.');
  const keys = schema.columns.map(c => c.name);
  return '\uFEFF' + [keys.map(csvCell).join(','), ...records.map(row=>keys.map(key=>csvCell(row[key])).join(','))].join('\r\n') + '\r\n';
}
