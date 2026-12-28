// Resumen agregado y anonimizado de la prueba de escucha (/api/resultados): nunca la clave, ni rutas, ni el detalle crudo.
// La página que lo muestra (/resultados y /evaluacion) vive en evaluacion.mjs; el tablero local (scripts/tablero.mjs) la reutiliza.

export const SYSTEMS = {
  reference: { name: 'Referencia oculta', group: 'control' },
  '3c': { name: 'tap', group: 'propio' },
  '3c-post': { name: 'tap + post-filtro', group: 'propio' },
  'encodec-24k': { name: 'EnCodec', group: 'neuronal' },
  'dac-24k': { name: 'DAC', group: 'neuronal' },
  opus: { name: 'Opus', group: 'convencional' },
  'he-aac': { name: 'HE-AAC', group: 'convencional' },
  'mp3-lame': { name: 'MP3', group: 'convencional' },
  'anchor-70': { name: 'Ancla 7 kHz', group: 'control' },
  'anchor-35': { name: 'Ancla 3,5 kHz', group: 'control' }
};
const ORDER = Object.keys(SYSTEMS);
const LEVEL = id => { const n = Number(String(id).replace(/\D/g, '')); return n >= 7 ? 'alto' : 'bajo'; };
const T95 = [12.71, 4.30, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.20, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.10, 2.09, 2.09, 2.08, 2.07, 2.07, 2.06, 2.06, 2.06, 2.05, 2.05, 2.05, 2.04];
const tcrit = df => df < 1 ? NaN : df <= 30 ? T95[df - 1] : 1.96 + 0.3 / df;
function stats(values) {
  const n = values.length; if (!n) return { n: 0, mean: null, ci: null };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  if (n < 2) return { n, mean, ci: null };
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  return { n, mean, ci: tcrit(n - 1) * sd / Math.sqrt(n) };
}
const isBench = s => /BANCO-DE-PRUEBAS/i.test(`${s.headphones_model || ''} ${s.browser_user_agent || ''}`);
const keyOf = r => r.role === 'anchor35' ? 'anchor-35' : r.role === 'anchor70' ? 'anchor-70' : r.role === 'codec' ? r.system_id : 'reference';

// options: { versions: [..] | null, soloFiltro: boolean, conservadas: Set<string> (ids completos), equipo: Set<string> }
export function summarize(bundle, options = {}) {
  const conservadas = options.conservadas || new Set(), equipo = options.equipo || new Set();
  const sessions = bundle.tables.sessions.filter(s => !isBench(s) && !/^v0/.test(s.study_version));
  const rows = sessions.map(s => {
    const kept = conservadas.has(s.session_id) || equipo.has(s.session_id);
    const state = s.status !== 'complete' ? 'en curso' : s.analysis_included ? 'incluida' : kept ? 'conservada' : 'excluida';
    return {
      id: s.session_id.slice(0, 8), version: s.study_version, status: s.status, state, team: equipo.has(s.session_id),
      started: s.started_at_utc, submitted: s.submitted_at_utc || null, minutes: s.wall_seconds ? Math.round(s.wall_seconds / 60) : null,
      experience: s.experience || '', device: /iPhone|Android|Mobile|iPad/i.test(s.browser_user_agent || '') ? 'celular' : 'computadora',
      lowCount: s.hidden_reference_low_count ?? null, trials: s.trials_submitted ?? null, assigned: s.trials_assigned ?? null, age: s.age_range || '', fullId: s.session_id
    };
  }).sort((a, b) => (b.submitted || b.started).localeCompare(a.submitted || a.started));
  const versions = options.versions && options.versions.length ? options.versions : null;
  // Por decisión del equipo (4-dic-2026) entran TODAS las sesiones completas; el filtro de la referencia oculta no se aplica aquí
  // (la columna analysis_included sigue en la exportación por si el análisis final lo retoma).
  const selected = rows.filter(r => r.status === 'complete' && (!versions || versions.includes(r.version)) && (!options.soloFiltro || r.state === 'incluida'));
  const ids = new Set(selected.map(r => r.fullId));
  const ratings = bundle.tables.ratings.filter(r => ids.has(r.session_id) && r.trial_id !== 'practica');
  const groups = {};
  for (const r of ratings) {
    const sys = keyOf(r), level = LEVEL(r.trial_id), cat = r.category === 'Música' ? 'musica' : 'voz';
    for (const lv of [level, 'ambos']) for (const c of [cat, 'todo']) {
      const g = groups[`${sys}|${lv}|${c}`] ||= { system: sys, level: lv, category: c, byListener: {}, scores: [] };
      g.scores.push(r.score); (g.byListener[r.session_id] ||= []).push(r.score);
    }
  }
  const cells = Object.values(groups).map(g => {
    const perListener = Object.values(g.byListener).map(v => v.reduce((a, b) => a + b, 0) / v.length);
    // Con menos de 3 oyentes el intervalo entre oyentes no dice nada (t de Student con 1 grado de libertad); se omite.
    const st = perListener.length >= 3 ? stats(perListener) : { mean: stats(g.scores).mean, ci: null };
    return { system: g.system, name: SYSTEMS[g.system]?.name || g.system, group: SYSTEMS[g.system]?.group || 'otro', level: g.level, category: g.category, mean: st.mean, ci: st.ci, listeners: perListener.length, scores: g.scores.length, unit: 'oyentes' };
  }).sort((a, b) => ORDER.indexOf(a.system) - ORDER.indexOf(b.system));
  const perVersion = {};
  for (const r of rows) { const v = perVersion[r.version] ||= { version: r.version, complete: 0, incomplete: 0, incluida: 0, conservada: 0, excluida: 0 }; v[r.status]++; if (r.status === 'complete') v[r.state]++; }
  const perDay = {};
  for (const r of rows) if (r.submitted) { const d = r.submitted.slice(0, 10); perDay[d] = (perDay[d] || 0) + 1; }
  const complete = rows.filter(r => r.status === 'complete');
  const minutes = complete.map(r => r.minutes).filter(m => m != null);
  return {
    generated: new Date().toISOString(), exported: bundle.exported_at_utc,
    versions: Object.values(perVersion), days: Object.entries(perDay).sort().map(([day, n]) => ({ day, n })),
    totals: { complete: complete.length, inAnalysis: selected.length, incluidas: complete.filter(r => r.state === 'incluida').length, conservadas: complete.filter(r => r.state === 'conservada').length, excluidas: complete.filter(r => r.state === 'excluida').length, incomplete: rows.length - complete.length, lastSubmitted: complete[0]?.submitted || null, medianMinutes: minutes.length ? minutes.sort((a, b) => a - b)[Math.floor(minutes.length / 2)] : null },
    cells, order: ORDER, systems: SYSTEMS,
    sessions: rows.slice(0, 60).map(({ fullId, ...r }) => r)
  };
}
