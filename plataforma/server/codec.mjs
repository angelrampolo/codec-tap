// Códec propio en la aplicación interactiva: un trabajador de Python (codec/servidor_codec.py) que carga el modelo
// una vez y atiende pedidos en orden por su entrada/salida estándar. Estas rutas no tocan nada de la prueba de escucha.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import express from 'express';

const here = path.dirname(fileURLToPath(import.meta.url));
export const codecDir = path.join(here, '..', 'codec');
export const ejemplosDir = path.join(codecDir, 'ejemplos');
const SR = 24000, MAX_S = Number(process.env.CODEC_MAX_S || 30), MAX_BYTES = MAX_S * SR * 2;
const COLA_MAX = Number(process.env.CODEC_COLA_MAX || 4);

export function createCodecWorker({ python = process.env.CODEC_PYTHON || 'python3', script = path.join(codecDir, 'servidor_codec.py'), env = {}, timeoutMs = 180_000, log = console.error } = {}) {
  let proc = null, listo = null, info = null, siguiente = 1, ultimoError = null;
  const pendientes = new Map();
  let cola = Promise.resolve(), enCola = 0;
  const disponible = () => !process.env.CODEC_DISABLED && fs.existsSync(script) && fs.existsSync(path.join(codecDir, 'modelo', 'info.json'));

  function arrancar() {
    if (listo) return listo;
    if (!disponible()) return Promise.reject(Object.assign(new Error('El códec no está instalado en este servidor.'), { status: 503 }));
    listo = new Promise((resolve, reject) => {
      proc = spawn(python, [script], { cwd: codecDir, env: { ...process.env, ...env, PYTHONUNBUFFERED: '1' }, stdio: ['pipe', 'pipe', 'pipe'] });
      const rl = readline.createInterface({ input: proc.stdout });
      let primero = true;
      rl.on('line', line => {
        let msg; try { msg = JSON.parse(line); } catch { return log('códec: línea no JSON'); }
        if (primero) { primero = false; if (msg.ok && msg.listo) { info = msg; resolve(info); } else reject(new Error(msg.error || 'El códec no arrancó.')); return; }
        const p = pendientes.get(msg.id); if (!p) return;
        pendientes.delete(msg.id); clearTimeout(p.timer); p.resolve(msg);
      });
      readline.createInterface({ input: proc.stderr }).on('line', line => log('códec:', line));
      proc.on('error', err => { ultimoError = err; reject(err); });
      proc.on('exit', code => {
        log(`códec: el trabajador terminó (código ${code})`);
        for (const p of pendientes.values()) { clearTimeout(p.timer); p.reject(Object.assign(new Error('El códec se reinició; vuelve a intentarlo.'), { status: 503 })); }
        pendientes.clear(); proc = null; listo = null; info = null;
        if (primero) reject(new Error('El códec terminó antes de arrancar.'));
      });
    });
    return listo;
  }

  function enviar(payload) {
    return new Promise((resolve, reject) => {
      const id = siguiente++;
      const timer = setTimeout(() => { pendientes.delete(id); reject(Object.assign(new Error('El códec tardó demasiado.'), { status: 504 })); }, timeoutMs);
      pendientes.set(id, { resolve, reject, timer });
      proc.stdin.write(JSON.stringify({ id, ...payload }) + '\n', err => { if (err) { pendientes.delete(id); clearTimeout(timer); reject(err); } });
    });
  }

  async function pedir(payload) {
    if (enCola >= COLA_MAX) throw Object.assign(new Error('El servidor está ocupado comprimiendo otros audios. Intenta en unos segundos.'), { status: 503 });
    enCola++;
    const turno = cola.then(async () => { await arrancar(); return enviar(payload); });
    cola = turno.catch(() => {});
    try { return await turno; } finally { enCola--; }
  }

  return {
    disponible, arrancar, pedir,
    get info() { return info; }, get ocupados() { return enCola; }, get ultimoError() { return ultimoError; },
    detener() { if (proc) { proc.stdin.end(); proc.kill(); } },
  };
}

export function listarEjemplos() {
  if (!fs.existsSync(ejemplosDir)) return [];
  const meta = fs.existsSync(path.join(ejemplosDir, 'ejemplos.json')) ? JSON.parse(fs.readFileSync(path.join(ejemplosDir, 'ejemplos.json'), 'utf8')) : {};
  return fs.readdirSync(ejemplosDir).filter(f => f.endsWith('.wav')).sort().map(f => ({ archivo: f, url: `/evaluacion/ejemplos/${encodeURIComponent(f)}`, bytes: fs.statSync(path.join(ejemplosDir, f)).size, ...(meta[f] || {}) }));
}

const fallo = (res, err) => res.status(err.status || 500).json({ error: err.status ? err.message : 'No se pudo procesar el audio.' });

export function codecRoutes(app, { rateLimit, worker = createCodecWorker() }) {
  // Precalienta el trabajador al arrancar para que el primer visitante no espere la carga del modelo (CODEC_PRECALENTAR=0 lo desactiva).
  const precalentar = process.env.CODEC_PRECALENTAR === '1' || (process.env.NODE_ENV === 'production' && process.env.CODEC_PRECALENTAR !== '0');
  if (precalentar && worker.disponible()) setTimeout(() => worker.arrancar().catch(err => console.error('códec: no se pudo precalentar:', err.message)), 1500).unref();
  app.get('/api/codec/info', async (_req, res) => {
    if (!worker.disponible()) return res.status(503).json({ disponible: false, error: 'El códec no está instalado en este servidor.' });
    try { const i = await worker.arrancar(); const { id, ok, listo, ...resto } = i; res.json({ disponible: true, ...resto, ejemplos: listarEjemplos() }); }
    catch (err) { res.status(503).json({ disponible: false, error: 'El códec no pudo arrancar.' }); }
  });
  app.get('/api/codec/ejemplos', (_req, res) => res.json({ ejemplos: listarEjemplos() }));
  app.get('/evaluacion/ejemplos/:archivo', (req, res) => {
    const nombre = path.basename(String(req.params.archivo));
    if (!nombre.endsWith('.wav') || !fs.existsSync(path.join(ejemplosDir, nombre))) return res.status(404).type('text').send('No existe.');
    res.set('Cache-Control', 'public, max-age=604800'); res.type('audio/wav').sendFile(path.join(ejemplosDir, nombre));
  });
  const crudo = express.raw({ type: 'application/octet-stream', limit: MAX_BYTES + 1024 });
  app.post('/api/codec/comprimir', rateLimit, crudo, async (req, res) => {
    const pcm = req.body;
    if (!Buffer.isBuffer(pcm) || pcm.length < 2 * SR / 10) return res.status(422).json({ error: 'Envía al menos una décima de segundo de audio PCM de 16 bits a 24 kHz.' });
    if (pcm.length % 2) return res.status(422).json({ error: 'El audio debe ser PCM de 16 bits.' });
    if (pcm.length > MAX_BYTES) return res.status(413).json({ error: `El audio supera los ${MAX_S} s permitidos.` });
    const kbps = Number(req.query.kbps || 6), post = req.query.post === '1' || req.query.post === 'true';
    if (!(kbps > 0) || Math.abs(kbps / 0.75 - Math.round(kbps / 0.75)) > 1e-6) return res.status(422).json({ error: 'La tasa debe ser un múltiplo de 0,75 kbps.' });
    try { const r = await worker.pedir({ op: 'comprimir', kbps, post, pcm_b64: pcm.toString('base64') }); if (!r.ok) return res.status(422).json({ error: r.error }); const { id, ok, ...resto } = r; res.json(resto); }
    catch (err) { fallo(res, err); }
  });
  app.post('/api/codec/descomprimir', rateLimit, express.raw({ type: 'application/octet-stream', limit: '512kb' }), async (req, res) => {
    const datos = req.body;
    if (!Buffer.isBuffer(datos) || datos.length < 24 || datos.subarray(0, 4).toString('latin1') !== 'C3C\0') return res.status(422).json({ error: 'El archivo no es un .cod del códec propio.' });
    const post = req.query.post === '1' || req.query.post === 'true';
    try { const r = await worker.pedir({ op: 'descomprimir', post, cod_b64: datos.toString('base64') }); if (!r.ok) return res.status(422).json({ error: r.error }); const { id, ok, ...resto } = r; res.json(resto); }
    catch (err) { fallo(res, err); }
  });
  // RVQ progresivo: la misma señal reconstruida con solo los primeros nq codebooks (cuerpo: el .tap crudo).
  app.post('/api/codec/parcial', rateLimit, express.raw({ type: 'application/octet-stream', limit: '512kb' }), async (req, res) => {
    const datos = req.body, nq = Number(req.query.nq);
    if (!Buffer.isBuffer(datos) || datos.length < 24 || datos.subarray(0, 4).toString('latin1') !== 'C3C\0') return res.status(422).json({ error: 'El archivo no es un .tap del códec.' });
    if (!Number.isInteger(nq) || nq < 1 || nq > 32) return res.status(422).json({ error: 'nq debe ser un entero entre 1 y 32.' });
    try { const r = await worker.pedir({ op: 'parcial', nq, cod_b64: datos.toString('base64') }); if (!r.ok) return res.status(422).json({ error: r.error }); const { id, ok, ...resto } = r; res.json(resto); }
    catch (err) { fallo(res, err); }
  });
  // Una sola subbanda PQMF de la señal de entrada (cuerpo: PCM int16 24 kHz mono crudo), para oír qué entra por cada carril.
  app.post('/api/codec/banda', rateLimit, crudo, async (req, res) => {
    const pcm = req.body, banda = Number(req.query.banda);
    if (!Buffer.isBuffer(pcm) || pcm.length < 2 * 2400) return res.status(422).json({ error: 'Envía PCM int16 mono a 24 kHz de al menos 0,1 s.' });
    if (pcm.length > MAX_BYTES) return res.status(413).json({ error: 'El audio supera los 30 s permitidos.' });
    if (!Number.isInteger(banda) || banda < 0 || banda > 3) return res.status(422).json({ error: 'banda debe ser 0, 1, 2 o 3.' });
    try { const r = await worker.pedir({ op: 'banda', banda, pcm_b64: pcm.toString('base64') }); if (!r.ok) return res.status(422).json({ error: r.error }); const { id, ok, ...resto } = r; res.json(resto); }
    catch (err) { fallo(res, err); }
  });
  return worker;
}

/** Tamaño exacto de un .cod para n muestras y nq codebooks (misma fórmula que codec04.tamano_cod). */
export const tamanoCod = (muestras, nq, bits = 10) => 24 + Math.ceil(Math.max(1, Math.ceil(muestras / 320)) * nq * bits / 8);
