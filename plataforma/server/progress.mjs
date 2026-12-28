import { z } from 'zod';
import { answerSchema, validateAnswer } from './study.mjs';
import { defaults } from './protocol.mjs';

const progressSchema = z.object({ revision: z.number().int().min(0), stage: z.enum(['training','compare','review']), index: z.number().int().min(0).max(11), answers: z.array(answerSchema).max(12), training: answerSchema.optional(), current: answerSchema.optional(), volume: z.number().min(0).max(100), savedAt: z.number().finite() }).strict();
export function parseProgress(body, assignment) {
  const p = progressSchema.parse(body), protocol = assignment.context?.protocol || defaults;
  if (p.index >= assignment.trials.length || new Set(p.answers.map(a => a.trialId)).size !== p.answers.length) throw Error('Avance inválido.');
  for (const a of [...p.answers, ...(p.training ? [p.training] : []), ...(p.current ? [p.current] : [])]) {
    const t = [assignment.training, ...assignment.trials].find(t => t.id === a.trialId);
    if (!t) throw Error('Fragmento ajeno a la sesión.');
    validateAnswer(a, t, assignment.context.minListenSeconds, protocol, false);
  }
  if (!protocol.storeTraining) {
    delete p.training;
    if (p.current?.trialId === assignment.training.id) delete p.current;
  }
  return p;
}
export async function purgeExpired(db) {
  if (!db) return { responses: 0, sessions: 0 };
  const responses = await db.query('DELETE FROM listening_responses WHERE session_id IN (SELECT id FROM listening_sessions WHERE delete_after <= now())');
  const sessions = await db.query('DELETE FROM listening_sessions WHERE delete_after <= now() AND NOT EXISTS (SELECT 1 FROM listening_responses WHERE session_id=listening_sessions.id)');
  return { responses: responses.rowCount || 0, sessions: sessions.rowCount || 0 };
}
