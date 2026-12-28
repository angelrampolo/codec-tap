import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function prepare(page: Page) {
  for (const label of ['Usaré audífonos','Estoy en un lugar tranquilo','Tengo 18 años o más','He leído la información']) await page.getByRole('checkbox',{name:new RegExp(label)}).check();
  await page.getByRole('button',{name:'Ir a la práctica'}).click();
}
async function rate(page: Page) { const sliders=page.getByRole('slider',{name:/Puntuación versión/}); await expect(sliders.first()).toBeVisible(); for(let i=0;i<await sliders.count();i++) await sliders.nth(i).press('Home'); }
async function accessibility(page: Page) { const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze(); expect.soft(results.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,issue:n.failureSummary}))}))).toEqual([]); }

test('Desktop and mobile demo, accessibility, resume and no research submissions',async({page})=>{
  const errors: string[]=[]; page.on('pageerror',e=>errors.push(e.message));
  let submissions=0; page.on('request',r=>{if(r.url().endsWith('/responses')) submissions++;});
  await page.setViewportSize({width:1440,height:1000}); await page.goto('/');
  await expect(page.getByRole('button',{name:'Ver demostración'})).toBeEnabled();
  await page.screenshot({path:'docs/preview-desktop.png',fullPage:true}); await accessibility(page);
  await page.getByRole('button',{name:/Sobre el estudio/}).click(); await expect(page.getByRole('dialog')).toBeVisible(); await accessibility(page); await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Ver demostración'}).click();
  await expect(page.getByRole('button',{name:'Ir a la práctica'})).toBeDisabled(); await accessibility(page);
  await prepare(page); await expect(page.getByRole('button',{name:'Comenzar comparación'})).toBeDisabled();
  await page.getByRole('slider',{name:'Volumen general'}).fill('37');
  await page.getByRole('button',{name:'Escuchar original'}).click(); await expect(page.locator('.toast')).toContainText('audios estén disponibles');
  await rate(page); await page.getByRole('button',{name:'Comenzar comparación'}).click();
  await expect(page.getByRole('slider',{name:'Volumen general'})).toHaveValue('37');
  await expect(page.locator('.toast')).not.toHaveClass(/visible/);
  await page.screenshot({path:'docs/preview-comparison.png',fullPage:true}); await accessibility(page);
  await page.setViewportSize({width:390,height:844}); await page.screenshot({path:'docs/preview-mobile.png',fullPage:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true); await accessibility(page);
  await rate(page); await page.reload(); await page.getByRole('button',{name:/Retomar mi recorrido/}).click();
  await expect(page.getByRole('slider',{name:'Volumen general'})).toHaveValue('37');
  await expect(page.getByRole('button',{name:'Siguiente fragmento'})).toBeEnabled(); await page.getByRole('button',{name:'Siguiente fragmento'}).click();
  await rate(page); await page.getByRole('button',{name:'Revisar y terminar'}).click(); await accessibility(page);
  await page.getByRole('button',{name:'Finalizar el recorrido'}).click(); await expect(page.getByText('No se ha enviado ninguna respuesta.')).toBeVisible(); await accessibility(page);
  expect(submissions).toBe(0); expect(errors).toEqual([]);
});

test('Real audio loading, listening requirements, server persistence and retry after a failed send',async({page})=>{
  const errors:string[]=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:3188'); await page.getByRole('button',{name:'Iniciar evaluación'}).click(); await prepare(page);
  await page.getByRole('slider',{name:'Volumen general'}).fill('42');
  async function listenAndRate() {
    await expect(page.getByRole('button',{name:'Escuchar original'})).toBeEnabled();
    await rate(page);
    const next=page.getByRole('button',{name:/Comenzar comparación|Revisar y terminar/}); await expect(next).toBeDisabled();
    await page.getByRole('button',{name:'Escuchar original'}).click(); await page.waitForTimeout(1400);
    for(const alias of ['A','B','C','D']) { await page.getByRole('button',{name:`Escuchar versión ${alias}`,exact:true}).click(); await page.waitForTimeout(1400); }
    await page.getByRole('button',{name:'Pausar versión D'}).click(); await expect(next).toBeEnabled(); await next.click();
  }
  await listenAndRate();
  await expect(page.getByRole('slider',{name:'Volumen general'})).toHaveValue('42');
  await listenAndRate();
  await page.route('**/responses',route=>route.abort('failed')); await page.getByRole('button',{name:'Enviar mis respuestas'}).click();
  await expect(page.getByRole('alert')).toBeVisible(); await expect(page.getByRole('button',{name:'Enviar mis respuestas'})).toBeEnabled();
  await page.unroute('**/responses'); await page.getByRole('button',{name:'Enviar mis respuestas'}).click();
  await expect(page.getByText('RESPUESTAS RECIBIDAS')).toBeVisible();
  const result=await page.request.get('http://127.0.0.1:3188/api/admin/export',{headers:{Authorization:'Bearer test-only-admin-token-000000000000000000'}});
  const rows=await result.json(); expect(rows.filter((r:{payload:unknown})=>r.payload)).toHaveLength(1); expect(rows[0].payload.answers).toHaveLength(1); expect(errors).toEqual([]);
  const analysis=await (await page.request.get('http://127.0.0.1:3188/api/admin/export?format=bundle',{headers:{Authorization:'Bearer test-only-admin-token-000000000000000000'}})).json();
  expect(analysis.tables.ratings.filter((r:{role:string})=>r.role==='codec')[0].score).toBe(0);
  expect(analysis.tables.sessions[0].viewport_class).toBe('wide');
  expect(analysis.tables.conditions.every((c:{source_sha256:string})=>c.source_sha256.length===64)).toBe(true);
  expect(analysis.tables.ratings.every((r:{play_count:number})=>r.play_count === 1)).toBe(true);
  const trial = analysis.tables.trials.find((t:{phase:string})=>t.phase === 'evaluation');
  expect(trial.reference_play_count).toBe(1);
  expect(trial.audio_context_sample_rate_hz).toBeGreaterThanOrEqual(8000);
  expect(trial.browser_resampled).toBe(trial.audio_context_sample_rate_hz !== trial.sample_rate_hz);
});

test('Reloading audio preserves loop settings and muted playback does not satisfy listening', async ({ page }) => {
  await page.route('**/audio/**', route => route.abort('failed'));
  await page.goto('http://127.0.0.1:3188');
  await page.getByRole('button', { name: 'Iniciar evaluación' }).click(); await prepare(page);
  await expect(page.getByRole('button', { name: 'Volver a cargar' })).toBeVisible();
  await page.locator('summary').filter({ hasText: 'Repetir un tramo' }).click();
  await page.getByLabel('Hasta (s)').fill('0.7');
  await page.getByRole('button', { name: 'Repetir', exact: true }).click();
  await page.unroute('**/audio/**');
  await page.getByRole('button', { name: 'Volver a cargar' }).click();
  await expect(page.getByRole('button', { name: 'Escuchar original' })).toBeEnabled();
  await page.getByRole('slider', { name: 'Posición del audio' }).fill('1.5');
  await expect.poll(() => page.getByRole('slider', { name: 'Posición del audio' }).inputValue()).toBe('1.5');
  await page.getByRole('slider', { name: 'Volumen general' }).fill('0');
  await page.getByRole('slider', { name: 'Posición del audio' }).fill('0');
  await page.getByRole('button', { name: 'Escuchar original' }).click();
  await page.waitForTimeout(1200);
  const answer = await page.evaluate(() => JSON.parse(localStorage.getItem(localStorage.getItem('escucha-latest-draft-v2')!)!).current);
  expect(answer.referenceListened).toBe(0);
  expect(answer.referencePlayCount).toBe(1);
});

test('Server progress recovers in a fresh browser and rejects stale edits from the first tab', async ({page,browser}) => {
  await page.goto('http://127.0.0.1:3188'); await page.getByRole('button',{name:'Iniciar evaluación'}).click(); await prepare(page);
  await page.getByRole('spinbutton',{name:'Escribir puntuación versión A',exact:true}).fill('73');
  await page.getByRole('button',{name:'Guardar código de recuperación'}).click();
  const code=await page.locator('.recovery-code').textContent(); expect(code).toContain(':');
  await page.route('**/progress', route=>route.abort('failed'));
  const context=await browser.newContext(), other=await context.newPage();
  try {
    await other.goto('http://127.0.0.1:3188'); await other.getByText('Retomar con código de recuperación',{exact:true}).click();
    await other.getByLabel('Código privado').fill(code!); await other.getByRole('button',{name:'Recuperar sesión',exact:true}).click();
    await expect(other.getByRole('spinbutton',{name:'Escribir puntuación versión A',exact:true})).toHaveValue('73');
    await other.getByRole('spinbutton',{name:'Escribir puntuación versión A',exact:true}).fill('81');
    await other.getByRole('button',{name:'Guardar código de recuperación'}).click();
    await expect(other.locator('.recovery-code')).toHaveText(code!);
    await page.unroute('**/progress');
    await page.getByRole('button',{name:'Guardar código de recuperación'}).click();
    await expect(page.locator('.sync-bar')).toContainText(/otra pestaña|otro dispositivo/);
  } finally { await context.close(); }
});

test('Administration authenticates, validates a draft and loads descriptive results', async ({page}) => {
  await page.goto('/admin'); await page.getByLabel('Clave de administración').fill('test-only-admin-token-000000000000000000'); await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await expect(page.getByLabel('Manifiesto JSON')).toBeVisible();
  const config=JSON.parse(await page.getByLabel('Manifiesto JSON').inputValue());config.status='draft';
  await page.getByLabel('Manifiesto JSON').fill(JSON.stringify(config));
  await page.getByLabel('Exigir al menos una puntuación de 100').check();
  await page.getByRole('button',{name:'Validar',exact:true}).click(); await expect(page.getByRole('status')).toContainText('Borrador válido');
  await page.getByRole('button',{name:'Guardar y aplicar'}).click();await expect(page.getByRole('status')).toContainText('guardada y aplicada');
  await page.getByRole('button',{name:'Actualizar resultados'}).click();await expect(page.getByText('No hay puntuaciones de sistemas que cumplan el filtro.')).toBeVisible();
  await accessibility(page);
  expect(await page.evaluate(()=>Object.values(localStorage).some(v=>String(v).includes('test-only-admin-token')))).toBe(false);
});

test('Full-coverage protocol requires 100 and discards practice from local and server storage', async ({page}) => {
  const base='http://127.0.0.1:3188', auth={Authorization:'Bearer test-only-admin-token-000000000000000000'};
  const configuration=await(await page.request.get(base+'/api/admin/config',{headers:auth})).json();
  configuration.configuration.version='strict-browser-test'; configuration.configuration.protocol={listenMode:'full',require100:true,storeTraining:false};
  expect((await page.request.put(base+'/api/admin/config',{headers:auth,data:{expectedHash:configuration.hash,configuration:configuration.configuration}})).status()).toBe(200);
  await page.goto(base);await page.getByRole('button',{name:'Iniciar evaluación'}).click();await prepare(page);await rate(page);
  const next=page.getByRole('button',{name:'Comenzar comparación'});await expect(next).toBeDisabled();
  await expect(page.getByRole('button',{name:'Escuchar original'})).toBeEnabled();await page.getByRole('button',{name:'Escuchar original'}).click();await page.waitForTimeout(2250);
  for(const alias of ['A','B','C','D']){await page.getByRole('button',{name:`Escuchar versión ${alias}`,exact:true}).click();await page.waitForTimeout(2250);}
  await expect(next).toBeDisabled();await page.getByRole('spinbutton',{name:'Escribir puntuación versión A',exact:true}).fill('100');await expect(next).toBeEnabled();await next.click();
  await page.getByRole('button',{name:'Guardar código de recuperación'}).click();await expect(page.locator('.recovery-code')).toBeVisible();
  const [id,key]=(await page.locator('.recovery-code').textContent())!.split(':');
  const remote=await(await page.request.get(`${base}/api/sessions/${id}`,{headers:{Authorization:`Bearer ${key}`}})).json();
  expect(remote.trainingCompleted).toBe(true);expect(remote.progress.training).toBeUndefined();
  const local=await page.evaluate(()=>JSON.parse(localStorage.getItem(localStorage.getItem('escucha-latest-draft-v2')!)!));expect(local.training).toBeUndefined();
});

test('Mobile resilience: a lost progress answer never locks the next button, and an interrupted audio download is retried', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  try {
    // One audio request fails at the network level: the loader must retry that file alone and finish.
    let audioFailures = 0;
    await page.route('**/audio/**', route => { if (audioFailures === 0) { audioFailures++; return route.abort('failed'); } return route.continue(); });
    await page.goto('http://127.0.0.1:3188'); await page.getByRole('button', { name: 'Iniciar evaluación' }).tap(); await prepare(page);
    await expect(page.getByRole('button', { name: 'Escuchar original' })).toBeEnabled({ timeout: 30000 });
    expect(audioFailures).toBe(1);
    // The first progress save reaches the server, but its answer is lost on the way back (phone with the screen off).
    let puts = 0, statuses: number[] = [];
    await page.route('**/progress', async route => { puts++; const response = await route.fetch(); statuses.push(response.status()); if (puts === 1) return route.abort('failed'); return route.fulfill({ response }); });
    // Works whatever protocol an earlier test left on the QA server: full listening (2 s clips) and a 100 somewhere.
    const sliders = page.getByRole('slider', { name: /Puntuación versión/ }); for (let i = 0; i < await sliders.count(); i++) await sliders.nth(i).press('End');
    await page.getByRole('button', { name: 'Escuchar original' }).tap(); await page.waitForTimeout(2600);
    for (const alias of ['A', 'B', 'C', 'D']) { await page.getByRole('button', { name: `Escuchar versión ${alias}`, exact: true }).tap(); await page.waitForTimeout(2600); }
    await page.getByRole('button', { name: 'Pausar versión D' }).tap();
    await expect.poll(() => statuses.filter(s => s === 200).length, { timeout: 40000 }).toBeGreaterThanOrEqual(2); // lost answer, 409, reconciled, saved
    expect(statuses).toContain(409);
    await expect(page.getByText('Avance guardado en el servidor')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: 'Comenzar comparación' })).toBeEnabled();
    expect(page.getByRole('button', { name: 'Recargar la página' })).toHaveCount(0);
    // A real conflict (another device wrote later) is explained next to the button, with a reload.
    await page.route('**/progress', route => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'El avance cambió en otra pestaña/dispositivo, o ya fue enviado. Recarga y retoma la sesión antes de continuar.' }) }));
    await page.route('**/api/sessions/*', route => route.request().method() === 'GET' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'x', version: 'test-1', progressRevision: 99, progress: { revision: 99, stage: 'compare', index: 0, answers: [], volume: 50, savedAt: 1 } }) }) : route.continue());
    await page.getByRole('slider', { name: 'Volumen general' }).fill('33');
    await expect(page.getByRole('button', { name: 'Recargar la página' })).toBeVisible({ timeout: 20000 });
    await expect(page.locator('.sync-blocked')).toContainText('otro dispositivo o pestaña');
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});
