import { z } from 'zod';
import { createHash } from 'node:crypto';

export const defaults = { listenMode: 'minimum', require100: false, storeTraining: true, accessMode: 'open', randomization: 'shuffle', trialsPerSession: null, retentionDays: null, quality: { enabled: false, referenceMinimum: 90, maximumLowFraction: 0.15 } };
export const protocolSchema = z.object({
  listenMode: z.enum(['minimum', 'full']).default('minimum'),
  require100: z.boolean().default(false), storeTraining: z.boolean().default(true),
  accessMode: z.enum(['open', 'invitation']).default('open'),
  randomization: z.enum(['shuffle', 'latin']).default('shuffle'),
  trialsPerSession: z.number().int().min(1).max(12).nullable().default(null),
  retentionDays: z.number().int().min(1).max(36500).nullable().default(null),
  quality: z.object({ enabled: z.boolean(), referenceMinimum: z.number().int().min(0).max(100), maximumLowFraction: z.number().min(0).max(1) }).strict().default(defaults.quality)
}).strict().default(defaults);
export const baseConsent = 'La participación es voluntaria y está dirigida a personas de 18 años o más. Puede detenerse antes de enviar. No solicitamos nombre ni correo. Guardamos las confirmaciones, experiencia y datos opcionales de edad por intervalo, idioma y audífonos; información declarada del navegador, pantalla y puntero; puntuaciones, orden, tiempos, cobertura temporal y eventos de interacción. El progreso se sincroniza con el servidor y puede recuperarse mediante un código privado. Estos datos se destinan al análisis académico. Los tiempos son indicadores de interacción, no prueba de atención. El proveedor de alojamiento puede conservar datos técnicos de conexión. La política de conservación y el contacto del estudio figuran a continuación.';
export function consentSnapshot(study) { return `${study.consentText || baseConsent}\nContacto: ${study.contact || 'Pendiente'}\nConservación: ${study.retentionPolicy || 'Pendiente'}`; }

export function seededInt(seed) {
  let counter = 0;
  return limit => {
    const ceiling = Math.floor(0x100000000 / limit) * limit;
    let n;
    do { n = createHash('sha256').update(`${seed}:${counter++}`).digest().readUInt32BE(0); } while (n >= ceiling);
    return n % limit;
  };
}
export function coveredSeconds(ranges = []) {
  let total = 0, end = -1;
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) { total += Math.max(0, b - Math.max(a, end)); end = Math.max(end, b); }
  return total;
}
export function qualityDecision(row) {
  const policy = row.assignment.context?.protocol?.quality || defaults.quality;
  if (!row.payload) return { included: false, reason: 'incomplete' };
  if (!policy.enabled) return { included: true, reason: '' };
  const scores = row.assignment.trials.map(t => row.payload.answers?.find(a => a.trialId === t.id)?.scores?.[t.conditions.find(c => c.role === 'hiddenReference')?.token]);
  if (scores.some(s => !Number.isFinite(s))) return { included: false, reason: 'missing_hidden_reference' };
  const fraction = scores.filter(s => s < policy.referenceMinimum).length / scores.length;
  return fraction > policy.maximumLowFraction ? { included: false, reason: 'hidden_reference_policy' } : { included: true, reason: '' };
}
