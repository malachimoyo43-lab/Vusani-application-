import test from 'node:test';
import assert from 'node:assert/strict';
import { apiGate } from '../src/server/apiGate.ts';

async function call(method, path, headers = {}) {
  const req = { method, path, headers, get: (n) => headers[n.toLowerCase()] };
  const out = { status: 200, passed: false };
  const res = {
    status(code) { out.status = code; return this; },
    json() { return this; },
  };
  await apiGate(req, res, () => { out.passed = true; });
  return out;
}

test('public health check is allowed', async () => {
  assert.equal((await call('GET', '/health')).passed, true);
});

test('private route is blocked without login', async () => {
  const out = await call('GET', '/me/export');
  assert.equal(out.passed, false);
  assert.equal(out.status, 401);
});

test('write from an unknown origin is blocked', async () => {
  const out = await call('POST', '/auth/login', {
    origin: 'https://evil.example',
    host: 'vusani.example',
  });
  assert.equal(out.passed, false);
  assert.equal(out.status, 403);
});
