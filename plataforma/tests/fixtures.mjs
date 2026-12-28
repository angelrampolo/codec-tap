import { PGlite } from '@electric-sql/pglite';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { migration } from '../server/db.mjs';
import { loadStudy } from '../server/study.mjs';
export const adminToken = 'test-only-admin-token-000000000000000000';
export function wav({ seconds = 2, sampleRate = 24000, frequency = 440 } = {}) {
  const samples = Math.round(seconds * sampleRate), b = Buffer.alloc(44 + samples*2);
  b.write('RIFF',0); b.writeUInt32LE(b.length-8,4); b.write('WAVEfmt ',8); b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(1,22); b.writeUInt32LE(sampleRate,24); b.writeUInt32LE(sampleRate*2,28); b.writeUInt16LE(2,32); b.writeUInt16LE(16,34); b.write('data',36); b.writeUInt32LE(samples*2,40);
  for (let i=0;i<samples;i++) b.writeInt16LE(Math.round(1000 * Math.sin(2*Math.PI*frequency*i/sampleRate)),44+2*i);
  return b;
}
export async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(),'escucha-test-'));
  await writeFile(path.join(directory,'sample.wav'),wav());
  const trial = id => ({ id, title: `Fragmento ${id}`, category: 'Voz', reference: 'sample.wav', conditions: [
    { id:'test',label:'Códec de test',role:'codec',file:'sample.wav',bitrate:6 },
    { id:'a35',label:'Ancla 3,5 kHz',role:'anchor35',file:'sample.wav' },
    { id:'a70',label:'Ancla 7 kHz',role:'anchor70',file:'sample.wav' }
  ] });
  const config = { id:'integration',version:'test-1',status:'active',title:'Prueba automatizada',contact:'Contacto de pruebas',retentionPolicy:'Datos sintéticos: se eliminan al terminar las pruebas.',consentVersion:'1',protocolReviewed:true,minListenSeconds:1,training:trial('training'),trials:[trial('voice')] };
  const file = path.join(directory,'study.json'); await writeFile(file,JSON.stringify(config));
  const study = await loadStudy(file,directory), db = new PGlite(); await db.exec(migration);
  return { directory, file, config, study, db, cleanup: async () => { await db.close(); await rm(directory,{recursive:true,force:true}); } };
}
