// Capturas del capítulo "Calidad" de /evaluacion (T-102): barras de tasa equivalente y curvas.
// Uso: node scripts/captura-grafica-calidad.mjs <url> <carpeta> <etiqueta>
//   antes   -> node scripts/captura-grafica-calidad.mjs https://escucha-ucuenca.up.railway.app entregas/capturas/T-102 antes
//   después -> node scripts/captura-grafica-calidad.mjs http://localhost:3101 entregas/capturas/T-102 despues
// Además de las capturas imprime lo que lee una persona en la vista principal y avisa si algún texto se corta o se solapa.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const [url = 'http://localhost:3101', carpeta = 'entregas/capturas/T-102', etiqueta = 'despues'] = process.argv.slice(2);
fs.mkdirSync(carpeta, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
let fallos = 0;
for (const [nombre, width, height] of [['escritorio', 1440, 900], ['movil', 390, 844]]) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, userAgent: 'BANCO-DE-PRUEBAS T-102' });
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()); });
  await page.goto(url + '/evaluacion#objetiva', { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: '.local{position:static!important}' }); // la barra fija taparía el titular en las capturas de elemento
  const seccion = page.locator('#v-objetiva');
  await seccion.scrollIntoViewIfNeeded();
  await page.locator('#g-curvas').scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  await seccion.screenshot({ path: path.join(carpeta, `${etiqueta}_${nombre}_capitulo.png`) });
  const barras = page.locator('#eq-barras');
  if (await barras.count()) {
    await barras.scrollIntoViewIfNeeded();
    await page.locator('#v-objetiva .rejilla > div').first().screenshot({ path: path.join(carpeta, `${etiqueta}_${nombre}_principal.png`) });
    const lectura = await page.evaluate(() => {
      const caja = e => e.getBoundingClientRect();
      const filas = [...document.querySelectorAll('#eq-barras li')];
      const textos = filas.flatMap(li => [li.firstElementChild, li.lastElementChild]);
      const cortados = textos.filter(e => e.scrollWidth > e.clientWidth + 1 || caja(e).right > innerWidth || caja(e).left < 0).map(e => e.textContent);
      const solapados = [];
      for (let i = 0; i < textos.length; i++) for (let j = i + 1; j < textos.length; j++) {
        const a = caja(textos[i]), b = caja(textos[j]);
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) solapados.push(textos[i].textContent + ' / ' + textos[j].textContent);
      }
      return {
        titulo: document.getElementById('equivalencia').textContent,
        resumen: document.getElementById('eq-resumen').textContent,
        figura: document.getElementById('eq-titulo').innerText,
        filas: filas.map(li => li.firstElementChild.textContent + ' · ' + li.lastElementChild.textContent + ' · barra ' + Math.round(caja(li.querySelector('i')).width) + ' px'),
        cortados, solapados, desborde: document.documentElement.scrollWidth > innerWidth
      };
    });
    console.log(nombre, JSON.stringify(lectura, null, 1));
    if (lectura.cortados.length || lectura.solapados.length || lectura.desborde) fallos++;
  }
  await page.locator('#g-curvas').scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await page.locator('.grafico:has(#g-curvas)').screenshot({ path: path.join(carpeta, `${etiqueta}_${nombre}_curvas.png`) });
  if (errores.length) { fallos++; console.log(nombre, 'errores de consola:', errores); }
  await page.close();
}
await browser.close();
console.log(fallos ? 'CON FALLOS: ' + fallos : 'Sin textos cortados ni solapados, sin errores de consola.');
process.exit(fallos ? 1 : 0);
