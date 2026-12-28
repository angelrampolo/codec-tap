import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadStudy } from './study.mjs';
import { openDatabase } from './db.mjs';
import { createApp } from './app.mjs';
import { access, mkdir, copyFile } from 'node:fs/promises';
import { purgeExpired } from './progress.mjs';
import { runtimeConfig } from './runtime.mjs';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const audioRoot = path.resolve(process.env.AUDIO_ROOT || path.join(root, 'audio'));
const studyFile = path.resolve(process.env.STUDY_FILE || path.join(root, 'study/study.json'));
await mkdir(audioRoot, { recursive: true });
try { await access(studyFile); } catch { await mkdir(path.dirname(studyFile), { recursive: true }); await copyFile(path.join(root, 'study/study.json'), studyFile); }
const study = await loadStudy(studyFile, audioRoot);
const runtime = runtimeConfig(process.env, study.status);
await access(path.join(root, 'dist/index.html')).catch(() => { throw Error('Falta la interfaz compilada. Ejecuta npm run build.'); });
const db = await openDatabase(process.env.DATABASE_URL);
await purgeExpired(db);
const retentionTimer = setInterval(() => { void purgeExpired(db).catch(() => console.error('No se pudo completar la limpieza de conservación.')); }, 6 * 3600000).unref();
const app = createApp({ study, db, studyFile, audioRoot, distRoot: path.join(root, 'dist'), adminToken: process.env.ADMIN_TOKEN, publicUrl: runtime.publicUrl, trustProxy: runtime.trustProxy });
const server = app.listen(runtime.port, '0.0.0.0', () => console.log(`Escucha disponible en http://localhost:${runtime.port} (${study.status})`));
async function shutdown() { clearInterval(retentionTimer); server.close(async () => { await db?.end(); process.exit(0); }); setTimeout(() => process.exit(1), 10000).unref(); }
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
