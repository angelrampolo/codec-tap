// Loads a stimulus package (CONTRATO_PAQUETE_ESTIMULOS §2, §6.2) into AUDIO_ROOT keeping its relative paths.
// Usage:
//   ADMIN_TOKEN=... PUBLIC_URL=https://dominio node scripts/subir-paquete.mjs <carpeta-del-paquete-descomprimido>
// Steps: 1) upload every WAV under audio/ with its relative path (never overwrites),
//        2) verify HUELLAS.sha256 on the server (same as sha256sum -c inside AUDIO_ROOT),
//        3) validate study.json against the platform, inspecting the WAV files, and print warnings.
// It does NOT save or activate the manifest: that stays a manual step in /admin, after adding §5 fields.
import fs from 'node:fs/promises';
import path from 'node:path';

const [packageDir] = process.argv.slice(2);
const base = (process.env.PUBLIC_URL || process.env.ADMIN_URL || '').replace(/\/$/, '');
const token = process.env.ADMIN_TOKEN || '';
if (!packageDir || !base || token.length < 32) {
  console.error('Uso: ADMIN_TOKEN=<clave> PUBLIC_URL=<https://dominio> node scripts/subir-paquete.mjs <carpeta-del-paquete>');
  process.exit(2);
}
const audioDir = path.join(packageDir, 'audio');
const auth = { Authorization: `Bearer ${token}` };

async function walk(dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.wav')) out.push(full);
  }
  return out.sort();
}
async function call(url, init) {
  const res = await fetch(base + url, { ...init, headers: { ...auth, ...init.headers } });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

const files = await walk(audioDir);
if (!files.length) { console.error(`No hay WAV en ${audioDir}.`); process.exit(1); }
let failed = 0;
for (const file of files) {
  const relative = path.relative(audioDir, file).split(path.sep).join('/');
  const { status, body } = await call(`/api/admin/audio/file?path=${encodeURIComponent(relative)}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: await fs.readFile(file) });
  if (status === 201 || status === 200) console.log(`${relative}: ${body.status === 'already_present' ? 'ya estaba (idéntico)' : 'cargado'}`);
  else { failed++; console.error(`${relative}: ERROR ${status} ${body.error || ''}`); }
}
console.log(`\nCarga: ${files.length - failed} de ${files.length} archivos.`);

const checksums = await fs.readFile(path.join(packageDir, 'HUELLAS.sha256'), 'utf8').catch(() => '');
if (!checksums) { console.error('Falta HUELLAS.sha256 en el paquete.'); failed++; }
else {
  const { status, body } = await call('/api/admin/audio/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ checksums }) });
  console.log('\n== Comprobación de huellas en el servidor (sha256sum -c) ==');
  console.log(status === 200 ? body.output : `ERROR ${status} ${body.error || ''}`);
  if (status !== 200 || !body.ok) failed++;
}

const manifest = await fs.readFile(path.join(packageDir, 'study.json'), 'utf8').catch(() => '');
if (!manifest) { console.error('Falta study.json en el paquete.'); failed++; }
else {
  const { status, body } = await call('/api/admin/config/validate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: manifest });
  console.log('\n== Validación del manifiesto con los WAV cargados ==');
  if (status === 200) { console.log(`Válido: ${body.files} archivos WAV revisados.`); for (const w of body.warnings || []) console.log(`Aviso: ${w}`); }
  else { failed++; console.error(`ERROR ${status} ${body.error || ''}`); }
}
console.log(failed ? '\nResultado: HAY FALLOS. No continuar con el paquete; devolverlo a su responsable.' : '\nResultado: paquete cargado y verificado. Falta completar los campos del §5 en /admin y guardar.');
process.exit(failed ? 1 : 0);
