import type { NextFunction, Response } from 'express';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { isAllowedCorsOrigin } from './security.ts';

// Public routes: no authenticated user required.
const PUBLIC: [string, RegExp][] = [
  ['GET', /^\/(?:health|public\/catalog|auth\/social\/(?:providers|google\/url|apple\/url))$/],
  ['GET', /^\/videos\/media\/[^/]+$/],
  ['POST', /^\/public\/contact$/],
  ['POST', /^\/auth\/(?:register|login|guest|forgot-password|verify-email|reset-password|email-otp\/(?:send|verify))$/],
  // Logout requires authentication.
];

// These endpoints rely on their own cryptographic signature checks.
const SIGNED_WEBHOOKS: [string, RegExp][] = [
  ['POST', /^\/payments\/webhook$/],
  ['POST', /^\/paynow\/result$/],
  ['POST', /^\/paynow\/webhook$/],
];

// Strict path boundaries prevent accidental prefix matches.
const ADMIN_ONLY =
  /^\/(?:admin(?:\/|$)|credits\/earn(?:\/|$)|mukando\/payouts(?:\/|$))/;

function trustedOrigin(req: AuthRequest): boolean {
  const origin = req.headers.origin;
  // Missing Origin is NOT automatically trusted.
  if (!origin || typeof origin !== 'string') return false;
  if (isAllowedCorsOrigin(origin)) return true;
  try {
    const parsed = new URL(origin);
    const host = req.get('host');
    if (!host) return false;
    return (
      parsed.host.toLowerCase() === host.toLowerCase() &&
      ['http:', 'https:'].includes(parsed.protocol)
    );
  } catch {
    return false;
  }
}

function hasBearerToken(req: AuthRequest): boolean {
  const authorization = req.headers.authorization;
  return (
    typeof authorization === 'string' &&
    /^Bearer\s+\S+$/i.test(authorization)
  );
}

export function apiGate(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  const path = req.path.toLowerCase().replace(/\/+$/, '') || '/';
  const method = req.method === 'HEAD' ? 'GET' : req.method;

  // CORS middleware validates preflight requests BEFORE this gate.
  if (method === 'OPTIONS') {
    return next();
  }

  const isSignedWebhook = SIGNED_WEBHOOKS.some(
    ([m, re]) => m === method && re.test(path)
  );
  const isPublic = PUBLIC.some(
    ([m, re]) => m === method && re.test(path)
  );

  // Signed webhooks are verified by their individual route handlers.
  if (isSignedWebhook) return next();

  // Protect unsafe requests using cookie authentication from CSRF.
  if (
    !['GET', 'HEAD'].includes(method) &&
    !hasBearerToken(req) &&
    !trustedOrigin(req)
  ) {
    return res.status(403).json({
      error: 'Request origin not allowed.',
    });
  }

  if (isPublic) return next();

  return requireAuth(req, res, () => {
    const user = req.dbUser;
    if (!user) {
      return res.status(401).json({
        error: 'Authentication required.',
      });
    }
    if (ADMIN_ONLY.test(path) && user.role !== 'admin') {
      return res.status(403).json({
        error: 'Administrator access required.',
      });
    }
    if (user.isGuest && path !== '/auth/upgrade-guest') {
      return res.status(403).json({
        error: 'Please sign in to use Vusani.',
      });
    }
    return next();
  });
}
