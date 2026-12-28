// Captura de la página de resultados (local o producción) esperando a que carguen los datos.
// Uso: node scripts/captura-tablero.mjs <salida.png> [url]
import { chromium } from '@playwright/test';
const url = process.argv[3] || 'http://127.0.0.1:8098/';
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/google/chrome/chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await p.goto(url, { waitUntil: 'networkidle' });
await p.waitForFunction(() => !/Cargando/.test(document.getElementById('estado')?.textContent || ''), null, { timeout: 90000 }).catch(() => {});
await p.waitForTimeout(1500);
await p.screenshot({ path: process.argv[2], fullPage: true });
console.log('estado:', await p.locator('#estado').textContent()); console.log('errores:', errors.length ? errors.join(' | ') : 'ninguno');
await b.close();
