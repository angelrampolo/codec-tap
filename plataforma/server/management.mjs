import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import { schema, loadStudy, inspectWav, safeAudioPath, readAudio, MAX_AUDIO_BYTES } from './study.mjs';

// Package paths relative to AUDIO_ROOT, e.g. "f03/c02.wav" (CONTRATO_PAQUETE_ESTIMULOS §2, §6.2).
const relativeWav = /^(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/){0,4}[A-Za-z0-9_-][A-Za-z0-9._-]*\.wav$/;
export function packagePath(value) {
  const clean = String(value || '').trim().replace(/^\.\//, '').replace(/^audio\//, '');
  if (!relativeWav.test(clean) || clean.split('/').some(part => part === '..' || part === '.')) throw Error('Ruta no válida: use una ruta relativa como f03/c02.wav.');
  return clean;
}
import { purgeExpired } from './progress.mjs';

export function managementRoutes(app, { study, db, audioRoot, studyFile, publicUrl, authenticate, rateLimit }) {
  const checked = [rateLimit, authenticate];
  app.get('/api/admin/config', ...checked, async (_req, res) => {
    if (!studyFile) return res.status(503).json({ error: 'No se configuró una ruta editable de estudio.' });
    const bytes = await fs.readFile(studyFile); const configuration = JSON.parse(bytes);
    res.json({ configuration, hash: createHash('sha256').update(bytes).digest('hex'), databaseAvailable: !!db, studyFile, audioRoot });
  });
  app.post('/api/admin/config/validate', ...checked, async (req, res) => {
    const config = schema.parse(req.body);
    const directory = path.dirname(studyFile || path.join(audioRoot, 'study.json'));
    await fs.mkdir(directory, { recursive: true });
    const temporary = path.join(directory, `.validate-${randomUUID()}.json`);
    try { await fs.writeFile(temporary, JSON.stringify(config), { flag: 'wx', mode: 0o600 }); const loaded = await loadStudy(temporary, audioRoot, { checkAudio: true }); res.json({ valid: true, audioChecked: true, files: new Set([...[loaded.training, ...loaded.trials].filter(Boolean).flatMap(t => [t.reference, ...t.conditions.map(c => c.file)])]).size, warnings: loaded.warnings || [] }); }
    catch (error) { res.status(422).json({ error: error.message }); }
    finally { await fs.rm(temporary, { force: true }); }
  });
  let changing = false;
  app.put('/api/admin/config', ...checked, async (req, res) => {
    if (!studyFile) return res.status(503).json({ error: 'No hay configuración editable.' });
    if (changing) return res.status(409).json({ error: 'Hay otro cambio de configuración en curso.' });
    const body = z.object({ expectedHash: z.string(), configuration: schema }).strict().parse(req.body);
    changing = true;
    const temporary = `${studyFile}.${randomUUID()}.tmp`;
    try {
      const current = await fs.readFile(studyFile);
      if (createHash('sha256').update(current).digest('hex') !== body.expectedHash) return res.status(409).json({ error: 'Otra edición cambió el estudio. Recarga antes de guardar.' });
      if (body.configuration.status === 'active' && (!db || !publicUrl)) return res.status(422).json({ error: 'Configura PostgreSQL y dominio público antes de activar.' });
      if (body.configuration.status === 'active' && process.env.NODE_ENV === 'production' && new URL(publicUrl).protocol !== 'https:') return res.status(422).json({ error: 'El dominio público debe usar HTTPS en producción.' });
      const old = JSON.parse(current);
      if (old.status === 'active' && body.configuration.status === 'active' && old.version === body.configuration.version) return res.status(409).json({ error: 'Para modificar una convocatoria activa asigna una versión nueva, o ciérrala primero.' });
      await fs.writeFile(temporary, JSON.stringify(body.configuration, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      const loaded = await loadStudy(temporary, audioRoot);
      await fs.rename(temporary, studyFile);
      for (const key of Object.keys(study)) delete study[key];
      Object.assign(study, loaded);
      res.json({ saved: true, status: study.status, version: study.version, warnings: loaded.warnings || [] });
    } catch (error) { res.status(422).json({ error: error.message }); }
    finally { changing = false; await fs.rm(temporary, { force: true }); }
  });
  app.get('/api/admin/config/hash', ...checked, async (_req, res) => {
    if (!studyFile) return res.status(503).json({ error: 'No hay configuración editable.' });
    res.json({ hash: createHash('sha256').update(await fs.readFile(studyFile)).digest('hex') });
  });
  app.post('/api/admin/audio', ...checked, express.raw({ type: ['audio/wav','audio/x-wav','application/octet-stream'], limit: MAX_AUDIO_BYTES }), async (req, res) => {
    if (!Buffer.isBuffer(req.body)) return res.status(422).json({ error: 'Envía un archivo WAV como cuerpo binario.' });
    await fs.mkdir(audioRoot, { recursive: true });
    const name = `upload-${randomUUID()}.wav`, file = path.join(audioRoot, name);
    try { await fs.writeFile(file, req.body, { flag: 'wx', mode: 0o600 }); const audio = await inspectWav(file); res.status(201).json({ file: name, audio }); }
    catch (error) { await fs.rm(file, { force: true }); res.status(422).json({ error: error.message }); }
  });
  // Upload keeping the package's relative path. Never overwrites: an identical file is reported as
  // already present, a different one is rejected so a delivered stimulus cannot be replaced silently.
  app.post('/api/admin/audio/file', ...checked, express.raw({ type: ['audio/wav','audio/x-wav','application/octet-stream'], limit: MAX_AUDIO_BYTES }), async (req, res) => {
    let relative;
    try { relative = packagePath(req.query.path); } catch (error) { return res.status(422).json({ error: error.message }); }
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(422).json({ error: 'Envía un archivo WAV como cuerpo binario.' });
    await fs.mkdir(audioRoot, { recursive: true });
    const base = await fs.realpath(audioRoot), target = path.resolve(base, relative);
    if (!target.startsWith(base + path.sep)) return res.status(422).json({ error: 'La ruta sale de AUDIO_ROOT.' });
    await fs.mkdir(path.dirname(target), { recursive: true });
    const parent = await fs.realpath(path.dirname(target));
    if (parent !== base && !parent.startsWith(base + path.sep)) return res.status(422).json({ error: 'La ruta sale de AUDIO_ROOT.' });
    const sha256 = createHash('sha256').update(req.body).digest('hex');
    try {
      const existing = await readAudio(await safeAudioPath(audioRoot, relative));
      const same = createHash('sha256').update(existing).digest('hex') === sha256;
      return same ? res.json({ file: relative, sha256, status: 'already_present' }) : res.status(409).json({ error: `${relative} ya existe con otro contenido. Use un paquete con versión nueva o retire el archivo del volumen.` });
    } catch (error) { if (error.code !== 'ENOENT') return res.status(422).json({ error: error.message }); }
    const temporary = path.join(path.dirname(target), `.subida-${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temporary, req.body, { flag: 'wx', mode: 0o600 });
      const audio = await inspectWav(temporary);
      await fs.link(temporary, target);
      res.status(201).json({ file: relative, sha256, status: 'stored', audio });
    } catch (error) { res.status(error.code === 'EEXIST' ? 409 : 422).json({ error: error.code === 'EEXIST' ? `${relative} ya existe.` : error.message }); }
    finally { await fs.rm(temporary, { force: true }); }
  });
  // Server-side equivalent of `sha256sum -c HUELLAS.sha256` run inside AUDIO_ROOT (§6.2.2).
  app.post('/api/admin/audio/verify', ...checked, async (req, res) => {
    const { checksums } = z.object({ checksums: z.string().min(1).max(200000) }).strict().parse(req.body);
    const lines = [], results = [];
    for (const raw of checksums.split(/\r?\n/)) {
      if (!raw.trim()) continue;
      const match = raw.match(/^([0-9a-fA-F]{64}) [ *](.+)$/);
      if (!match) { results.push({ file: raw.slice(0, 200), status: 'MAL_FORMADA' }); lines.push(`${raw.slice(0, 200)}: línea mal formada`); continue; }
      let file = match[2], status;
      try { file = packagePath(file); const bytes = await readAudio(await safeAudioPath(audioRoot, file)); status = createHash('sha256').update(bytes).digest('hex') === match[1].toLowerCase() ? 'OK' : 'FAILED'; }
      catch (error) { status = error.code === 'ENOENT' ? 'FALTA' : 'ERROR'; }
      results.push({ file, status }); lines.push(`${file}: ${status}`);
    }
    const failed = results.filter(r => r.status !== 'OK').length;
    res.json({ ok: results.length > 0 && failed === 0, checked: results.length, failed, results, output: lines.join('\n') + (failed ? `\nsha256sum: AVISO: ${failed} de ${results.length} archivos no coinciden o faltan` : '') });
  });
  app.post('/api/admin/invitations', ...checked, async (req, res) => {
    if (!db) return res.status(503).json({ error: 'Configura PostgreSQL.' });
    const { count } = z.object({ count: z.number().int().min(1).max(500) }).strict().parse(req.body);
    const codes = [];
    for (let i = 0; i < count; i++) { const code = randomBytes(12).toString('hex').toUpperCase(); await db.query('INSERT INTO listening_invitations (study_id,study_version,code_hash) VALUES ($1,$2,$3)', [study.id, study.version, createHash('sha256').update(code).digest('hex')]); codes.push(code); }
    res.status(201).json({ studyId: study.id, version: study.version, codes });
  });
  app.post('/api/admin/retention/run', ...checked, async (_req, res) => res.json(await purgeExpired(db)));
}
