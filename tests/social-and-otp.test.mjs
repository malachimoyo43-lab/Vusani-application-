import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('socialAuth implements popup OAuth for Google and Apple with APP_URL redirect URIs, state binding, PKCE, and JWKS verification', () => {
  const src = read('src/server/socialAuth.ts');
  const srcNoComments = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.match(src, /env\.APP_URL/);
  assert.doesNotMatch(srcNoComments, /req\.headers\.host/);
  assert.match(src, /\/auth\/callback\/\$\{provider\}/);
  assert.match(src, /code_challenge_method:\s*'S256'/);
  assert.match(src, /oauth_state_nonce/);
  assert.match(src, /timingSafeEqual/);
  assert.match(src, /crypto\.verify\('RSA-SHA256'/);
  assert.match(src, /https:\/\/www\.googleapis\.com\/oauth2\/v3\/certs/);
  assert.match(src, /https:\/\/appleid\.apple\.com\/auth\/keys/);
  assert.match(src, /response_mode:\s*'form_post'/);
  assert.match(src, /window\.opener\.postMessage\(msg,\s*window\.location\.origin\)/);
  assert.doesNotMatch(src, /postMessage\([^)]*'\*'/);
  const googleCb = src.slice(src.indexOf('export async function handleGoogleCallback'), src.indexOf('export function startAppleOAuth'));
  const appleCb = src.slice(src.indexOf('export async function handleAppleCallback'));
  assert.doesNotMatch(googleCb, /status\(50[234]\)/);
  assert.doesNotMatch(appleCb, /status\(50[234]\)/);
  assert.match(src, /isSuspended/);
});

test('server.ts registers Google GET and Apple POST/GET callbacks with and without trailing slashes and rate limits social/OTP endpoints', () => {
  const server = read('server.ts');
  assert.match(server, /app\.use\('\/api\/auth\/social',\s*authLimiter\)/);
  assert.match(server, /app\.use\('\/api\/auth\/email-otp\/send',\s*authLimiter\)/);
  assert.match(server, /app\.use\('\/api\/auth\/email-otp\/verify',\s*authLimiter\)/);
  assert.match(server, /'\/auth\/callback\/google',\s*'\/auth\/callback\/google\/'/);
  assert.match(server, /'\/auth\/callback\/apple',\s*'\/auth\/callback\/apple\/'/);
  assert.match(server, /express\.urlencoded\(\{\s*extended:\s*false\s*\}\)/);
});

test('apiGate allows public access to social auth URL/status and email OTP routes', () => {
  const gate = read('src/server/apiGate.ts');
  assert.match(gate, /auth\\\/social\\\/\(\?:providers\|google\\\/url\|apple\\\/url\)/);
  assert.match(gate, /email-otp\\\/\(\?:send\|verify\)/);
});

test('env.ts and .env.example default email OTP sender to vusanidigital@gmail.com and declare OAuth keys', () => {
  const envTs = read('src/server/env.ts');
  assert.match(envTs, /vusanidigital@gmail\.com/);
  for (const key of [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'APPLE_CLIENT_ID',
    'APPLE_TEAM_ID',
    'APPLE_KEY_ID',
    'APPLE_PRIVATE_KEY',
    'APPLE_CLIENT_SECRET',
  ]) {
    assert.match(envTs, new RegExp(`\\b${key}\\b`));
    const envExample = read('.env.example');
    assert.match(envExample, new RegExp(`^${key}=`, 'm'));
  }
  const envExample = read('.env.example');
  assert.match(envExample, /^AUTH_EMAIL_FROM=.*vusanidigital@gmail\.com/m);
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

test('SocialAuthButtons validates exact same origin and popup handle before accepting postMessage', () => {
  const ui = read('src/components/SocialAuthButtons.tsx');
  assert.match(ui, /function isTrustedOAuthOrigin[\s\S]{0,120}origin === window\.location\.origin/);
  assert.match(ui, /!isTrustedOAuthOrigin\(event\.origin\)/);
  assert.match(ui, /event\.source !== popupRef\.current/);
  assert.match(ui, /Continue with Google/);
  assert.match(ui, /Continue with Apple/);
  assert.match(ui, /popup\.closed/);
});

test('LandingPage and GuestGateSheet expose Google, Apple, and Email OTP flows', () => {
  const landing = read('src/components/LandingPage.tsx');
  assert.match(landing, /SocialAuthButtons/);
  assert.match(landing, /Email Code \(OTP\)/);
  assert.match(landing, /vusanidigital@gmail\.com/);
  assert.match(landing, /verifyEmailOtp/);

  const gateSheet = read('src/components/GuestGateSheet.tsx');
  assert.match(gateSheet, /SocialAuthButtons/);
});

test('first proof of email via OTP or social sign-in drops old password and invalidates prior sessions', () => {
  const routes = read('src/server/routes.ts');
  const otpVerify = routes.slice(
    routes.indexOf("apiRouter.post('/auth/email-otp/verify'"),
    routes.indexOf("apiRouter.post('/auth/upgrade-guest'")
  );
  assert.match(otpVerify, /CASE WHEN \$\{users\.emailVerified\} THEN \$\{users\.passwordHash\} ELSE NULL END/);
  assert.match(otpVerify, /CASE WHEN \$\{users\.emailVerified\} THEN \$\{users\.sessionVersion\} ELSE \$\{users\.sessionVersion\} \+ 1 END/);

  const social = read('src/server/socialAuth.ts');
  const byEmailBlock = social.slice(
    social.indexOf('if (byEmail) {'),
    social.indexOf('if (!found) {', social.indexOf('if (byEmail) {'))
  );
  assert.match(byEmailBlock, /if \(!identity\.emailVerified\)/);
  assert.match(byEmailBlock, /This email is not verified by the sign-in provider\./);
  assert.match(byEmailBlock, /if \(!byEmail\.emailVerified\)/);
  assert.match(byEmailBlock, /CASE WHEN \$\{users\.emailVerified\} THEN \$\{users\.passwordHash\} ELSE NULL END/);
  assert.match(byEmailBlock, /CASE WHEN \$\{users\.emailVerified\} THEN \$\{users\.sessionVersion\} ELSE \$\{users\.sessionVersion\} \+ 1 END/);
});

