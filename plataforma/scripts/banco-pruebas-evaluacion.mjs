// Banco de pruebas de la página /evaluacion: recorre los capítulos con Chrome real, acciona los controles,
// mide tiempos, errores de consola, peticiones fallidas, desbordes y accesibilidad básica, y escribe un informe.
// Uso: node scripts/banco-pruebas-evaluacion.mjs <url base> <carpeta de salida>
import { chromium } from '@playwright/test';
import fs from 'node:fs'; import path from 'node:path';
const base = process.argv[2] || 'http://127.0.0.1:3101', out = process.argv[3] || 'banco_salida';
fs.mkdirSync(out, { recursive: true });
const informe = { base, fecha: new Date().toISOString(), hallazgos: [], medidas: {}, capitulos: {} };
const h = (nivel, texto, datos) => informe.hallazgos.push({ nivel, texto, ...(datos ? { datos } : {}) });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
async function recorrer(nombre, viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errores = [], fallidas = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()); });
  page.on('requestfailed', r => fallidas.push(r.url() + ' ' + (r.failure()?.errorText || '')));
  page.on('response', r => { if (r.status() >= 400) fallidas.push(r.url() + ' HTTP ' + r.status()); });
  const t0 = Date.now();
  await page.goto(base + '/evaluacion', { waitUntil: 'load' });
  const tCarga = Date.now() - t0;
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; const p = performance.getEntriesByType('paint'); return { domContentLoaded: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), transferKB: Math.round(n.transferSize / 1024), fcp: Math.round((p.find(x => x.name === 'first-contentful-paint') || {}).startTime || 0) }; });
  const recursos = await page.evaluate(() => performance.getEntriesByType('resource').map(r => ({ url: r.name.replace(location.origin, ''), kb: Math.round(r.transferSize / 1024), ms: Math.round(r.duration) })).sort((a, b) => b.kb - a.kb).slice(0, 8));
  await page.waitForTimeout(1500);
  const vistas = await page.$$eval('section[data-vista], main [data-vista]:not(a):not(button)', els => [...new Set(els.map(e => e.dataset.vista))]);
  const cap = {};
  for (const v of vistas) {
    const sel = `section[data-vista="${v}"], main [data-vista="${v}"]:not(a):not(button)`;
    await page.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'start' }), sel);
    await page.waitForTimeout(1400);
    // acciona cada botón de segmento y cada select del capítulo una vez
    const botones = await page.$$(sel + ' .segmentos button, ' + sel + ' [role="tablist"] button, ' + sel + ' button[data-v]');
    let accionados = 0;
    for (const b of botones.slice(0, 24)) { try { if (await b.isVisible()) { await b.click({ timeout: 1500 }); accionados++; await page.waitForTimeout(120); } } catch {} }
    const selects = await page.$$(sel + ' select');
    for (const s of selects) { try { const ops = await s.$$eval('option', o => o.map(x => x.value)); if (ops.length > 1) { await s.selectOption(ops[1]); accionados++; await page.waitForTimeout(250); await s.selectOption(ops[0]); } } catch {} }
    const info = await page.evaluate(s => {
      const el = document.querySelector(s), r = el.getBoundingClientRect();
      const canvases = [...el.querySelectorAll('canvas')].map(c => ({ w: c.width, h: c.height }));
      const vacios = [...el.querySelectorAll('canvas')].filter(c => c.width === 0 || c.height === 0).length;
      const textos = el.innerText || '';
      const overflow = el.scrollWidth > document.documentElement.clientWidth + 1;
      const imgsRotas = [...el.querySelectorAll('img')].filter(i => !i.complete || i.naturalWidth === 0).length;
      const h2 = el.querySelector('h1,h2'); 
      return { altoPx: Math.round(r.height), canvases: canvases.length, canvasVacios: vacios, palabras: textos.split(/\s+/).length, overflow, imgsRotas, titulo: h2 ? h2.innerText.trim().slice(0, 60) : '', tieneGuionLargo: /—/.test(textos), tieneEmoji: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(textos), sinDatos: /sin datos|no hay sesiones|estará disponible cuando/i.test(textos) };
    }, sel);
    cap[v] = { ...info, controlesAccionados: accionados };
    await page.screenshot({ path: path.join(out, `${nombre}_${v}.png`), fullPage: false });
  }
  // accesibilidad básica: contraste y nombres accesibles con axe si está disponible en node_modules
  let axe = null;
  try { // axe se inyecta en un contexto aparte con la CSP desactivada para no contaminar la medición de errores
    const src = fs.readFileSync(path.join(process.cwd(), 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
    const ctx2 = await browser.newContext({ viewport, bypassCSP: true }); const p2 = await ctx2.newPage();
    await p2.goto(base + '/evaluacion', { waitUntil: 'load' }); await p2.waitForTimeout(1500);
    await p2.evaluate(() => new Promise(r => { let y = 0; const t = setInterval(() => { y += 900; window.scrollTo(0, y); if (y > document.documentElement.scrollHeight) { clearInterval(t); window.scrollTo(0, 0); setTimeout(r, 800); } }, 60); }));
    await p2.addScriptTag({ content: src });
    axe = await p2.evaluate(async () => { const r = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] }); return r.violations.map(v => ({ id: v.id, impacto: v.impact, nodos: v.nodes.length, ayuda: v.help, ejemplo: (v.nodes[0] && v.nodes[0].html || '').slice(0, 160) })); });
    await ctx2.close();
  } catch (e) { axe = 'axe no se pudo ejecutar: ' + e.message; }
  const totalPagina = await page.evaluate(() => ({ alto: document.documentElement.scrollHeight, nodos: document.querySelectorAll('*').length, overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth }));
  await page.screenshot({ path: path.join(out, `${nombre}_completa.png`), fullPage: true });
  informe.medidas[nombre] = { viewport, tCargaMs: tCarga, ...nav, recursosPesados: recursos, totalPagina, erroresConsola: errores, peticionesFallidas: fallidas, axe };
  informe.capitulos[nombre] = cap;
  await ctx.close();
}
await recorrer('escritorio', { width: 1440, height: 900 });
await recorrer('movil', { width: 390, height: 844 });
// API del códec y de resultados
async function api(ruta, opciones) { const t = Date.now(); try { const r = await fetch(base + ruta, opciones); const txt = await r.text(); return { status: r.status, ms: Date.now() - t, kb: Math.round(txt.length / 1024), json: (() => { try { return JSON.parse(txt); } catch { return null; } })() }; } catch (e) { return { error: e.message }; } }
informe.api = {};
informe.api.salud = await api('/api/health');
informe.api.resultados = await api('/api/resultados');
informe.api.datos = await api('/evaluacion/datos.json');
informe.api.codecInfo = await api('/api/codec/info');
if (informe.api.codecInfo.json && informe.api.codecInfo.json.disponible) {
  const n = 24000 * 5, pcm = new Int16Array(n); for (let i = 0; i < n; i++) pcm[i] = Math.round(8000 * Math.sin(2 * Math.PI * 220 * i / 24000) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 1.5 * i / 24000)));
  informe.api.comprimir6 = await api('/api/codec/comprimir?kbps=6&post=0', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from(pcm.buffer) });
  if (informe.api.comprimir6.json) { const j = informe.api.comprimir6.json; informe.api.comprimir6.resumen = { bytes_cod: j.bytes_cod, razon: j.razon, t_cod_s: j.t_cod_s, t_dec_s: j.t_dec_s, si_sdr: j.metricas && j.metricas.si_sdr_db }; delete informe.api.comprimir6.json; }
  informe.api.comprimir24post = await api('/api/codec/comprimir?kbps=24&post=1', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from(pcm.buffer) });
  delete informe.api.comprimir24post.json;
}
for (const k of ['resultados', 'datos', 'codecInfo']) if (informe.api[k].json) { informe.api[k].claves = Object.keys(informe.api[k].json).slice(0, 12); if (k === 'resultados') informe.api[k].totals = informe.api[k].json.totals; delete informe.api[k].json; }
// hallazgos automáticos
for (const [nombre, m] of Object.entries(informe.medidas)) {
  if (m.erroresConsola.length) h('alto', `${nombre}: ${m.erroresConsola.length} errores de consola`, m.erroresConsola.slice(0, 5));
  if (m.peticionesFallidas.length) h('alto', `${nombre}: peticiones fallidas`, m.peticionesFallidas.slice(0, 5));
  if (m.totalPagina.overflowX) h('medio', `${nombre}: la página desborda horizontalmente`);
  if (m.load > 4000) h('medio', `${nombre}: load en ${m.load} ms`);
  if (Array.isArray(m.axe) && m.axe.length) h('medio', `${nombre}: ${m.axe.length} reglas de accesibilidad con infracciones`, m.axe);
  for (const [v, c] of Object.entries(informe.capitulos[nombre])) {
    if (c.canvasVacios) h('alto', `${nombre}/${v}: ${c.canvasVacios} gráficas sin tamaño`);
    if (c.overflow) h('medio', `${nombre}/${v}: desborde horizontal`);
    if (c.imgsRotas) h('medio', `${nombre}/${v}: imágenes rotas`);
    if (c.tieneEmoji) h('medio', `${nombre}/${v}: hay emojis`);
    if (c.sinDatos) h('info', `${nombre}/${v}: muestra estado sin datos`);
  }
}
if (informe.api.resultados.totals && !informe.api.resultados.totals.complete) h('alto', 'La API de resultados devuelve 0 sesiones completas');
if (informe.api.codecInfo.status !== 200) h('alto', 'El códec no está disponible en este servidor', informe.api.codecInfo);
if (informe.api.comprimir6 && informe.api.comprimir6.ms > 6000) h('medio', `Comprimir 5 s de audio tardó ${informe.api.comprimir6.ms} ms`);
fs.writeFileSync(path.join(out, 'informe.json'), JSON.stringify(informe, null, 1));
console.log(JSON.stringify({ hallazgos: informe.hallazgos, medidas: Object.fromEntries(Object.entries(informe.medidas).map(([k, m]) => [k, { load: m.load, fcp: m.fcp, transferKB: m.transferKB, errores: m.erroresConsola.length, fallidas: m.peticionesFallidas.length, alto: m.totalPagina.alto, axe: Array.isArray(m.axe) ? m.axe.length : m.axe }])), api: informe.api }, null, 1));
await browser.close();
