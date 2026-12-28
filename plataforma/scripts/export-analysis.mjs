import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tableCsv, exportVersion } from '../server/analysis.mjs';

export async function writeAnalysisExport(bundle, target) {
  if (bundle.export_version !== exportVersion) throw Error('La versión de exportación cambió. Actualiza este proyecto antes de descargar.');
  const output = path.resolve(target);
  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.mkdir(output, { mode: 0o700 }); // Never overwrite a previous research export.
  for (const [name, rows] of Object.entries(bundle.tables)) {
    await fs.writeFile(path.join(output, bundle.dictionary.tables[name].filename), tableCsv(name, rows), { mode: 0o600 });
  }
  await fs.writeFile(path.join(output, 'diccionario.json'), JSON.stringify(bundle.dictionary, null, 2), { mode: 0o600 });
  await fs.writeFile(path.join(output, 'raw-sessions.json'), JSON.stringify(bundle.raw_sessions, null, 2), { mode: 0o600 });
  await fs.writeFile(path.join(output, 'exportacion.json'), JSON.stringify({ export_version: bundle.export_version, exported_at_utc: bundle.exported_at_utc, rows: Object.fromEntries(Object.entries(bundle.tables).map(([name, rows])=>[name, rows.length])) }, null, 2), { mode: 0o600 });
  return output;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (!process.env.PUBLIC_URL || !process.env.ADMIN_TOKEN) throw Error('Configura PUBLIC_URL y ADMIN_TOKEN en el entorno o .env. No pases la clave por argumentos.');
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 2 || args[0] !== '--out')) throw Error('Uso: npm run export:analysis -- --out exports/nueva-carpeta');
    const target = args[1] || `exports/escucha-${new Date().toISOString().replaceAll(':','-').replaceAll('.','-')}`;
    const response = await fetch(new URL('/api/admin/export?format=bundle', process.env.PUBLIC_URL), { headers: { Authorization: `Bearer ${process.env.ADMIN_TOKEN}` }, signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw Error(`No se descargaron los datos (HTTP ${response.status}). Revisa el servidor y la clave administrativa.`);
    const bundle = await response.json();
    const output = await writeAnalysisExport(bundle, target);
    console.log(`Exportación lista: ${output}\nSesiones: ${bundle.tables.sessions.length}. Filas de puntuaciones: ${bundle.tables.ratings.length}. Práctica separada de resultados experimentales.`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
