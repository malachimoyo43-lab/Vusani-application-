import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
const exists = (rel) => fs.existsSync(path.resolve(process.cwd(), rel));

test('Google and Apple social login files, routes, env vars, and CSP origins are removed', () => {
  assert.equal(exists('src/server/socialAuth.ts'), false);
  assert.equal(exists('src/components/SocialAuthButtons.tsx'), false);

  const server = read('server.ts');
  assert.doesNotMatch(server, /socialAuth/);
  assert.doesNotMatch(server, /\/api\/auth\/social/);
  assert.doesNotMatch(server, /\/auth\/callback\/google/);
  assert.doesNotMatch(server, /\/auth\/callback\/apple/);
  assert.doesNotMatch(server, /appleid\.cdn-apple\.com|appleid\.apple\.com|accounts\.google\.com/);
  assert.match(server, /app\.use\('\/api\/auth\/email-otp\/send',\s*authLimiter\)/);
  assert.match(server, /app\.use\('\/api\/auth\/email-otp\/verify',\s*authLimiter\)/);

  const routes = read('src/server/routes.ts');
  assert.doesNotMatch(routes, /socialAuth/);
  assert.doesNotMatch(routes, /\/auth\/social\//);

  const gate = read('src/server/apiGate.ts');
  assert.doesNotMatch(gate, /auth\\\/social/);
  assert.match(gate, /email-otp\\\/\(\?:send\|verify\)/);

  const authContext = read('src/context/AuthContext.tsx');
  assert.doesNotMatch(authContext, /completeSocialAuth/);
});

test('env.ts and .env.example default email OTP sender to vusanidigital@gmail.com without Google/Apple OAuth keys', () => {
  const envTs = read('src/server/env.ts');
  const envExample = read('.env.example');
  assert.match(envTs, /vusanidigital@gmail\.com/);
  assert.match(envExample, /^AUTH_EMAIL_FROM=.*vusanidigital@gmail\.com/m);
  for (const key of [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'APPLE_CLIENT_ID',
    'APPLE_TEAM_ID',
    'APPLE_KEY_ID',
    'APPLE_PRIVATE_KEY',
    'APPLE_CLIENT_SECRET',
  ]) {
    assert.doesNotMatch(envTs, new RegExp(`\\b${key}\\b`));
    assert.doesNotMatch(envExample, new RegExp(`^${key}=`, 'm'));
  }
});

test('routes.ts implements secure 6-digit email OTP send/verify with vusanidigital@gmail.com, cooldown, lockout, and single-use consumption', () => {
  const routes = read('src/server/routes.ts');
  assert.match(routes, /reply_to:\s*env\.AUTH_EMAIL_SENDER/);
  assert.match(routes, /apiRouter\.post\('\/auth\/email-otp\/send'/);
  assert.match(routes, /apiRouter\.post\('\/auth\/email-otp\/verify'/);
  assert.match(routes, /crypto\.randomInt\(0,\s*1_000_000\)/);
  assert.match(routes, /EMAIL_OTP_COOLDOWN_MS/);
  assert.match(routes, /EMAIL_OTP_MAX_FAILURES/);
  assert.match(routes, /OTP_LOCKED_TEMP/);
  assert.match(routes, /purpose:\s*'email_otp'/);
  assert.match(routes, /EMAIL_NOT_CONFIGURED/);
  assert.doesNotMatch(routes, /console\.log\([^)]*code/);
});

test('clearSessionCookie clears both partitioned and unpartitioned session cookies', () => {
  const mw = read('src/middleware/auth.ts');
  assert.match(mw, /res\.append\('Set-Cookie',\s*base\)/);
  assert.match(mw, /Partitioned/);
});

test('LandingPage and GuestGateSheet remove Google/Apple sign-in while keeping Guest, Create Account, Login, and Email OTP', () => {
  const landing = read('src/components/LandingPage.tsx');
  assert.doesNotMatch(landing, /SocialAuthButtons/);
  assert.doesNotMatch(landing, /Continue with Google|Continue with Apple/);
  assert.match(landing, /Continue as Guest/);
  assert.match(landing, /Create Account/);
  assert.match(landing, /Login/);
  assert.match(landing, /Email Code \(OTP\)/);
  assert.match(landing, /vusanidigital@gmail\.com/);
  assert.match(landing, /verifyEmailOtp/);

  const gateSheet = read('src/components/GuestGateSheet.tsx');
  assert.doesNotMatch(gateSheet, /SocialAuthButtons/);
  assert.doesNotMatch(gateSheet, /Continue with Google|Continue with Apple/);
  assert.match(gateSheet, /Create Account/);
  assert.match(gateSheet, /Login/);
});

test('first proof of email via OTP drops old password and invalidates prior sessions', () => {
  const routes = read('src/server/routes.ts');
  const otpVerify = routes.slice(
    routes.indexOf("apiRouter.post('/auth/email-otp/verify'"),
    routes.indexOf("apiRouter.post('/auth/upgrade-guest'")
  );
  assert.match(otpVerify, /CASE WHEN \$\{users\.emailVerified\} THEN \$\{users\.passwordHash\} ELSE NULL END/);
  assert.match(otpVerify, /CASE WHEN \$\{users\.emailVerified\} THEN \$\{users\.sessionVersion\} ELSE \$\{users\.sessionVersion\} \+ 1 END/);
});
