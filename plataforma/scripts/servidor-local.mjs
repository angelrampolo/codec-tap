// Arranca el servidor local de desarrollo con el entorno habitual (ver CLAUDE.md de Plataforma).
// Uso: node scripts/servidor-local.mjs   (equivale a PORT=3101 CODEC_PYTHON=... NODE_ENV=development RESULTADOS_ESPEJO=... node server/index.mjs)
import os from 'node:os';
import path from 'node:path';

process.env.PORT ||= '3101';
process.env.CODEC_PYTHON ||= path.join(os.homedir(), 'venv_cpu/bin/python');
process.env.NODE_ENV ||= 'development';
process.env.RESULTADOS_ESPEJO ||= 'https://escucha-ucuenca.up.railway.app';
await import('../server/index.mjs');
