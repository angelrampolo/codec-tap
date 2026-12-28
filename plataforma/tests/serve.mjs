import path from 'node:path';
import { fixture, adminToken } from './fixtures.mjs';
import { createApp } from '../server/app.mjs';
const f = await fixture();
const port = Number(process.argv[3]);
if (process.argv[2] === 'draft') f.study.status = 'draft';
const server = createApp({ study:f.study,db:f.db,studyFile:f.file,audioRoot:f.directory,distRoot:path.resolve('dist'),publicUrl:`http://127.0.0.1:${port}`,adminToken }).listen(port,'127.0.0.1',()=>console.log(`QA ${port}`));
for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>server.close(async()=>{await f.cleanup();process.exit();}));
