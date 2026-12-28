import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runtimeConfig } from '../server/runtime.mjs';

test('Railway configuration validates ports, origins, secrets and HTTPS for an active study', () => {
  assert.equal(runtimeConfig({}, 'draft').port, 3000);
  assert.throws(() => runtimeConfig({ PORT: 'abc' }, 'draft'), /PORT/);
  assert.throws(() => runtimeConfig({ PUBLIC_URL: 'https://example.org/path' }, 'draft'), /origen/);
  assert.throws(() => runtimeConfig({}, 'active'), /DATABASE_URL/);
  const env = { NODE_ENV: 'production', PORT: '8080', DATABASE_URL: 'postgres://test', ADMIN_TOKEN: 'x'.repeat(32), RAILWAY_PUBLIC_DOMAIN: 'study.example.org', TRUST_PROXY: '1' };
  assert.deepEqual(runtimeConfig(env, 'active'), { port: 8080, publicUrl: 'https://study.example.org', trustProxy: true });
  assert.throws(() => runtimeConfig({ ...env, PUBLIC_URL: 'http://example.org' }, 'active'), /HTTPS/);
});
