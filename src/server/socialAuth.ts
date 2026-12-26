import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { signSessionToken } from '../lib/session.ts';
import { extractCookieValue, SESSION_COOKIE_NAME } from '../middleware/auth.ts';
import { env } from './env.ts';
import { isReservedName, normalizeUserText } from './security.ts';

export type SocialProvider = 'google' | 'apple';

const STATE_COOKIE_NAME = 'oauth_state_nonce';
const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const JWKS_TTL_MS = 60 * 60 * 1000;

interface PendingStateEntry {
  provider: SocialProvider;
  nonceHash: string;
  oidcNonce: string;
  codeVerifier?: string;
  expiresAt: number;
}

interface JwksCacheEntry {
  keys: Array<Record<string, any>>;
  fetchedAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __vusaniOAuthStates?: Map<string, PendingStateEntry>;
  __vusaniJwksCache?: Map<string, JwksCacheEntry>;
};

const pendingStates = (globalStore.__vusaniOAuthStates ??= new Map());
const jwksCache = (globalStore.__vusaniJwksCache ??= new Map());

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function sha256Base64Url(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('base64url');
}

function isHttpsRequest(req: Request): boolean {
  return (
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production'
  );
}

/** Always construct OAuth redirect URIs from APP_URL — never from req.headers.host. */
export function getSocialAppBaseUrl(): string {
  const configured = (env.APP_URL || '').replace(/\/+$/, '');
  if (configured) return configured;
  return 'http://localhost:3000';
}

export function getSocialCallbackUrl(provider: SocialProvider): string {
  return `${getSocialAppBaseUrl()}/auth/callback/${provider}`;
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export function isAppleOAuthConfigured(): boolean {
  const hasSecret =
    Boolean(env.APPLE_CLIENT_SECRET) ||
    Boolean(env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY);
  return Boolean(env.APPLE_CLIENT_ID && hasSecret);
}

function createOAuthState(
  provider: SocialProvider,
  withPkce: boolean
): { state: string; cookieNonce: string; oidcNonce: string; codeVerifier?: string; codeChallenge?: string } {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt <= now) pendingStates.delete(k);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }

  const state = crypto.randomBytes(32).toString('base64url');
  const cookieNonce = crypto.randomBytes(32).toString('base64url');
  const oidcNonce = crypto.randomBytes(24).toString('base64url');
  const codeVerifier = withPkce ? crypto.randomBytes(32).toString('base64url') : undefined;
  const codeChallenge = codeVerifier ? sha256Base64Url(codeVerifier) : undefined;

  pendingStates.set(state, {
    provider,
    nonceHash: sha256Hex(cookieNonce),
    oidcNonce,
    codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });

  return { state, cookieNonce, oidcNonce, codeVerifier, codeChallenge };
}

function consumeOAuthState(
  provider: SocialProvider,
  incomingState: string | undefined,
  cookieNonce: string | undefined
): PendingStateEntry | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState); // single-use
  if (entry.provider !== provider) return null;
  if (entry.expiresAt <= Date.now()) return null;

  const expected = Buffer.from(entry.nonceHash, 'utf8');
  const actual = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return null;
  }
  return entry;
}

function setStateCookie(req: Request, res: Response, nonce: string): void {
  const secure = isHttpsRequest(req);
  // Unpartitioned SameSite=None; Secure cookie so popup & preview iframe share the cookie jar.
  res.cookie(STATE_COOKIE_NAME, nonce, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/auth/callback',
    maxAge: STATE_TTL_MS,
  });
}

function clearStateCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  res.clearCookie(STATE_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/auth/callback',
  });
}

function setOAuthSessionCookie(req: Request, res: Response, token: string): void {
  const secure = isHttpsRequest(req);
  // Unpartitioned SameSite=None; Secure cookie so the popup callback session is visible in the iframe.
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
    maxAge: 24 * 60 * 60 * 1000,
  });
}

function renderOAuthCallbackHtml(
  success: boolean,
  provider: SocialProvider,
  errorMessage?: string,
  cspNonce?: string
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider }
    : {
        type: 'OAUTH_AUTH_ERROR',
        provider,
        error: errorMessage || 'Sign-in could not be completed.',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const text = success
    ? 'Sign-in successful. This window will close automatically.'
    : 'Sign-in could not be completed. You can close this window and try again.';
  const nonceAttr = cspNonce ? ` nonce="${cspNonce.replace(/[^A-Za-z0-9+/=_-]/g, '')}"` : '';

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Vusani Sign-In</title>
  </head>
  <body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;color:#111815;background:#f7f7f0;">
    <script${nonceAttr}>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${text}</p>
  </body>
</html>`;
}

async function fetchJwks(jwksUrl: string): Promise<Array<Record<string, any>>> {
  const cached = jwksCache.get(jwksUrl);
  if (cached && Date.now() - cached.fetchedAt < JWKS_TTL_MS && cached.keys.length > 0) {
    return cached.keys;
  }
  const res = await fetch(jwksUrl, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) {
    throw new Error(`Failed to load provider keys (${res.status}).`);
  }
  const data = (await res.json()) as { keys?: Array<Record<string, any>> };
  if (!Array.isArray(data?.keys) || data.keys.length === 0) {
    throw new Error('Provider JWKS response was empty.');
  }
  jwksCache.set(jwksUrl, { keys: data.keys, fetchedAt: Date.now() });
  return data.keys;
}

interface VerifiedIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

function decodeBase64UrlJson(segment: string): Record<string, any> {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
}

async function verifyOidcIdToken(params: {
  idToken: string;
  jwksUrl: string;
  validIssuers: string[];
  expectedAudience: string;
  expectedNonce: string;
}): Promise<VerifiedIdentity> {
  const parts = params.idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed ID token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new Error('Unsupported ID token algorithm or missing key id.');
  }

  let keys = await fetchJwks(params.jwksUrl);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    jwksCache.delete(params.jwksUrl);
    keys = await fetchJwks(params.jwksUrl);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error('Signing key not found.');
  }

  const publicKey = crypto.createPublicKey({ key: jwk as any, format: 'jwk' });
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = Buffer.from(sigB64, 'base64url');
  const validSig = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
  if (!validSig) {
    throw new Error('ID token signature verification failed.');
  }

  const claims = decodeBase64UrlJson(payloadB64);
  if (!params.validIssuers.includes(String(claims.iss || ''))) {
    throw new Error('ID token issuer mismatch.');
  }
  const audMatch = Array.isArray(claims.aud)
    ? claims.aud.includes(params.expectedAudience)
    : claims.aud === params.expectedAudience;
  if (!audMatch) {
    throw new Error('ID token audience mismatch.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || claims.exp < nowSec - 30) {
    throw new Error('ID token has expired.');
  }
  if (typeof claims.iat === 'number' && claims.iat > nowSec + 300) {
    throw new Error('ID token issued-at time is invalid.');
  }

  const actualNonce = typeof claims.nonce === 'string' ? claims.nonce : '';
  const expectedBuf = Buffer.from(params.expectedNonce, 'utf8');
  const actualBuf = Buffer.from(actualNonce, 'utf8');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    throw new Error('ID token nonce mismatch.');
  }

  const sub = String(claims.sub || '').trim();
  const email = String(claims.email || '').trim().toLowerCase();
  const emailVerified = claims.email_verified === true || claims.email_verified === 'true';
  if (!sub || !email) {
    throw new Error('ID token missing required identity claims.');
  }
  if (!emailVerified) {
    throw new Error('Provider email address is not verified.');
  }

  return {
    sub,
    email,
    emailVerified,
    name: String(claims.name || '').trim(),
  };
}

function buildAppleClientSecret(): string {
  if (env.APPLE_CLIENT_SECRET) {
    return env.APPLE_CLIENT_SECRET;
  }
  const pem = env.APPLE_PRIVATE_KEY.replace(/\\n/g, '\n');
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: 'ES256', kid: env.APPLE_KEY_ID, typ: 'JWT' }),
    'utf8'
  ).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: env.APPLE_TEAM_ID,
      iat: now,
      exp: now + 5 * 60,
      aud: 'https://appleid.apple.com',
      sub: env.APPLE_CLIENT_ID,
    }),
    'utf8'
  ).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const signature = crypto
    .sign('sha256', Buffer.from(signingInput, 'utf8'), {
      key: pem,
      dsaEncoding: 'ieee-p1363',
    })
    .toString('base64url');
  return `${signingInput}.${signature}`;
}

function sanitizeSocialDisplayName(rawName: string, email: string): string {
  const cleaned = normalizeUserText(rawName, 52);
  if (cleaned.length >= 2 && !isReservedName(cleaned)) {
    return cleaned;
  }
  const local = normalizeUserText(email.split('@')[0] || 'Founder', 52);
  if (local.length >= 2 && !isReservedName(local)) {
    return local;
  }
  return 'Vusani Founder';
}

async function upsertAndIssueSession(
  req: Request,
  res: Response,
  provider: SocialProvider,
  identity: VerifiedIdentity
): Promise<{ ok: true } | { ok: false; error: string }> {
  const providerUid = `${provider}_${identity.sub}`;
  const normalizedEmail = identity.email.trim().toLowerCase().slice(0, 180);
  const safeName = sanitizeSocialDisplayName(identity.name, normalizedEmail);
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);

  let [found] = await db.select().from(users).where(eq(users.uid, providerUid)).limit(1);

  if (!found) {
    const [byEmail] = await db
      .select()
      .from(users)
      .where(and(sql`lower(${users.email}) = ${normalizedEmail}`, eq(users.isGuest, false)))
      .limit(1);
    if (byEmail) {
      if (!identity.emailVerified) {
        return { ok: false, error: 'This email is not verified by the sign-in provider.' };
      }
      found = byEmail;
      if (!byEmail.emailVerified) {
        const [verifiedRow] = await db
          .update(users)
          .set({
            emailVerified: true,
            // First proof of this email: drop any old password and end old sessions.
            passwordHash: sql`CASE WHEN ${users.emailVerified} THEN ${users.passwordHash} ELSE NULL END`,
            sessionVersion: sql`CASE WHEN ${users.emailVerified} THEN ${users.sessionVersion} ELSE ${users.sessionVersion} + 1 END`,
          })
          .where(eq(users.id, byEmail.id))
          .returning();
        if (verifiedRow) found = verifiedRow;
      }
    }
  }

  if (!found) {
    const [created] = await db
      .insert(users)
      .values({
        uid: providerUid,
        email: normalizedEmail,
        displayName: safeName,
        passwordHash: null,
        isGuest: false,
        emailVerified: true,
        role: 'buyer',
        lastActiveDate: today,
        xp: 50,
        streakDays: 1,
        registrationSteps: {
          nameSearch: false,
          pbc: false,
          zimra: false,
          bank: false,
          _termsAcceptedAt: nowIso,
          _privacyAcceptedAt: nowIso,
          _ageConfirmed: true,
          _marketingOptIn: false,
        } as any,
      })
      .returning();
    found = created;
  }

  if (!found) {
    return { ok: false, error: 'Could not create or load account.' };
  }
  if (found.isSuspended) {
    return { ok: false, error: 'Account is suspended by an administrator.' };
  }

  const token = signSessionToken({
    userId: found.id,
    uid: found.uid,
    isGuest: false,
    sessionVersion: found.sessionVersion ?? 0,
  });
  setOAuthSessionCookie(req, res, token);
  return { ok: true };
}

export function getSocialProvidersStatus(_req: Request, res: Response) {
  return res.json({
    googleConfigured: isGoogleOAuthConfigured(),
    appleConfigured: isAppleOAuthConfigured(),
    emailOtpConfigured: Boolean(env.RESEND_API_KEY),
    emailOtpSender: env.AUTH_EMAIL_SENDER,
  });
}

export function startGoogleOAuth(req: Request, res: Response) {
  if (!isGoogleOAuthConfigured()) {
    return res.status(503).json({
      error: 'Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Settings > Secrets.',
      code: 'OAUTH_NOT_CONFIGURED',
    });
  }
  const { state, cookieNonce, oidcNonce, codeChallenge } = createOAuthState('google', true);
  setStateCookie(req, res, cookieNonce);

  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: getSocialCallbackUrl('google'),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce: oidcNonce,
    code_challenge: codeChallenge || '',
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
}

export async function handleGoogleCallback(req: Request, res: Response) {
  const errParam = typeof req.query.error === 'string' ? req.query.error : undefined;
  const code = typeof req.query.code === 'string' ? req.query.code : undefined;
  const state = typeof req.query.state === 'string' ? req.query.state : undefined;
  const cookieNonce = extractCookieValue(req.headers.cookie, STATE_COOKIE_NAME) || undefined;

  const cspNonce = String(res.locals?.cspNonce || '');
  clearStateCookie(req, res);

  if (errParam || !code) {
    return res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'google', 'Google sign-in was cancelled.', cspNonce));
  }

  const pending = consumeOAuthState('google', state, cookieNonce);
  if (!pending || !pending.codeVerifier) {
    return res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'google', 'Invalid or expired sign-in state. Please try again.', cspNonce));
  }

  try {
    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        code,
        code_verifier: pending.codeVerifier,
        redirect_uri: getSocialCallbackUrl('google'),
      }).toString(),
      signal: AbortSignal.timeout(15000),
    });

    const tokenData = (await tokenResp.json().catch(() => null)) as { id_token?: string } | null;
    if (!tokenResp.ok || !tokenData?.id_token) {
      return res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'google', 'Could not complete Google sign-in.', cspNonce));
    }

    const identity = await verifyOidcIdToken({
      idToken: tokenData.id_token,
      jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
      validIssuers: ['https://accounts.google.com', 'accounts.google.com'],
      expectedAudience: env.GOOGLE_CLIENT_ID,
      expectedNonce: pending.oidcNonce,
    });

    const result = await upsertAndIssueSession(req, res, 'google', identity);
    if (!result.ok) {
      return res.status(400).type('html').send(renderOAuthCallbackHtml(false, 'google', result.error, cspNonce));
    }
    return res.type('html').send(renderOAuthCallbackHtml(true, 'google', undefined, cspNonce));
  } catch (err) {
    console.error('Google OAuth callback error:', err);
    return res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'google', 'Google sign-in failed. Please try again.', cspNonce));
  }
}

export function startAppleOAuth(req: Request, res: Response) {
  if (!isAppleOAuthConfigured()) {
    return res.status(503).json({
      error:
        'Apple Sign-In is not configured yet. Add APPLE_CLIENT_ID plus APPLE_TEAM_ID, APPLE_KEY_ID, and APPLE_PRIVATE_KEY (or APPLE_CLIENT_SECRET) in Settings > Secrets.',
      code: 'OAUTH_NOT_CONFIGURED',
    });
  }
  const { state, cookieNonce, oidcNonce } = createOAuthState('apple', false);
  setStateCookie(req, res, cookieNonce);

  const params = new URLSearchParams({
    client_id: env.APPLE_CLIENT_ID,
    redirect_uri: getSocialCallbackUrl('apple'),
    response_type: 'code',
    response_mode: 'form_post',
    scope: 'name email',
    state,
    nonce: oidcNonce,
  });
  return res.json({ url: `https://appleid.apple.com/auth/authorize?${params.toString()}` });
}

export async function handleAppleCallback(req: Request, res: Response) {
  const payload = (req.method === 'POST' ? req.body : req.query) || {};
  const errParam = typeof payload.error === 'string' ? payload.error : undefined;
  const code = typeof payload.code === 'string' ? payload.code : undefined;
  const state = typeof payload.state === 'string' ? payload.state : undefined;
  const cookieNonce = extractCookieValue(req.headers.cookie, STATE_COOKIE_NAME) || undefined;

  const cspNonce = String(res.locals?.cspNonce || '');
  clearStateCookie(req, res);

  if (errParam || !code) {
    return res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'apple', 'Apple sign-in was cancelled.', cspNonce));
  }

  const pending = consumeOAuthState('apple', state, cookieNonce);
  if (!pending) {
    return res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'apple', 'Invalid or expired sign-in state. Please try again.', cspNonce));
  }

  let appleDisplayName = '';
  if (typeof payload.user === 'string') {
    try {
      const parsedUser = JSON.parse(payload.user);
      const first = String(parsedUser?.name?.firstName || '').trim();
      const last = String(parsedUser?.name?.lastName || '').trim();
      appleDisplayName = `${first} ${last}`.trim();
    } catch {
      appleDisplayName = '';
    }
  }

  try {
    const clientSecret = buildAppleClientSecret();
    const tokenResp = await fetch('https://appleid.apple.com/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: env.APPLE_CLIENT_ID,
        client_secret: clientSecret,
        code,
        redirect_uri: getSocialCallbackUrl('apple'),
      }).toString(),
      signal: AbortSignal.timeout(15000),
    });

    const tokenData = (await tokenResp.json().catch(() => null)) as { id_token?: string } | null;
    if (!tokenResp.ok || !tokenData?.id_token) {
      return res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'apple', 'Could not complete Apple sign-in.', cspNonce));
    }

    const identity = await verifyOidcIdToken({
      idToken: tokenData.id_token,
      jwksUrl: 'https://appleid.apple.com/auth/keys',
      validIssuers: ['https://appleid.apple.com'],
      expectedAudience: env.APPLE_CLIENT_ID,
      expectedNonce: pending.oidcNonce,
    });
    if (appleDisplayName && !identity.name) {
      identity.name = appleDisplayName;
    }

    const result = await upsertAndIssueSession(req, res, 'apple', identity);
    if (!result.ok) {
      return res.status(400).type('html').send(renderOAuthCallbackHtml(false, 'apple', result.error, cspNonce));
    }
    return res.type('html').send(renderOAuthCallbackHtml(true, 'apple', undefined, cspNonce));
  } catch (err) {
    console.error('Apple OAuth callback error:', err);
    return res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'apple', 'Apple sign-in failed. Please try again.', cspNonce));
  }
}
