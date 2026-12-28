import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const screens = [
  { width: 320, height: 568 }, { width: 360, height: 740 },
  { width: 390, height: 844 }, { width: 430, height: 932 },
  { width: 768, height: 1024 }, { width: 844, height: 390 },
];

for (const screen of screens) test(`Touch layout ${screen.width}×${screen.height}: navigation, scoring and no horizontal overflow`, async ({ browser }) => {
  const context = await browser.newContext({ viewport: screen, isMobile: true, hasTouch: true, baseURL: 'http://127.0.0.1:3187' });
  const page = await context.newPage();
  const overflow = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(screen.width);
  try {
    await page.goto('/'); await page.evaluate(() => document.fonts.ready); await overflow();
    await page.getByRole('button', { name: 'Sobre el estudio' }).tap();
    await expect(page.getByRole('dialog')).toBeVisible(); await page.getByRole('button', { name: 'Cerrar', exact: true }).tap();
    const step = page.locator('.procedure-step').first();
    await step.locator('summary').tap(); await expect(step.locator('p')).toBeVisible();
    await step.locator('summary').tap(); await expect(step.locator('p')).toBeHidden();
    if (screen.width === 390) await page.screenshot({ path: 'docs/preview-mobile-home.png', fullPage: true });
    await page.getByRole('button', { name: 'Ver demostración' }).tap(); await overflow();
    for (const label of ['Usaré audífonos', 'Estoy en un lugar tranquilo', 'Tengo 18 años o más', 'He leído la información']) await page.getByRole('checkbox', { name: new RegExp(label) }).check();
    await page.getByRole('button', { name: 'Ir a la práctica' }).tap(); await overflow();
    await expect(page.getByRole('button', { name: 'Comenzar comparación' })).toBeDisabled();
    const first=page.getByRole('spinbutton', { name: 'Escribir puntuación versión A' });
    await first.fill('0'); await expect(page.getByRole('slider', { name: 'Puntuación versión A', exact: true })).toHaveValue('0');
    await page.getByRole('button', { name: '5 versiones por puntuar' }).tap();
    await expect(page.getByRole('spinbutton', { name: 'Escribir puntuación versión B' })).toBeFocused();
    await expect.poll(() => page.getByRole('spinbutton', { name: 'Escribir puntuación versión B' }).evaluate(el => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
    })).toBe(true);
    await expect(first).toHaveValue('0');
    await first.fill(''); await expect(page.getByText('6 versiones por puntuar')).toBeVisible();
    for (const letter of ['A','B','C','D','E','F']) await page.getByRole('spinbutton', { name: `Escribir puntuación versión ${letter}` }).fill('76');
    await page.getByRole('button', { name: 'Comenzar comparación' }).tap();
    await page.getByRole('spinbutton', { name: 'Escribir puntuación versión F' }).scrollIntoViewIfNeeded();
    if (screen.width <= 760 && screen.height > 520) {
      const dock = await page.locator('.player-dock').boundingBox();
      expect(dock!.y).toBeGreaterThanOrEqual(-1);
      expect(dock!.y + dock!.height).toBeLessThan(screen.height - 80);
      const button = await page.getByRole('button', { name: 'Escuchar original' }).boundingBox();
      expect(button!.width).toBeGreaterThanOrEqual(44); expect(button!.height).toBeGreaterThanOrEqual(44);
    }
    await overflow();
    const results = await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
    expect.soft(results.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,issue:n.failureSummary}))}))).toEqual([]);
    if (screen.width === 390) {
      await page.screenshot({ path: 'docs/preview-mobile-scrolled.png' });
      await page.evaluate(()=>window.scrollTo(0,0)); await page.screenshot({ path: 'docs/preview-mobile.png', fullPage: true });
    }
    await page.getByRole('button', { name: 'Pausar y salir' }).tap(); await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Seguir aquí' }).tap();
  } finally { await context.close(); }
});
