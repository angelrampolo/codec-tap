// Tablero local: la misma página que /evaluacion y /resultados en el servidor, servida en esta máquina
// (http://127.0.0.1:8098) a partir de la exportación completa que baja con la clave de administrador.
// La clave nunca llega al navegador. Útil si el servidor público está cerrado o para ver más sesiones.
// Uso: npm run tablero   (lee PUBLIC_URL, ADMIN_TOKEN, RESULTADOS_CONSERVADAS y RESULTADOS_EQUIPO de .env.railway)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { summarize } from '../server/resultados.mjs';
import { page, css, fuentesCss, appJs, estadisticaJs, chartPath, datosPath, datosGzip } from '../server/evaluacion.mjs';

const base = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const token = process.env.ADMIN_TOKEN || '';
const port = Number(process.env.TABLERO_PORT || 8098);
const recursos = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'recursos');
if (!base || token.length < 32) { console.error('Configura PUBLIC_URL y ADMIN_TOKEN (npm run tablero usa .env.railway).'); process.exit(2); }
const idList = v => new Set(String(v || '').split(',').map(x => x.trim()).filter(Boolean));
const conservadas = idList(process.env.RESULTADOS_CONSERVADAS), equipo = idList(process.env.RESULTADOS_EQUIPO);

let cache = { at: 0, bundle: null, error: null };
async function bundle() {
  if (Date.now() - cache.at < 20000 && cache.bundle) return cache.bundle;
  try {
    const res = await fetch(`${base}/api/admin/export?format=bundle`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw Error(`HTTP ${res.status}`);
    cache = { at: Date.now(), bundle: await res.json(), error: null };
  } catch (error) { cache.error = error.message; if (!cache.bundle) throw error; }
  return cache.bundle;
}
async function study() { try { const s = await (await fetch(`${base}/api/study`, { signal: AbortSignal.timeout(15000) })).json(); return { version: s.version, status: s.status, count: s.count }; } catch { return null; } }
const MIME = { '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const texto = (tipo, cuerpo) => { res.setHeader('Content-Type', tipo + '; charset=utf-8'); res.end(cuerpo); };
  try {
    if (url.pathname === '/api/resultados') {
      const b = await bundle();
      const versions = (url.searchParams.get('versions') || '').split(',').filter(Boolean);
      const summary = summarize(b, { versions, soloFiltro: url.searchParams.get('sesiones') === 'filtro', conservadas, equipo });
      texto('application/json', JSON.stringify({ ...summary, study: await study(), stale: cache.error }));
    } else if (url.pathname === '/evaluacion/estilo.css') texto('text/css', css);
    else if (url.pathname === '/evaluacion/fuentes.css') texto('text/css', fuentesCss);
    else if (url.pathname === '/evaluacion/app.js') texto('application/javascript', appJs);
    else if (url.pathname === '/evaluacion/estadistica.js') texto('application/javascript', estadisticaJs);
    else if (url.pathname === '/evaluacion/chart.js') { res.setHeader('Content-Type', 'application/javascript'); fs.createReadStream(chartPath).pipe(res); }
    else if (url.pathname === '/evaluacion/datos.json') { res.setHeader('Content-Type', 'application/json'); if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) { res.setHeader('Content-Encoding', 'gzip'); res.end(datosGzip()); } else fs.createReadStream(datosPath).pipe(res); }
    else if (url.pathname.startsWith('/evaluacion/recursos/')) { const n = path.basename(url.pathname), t = MIME[path.extname(n)]; if (!t || !fs.existsSync(path.join(recursos, n))) { res.statusCode = 404; return res.end(); } res.setHeader('Content-Type', t); fs.createReadStream(path.join(recursos, n)).pipe(res); }
    else texto('text/html', page({ vista: url.pathname === '/resultados' ? 'escucha' : 'procedimiento', title: 'Tablero local', home: base, refreshSeconds: 30, local: true }));
  } catch (error) { res.statusCode = 502; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ error: error.message })); }
}).listen(port, '127.0.0.1', () => console.log(`Tablero en http://127.0.0.1:${port} (datos de ${base}; la clave no sale de este proceso)`));
