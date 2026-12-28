export type ApiOptions = RequestInit & { timeoutMs?: number; compress?: boolean };
// Bodies above this size travel gzip-compressed when the browser supports CompressionStream (Express inflates them).
const compressFrom = 8 * 1024;
async function gzip(text: string): Promise<ArrayBuffer | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try { return await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(); } catch { return null; }
}
export async function api<T>(url: string, options: ApiOptions = {}): Promise<T> {
  const { timeoutMs = 15000, compress = false, ...init } = options;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    let body = init.body; const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) };
    if (compress && typeof body === 'string' && body.length >= compressFrom) { const packed = await gzip(body); if (packed) { body = packed; headers['Content-Encoding'] = 'gzip'; } }
    const response = await fetch(url, { ...init, body, signal: controller.signal, headers });
    const payload = await response.json();
    if (!response.ok) { const error = new Error(payload.error || 'No se pudo conectar. Vuelve a intentarlo.') as Error & { status?: number }; error.status = response.status; throw error; }
    return payload;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw new Error('La conexión tardó demasiado. Tus respuestas siguen aquí; vuelve a intentarlo.');
    if (e instanceof TypeError) throw new Error('No hay conexión con el servidor. Tus respuestas siguen aquí; vuelve a intentarlo.');
    throw e;
  } finally { window.clearTimeout(timer); }
}
