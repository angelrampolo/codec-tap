// One transport for all versions. Switching preserves the timeline. No codec-dependent gain.
export class AudioUnavailable extends Error { status: number; constructor(message: string, status: number) { super(message); this.status = status; } }
const inactivityMs = 20000, attempts = 3;
async function download(url: string, accessKey: string, outer: AbortSignal): Promise<ArrayBuffer> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (outer.aborted) throw new DOMException('Cancelado', 'AbortError');
    const controller = new AbortController(); const abort = () => controller.abort();
    outer.addEventListener('abort', abort, { once: true });
    let timer = window.setTimeout(abort, inactivityMs);
    const touch = () => { window.clearTimeout(timer); timer = window.setTimeout(abort, inactivityMs); };
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { Authorization: `Bearer ${accessKey}` } });
      if (response.status === 401 || response.status === 404 || response.status === 409) throw new AudioUnavailable((await response.json().catch(() => ({}))).error || 'El audio ya no está disponible. Vuelve al inicio.', response.status);
      if (!response.ok) throw Error(`HTTP ${response.status}`);
      if (!response.body) return await response.arrayBuffer();
      const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; touch(); chunks.push(value); size += value.length; }
      const out = new Uint8Array(size); let offset = 0; for (const c of chunks) { out.set(c, offset); offset += c.length; }
      return out.buffer;
    } catch (error) {
      if (error instanceof AudioUnavailable || outer.aborted) throw error;
      lastError = error;
      await new Promise(r => setTimeout(r, 800 * attempt));
    } finally { window.clearTimeout(timer); outer.removeEventListener('abort', abort); }
  }
  throw Error(`No se pudieron descargar todos los audios (${lastError instanceof Error && lastError.name !== 'AbortError' ? lastError.message : 'la conexión se interrumpió'}). Pulse «Volver a cargar»: se conservan los que ya se descargaron.`);
}
export class ListeningEngine {
  context: AudioContext;
  master: GainNode;
  buffers = new Map<string, AudioBuffer>();
  source?: AudioBufferSourceNode;
  voice?: GainNode;
  token = '';
  playing = false;
  offset = 0;
  started = 0;
  duration = 0;
  loop = true;
  loopStart = 0;
  loopEnd = 0;
  disposed = false;
  command = 0;
  coverage = new Map<string, [number, number][]>();
  measuredAt = 0;
  audible = true;
  constructor(sampleRate?: number) {
    try { this.context = new AudioContext(sampleRate ? { sampleRate } : undefined); }
    catch (error) { if (!(error instanceof DOMException) || error.name !== 'NotSupportedError') throw error; this.context = new AudioContext(); }
    this.master = this.context.createGain(); this.master.gain.value = 0.65; this.master.connect(this.context.destination);
  }
  // Downloads run three at a time, each file with its own retries and an inactivity limit (no bytes for 20 s), so a slow
  // phone link never trips a global clock. Files already decoded survive a retry; only the missing ones are fetched again.
  async load(entries: { token: string; url: string }[], accessKey: string, signal: AbortSignal, onProgress?: (done: number, total: number) => void) {
    const queue = entries.filter(e => !this.buffers.has(e.token));
    let done = entries.length - queue.length; onProgress?.(done, entries.length);
    const worker = async () => {
      for (let entry = queue.shift(); entry; entry = queue.shift()) {
        const bytes = await download(entry.url, accessKey, signal);
        if (this.disposed || signal.aborted) return;
        const buffer = await this.context.decodeAudioData(bytes);
        if (this.disposed || signal.aborted) return;
        this.buffers.set(entry.token, buffer); onProgress?.(++done, entries.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, worker));
    if (this.disposed || signal.aborted) return;
    const buffers = entries.map(e => this.buffers.get(e.token)!);
    this.duration = buffers[0].duration; this.loopEnd = this.duration;
    if (buffers.some(b => b.length !== buffers[0].length || b.numberOfChannels !== buffers[0].numberOfChannels)) throw Error('Los audios no están alineados. No se puede iniciar este fragmento.');
  }
  position() {
    let p = this.playing ? this.offset + Math.max(0, this.context.currentTime - this.started) : this.offset;
    if (this.loop && p >= this.loopEnd) p = this.loopStart + (p - this.loopEnd) % (this.loopEnd - this.loopStart);
    return Math.min(this.duration, p);
  }
  fade(out: boolean) { return Float32Array.from({ length: 64 }, (_, i) => (1 - Math.cos(Math.PI * i / 63)) / 2 * (out ? -1 : 1) + (out ? 1 : 0)); }
  capture() {
    const now = this.context.currentTime, from = Math.max(this.measuredAt, this.started);
    if (this.playing && this.audible && this.context.state === 'running' && now > from) {
      let p = this.offset + Math.max(0, from - this.started), remaining = now - from;
      const ranges: [number, number][] = [...(this.coverage.get(this.token) || [])];
      if (this.loop) {
        const width = this.loopEnd - this.loopStart;
        if (p >= this.loopEnd) p = this.loopStart + (p - this.loopEnd) % width;
        if (remaining >= width) ranges.push([this.loopStart, this.loopEnd]);
        else { const first = Math.min(remaining, this.loopEnd - p); ranges.push([p, p + first]); remaining -= first; if (remaining > 0) ranges.push([this.loopStart, this.loopStart + remaining]); }
      } else if (p < this.duration) ranges.push([p, Math.min(this.duration, p + remaining)]);
      const merged: [number, number][] = [];
      for (const [a, b] of ranges.sort((x, y) => x[0] - y[0])) {
        const last = merged.at(-1);
        if (last && a <= last[1] + 0.000001) last[1] = Math.max(last[1], b); else if (b > a) merged.push([a, b]);
      }
      this.coverage.set(this.token, merged.slice(0, 256));
    }
    this.measuredAt = now;
  }
  coverageSnapshot() { this.capture(); return Object.fromEntries([...this.coverage].map(([token, ranges]) => [token, ranges.map(([a, b]) => [a, b] as [number, number])])); }
  stopSource() {
    if (!this.source || !this.voice) return;
    const now = this.context.currentTime;
    const oldSource = this.source, oldGain = this.voice;
    oldSource.onended = () => { oldSource.disconnect(); oldGain.disconnect(); };
    this.voice.gain.cancelScheduledValues(now);
    this.voice.gain.setValueCurveAtTime(this.fade(true), now, 0.005);
    try { this.source.stop(now + 0.005); } catch { /* already stopped */ }
    this.source = undefined; this.voice = undefined;
  }
  async play(token: string) {
    const command = ++this.command;
    await this.context.resume();
    if (this.disposed || command !== this.command) return;
    const buffer = this.buffers.get(token); if (!buffer) throw Error('El audio todavía no está listo.');
    const offset = this.position(); this.capture(); this.stopSource();
    const node = this.context.createBufferSource(), gain = this.context.createGain();
    node.buffer = buffer; node.loop = this.loop; node.loopStart = this.loopStart; node.loopEnd = this.loopEnd;
    node.connect(gain); gain.connect(this.master);
    const start = this.context.currentTime + 0.006;
    gain.gain.value = 0; gain.gain.setValueCurveAtTime(this.fade(false), start, 0.005);
    this.offset = offset >= (this.loop ? this.loopEnd : this.duration) ? (this.loop ? this.loopStart : 0) : offset; this.started = start; this.token = token;
    this.source = node; this.voice = gain; this.playing = true;
    this.measuredAt = start;
    node.onended = () => { if (this.source === node) { this.capture(); this.playing = false; this.offset = 0; } node.disconnect(); gain.disconnect(); };
    node.start(start, this.offset);
  }
  pause() { ++this.command; this.capture(); this.offset = this.position(); this.stopSource(); this.playing = false; }
  seek(seconds: number) { const wasPlaying = this.playing; this.pause(); this.offset = Math.max(this.loop ? this.loopStart : 0, Math.min((this.loop ? this.loopEnd : this.duration) - 0.001, seconds)); if (wasPlaying) void this.play(this.token); }
  setRegion(start: number, end: number) { this.capture(); const position = this.position(); this.offset = position; this.started = this.context.currentTime; this.loopStart = Math.max(0, Math.min(this.duration - 0.5, start)); this.loopEnd = Math.min(this.duration, Math.max(this.loopStart + 0.5, end)); if (this.source) { this.source.loopStart = this.loopStart; this.source.loopEnd = this.loopEnd; } if (this.loop && (position < this.loopStart || position >= this.loopEnd)) this.seek(this.loopStart); }
  setLoop(value: boolean) { this.capture(); const position = this.position(); this.offset = position; this.started = this.context.currentTime; this.loop = value; if (this.source) this.source.loop = value; if (value && (position < this.loopStart || position >= this.loopEnd)) this.seek(this.loopStart); }
  volume(value: number) { this.capture(); this.audible = value > 0; this.master.gain.setTargetAtTime(value, this.context.currentTime, 0.02); }
  close() { this.disposed = true; this.pause(); void this.context.close(); }
}
