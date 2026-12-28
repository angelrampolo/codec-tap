// Comprueba el resaltado de una curva al tocar su nombre (T-102) y deja la captura.
// Uso: node scripts/captura-resaltado-curvas.mjs <url> <carpeta>
import path from 'node:path';
import { chromium } from '@playwright/test';

const [url = 'http://localhost:3101', carpeta = 'entregas/capturas/T-102'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
// Posición del nombre «Opus» dentro del gráfico, en píxeles CSS, para cada ancho.
for (const [nombre, width, height, x, y] of [['escritorio', 1440, 900, 722, 84], ['movil', 390, 844, 284, 80]]) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, userAgent: 'BANCO-DE-PRUEBAS T-102' });
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(url + '/evaluacion#objetiva', { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: '.local{position:static!important}' });
  const grafico = page.locator('.grafico:has(#g-curvas)');
  await grafico.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1000);
  const antes = await grafico.screenshot();
  await grafico.click({ position: { x, y } });
  await page.waitForTimeout(600);
  const despues = await grafico.screenshot({ path: path.join(carpeta, `despues_${nombre}_curvas_opus_resaltado.png`) });
  console.log(nombre, 'cambia al tocar «Opus»:', !antes.equals(despues), 'errores:', errores.length);
  await page.close();
}
await browser.close();
