// Requires PostgreSQL client tools on the operator's machine; credentials only through environment.
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import pg from 'pg';
const args = process.argv.slice(2);
if (args.length !== 2 || !['--backup','--restore-new'].includes(args[0])) { console.log('Uso: node --env-file=.env scripts/backup.mjs --backup CARPETA_NUEVA\nRestaurar PostgreSQL en una base VACÍA: --restore-new CARPETA_RESPALDO\nDATABASE_URL debe apuntar al destino correcto. Los archivos se restauran manualmente desde audio/ y study.json del respaldo.'); process.exit(args.includes('--help') ? 0 : 1); }
const run = (command, options, env) => new Promise((resolve, reject) => { const child = spawn(command, options, { env, stdio: ['ignore','ignore','pipe'] }); child.stderr.resume(); child.on('error', () => reject(Error(`No se pudo ejecutar ${command}. Instale las herramientas cliente de PostgreSQL.`))); child.on('exit', code => code === 0 ? resolve() : reject(Error(`${command} terminó con código ${code}; revise conectividad, permisos y versión del cliente.`))); });
let db;
try {
  if (!process.env.DATABASE_URL) throw Error('Falta DATABASE_URL.');
  const directory = path.resolve(args[1]);
  const url = new URL(process.env.DATABASE_URL);
  if (!['postgres:','postgresql:'].includes(url.protocol)) throw Error('DATABASE_URL debe ser una URL PostgreSQL.');
  const env = { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGDATABASE: decodeURIComponent(url.pathname.slice(1)) };
  if (url.username) env.PGUSER = decodeURIComponent(url.username);
  if (url.password) env.PGPASSWORD = decodeURIComponent(url.password);
  const options = { host:'PGHOST', port:'PGPORT', dbname:'PGDATABASE', user:'PGUSER', password:'PGPASSWORD', sslmode:'PGSSLMODE', sslrootcert:'PGSSLROOTCERT', sslcert:'PGSSLCERT', sslkey:'PGSSLKEY', connect_timeout:'PGCONNECT_TIMEOUT', options:'PGOPTIONS', channel_binding:'PGCHANNELBINDING', application_name:'PGAPPNAME' };
  for (const [key,value] of url.searchParams) { if (!options[key]) throw Error('Parámetro de conexión no admitido por respaldo: ' + key); env[options[key]] = value; }
  if (args[0] === '--backup') {
    await fs.mkdir(directory, { mode: 0o700 });
    await run('pg_dump', ['--format=custom','--no-owner','--no-acl',`--file=${path.join(directory,'database.dump')}`], env);
    await fs.chmod(path.join(directory,'database.dump'),0o600);
    await fs.copyFile(process.env.STUDY_FILE || 'study/study.json', path.join(directory,'study.json'));
    await fs.cp(process.env.AUDIO_ROOT || 'audio', path.join(directory,'audio'), { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
    await fs.writeFile(path.join(directory,'backup.json'),JSON.stringify({ createdAt: new Date().toISOString(), format: 1, complete: true, note: 'PostgreSQL es una instantánea consistente; archivos copiados después. Evite editar el manifiesto o los WAV durante el respaldo.' },null,2), { mode: 0o600 });
    console.log('Respaldo completo. Guárdelo cifrado y pruebe la restauración en otra base.');
  } else {
    const metadata = JSON.parse(await fs.readFile(path.join(directory,'backup.json')));
    if (metadata.complete !== true) throw Error('El respaldo no figura como completo.');
    db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
    const tables = await db.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema')");
    if (tables.rows[0].n !== 0) throw Error('Restauración rechazada: la base de destino tiene tablas. Use una base nueva y vacía.');
    await run('pg_restore',['--dbname=','--exit-on-error','--single-transaction','--no-owner','--no-acl',path.join(directory,'database.dump')],env);
    console.log('Base restaurada. Copie study.json y audio/ a un volumen nuevo antes de arrancar la aplicación.');
  }
} catch (e) { console.error(e.message); process.exitCode = 1; }
finally { await db?.end(); }
