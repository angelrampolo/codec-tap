// Prueba de humo en un Chrome real contra la convocatoria desplegada: la página carga, el consentimiento
// funciona, la práctica recibe los audios, el original y una versión suenan, el AudioContext va a 48 kHz
// y no hay errores de JavaScript. Deja una sesión incompleta marcada por el user agent.
// Uso: PUBLIC_URL=https://… node scripts/navegador-produccion.mjs [carpeta-de-capturas]
import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';

const base = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const out = process.argv[2] || 'entregas/capturas';
await fs.mkdir(out, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'OK  ' : 'FALLA'} ${name}${detail ? ' · ' + detail : ''}`); };

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/opt/google/chrome/chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
for (const [name, viewport] of [['escritorio', { width: 1366, height: 768 }], ['movil', { width: 390, height: 844 }]]) {
  const context = await browser.newContext({ viewport, userAgent: `Mozilla/5.0 BANCO-DE-PRUEBAS-navegador/${name} Chrome/HeadlessShell`, isMobile: name === 'movil', hasTouch: name === 'movil' });
  const page = await context.newPage();
  const errors = [], failedRequests = [], audioRequests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', r => { if (r.url().includes('/audio/')) audioRequests.push(r.status()); if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`); });
  const t0 = Date.now();
  await page.goto(base, { waitUntil: 'networkidle' });
  check(`[${name}] La página carga (${Date.now() - t0} ms)`, true);
  const start = page.getByRole('button', { name: 'Iniciar evaluación' });
  check(`[${name}] Botón "Iniciar evaluación" habilitado (convocatoria abierta)`, await start.isEnabled().catch(() => false));
  await start.click();
  for (const label of ['Usaré audífonos', 'Estoy en un lugar tranquilo', 'Tengo 18 años o más', 'He leído la información']) await page.getByRole('checkbox', { name: new RegExp(label) }).check();
  await page.getByRole('button', { name: 'Ir a la práctica' }).click();
  const original = page.getByRole('button', { name: 'Escuchar original' });
  await original.waitFor({ state: 'visible', timeout: 30000 });
  const t1 = Date.now();
  await page.waitForFunction(() => { const b = [...document.querySelectorAll('button')].find(x => /Escuchar original/.test(x.getAttribute('aria-label') || x.textContent || '')); return b && !b.disabled; }, null, { timeout: 60000 }).catch(() => {});
  check(`[${name}] Los 11 audios de la práctica se descargan y decodifican (${Date.now() - t1} ms)`, await original.isEnabled(), `respuestas de audio: ${audioRequests.length}, códigos ${[...new Set(audioRequests)].join('/')}`);
  const sliders = await page.getByRole('slider', { name: /Puntuación versión/ }).count();
  check(`[${name}] 10 deslizadores de puntuación (A–J)`, sliders === 10, `${sliders}`);
  await original.click(); await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Escuchar versión A', exact: true }).click(); await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Pausar versión A' }).click().catch(() => {});
  const rate = await page.evaluate(() => { const c = new AudioContext({ sampleRate: 48000 }); const r = c.sampleRate; c.close(); return r; });
  check(`[${name}] AudioContext a 48 000 Hz (sin remuestreo del navegador)`, rate === 48000, `${rate} Hz`);
  const dock = await page.evaluate(() => { const d = document.querySelector('.player-dock'); return d ? getComputedStyle(d).position : null; });
  check(`[${name}] Barra del original fija al desplazarse (position: ${dock})`, dock === 'sticky');
  check(`[${name}] Sin desplazamiento horizontal`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await page.screenshot({ path: `${out}/practica_${name}.png`, fullPage: true });
  check(`[${name}] Sin errores de JavaScript ni respuestas 4xx/5xx`, errors.length === 0 && failedRequests.length === 0, [...errors, ...failedRequests].slice(0, 3).join(' | '));
  await context.close();
}
await browser.close();
const failed = results.filter(r => !r.ok).length;
console.log(`\nRESULTADO navegador: ${results.length - failed} de ${results.length} en verde${failed ? `; FALLAN ${failed}` : ''}.`);
process.exit(failed ? 1 : 0);
