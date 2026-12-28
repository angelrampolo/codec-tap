import { access } from 'node:fs/promises';
import { loadStudy } from '../server/study.mjs';
import { runtimeConfig } from '../server/runtime.mjs';

const study = await loadStudy(process.env.STUDY_FILE || 'study/study.json', process.env.AUDIO_ROOT || 'audio', { checkAudio: true });
for (const warning of study.warnings || []) console.log(`Aviso del acuerdo de estímulos: ${warning}`);
const runtime = runtimeConfig(process.env, study.status);
await access('dist/index.html');
console.log(`Preparación de despliegue válida: modo ${study.status}, puerto ${runtime.port}, ${study.trials.length} fragmentos.`);
console.log(study.status === 'active' ? 'WAV y configuración validados. Falta comprobar conexión PostgreSQL y reproducción en el dominio de destino.' : 'La demostración está lista. No se recogerán respuestas de investigación.');
