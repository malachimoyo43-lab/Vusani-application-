import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  SESSION_TTL_MS,
  createOpaqueToken,
  hashActionToken,
  hashPassword,
  needsPasswordRehash,
  signSessionToken,
  validatePassword,
  verifyPassword,
  verifySessionToken,
} from '../src/lib/session.ts';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Mobile transport configs disable cleartext, wildcard navigation, and mixed content', () => {
  const capTs = read('capacitor.config.ts');
  assert.match(capTs, /cleartext:\s*false/);
  assert.match(capTs, /allowMixedContent:\s*false/);
  assert.doesNotMatch(capTs, /allowNavigation:\s*\[\s*['"]\*['"]\s*\]/);

  const capJson = JSON.parse(read('android/app/src/main/assets/capacitor.config.json'));
  assert.equal(capJson.server.cleartext, false);
  assert.equal(capJson.android.allowMixedContent, false);
  assert.equal(capJson.server.allowNavigation, undefined);

  const netCfg = read('android/app/src/main/res/xml/network_security_config.xml');
  assert.match(netCfg, /cleartextTrafficPermitted="false"/);
  assert.doesNotMatch(netCfg, /cleartextTrafficPermitted="true"/);
});

test('SESSION_SECRET fails closed in production when missing or under 32 bytes and is enforced at server startup', () => {
  const script = `
    import { getSessionSecret } from './src/lib/session.ts';
    getSessionSecret();
  `;
  const missingEnv = { ...process.env, NODE_ENV: 'production' };
  delete missingEnv.SESSION_SECRET;
  assert.throws(() => {
    execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      env: missingEnv,
      stdio: 'pipe',
    });
  });

  assert.throws(() => {
    execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, NODE_ENV: 'production', SESSION_SECRET: '   ' },
      stdio: 'pipe',
    });
  });

  assert.throws(() => {
    execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, NODE_ENV: 'production', SESSION_SECRET: 'too-short' },
      stdio: 'pipe',
    });
  });

  const validOut = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `import { getSessionSecret } from './src/lib/session.ts'; console.log(getSessionSecret().length);`],
    {
      env: { ...process.env, NODE_ENV: 'production', SESSION_SECRET: 'a'.repeat(32) },
      encoding: 'utf8',
    }
  );
  assert.equal(validOut.trim(), '32');

  const serverSrc = read('server.ts');
  assert.match(serverSrc, /import\s*\{\s*getSessionSecret\s*\}\s*from\s*'\.\/src\/lib\/session\.ts'/);
  const startIdx = serverSrc.indexOf('async function startServer()');
  const secretIdx = serverSrc.indexOf('getSessionSecret();', startIdx);
  const schemaIdx = serverSrc.indexOf('await ensureMarketplaceSchema();', startIdx);
  const listenIdx = serverSrc.indexOf('app.listen(', startIdx);
  assert.ok(startIdx !== -1 && secretIdx > startIdx, 'getSessionSecret() must be called inside startServer()');
  assert.ok(secretIdx < schemaIdx && secretIdx < listenIdx, 'getSessionSecret() must run before schema setup and app.listen()');
  assert.doesNotMatch(serverSrc, /function\s+getSessionSecret/);
});

test('Password policy enforces 12-128 chars with lowercase, uppercase, and digit', () => {
  assert.ok(validatePassword('Short1A'));
  assert.ok(validatePassword('alllowercase123'));
  assert.ok(validatePassword('ALLUPPERCASE123'));
  assert.ok(validatePassword('NoDigitsHereAtAll'));
  assert.ok(validatePassword('A'.repeat(129) + 'a1'));
  assert.equal(validatePassword('StrongPass123'), null);
});

test('scrypt hashing uses N=32768 format and supports legacy N=16384 verification + rehash detection', () => {
  const pw = 'VusaniStrongPass123';
  const modernHash = hashPassword(pw);
  assert.match(modernHash, /^scrypt\$32768\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.equal(verifyPassword(pw, modernHash), true);
  assert.equal(verifyPassword('WrongPassword123', modernHash), false);
  assert.equal(needsPasswordRehash(modernHash), false);

  const legacySalt = crypto.randomBytes(16).toString('hex');
  const legacyDerived = crypto
    .scryptSync(pw, legacySalt, 64, { N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 })
    .toString('hex');
  const legacyHash = `${legacySalt}:${legacyDerived}`;
  assert.equal(verifyPassword(pw, legacyHash), true);
  assert.equal(verifyPassword('WrongPassword123', legacyHash), false);
  assert.equal(needsPasswordRehash(legacyHash), true);
});

test('Opaque action tokens have >= 256-bit entropy and hash deterministically with SHA-256', () => {
  const t1 = createOpaqueToken(32);
  const t2 = createOpaqueToken(32);
  assert.notEqual(t1, t2);
  assert.ok(Buffer.from(t1, 'base64url').length >= 32);

  const h1 = hashActionToken(t1);
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.equal(h1, hashActionToken(t1));
  assert.notEqual(h1, hashActionToken(t2));
});

test('Session tokens enforce 24h TTL, reject expired/tampered tokens, and bind sessionVersion', () => {
  assert.equal(SESSION_TTL_MS, 24 * 60 * 60 * 1000);
  const token = signSessionToken({
    userId: 42,
    uid: 'vusani_test_42',
    isGuest: false,
    sessionVersion: 3,
  });
  const payload = verifySessionToken(token);
  assert.ok(payload);
  assert.equal(payload.userId, 42);
  assert.equal(payload.uid, 'vusani_test_42');
  assert.equal(payload.sv, 3);
  assert.ok(payload.exp - Date.now() <= SESSION_TTL_MS + 1000);
  assert.ok(payload.exp - Date.now() > SESSION_TTL_MS - 60_000);

  const expired = signSessionToken({
    userId: 42,
    uid: 'vusani_test_42',
    isGuest: false,
    sessionVersion: 3,
    ttlMs: -1000,
  });
  assert.equal(verifySessionToken(expired), null);

  const tampered = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
  assert.equal(verifySessionToken(tampered), null);
});

test('Auth middleware, apiGate, and client auth eliminate legacy plaintext passwords and enforce revocation', () => {
  const middleware = read('src/middleware/auth.ts');
  assert.match(middleware, /SESSION_REVOKED/);
  assert.match(middleware, /ACCOUNT_SUSPENDED/);
  assert.match(middleware, /EMAIL_NOT_VERIFIED/);
  assert.match(middleware, /REQUIRE_VERIFIED_EMAIL/);

  const gate = read('src/server/apiGate.ts');
  assert.match(gate, /verify-email\|reset-password/);

  const routes = read('src/server/routes.ts');
  assert.match(routes, /VERIFY_EMAIL_TTL_MS\s*=\s*24\s*\*\s*60\s*\*\s*60\s*\*\s*1000/);
  assert.match(routes, /RESET_PASSWORD_TTL_MS\s*=\s*60\s*\*\s*60\s*\*\s*1000/);
  assert.match(routes, /apiRouter\.post\('\/auth\/verify-email'/);
  assert.match(routes, /apiRouter\.post\('\/auth\/reset-password'/);
  assert.match(routes, /apiRouter\.post\('\/auth\/logout',\s*requireAuth/);

  const offline = read('src/lib/offlineStore.ts');
  assert.match(offline, /export function purgeLegacyAuthArtifacts/);
  assert.doesNotMatch(offline, /a\.password\s*===\s*password/);

  const authCtx = read('src/context/AuthContext.tsx');
  assert.match(authCtx, /purgeLegacyAuthArtifacts\(\)/);
  assert.doesNotMatch(authCtx, /saveLocalAccount\(/);
  assert.doesNotMatch(authCtx, /findLocalAccount\(/);
  assert.doesNotMatch(authCtx, /enqueueSync\('POST',\s*'\/api\/auth\/register'/);
});
