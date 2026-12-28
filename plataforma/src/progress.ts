import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { Draft, Progress, Session } from './types';
import { storageKey } from './types';

const latestKey = 'escucha-latest-draft-v2';
export function draftKey(session: Session) { return `escucha-draft-v2:${session.studyId || 'preview'}:${session.version}:${session.id}`; }
export function getLocalDraft(): Draft | null {
  try { const key = localStorage.getItem(latestKey) || storageKey; return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}
export function saveLocalDraft(draft: Draft) { if (draft.session.protocol?.storeTraining === false) draft = { ...draft, training: undefined, current: draft.current?.trialId === draft.session.training.id ? undefined : draft.current }; const key = draftKey(draft.session); localStorage.setItem(key, JSON.stringify(draft)); localStorage.setItem(latestKey, key); }
export function clearLocalDraft(session?: Session) { const key = session ? draftKey(session) : localStorage.getItem(latestKey); if (key) localStorage.removeItem(key); if (localStorage.getItem(latestKey) === key) localStorage.removeItem(latestKey); localStorage.removeItem(storageKey); }
export function progressOf(d: Draft, revision: number): Progress { return { revision, stage: d.stage as Progress['stage'], index: d.index, answers: d.answers, training: d.training, current: d.current, volume: d.volume ?? 65, savedAt: d.savedAt }; }

// What the participant sees about the server copy of their progress. `blocked` means continuing here would overwrite
// newer work (another device) or is pointless (already submitted, study closed): the panel shows why and offers a reload.
export type SyncState = { kind: 'idle' | 'saving' | 'saved' | 'error' | 'blocked'; message: string; at?: number };
const stages = ['training', 'compare', 'review'];
const fingerprint = (d: Draft) => JSON.stringify(progressOf({ ...d, savedAt: 0 }, 0));
const stepMs = 5000, maxBackoff = 12;

export function useProgressSync(session: Session | null, draft: Draft | null) {
  const current = useRef(draft); current.current = draft;
  const revision = useRef(session?.progressRevision || 0), identity = useRef('');
  const inFlight = useRef<Promise<void> | null>(null), blocked = useRef(false);
  const lastSaved = useRef(''), sentStamps = useRef<number[]>([]), failures = useRef(0), nextAt = useRef(0);
  const [state, setState] = useState<SyncState>({ kind: 'idle', message: '' });
  useEffect(() => { identity.current = session?.id || ''; revision.current = session?.progressRevision || 0; blocked.current = false; lastSaved.current = ''; sentStamps.current = []; failures.current = 0; nextAt.current = 0; setState({ kind: 'idle', message: '' }); }, [session?.id, session?.progressRevision]);

  function block(message: string) { blocked.current = true; window.dispatchEvent(new Event('escucha-pause')); setState({ kind: 'blocked', message, at: Date.now() }); }

  async function put(d: Draft, sessionId: string, accessKey: string) {
    const body = progressOf(d, revision.current);
    sentStamps.current = [...sentStamps.current.slice(-40), body.savedAt];
    const result = await api<{ revision: number }>(`/api/sessions/${sessionId}/progress`, { method: 'PUT', timeoutMs: 45000, compress: true, headers: { Authorization: `Bearer ${accessKey}` }, body: JSON.stringify(body) });
    if (identity.current !== sessionId) return;
    revision.current = result.revision; lastSaved.current = fingerprint(d); failures.current = 0; nextAt.current = 0;
    const latest = current.current;
    if (latest?.session.id === sessionId) { try { saveLocalDraft({ ...latest, progressRevision: result.revision }); } catch { /* local saving has its own notice */ } }
    setState({ kind: 'saved', message: 'Avance guardado en el servidor', at: Date.now() });
  }

  // A 409 usually means our previous PUT reached the server but its answer got lost (slow uplink, screen off). If the
  // server copy is one we sent, adopt its revision and resend; only a copy we never sent means another device wrote.
  async function reconcile(d: Draft, sessionId: string, accessKey: string, original: Error) {
    const remote = await api<Session>(`/api/sessions/${sessionId}`, { headers: { Authorization: `Bearer ${accessKey}` } });
    if (identity.current !== sessionId) return;
    if (remote.receipt) { block('Esta sesión ya fue enviada. Recarga la página para ver la confirmación.'); return; }
    const remoteStamp = remote.progress?.savedAt;
    if (!remote.progress || (remoteStamp !== undefined && sentStamps.current.includes(remoteStamp))) { revision.current = remote.progressRevision || 0; await put(d, sessionId, accessKey); return; }
    block(original.message.includes('convocatoria') ? original.message : 'El avance se actualizó desde otro dispositivo o pestaña. Recarga la página para continuar desde el último punto guardado.');
  }

  async function syncNow(options: { force?: boolean } = {}): Promise<void> {
    if (inFlight.current) { if (!options.force) return inFlight.current; await inFlight.current.catch(() => {}); return syncNow(options); }
    const d = current.current;
    if (!d || d.demo || !session || !stages.includes(d.stage)) return;
    if (blocked.current) throw Error(state.message || 'Recarga la página para continuar.');
    if (!options.force && fingerprint(d) === lastSaved.current) return;
    const sessionId = session.id, accessKey = session.accessKey;
    const work = (async () => {
      setState(s => s.kind === 'saving' ? s : { kind: 'saving', message: 'Guardando el avance…', at: Date.now() });
      try { await put(d, sessionId, accessKey); }
      catch (error) {
        if (identity.current !== sessionId) return;
        const status = (error as Error & { status?: number }).status;
        if (status === 409) { try { await reconcile(d, sessionId, accessKey, error as Error); return; } catch (second) { error = second; } }
        if (blocked.current) throw error;
        failures.current += 1; nextAt.current = Date.now() + stepMs * Math.min(2 ** failures.current, maxBackoff);
        setState({ kind: 'error', message: `${(error as Error).message} Sus puntuaciones siguen en este navegador.`, at: Date.now() });
        throw error;
      }
    })();
    inFlight.current = work;
    try { await work; } finally { if (inFlight.current === work) inFlight.current = null; }
  }
  const sync = useRef(syncNow); sync.current = syncNow;
  const retry = () => { nextAt.current = 0; return sync.current({ force: true }); };
  useEffect(() => {
    if (!session || !draft || draft.demo) return;
    const timer = setInterval(() => { if (Date.now() < nextAt.current || blocked.current) return; void sync.current().catch(() => {}); }, stepMs);
    return () => clearInterval(timer);
  }, [session?.id, !!draft, draft?.demo]);
  return { syncNow: (options?: { force?: boolean }) => sync.current(options), retry, state, revision, blocked };
}
