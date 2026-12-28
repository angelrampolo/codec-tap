import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const compiled = ts.transpileModule(await readFile(new URL('../src/audio.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const { ListeningEngine } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const gain = () => ({ gain: { value: 0, cancelScheduledValues() {}, setValueCurveAtTime() {}, setTargetAtTime() {} }, connect() {}, disconnect() {} });
class Context {
  currentTime = 0;
  state = 'running';
  destination = {};
  sources = [];
  constructor(options) { this.sampleRate = options?.sampleRate || 48000; }
  createGain() { return gain(); }
  createBufferSource() { const source = { connect() {}, disconnect() {}, stop() {}, start(time, offset) { this.offset = offset; this.startTime = time; } }; this.sources.push(source); return source; }
  resume() { return Promise.resolve(); }
  close() { return Promise.resolve(); }
}

test('Transport keeps position when switching, seeks outside a disabled loop and cancels pending playback on pause', async () => {
  const previous = globalThis.AudioContext;
  globalThis.AudioContext = Context;
  try {
    const e = new ListeningEngine(24000);
    assert.equal(e.context.sampleRate, 24000);
    e.duration = e.loopEnd = 10;
    e.buffers.set('a', {}); e.buffers.set('b', {});
    e.setRegion(2, 4); e.setLoop(false); e.seek(8);
    assert.equal(e.position(), 8);
    await e.play('a');
    assert.equal(e.source.offset, 8);
    e.context.currentTime = e.started + 0.3;
    await e.play('b');
    assert.equal(e.source.offset, 8.3);
    e.setLoop(true);
    await Promise.resolve();
    assert.equal(e.position(), 2);
    e.pause();
    let resume;
    e.context.resume = () => new Promise(resolve => { resume = resolve; });
    const pending = e.play('a'); e.pause(); resume(); await pending;
    assert.equal(e.playing, false);
    e.close();
  } finally { globalThis.AudioContext = previous; }
});


test('Coverage merges repetitions, excludes muted playback and does not treat seeking as listening', async () => {
  const previous=globalThis.AudioContext;globalThis.AudioContext=Context;
  try {const e=new ListeningEngine();e.duration=e.loopEnd=4;e.buffers.set('a',{});e.setLoop(false);
    await e.play('a');e.context.currentTime=e.started+1;e.pause();assert.deepEqual(e.coverageSnapshot().a,[[0,1]]);
    e.seek(3);await e.play('a');e.context.currentTime=e.started+0.5;e.pause();assert.deepEqual(e.coverageSnapshot().a,[[0,1],[3,3.5]]);
    e.volume(0);e.seek(1);await e.play('a');e.context.currentTime=e.started+1;e.pause();assert.deepEqual(e.coverageSnapshot().a,[[0,1],[3,3.5]]);
    e.volume(1);e.setRegion(1,3);e.setLoop(true);e.seek(1);await e.play('a');e.context.currentTime=e.started+5;e.pause();assert.deepEqual(e.coverageSnapshot().a,[[0,3.5]]);e.close();
  }finally{globalThis.AudioContext=previous;}
});
