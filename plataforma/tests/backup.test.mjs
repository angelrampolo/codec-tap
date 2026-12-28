import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import pg from 'pg';
const exec=promisify(execFile), bin='/usr/lib/postgresql/18/bin';
let supported=true;try{await access(path.join(bin,'initdb'));}catch{supported=false;}
test('Backup restores into an empty real PostgreSQL database and refuses a populated target', {skip:!supported},async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'escucha-backup-')),data=path.join(dir,'pg'),socket=path.join(dir,'socket');await mkdir(socket);let started=false;let source,target;
 try{
  await exec(path.join(bin,'initdb'),['-D',data,'--auth=trust','--no-locale','--encoding=UTF8']);
  await exec(path.join(bin,'pg_ctl'),['-D',data,'-l',path.join(dir,'pg.log'),'-o',`-h '' -k ${socket} -p 55479`,'-w','start']);started=true;
  source=new pg.Client({host:socket,port:55479,database:'postgres'});await source.connect();await source.query('CREATE TABLE backup_probe (score integer); INSERT INTO backup_probe VALUES (73)');await source.query('CREATE DATABASE escucha_restore');
  await mkdir(path.join(dir,'audio'));await writeFile(path.join(dir,'study.json'),'{}');
  const connection=database=>`postgresql://localhost/${database}?host=${encodeURIComponent(socket)}&port=55479`;
  const env={...process.env,DATABASE_URL:connection('postgres'),STUDY_FILE:path.join(dir,'study.json'),AUDIO_ROOT:path.join(dir,'audio')},output=path.join(dir,'backup');
  await exec(process.execPath,['scripts/backup.mjs','--backup',output],{env});
  assert.equal(JSON.parse(await readFile(path.join(output,'backup.json'))).complete,true);
  await exec(process.execPath,['scripts/backup.mjs','--restore-new',output],{env:{...env,DATABASE_URL:connection('escucha_restore')}});
  target=new pg.Client({host:socket,port:55479,database:'escucha_restore'});await target.connect();assert.equal((await target.query('SELECT score FROM backup_probe')).rows[0].score,73);
  await assert.rejects(exec(process.execPath,['scripts/backup.mjs','--restore-new',output],{env:{...env,DATABASE_URL:connection('escucha_restore')}}),e=>/tiene tablas/.test(e.stderr));
 }finally{await target?.end();await source?.end();if(started)await exec(path.join(bin,'pg_ctl'),['-D',data,'-m','fast','-w','stop']);await rm(dir,{recursive:true,force:true});}
});
