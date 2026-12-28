import { loadStudy } from '../server/study.mjs';
// Always inspects the WAV files, also for a draft (CONTRATO_PAQUETE_ESTIMULOS §6.2.3).
const study = await loadStudy(process.env.STUDY_FILE || 'study/study.json', process.env.AUDIO_ROOT || 'audio', { checkAudio: true });
console.log(`Configuración válida. Estado: ${study.status}. Fragmentos: ${study.trials.length}. WAV revisados.`);
for (const warning of study.warnings || []) console.log(`Aviso del acuerdo de estímulos: ${warning}`);
if (study.status !== 'active') console.log('La convocatoria no está activa; la vista previa no recoge respuestas.');
