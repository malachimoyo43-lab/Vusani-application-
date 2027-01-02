import express, { Router, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm';

const execFileAsync = promisify(execFile);
import { db, isTransientDbConnectionError, withDbRetry } from '../db/index.ts';
import {
  isPaynowPaidStatus,
  isValidPaymentReference,
  parsePaynowFormResponse,
  parseSafePaynowPollUrl,
  signPaynowFields,
  verifyExactUsdAmount,
  verifyPaymentAmount,
  verifyPaynowSignature,
  verifyStripeWebhookSignature,
} from './paynow.ts';
import { recordDoubleEntry, recordFinancialEntry } from './ledger.ts';
import { processAdminRefundDecision, reconcilePendingRefund } from './refundService.ts';
import { startCheckout } from './checkout.ts';
import { settleMukandoContribution } from './mukandoMoneyRoutes.ts';
import {
  ORDER_RESERVATION_MINUTES,
  applyMarketplacePaymentVerification,
  hasForbiddenPinField,
  restoreOrderStockTx,
  validateMarketplacePaymentMethod,
} from './paymentService.ts';
import {
  academyCourses,
  academyEnrollments,
  achievements,
  adminAuditLogs,
  aiConversations,
  aiMessages,
  authActionTokens,
  blockedUsers,
  businesses,
  businessIdeas,
  businessPlans,
  connectMessages,
  connectPosts,
  consultancyRequests,
  consultancyServices,
  contactInquiries,
  creditEvents,
  creativeAssets,
  deliveryTracking,
  financialBudgets,
  financialLedger,
  financialTransactions,
  generatedDocuments,
  idempotencyKeys,
  invoices,
  marketplaceListings,
  marketplaceOrders,
  marketplaceReviews,
  moderationReports,
  mukandoContributions,
  mukandoPayouts,
  notifications,
  paymentOrders,
  platformSettings,
  tutorials,
  tutorialSales,
  users,
  videoComments,
  videoLikes,
  videos,
  videoSales,
  virtualTrades,
  walletLedger,
  withdrawals,
} from '../db/schema.ts';
import {
  awardUserXp,
  ensureEcosystemCatalogSeeded,
  touchUserLoginActivity,
} from '../db/users.ts';
import {
  createOpaqueToken,
  hashActionToken,
  hashPassword,
  needsPasswordRehash,
  sanitizeUser,
  signSessionToken,
  validatePassword,
  verifyPassword,
} from '../lib/session.ts';
import {
  AuthRequest,
  clearSessionCookie,
  requireAdmin,
  requireAuth,
  resolveOptionalAuthUser,
  setSessionCookie,
} from '../middleware/auth.ts';
import {
  generateBusinessDocumentAI,
  generateBusinessIdeasAI,
  generateBusinessPlanAI,
  generateChatResponse,
  generateCreativeStudioAssetAI,
  generateDashboardInsightsAI,
  getOpenSourceAiConfig,
  streamChatResponse,
  synthesizeNaturalSpeech,
} from './ai.ts';
import { checkEnv, env } from './env.ts';
import { getLiveMarketSnapshot, MARKET_UNIVERSE } from './marketData.ts';
import { verifyDatabaseIntegrity } from '../db/migrationVerifier.ts';
import {
  recordReconciliationAdjustment,
  runFinancialReconciliationReport,
} from './reconciliationService.ts';
import { getMonitoringSnapshot, recordOperationalEvent } from './observability.ts';
import {
  checkDailyAndGlobalAiLimit,
  estimateTokens,
  getAiUsageReport,
  recordAiUsage,
} from './aiUsageStore.ts';
import { validateUploadedFile } from './uploadValidation.ts';
import {
  detectRealVideoExt,
  findUnknownKey,
  isReservedName,
  isValidImageDataUrlOrUrl,
  MAX_AI_PROMPT_CHARS,
  normalizeUserText,
} from './security.ts';
import {
  clearLoginFailures,
  countActiveLoginLockouts,
  getLoginFailureState,
  pruneExpiredLoginFailures,
  recordLoginFailure,
} from './rateLimitStore.ts';
import { getStorageHealthReport } from './storageAdapter.ts';
import { resolveServerPaymentPrice } from './pricingCatalog.ts';

export const apiRouter = Router();

// Ensure initial catalog & settings are seeded on first API interaction
apiRouter.use(async (_req, _res, next) => {
  await ensureEcosystemCatalogSeeded();
  next();
});

async function verifyOwnedBusinessId(userId: number, rawBusinessId: unknown): Promise<number | null> {
  if (rawBusinessId === undefined || rawBusinessId === null || rawBusinessId === '') return null;
  const bId = Number(rawBusinessId);
  if (!Number.isInteger(bId) || bId <= 0) return null;
  const [row] = await db
    .select({ id: businesses.id })
    .from(businesses)
    .where(and(eq(businesses.id, bId), eq(businesses.userId, userId)))
    .limit(1);
  return row ? row.id : null;
}

async function createNotification(params: {
  userId: number;
  category?: string;
  title: string;
  body?: string;
  channel?: 'in_app' | 'email';
  deliveryStatus?: 'queued' | 'delivered' | 'failed';
  metadataJson?: Record<string, unknown>;
}) {
  try {
    await db.insert(notifications).values({
      userId: params.userId,
      category: params.category || 'account',
      title: params.title.slice(0, 140),
      body: (params.body || '').slice(0, 600),
      channel: params.channel || 'in_app',
      deliveryStatus: params.deliveryStatus || 'delivered',
      metadataJson: params.metadataJson || {},
    });
  } catch (err) {
    console.warn('Notification insert skipped:', err);
  }
}

async function logAdminAudit(params: {
  adminUserId: number;
  action: string;
  targetType: string;
  targetId: string | number;
  detailsJson?: Record<string, unknown>;
}) {
  try {
    await db.insert(adminAuditLogs).values({
      adminUserId: params.adminUserId,
      action: params.action,
      targetType: params.targetType,
      targetId: String(params.targetId),
      detailsJson: params.detailsJson || {},
    });
  } catch (err) {
    console.warn('Admin audit log skipped:', err);
  }
}

// ================= PUBLIC ENDPOINTS =================

apiRouter.get('/health', async (_req, res) => {
  const envStatus = checkEnv({ strict: false });
  try {
    await withDbRetry(() => db.execute(sql`SELECT 1`), 2, 200);
    return res.json({
      status: 'ok',
      db: 'ok',
      timestamp: new Date().toISOString(),
      aiProvider: envStatus.activeAiProvider,
    });
  } catch (err) {
    console.error('Health check DB probe failed:', err);
    return res.status(503).json({
      status: 'degraded',
      db: 'error',
      timestamp: new Date().toISOString(),
    });
  }
});

apiRouter.get('/public/catalog', async (_req, res) => {
  try {
    const [settingsRows, courses, services, listings] = await Promise.all([
      db.select().from(platformSettings),
      db.select().from(academyCourses).where(eq(academyCourses.isPublished, true)),
      db.select().from(consultancyServices),
      db.select().from(marketplaceListings).where(eq(marketplaceListings.moderationStatus, 'approved')).limit(6),
    ]);
    const settingsMap: Record<string, unknown> = {};
    for (const row of settingsRows) settingsMap[row.key] = row.value;
    res.json({ settings: settingsMap, courses, services, featuredListings: listings });
  } catch (error) {
    console.error('Public catalog error:', error);
    res.status(500).json({ error: 'Failed to load catalog.' });
  }
});

apiRouter.post('/public/contact', async (req: Request, res: Response) => {
  try {
    const { name, email, subject, message } = req.body ?? {};
    if (!name || !email || !subject || !message) {
      return res.status(400).json({ error: 'All contact fields are required.' });
    }
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email));
    if (!emailOk) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    const [created] = await db
      .insert(contactInquiries)
      .values({
        name: String(name).slice(0, 120),
        email: String(email).slice(0, 180),
        subject: String(subject).slice(0, 200),
        message: String(message).slice(0, 2000),
      })
      .returning();
    res.status(201).json({ inquiry: created });
  } catch (error) {
    console.error('Contact inquiry error:', error);
    res.status(500).json({ error: 'Failed to submit inquiry.' });
  }
});

// ================= VUSANI & GUEST AUTHENTICATION =================

const ALLOWED_SIGNUP_ROLES = ['buyer', 'seller'];
const VERIFY_EMAIL_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_PASSWORD_TTL_MS = 60 * 60 * 1000;

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getSafeAppBaseUrl(req: Request): string {
  if (env.APP_URL) {
    try {
      const parsed = new URL(env.APP_URL);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall through
    }
  }
  const proto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'https' : 'http';
  const host = String(req.get('host') || 'localhost:3000').replace(/[^a-zA-Z0-9.:-]/g, '');
  return `${proto}://${host}`;
}

async function issueAuthActionToken(
  userId: number,
  purpose: 'verify_email' | 'reset_password',
  ttlMs: number
): Promise<string> {
  const rawToken = createOpaqueToken(32);
  const tokenHash = hashActionToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs);

  await db.transaction(async (tx) => {
    await tx
      .update(authActionTokens)
      .set({ consumedAt: now })
      .where(
        and(
          eq(authActionTokens.userId, userId),
          eq(authActionTokens.purpose, purpose),
          isNull(authActionTokens.consumedAt)
        )
      );
    await tx.insert(authActionTokens).values({
      userId,
      purpose,
      tokenHash,
      expiresAt,
    });
  });

  return rawToken;
}

async function sendAuthEmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ delivered: boolean; reason?: string }> {
  if (!env.RESEND_API_KEY || !env.AUTH_EMAIL_FROM) {
    return { delivered: false, reason: 'EMAIL_NOT_CONFIGURED' };
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.AUTH_EMAIL_FROM || `Vusani <${env.AUTH_EMAIL_SENDER}>`,
        reply_to: env.AUTH_EMAIL_SENDER,
        to: [params.to],
        subject: params.subject,
        text: params.text,
        html: params.html,
      }),
    });
    if (!response.ok) {
      console.error('[AUTH_EMAIL] Resend rejected email delivery:', response.status);
      return { delivered: false, reason: 'PROVIDER_ERROR' };
    }
    return { delivered: true };
  } catch (error) {
    console.error('[AUTH_EMAIL] Email dispatch failed:', error);
    return { delivered: false, reason: 'NETWORK_ERROR' };
  }
}

async function sendVerificationEmail(req: Request, userId: number, email: string, displayName: string) {
  const rawToken = await issueAuthActionToken(userId, 'verify_email', VERIFY_EMAIL_TTL_MS);
  const link = `${getSafeAppBaseUrl(req)}/?verify_token=${encodeURIComponent(rawToken)}`;
  const safeName = escapeHtmlAttr(displayName || 'Founder');
  const safeLink = escapeHtmlAttr(link);
  return sendAuthEmail({
    to: email,
    subject: 'Verify your Vusani account email',
    text: `Hello ${displayName || 'Founder'}, verify your Vusani email within 24 hours: ${link}`,
    html: `<p>Hello ${safeName},</p><p>Please verify your Vusani account email within 24 hours:</p><p><a href="${safeLink}">Verify Email Address</a></p><p>If you did not create this account, you can safely ignore this message.</p>`,
  });
}

apiRouter.post('/auth/register', async (req: Request, res: Response) => {
  try {
    const {
      displayName,
      email,
      password,
      role,
      referralCode,
      acceptedTerms,
      ageConfirmed,
      marketingOptIn,
    } = req.body ?? {};
    const normalizedEmail = String(email || '').trim().toLowerCase().slice(0, 180);
    const rawName = normalizeUserText(displayName, 200);
    if (rawName.length < 2 || rawName.length > 52) {
      return res.status(400).json({ error: 'Please enter a full name between 2 and 52 characters.' });
    }
    const cleanName = rawName;
    const rawPassword = typeof password === 'string' ? password : '';
    if (isReservedName(cleanName)) {
      return res.status(400).json({ error: 'That display name is reserved. Please choose another name.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const passwordError = validatePassword(rawPassword);
    if (passwordError) {
      return res.status(400).json({ error: passwordError, code: 'WEAK_PASSWORD' });
    }

    const requestedRole = String(role || 'buyer').trim().toLowerCase();
    if (!ALLOWED_SIGNUP_ROLES.includes(requestedRole)) {
      return res.status(400).json({ error: 'Signup role must be Buyer or Seller.' });
    }

    if (acceptedTerms !== true) {
      return res.status(400).json({ error: 'Please accept the Terms of Service and Privacy Policy.' });
    }
    if (ageConfirmed !== true) {
      return res.status(400).json({ error: 'Please confirm you meet the minimum age requirement.' });
    }

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = ${normalizedEmail}`)
      .limit(1);

    if (existing.length > 0) {
      return res.status(409).json({
        error:
          'Unable to create account with that email. Please sign in or use a different email address.',
      });
    }

    let referredByUserId: number | null = null;
    const cleanRef = normalizeUserText(referralCode, 32).toUpperCase();
    if (cleanRef) {
      const [referrer] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.referralCode, cleanRef))
        .limit(1);
      if (referrer) {
        referredByUserId = referrer.id;
      }
    }

    const assignedRole = requestedRole;

    const today = new Date().toISOString().slice(0, 10);
    const uid = `vusani_${crypto.randomUUID()}`;
    const myRefCode = `VUS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const nowIso = new Date().toISOString();
    const consentSteps: Record<string, any> = {
      _termsAcceptedAt: acceptedTerms === true ? nowIso : null,
      _privacyAcceptedAt: acceptedTerms === true ? nowIso : null,
      _ageConfirmed: ageConfirmed === true,
      _marketingOptIn: marketingOptIn === true,
    };

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        displayName: cleanName,
        passwordHash: hashPassword(rawPassword),
        isGuest: false,
        emailVerified: false,
        sessionVersion: 0,
        role: assignedRole,
        lastActiveDate: today,
        xp: 50,
        streakDays: 1,
        referralCode: myRefCode,
        referredByUserId,
        registrationSteps: consentSteps as any,
      })
      .returning();

    if (referredByUserId) {
      await awardUserXp(referredByUserId, 100, {
        key: `referral_join_${created.id}`,
        title: 'REFERRAL BUILDER (+100 XP)',
        description: `Friend ${cleanName} joined Vusani using your invite link.`,
      });
    }

    const emailResult = await sendVerificationEmail(req, created.id, normalizedEmail, cleanName);

    const token = signSessionToken({
      userId: created.id,
      uid: created.uid,
      isGuest: false,
      sessionVersion: created.sessionVersion ?? 0,
    });

    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: sanitizeUser(created),
      verificationRequired: true,
      verificationEmailSent: emailResult.delivered,
    });
  } catch (error) {
    console.error('Vusani register error:', error);
    res.status(500).json({ error: 'Failed to create Vusani account.' });
  }
});

const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

// Periodically prune expired login lockout entries from PostgreSQL.
setInterval(() => {
  void pruneExpiredLoginFailures();
}, 60 * 60 * 1000).unref();

apiRouter.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const { email, password, expectedRole } = req.body ?? {};
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const rawPassword = typeof password === 'string' ? password : '';

    if (!normalizedEmail || !rawPassword) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
    const lockState = await getLoginFailureState(normalizedEmail, clientIp);
    if (lockState.locked) {
      res.setHeader('Retry-After', String(lockState.retryAfterSec));
      return res.status(429).json({
        error: 'Too many failed sign-in attempts for this account. Please wait before trying again.',
        code: 'ACCOUNT_LOCKED_TEMP',
      });
    }

    const [found] = await db
      .select()
      .from(users)
      .where(and(sql`lower(${users.email}) = ${normalizedEmail}`, eq(users.isGuest, false)))
      .limit(1);

    if (!found || !found.passwordHash || !verifyPassword(rawPassword, found.passwordHash)) {
      await recordLoginFailure(normalizedEmail, clientIp, LOGIN_LOCKOUT_MS);
      recordOperationalEvent(
        'auth_failure',
        'Failed password login attempt',
        { hasUser: Boolean(found) },
        (req as any).requestId
      );
      return res.status(401).json({ error: 'Invalid Vusani account email or password.' });
    }

    await clearLoginFailures(normalizedEmail, clientIp);

    if (found.isSuspended) {
      return res.status(403).json({
        error: 'Account is suspended by an administrator.',
        code: 'ACCOUNT_SUSPENDED',
      });
    }

    const userRole = String(found.role || 'buyer');
    const isSellerAccount =
      userRole === 'seller' || userRole === 'business_owner' || userRole === 'service_provider';
    if (expectedRole === 'seller' && userRole !== 'admin' && !isSellerAccount) {
      return res.status(403).json({
        error: 'This email is registered as a Buyer account. Switch to Buyer login to continue.',
      });
    }
    if (expectedRole === 'buyer' && userRole !== 'admin' && isSellerAccount) {
      return res.status(403).json({
        error: 'This email is registered as a Seller account. Switch to Seller login to continue.',
      });
    }

    if (needsPasswordRehash(found.passwordHash)) {
      await db
        .update(users)
        .set({ passwordHash: hashPassword(rawPassword) })
        .where(eq(users.id, found.id));
    }

    const activeUser = (await touchUserLoginActivity(found.id)) || found;
    const token = signSessionToken({
      userId: activeUser.id,
      uid: activeUser.uid,
      isGuest: false,
      sessionVersion: activeUser.sessionVersion ?? 0,
    });

    setSessionCookie(req, res, token);
    res.json({ token, user: sanitizeUser(activeUser) });
  } catch (error) {
    console.error('Vusani login error:', error);
    res.status(500).json({ error: 'Failed to sign in to Vusani account.' });
  }
});

apiRouter.post('/auth/guest', async (req: Request, res: Response) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const uid = `guest_${crypto.randomUUID()}`;
    const guestEmail = `${uid}@guest.vusani.local`;

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: guestEmail,
        displayName: 'Guest Founder',
        passwordHash: null,
        isGuest: true,
        emailVerified: false,
        sessionVersion: 0,
        role: 'entrepreneur',
        lastActiveDate: today,
        xp: 50,
        streakDays: 1,
      })
      .returning();

    const token = signSessionToken({
      userId: created.id,
      uid: created.uid,
      isGuest: true,
      sessionVersion: created.sessionVersion ?? 0,
    });

    setSessionCookie(req, res, token);
    res.status(201).json({ token, user: sanitizeUser(created) });
  } catch (error) {
    console.error('Guest session error:', error);
    res.status(500).json({ error: 'Failed to start guest session.' });
  }
});

apiRouter.post('/auth/logout', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (req.dbUser?.id) {
      await db
        .update(users)
        .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
        .where(eq(users.id, req.dbUser.id));
    }
  } catch (error) {
    console.error('Vusani logout session revocation error:', error);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

apiRouter.post('/auth/change-password', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    if (user.isGuest) {
      return res.status(403).json({ error: 'Guest accounts do not have a password.' });
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current password and new password are required.' });
    }
    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      return res.status(400).json({ error: passwordError, code: 'WEAK_PASSWORD' });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ error: 'New password must be different from your current password.' });
    }

    const [row] = await db
      .select()
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);

    if (!row || !row.passwordHash || !verifyPassword(currentPassword, row.passwordHash)) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    const [updated] = await db
      .update(users)
      .set({
        passwordHash: hashPassword(newPassword),
        sessionVersion: sql`${users.sessionVersion} + 1`,
      })
      .where(eq(users.id, user.id))
      .returning();

    const freshToken = signSessionToken({
      userId: updated.id,
      uid: updated.uid,
      isGuest: false,
      sessionVersion: updated.sessionVersion ?? 0,
    });
    setSessionCookie(req, res, freshToken);
    return res.json({
      ok: true,
      token: freshToken,
      user: sanitizeUser(updated),
      message: 'Password updated. All other active sessions have been signed out.',
    });
  } catch (error) {
    console.error('Change password error:', error);
    return res.status(500).json({ error: 'Failed to update password.' });
  }
});

apiRouter.post('/auth/verify-email', async (req: Request, res: Response) => {
  try {
    const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (rawToken.length < 20 || rawToken.length > 256) {
      return res.status(400).json({
        error: 'Verification link is invalid or has expired.',
        code: 'INVALID_ACTION_TOKEN',
      });
    }

    const tokenHash = hashActionToken(rawToken);
    const now = new Date();

    const verifiedUserId = await db.transaction(async (tx) => {
      const [consumed] = await tx
        .update(authActionTokens)
        .set({ consumedAt: now })
        .where(
          and(
            eq(authActionTokens.tokenHash, tokenHash),
            eq(authActionTokens.purpose, 'verify_email'),
            isNull(authActionTokens.consumedAt),
            gt(authActionTokens.expiresAt, now)
          )
        )
        .returning({ userId: authActionTokens.userId });

      if (!consumed) return null;

      await tx
        .update(users)
        .set({ emailVerified: true })
        .where(eq(users.id, consumed.userId));

      await tx
        .update(authActionTokens)
        .set({ consumedAt: now })
        .where(
          and(
            eq(authActionTokens.userId, consumed.userId),
            eq(authActionTokens.purpose, 'verify_email'),
            isNull(authActionTokens.consumedAt)
          )
        );

      return consumed.userId;
    });

    if (!verifiedUserId) {
      return res.status(400).json({
        error: 'Verification link is invalid or has expired.',
        code: 'INVALID_ACTION_TOKEN',
      });
    }

    return res.json({ ok: true, message: 'Your email address has been verified.' });
  } catch (error) {
    console.error('Verify email error:', error);
    return res.status(500).json({ error: 'Unable to verify email address.' });
  }
});

apiRouter.post('/auth/resend-verification', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const current = req.dbUser!;
    if (current.isGuest) {
      return res.status(400).json({ error: 'Guest sessions do not have a verifiable email address.' });
    }
    if (current.emailVerified) {
      return res.json({ ok: true, alreadyVerified: true, verificationEmailSent: false });
    }
    const emailResult = await sendVerificationEmail(
      req,
      current.id,
      current.email,
      current.displayName || 'Founder'
    );
    return res.json({
      ok: true,
      verificationEmailSent: emailResult.delivered,
      message: emailResult.delivered
        ? 'Verification link sent. Please check your email.'
        : 'Email delivery is currently unavailable. Please try again later.',
    });
  } catch (error) {
    console.error('Resend verification error:', error);
    return res.status(500).json({ error: 'Unable to send verification email.' });
  }
});

apiRouter.post('/auth/forgot-password', async (req: Request, res: Response) => {
  try {
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const [found] = await db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        isSuspended: users.isSuspended,
      })
      .from(users)
      .where(and(sql`lower(${users.email}) = ${normalizedEmail}`, eq(users.isGuest, false)))
      .limit(1);

    if (found && !found.isSuspended) {
      const rawToken = await issueAuthActionToken(found.id, 'reset_password', RESET_PASSWORD_TTL_MS);
      const link = `${getSafeAppBaseUrl(req)}/?reset_token=${encodeURIComponent(rawToken)}`;
      const safeName = escapeHtmlAttr(found.displayName || 'Founder');
      const safeLink = escapeHtmlAttr(link);
      await sendAuthEmail({
        to: found.email,
        subject: 'Reset your Vusani password',
        text: `Hello ${found.displayName || 'Founder'}, reset your Vusani password within 1 hour: ${link}`,
        html: `<p>Hello ${safeName},</p><p>Use the link below to reset your Vusani password (valid for 1 hour):</p><p><a href="${safeLink}">Reset Password</a></p><p>If you did not request a password reset, you can safely ignore this email.</p>`,
      });
    }

    res.json({
      message:
        'If a Vusani account matches that email, password recovery instructions have been sent.',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Failed to process password recovery request.' });
  }
});

apiRouter.post('/auth/reset-password', async (req: Request, res: Response) => {
  try {
    const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const newPassword =
      typeof req.body?.newPassword === 'string'
        ? req.body.newPassword
        : typeof req.body?.password === 'string'
          ? req.body.password
          : '';

    if (rawToken.length < 20 || rawToken.length > 256) {
      return res.status(400).json({
        error: 'Password reset link is invalid or has expired.',
        code: 'INVALID_ACTION_TOKEN',
      });
    }

    const passwordError = validatePassword(newPassword);
    if (passwordError) {
      return res.status(400).json({ error: passwordError, code: 'WEAK_PASSWORD' });
    }

    const tokenHash = hashActionToken(rawToken);
    const now = new Date();
    const newHash = hashPassword(newPassword);

    const resetUserId = await db.transaction(async (tx) => {
      const [consumed] = await tx
        .update(authActionTokens)
        .set({ consumedAt: now })
        .where(
          and(
            eq(authActionTokens.tokenHash, tokenHash),
            eq(authActionTokens.purpose, 'reset_password'),
            isNull(authActionTokens.consumedAt),
            gt(authActionTokens.expiresAt, now)
          )
        )
        .returning({ userId: authActionTokens.userId });

      if (!consumed) return null;

      await tx
        .update(users)
        .set({
          passwordHash: newHash,
          sessionVersion: sql`${users.sessionVersion} + 1`,
        })
        .where(eq(users.id, consumed.userId));

      await tx
        .update(authActionTokens)
        .set({ consumedAt: now })
        .where(
          and(
            eq(authActionTokens.userId, consumed.userId),
            eq(authActionTokens.purpose, 'reset_password'),
            isNull(authActionTokens.consumedAt)
          )
        );

      return consumed.userId;
    });

    if (!resetUserId) {
      return res.status(400).json({
        error: 'Password reset link is invalid or has expired.',
        code: 'INVALID_ACTION_TOKEN',
      });
    }

    clearSessionCookie(req, res);
    return res.json({
      ok: true,
      message: 'Your password has been updated. Please sign in with your new password.',
    });
  } catch (error) {
    console.error('Reset password error:', error);
    return res.status(500).json({ error: 'Unable to reset password.' });
  }
});

// Email OTP sign-in & verification (sent from vusanidigital@gmail.com)
const EMAIL_OTP_TTL_MS = 10 * 60 * 1000;
const EMAIL_OTP_COOLDOWN_MS = 60 * 1000;
const EMAIL_OTP_MAX_FAILURES = 5;
const EMAIL_OTP_LOCKOUT_MS = 15 * 60 * 1000;
const emailOtpCooldowns = new Map<string, number>();
const emailOtpFailures = new Map<string, { count: number; resetAt: number }>();

function hashEmailOtp(email: string, code: string): string {
  return hashActionToken(`email_otp:${email}:${code}`);
}

apiRouter.post('/auth/email-otp/send', async (req: Request, res: Response) => {
  try {
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase().slice(0, 180);
    const rawName = normalizeUserText(req.body?.displayName, 52);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!env.RESEND_API_KEY) {
      return res.status(503).json({
        error: `Email OTP delivery from ${env.AUTH_EMAIL_SENDER} is not configured yet. Please add RESEND_API_KEY in Settings > Secrets.`,
        code: 'EMAIL_NOT_CONFIGURED',
      });
    }

    const now = Date.now();
    const lastSent = emailOtpCooldowns.get(normalizedEmail) || 0;
    if (now - lastSent < EMAIL_OTP_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((EMAIL_OTP_COOLDOWN_MS - (now - lastSent)) / 1000));
      res.setHeader('Retry-After', String(waitSec));
      return res.status(429).json({
        error: `Please wait ${waitSec} seconds before requesting another code.`,
        code: 'OTP_COOLDOWN',
      });
    }

    let [found] = await db
      .select()
      .from(users)
      .where(and(sql`lower(${users.email}) = ${normalizedEmail}`, eq(users.isGuest, false)))
      .limit(1);

    if (found?.isSuspended) {
      return res.json({
        ok: true,
        sender: env.AUTH_EMAIL_SENDER,
        message: `If eligible, a 6-digit code was sent from ${env.AUTH_EMAIL_SENDER}.`,
      });
    }

    if (!found) {
      const nowIso = new Date().toISOString();
      const safeName =
        rawName.length >= 2 && !isReservedName(rawName)
          ? rawName
          : normalizeUserText(normalizedEmail.split('@')[0] || 'Founder', 52) || 'Founder';
      const [created] = await db
        .insert(users)
        .values({
          uid: `vusani_otp_${crypto.randomBytes(10).toString('hex')}`,
          email: normalizedEmail,
          displayName: safeName,
          passwordHash: null,
          isGuest: false,
          emailVerified: false,
          role: 'buyer',
          lastActiveDate: nowIso.slice(0, 10),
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
      return res.status(500).json({ error: 'Unable to prepare email verification code.' });
    }

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const tokenHash = hashEmailOtp(normalizedEmail, code);
    const expiresAt = new Date(now + EMAIL_OTP_TTL_MS);

    await db.transaction(async (tx) => {
      await tx
        .update(authActionTokens)
        .set({ consumedAt: new Date(now) })
        .where(
          and(
            eq(authActionTokens.userId, found!.id),
            eq(authActionTokens.purpose, 'email_otp'),
            isNull(authActionTokens.consumedAt)
          )
        );
      await tx.insert(authActionTokens).values({
        userId: found!.id,
        purpose: 'email_otp',
        tokenHash,
        expiresAt,
      });
    });

    const safeName = escapeHtmlAttr(found.displayName || 'Founder');
    const emailResult = await sendAuthEmail({
      to: normalizedEmail,
      subject: `${code} is your Vusani sign-in code`,
      text: `Hello ${found.displayName || 'Founder'},\n\nYour Vusani one-time sign-in code is: ${code}\n\nThis code expires in 10 minutes. Sent by ${env.AUTH_EMAIL_SENDER}.`,
      html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111815;"><p>Hello ${safeName},</p><p>Use this one-time code to sign in to Vusani:</p><p style="font-size:32px;font-weight:700;letter-spacing:6px;margin:20px 0;color:#0A3D2C;">${code}</p><p style="font-size:13px;color:#5B6760;">This code expires in 10 minutes and can only be used once. If you did not request it, you can ignore this email.</p><p style="font-size:12px;color:#5B6760;">Sent by Vusani (${escapeHtmlAttr(env.AUTH_EMAIL_SENDER)})</p></div>`,
    });

    if (!emailResult.delivered) {
      return res.status(503).json({
        error: `Could not send the code from ${env.AUTH_EMAIL_SENDER}. Please verify email delivery settings and try again.`,
        code: 'EMAIL_DELIVERY_FAILED',
      });
    }

    emailOtpCooldowns.set(normalizedEmail, now);
    return res.json({
      ok: true,
      sender: env.AUTH_EMAIL_SENDER,
      expiresInSeconds: Math.round(EMAIL_OTP_TTL_MS / 1000),
      message: `We sent a 6-digit code from ${env.AUTH_EMAIL_SENDER}.`,
    });
  } catch (error) {
    console.error('Email OTP send error:', error);
    return res.status(500).json({ error: 'Failed to send verification code.' });
  }
});

apiRouter.post('/auth/email-otp/verify', async (req: Request, res: Response) => {
  try {
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase().slice(0, 180);
    const code = String(req.body?.code || '').replace(/\s+/g, '');

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'Enter the 6-digit code sent to your email.' });
    }

    const nowMs = Date.now();
    const failEntry = emailOtpFailures.get(normalizedEmail);
    if (failEntry && failEntry.resetAt > nowMs && failEntry.count >= EMAIL_OTP_MAX_FAILURES) {
      const retryAfterSec = Math.max(1, Math.ceil((failEntry.resetAt - nowMs) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: 'Too many invalid codes. Please wait before trying again.',
        code: 'OTP_LOCKED_TEMP',
      });
    }

    const tokenHash = hashEmailOtp(normalizedEmail, code);
    const now = new Date(nowMs);

    const verifiedUser = await db.transaction(async (tx) => {
      const [consumed] = await tx
        .update(authActionTokens)
        .set({ consumedAt: now })
        .where(
          and(
            eq(authActionTokens.tokenHash, tokenHash),
            eq(authActionTokens.purpose, 'email_otp'),
            isNull(authActionTokens.consumedAt),
            gt(authActionTokens.expiresAt, now)
          )
        )
        .returning({ userId: authActionTokens.userId });

      if (!consumed) return null;

      const [updated] = await tx
        .update(users)
        .set({
          emailVerified: true,
          // First proof of this email: drop any old password and end old sessions.
          passwordHash: sql`CASE WHEN ${users.emailVerified} THEN ${users.passwordHash} ELSE NULL END`,
          sessionVersion: sql`CASE WHEN ${users.emailVerified} THEN ${users.sessionVersion} ELSE ${users.sessionVersion} + 1 END`,
        })
        .where(eq(users.id, consumed.userId))
        .returning();

      await tx
        .update(authActionTokens)
        .set({ consumedAt: now })
        .where(
          and(
            eq(authActionTokens.userId, consumed.userId),
            eq(authActionTokens.purpose, 'email_otp'),
            isNull(authActionTokens.consumedAt)
          )
        );

      return updated || null;
    });

    if (!verifiedUser) {
      const prev =
        failEntry && failEntry.resetAt > nowMs
          ? failEntry
          : { count: 0, resetAt: nowMs + EMAIL_OTP_LOCKOUT_MS };
      emailOtpFailures.set(normalizedEmail, { count: prev.count + 1, resetAt: prev.resetAt });
      return res.status(401).json({
        error: 'Invalid or expired 6-digit code.',
        code: 'INVALID_OTP',
      });
    }

    if (verifiedUser.isSuspended) {
      return res.status(403).json({
        error: 'Account is suspended by an administrator.',
        code: 'ACCOUNT_SUSPENDED',
      });
    }

    emailOtpFailures.delete(normalizedEmail);
    const token = signSessionToken({
      userId: verifiedUser.id,
      uid: verifiedUser.uid,
      isGuest: false,
      sessionVersion: verifiedUser.sessionVersion ?? 0,
    });
    setSessionCookie(req, res, token);
    return res.json({ token, user: sanitizeUser(verifiedUser) });
  } catch (error) {
    console.error('Email OTP verify error:', error);
    return res.status(500).json({ error: 'Unable to verify email code.' });
  }
});

apiRouter.post('/auth/upgrade-guest', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const current = req.dbUser!;
    if (!current.isGuest) {
      return res.status(400).json({ error: 'This session already belongs to a Vusani account.' });
    }

    const { displayName, email, password, role } = req.body ?? {};
    const normalizedEmail = String(email || '').trim().toLowerCase().slice(0, 180);
    const cleanName = normalizeUserText(displayName, 52);
    const rawPassword = typeof password === 'string' ? password : '';

    if (cleanName.length < 2 || cleanName.length > 52) {
      return res.status(400).json({ error: 'Please enter a full name between 2 and 52 characters.' });
    }
    if (isReservedName(cleanName)) {
      return res.status(400).json({ error: 'That display name is reserved. Please choose another name.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const passwordError = validatePassword(rawPassword);
    if (passwordError) {
      return res.status(400).json({ error: passwordError, code: 'WEAK_PASSWORD' });
    }

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(and(sql`lower(${users.email}) = ${normalizedEmail}`, ne(users.id, current.id)))
      .limit(1);

    if (existing.length > 0) {
      return res.status(409).json({
        error:
          'Unable to save guest workspace with that email. Please choose a different email address.',
      });
    }

    const requestedRole = String(role || 'buyer').trim().toLowerCase();
    if (!ALLOWED_SIGNUP_ROLES.includes(requestedRole)) {
      return res.status(400).json({ error: 'Account role must be Buyer or Seller.' });
    }
    const assignedRole = requestedRole;

    const [updated] = await db
      .update(users)
      .set({
        email: normalizedEmail,
        displayName: cleanName,
        passwordHash: hashPassword(rawPassword),
        isGuest: false,
        emailVerified: false,
        sessionVersion: sql`${users.sessionVersion} + 1`,
        role: assignedRole,
      })
      .where(eq(users.id, current.id))
      .returning();

    await awardUserXp(current.id, 50, {
      key: 'vusani_verified_founder',
      title: 'VUSANI FOUNDER ACCOUNT',
      description: 'Upgraded a Guest workspace into a permanent Vusani Account.',
    });

    const emailResult = await sendVerificationEmail(req, updated.id, normalizedEmail, cleanName);

    const token = signSessionToken({
      userId: updated.id,
      uid: updated.uid,
      isGuest: false,
      sessionVersion: updated.sessionVersion ?? 0,
    });

    setSessionCookie(req, res, token);
    res.json({
      token,
      user: sanitizeUser(updated),
      verificationRequired: true,
      verificationEmailSent: emailResult.delivered,
    });
  } catch (error) {
    console.error('Upgrade guest error:', error);
    res.status(500).json({ error: 'Failed to upgrade guest workspace.' });
  }
});

// ================= AUTHENTICATED USER & BUSINESS PROFILE =================

apiRouter.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    let user = req.dbUser!;
    if (!user.referralCode) {
      const generatedCode = `VUS-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const [patched] = await db
        .update(users)
        .set({ referralCode: generatedCode })
        .where(eq(users.id, user.id))
        .returning();
      if (patched) user = sanitizeUser(patched) as typeof user;
    }

    const [userBusinesses, userAchievements, settingsRows] = await Promise.all([
      db.select().from(businesses).where(eq(businesses.userId, user.id)).orderBy(desc(businesses.isPrimary), desc(businesses.createdAt)),
      db.select().from(achievements).where(eq(achievements.userId, user.id)).orderBy(desc(achievements.unlockedAt)),
      db.select().from(platformSettings),
    ]);
    const settings: Record<string, unknown> = {};
    for (const r of settingsRows) settings[r.key] = r.value;

    res.json({
      user,
      businesses: userBusinesses,
      achievements: userAchievements,
      settings,
    });
  } catch (error) {
    console.error('Get /me error:', error);
    res.status(500).json({ error: 'Failed to load user workspace.' });
  }
});

apiRouter.patch('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const { displayName, country, city, bio, dashboardLayout, registrationSteps, wishlistListingIds, marketingOptIn } =
      req.body ?? {};

    let nextDisplayName = user.displayName;
    if (displayName !== undefined) {
      const cleaned = normalizeUserText(displayName, 52);
      if (cleaned.length < 2) {
        return res.status(400).json({ error: 'Display name must be between 2 and 52 characters.' });
      }
      if (isReservedName(cleaned) && user.role !== 'admin') {
        return res.status(400).json({ error: 'That display name is reserved.' });
      }
      nextDisplayName = cleaned;
    }

    const prevSteps =
      user.registrationSteps && typeof user.registrationSteps === 'object' && !Array.isArray(user.registrationSteps)
        ? { ...(user.registrationSteps as Record<string, any>) }
        : {};
    const mergedSteps: Record<string, any> =
      registrationSteps && typeof registrationSteps === 'object' && !Array.isArray(registrationSteps)
        ? { ...registrationSteps }
        : { ...prevSteps };
    // Preserve server-recorded legal consent timestamps; only update _marketingOptIn via explicit boolean.
    mergedSteps._termsAcceptedAt = prevSteps._termsAcceptedAt ?? null;
    mergedSteps._privacyAcceptedAt = prevSteps._privacyAcceptedAt ?? null;
    mergedSteps._ageConfirmed = Boolean(prevSteps._ageConfirmed);
    mergedSteps._marketingOptIn =
      typeof marketingOptIn === 'boolean' ? marketingOptIn : Boolean(prevSteps._marketingOptIn);

    // Users cannot edit their own role — only server-verified admin endpoint may change roles.
    const [updated] = await db
      .update(users)
      .set({
        displayName: nextDisplayName,
        country: country !== undefined ? normalizeUserText(country, 80) : user.country,
        city: city !== undefined ? normalizeUserText(city, 80) : user.city,
        bio: bio !== undefined ? normalizeUserText(bio, 600) : user.bio,
        dashboardLayout: Array.isArray(dashboardLayout)
          ? dashboardLayout.slice(0, 12).map((s) => normalizeUserText(s, 40))
          : user.dashboardLayout,
        registrationSteps: mergedSteps as any,
        wishlistListingIds: Array.isArray(wishlistListingIds)
          ? wishlistListingIds.slice(0, 200).map(Number).filter((n) => Number.isInteger(n) && n > 0)
          : user.wishlistListingIds,
      })
      .where(eq(users.id, user.id))
      .returning();

    res.json({ user: sanitizeUser(updated) });
  } catch (error) {
    console.error('Update /me error:', error);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

apiRouter.get('/me/export', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    const [userBusinesses, userPlans, userTx, userOrders, userPayments] = await Promise.all([
      db.select().from(businesses).where(eq(businesses.userId, userId)),
      db.select().from(businessPlans).where(eq(businessPlans.userId, userId)),
      db.select().from(financialTransactions).where(eq(financialTransactions.userId, userId)),
      db.select().from(marketplaceOrders).where(eq(marketplaceOrders.buyerUserId, userId)),
      db.select().from(paymentOrders).where(eq(paymentOrders.userId, userId)),
    ]);
    res.json({
      exportedAt: new Date().toISOString(),
      profile: req.dbUser,
      businesses: userBusinesses,
      businessPlans: userPlans,
      financialTransactions: userTx,
      marketplaceOrders: userOrders,
      paymentOrders: userPayments,
    });
  } catch (error) {
    console.error('Export data error:', error);
    res.status(500).json({ error: 'Failed to export account data.' });
  }
});

apiRouter.delete('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    if (user.role === 'admin') {
      return res.status(403).json({ error: 'Administrator accounts cannot be self-deleted.' });
    }
    // Anonymize user profile so legally required order/payment ledgers remain intact.
    const anonSuffix = crypto.randomBytes(6).toString('hex');
    await db
      .update(users)
      .set({
        email: `deleted_${anonSuffix}@deleted.vusani.local`,
        displayName: 'Deleted User',
        passwordHash: null,
        bio: '',
        city: '',
        country: '',
        isSuspended: true,
        sessionVersion: sql`${users.sessionVersion} + 1`,
        wishlistListingIds: [],
        registrationSteps: { _marketingOptIn: false } as any,
      })
      .where(eq(users.id, user.id));

    clearSessionCookie(req, res);
    res.json({
      deleted: true,
      message:
        'Your profile has been deleted and anonymized. Required financial/order records are retained solely for legal compliance.',
    });
  } catch (error) {
    console.error('Delete account error:', error);
    res.status(500).json({ error: 'Failed to delete account.' });
  }
});

apiRouter.get('/referrals/summary', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const referredUsers = await db
      .select({
        id: users.id,
        displayName: users.displayName,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.referredByUserId, user.id));

    res.json({
      referralCode: user.referralCode || `VUS-${user.id}`,
      friendsJoined: referredUsers.length,
      proWeeksEarned: user.referralProWeeksGranted ?? 0,
      referredUsers,
    });
  } catch (error) {
    console.error('Referral summary error:', error);
    res.status(500).json({ error: 'Failed to load referral stats.' });
  }
});

apiRouter.post('/businesses', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const { name, industry, location, currency, stage, description, targetMarket, isPrimary } = req.body ?? {};
    if (!name || !industry) {
      return res.status(400).json({ error: 'Business name and industry are required.' });
    }
    if (isPrimary) {
      await db.update(businesses).set({ isPrimary: false }).where(eq(businesses.userId, user.id));
    }
    const [created] = await db
      .insert(businesses)
      .values({
        userId: user.id,
        name: String(name).slice(0, 150),
        industry: String(industry).slice(0, 100),
        location: String(location || 'Harare, Zimbabwe').slice(0, 120),
        currency: String(currency || 'USD').slice(0, 10),
        stage: String(stage || 'Startup').slice(0, 60),
        description: String(description || '').slice(0, 1000),
        targetMarket: String(targetMarket || '').slice(0, 300),
        isPrimary: Boolean(isPrimary),
      })
      .returning();

    await awardUserXp(user.id, 75, {
      key: 'entrepreneur_in_action',
      title: 'ENTREPRENEUR IN ACTION',
      description: 'Registered a business workspace on Vusani.',
    });

    res.status(201).json({ business: created });
  } catch (error) {
    console.error('Create business error:', error);
    res.status(500).json({ error: 'Failed to create business profile.' });
  }
});

apiRouter.delete('/businesses/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const id = Number(req.params.id);
    await db.delete(businesses).where(and(eq(businesses.id, id), eq(businesses.userId, user.id)));
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete business error:', error);
    res.status(500).json({ error: 'Failed to delete business.' });
  }
});

// ================= DASHBOARD SUMMARY & INSIGHTS =================

apiRouter.get('/dashboard/summary', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const businessId = req.query.businessId ? Number(req.query.businessId) : undefined;

    const txWhere = businessId
      ? and(eq(financialTransactions.userId, user.id), eq(financialTransactions.businessId, businessId))
      : eq(financialTransactions.userId, user.id);

    const [txs, plans, ideas, enrollments, orders] = await Promise.all([
      db.select().from(financialTransactions).where(txWhere).orderBy(desc(financialTransactions.txDate), desc(financialTransactions.createdAt)),
      db.select().from(businessPlans).where(eq(businessPlans.userId, user.id)),
      db.select().from(businessIdeas).where(eq(businessIdeas.userId, user.id)),
      db.select().from(academyEnrollments).where(eq(academyEnrollments.userId, user.id)),
      db.select().from(marketplaceOrders).where(eq(marketplaceOrders.buyerUserId, user.id)),
    ]);

    const actualTxs = txs.filter((t) => t.recordSource === 'actual');
    const revenue = actualTxs
      .filter((t) => t.type === 'income' || t.type === 'sale')
      .reduce((acc, t) => acc + t.amount, 0);
    const salesTotal = actualTxs
      .filter((t) => t.type === 'sale')
      .reduce((acc, t) => acc + t.amount, 0);
    const expenses = actualTxs
      .filter((t) => t.type === 'expense')
      .reduce((acc, t) => acc + t.amount, 0);
    const estimatedRevenue = txs
      .filter((t) => t.recordSource === 'ai_estimate' && (t.type === 'income' || t.type === 'sale'))
      .reduce((acc, t) => acc + t.amount, 0);

    res.json({
      metrics: {
        revenue,
        salesTotal,
        expenses,
        netProfit: revenue - expenses,
        estimatedRevenue,
        transactionCount: txs.length,
        businessPlansCount: plans.length,
        ideasCount: ideas.length,
        coursesActive: enrollments.length,
        ordersCount: orders.length,
      },
      recentTransactions: txs.slice(0, 8),
    });
  } catch (error) {
    console.error('Dashboard summary error:', error);
    res.status(500).json({ error: 'Failed to load dashboard metrics.' });
  }
});

apiRouter.post('/ai/dashboard-insights', requireAuth, async (req: AuthRequest, res: Response) => {
  let reserved = false;
  const startedAt = Date.now();
  const user = req.dbUser!;
  try {
    const dailyGate = checkDailyAndGlobalAiLimit(user.id, user.role === 'admin');
    if (!dailyGate.allowed) {
      recordAiUsage({
        userId: user.id,
        provider: checkEnv({ strict: false }).activeAiProvider,
        model: 'dashboard-insights',
        operation: 'dashboard_insights',
        estimatedTokens: 0,
        status: 'quota_blocked',
        latencyMs: Date.now() - startedAt,
      });
      return res.status(429).json({ error: dailyGate.error });
    }
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }
    reserved = await reserveAiQuota(user.id, quota.limit);
    if (!reserved) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }
    const { businessName, industry, revenueUsd, expensesUsd, txCount, plansCount } = req.body ?? {};
    const insights = await generateDashboardInsightsAI({
      businessName: String(businessName || 'My Venture').slice(0, 120),
      industry: String(industry || 'SME Commerce').slice(0, 80),
      revenueUsd: Number.isFinite(Number(revenueUsd)) ? Number(revenueUsd) : 0,
      expensesUsd: Number.isFinite(Number(expensesUsd)) ? Number(expensesUsd) : 0,
      txCount: Number.isFinite(Number(txCount)) ? Number(txCount) : 0,
      plansCount: Number.isFinite(Number(plansCount)) ? Number(plansCount) : 0,
    });
    reserved = false;
    recordAiUsage({
      userId: user.id,
      provider: checkEnv({ strict: false }).activeAiProvider,
      model: 'dashboard-insights',
      operation: 'dashboard_insights',
      estimatedTokens: estimateTokens(JSON.stringify(insights)),
      status: 'ok',
      latencyMs: Date.now() - startedAt,
    });
    res.json({ insights });
  } catch (error: any) {
    if (reserved) await refundAiQuota(user.id);
    recordAiUsage({
      userId: user.id,
      provider: checkEnv({ strict: false }).activeAiProvider,
      model: 'dashboard-insights',
      operation: 'dashboard_insights',
      estimatedTokens: 0,
      status: 'error',
      latencyMs: Date.now() - startedAt,
    });
    console.error('AI dashboard insights error:', error);
    res.status(502).json({ error: 'AI insights unavailable.' });
  }
});

// ================= AI ASSISTANT & CONVERSATIONS =================

async function checkAiQuota(userId: number, tier: string, used: number) {
  const [subSetting] = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'subscriptions'))
    .limit(1);
  const subs = (subSetting?.value as Record<string, { aiLimit?: number }>) || {};
  const limit = subs[tier]?.aiLimit ?? (tier === 'free' ? 500 : tier === 'professional' ? 2500 : 10000);
  const currentMonth = new Date().toISOString().slice(0, 7);
  const [row] = await db
    .select({ registrationSteps: users.registrationSteps, aiQueriesUsed: users.aiQueriesUsed })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const steps = (row?.registrationSteps && typeof row.registrationSteps === 'object'
    ? (row.registrationSteps as Record<string, unknown>)
    : {});
  const recordedMonth = typeof steps._aiQuotaMonth === 'string' ? steps._aiQuotaMonth : '';
  const effectiveUsed = recordedMonth === currentMonth ? Number(row?.aiQueriesUsed ?? used) : 0;
  if (recordedMonth !== currentMonth) {
    await db
      .update(users)
      .set({
        aiQueriesUsed: 0,
        registrationSteps: { ...steps, _aiQuotaMonth: currentMonth } as any,
      })
      .where(eq(users.id, userId));
  }
  return { allowed: effectiveUsed < limit, limit, used: effectiveUsed };
}

/** Atomic single-step reservation preventing concurrent AI quota bypass (Claude M3). */
async function reserveAiQuota(userId: number, limit: number): Promise<boolean> {
  const [reserved] = await db
    .update(users)
    .set({ aiQueriesUsed: sql`${users.aiQueriesUsed} + 1` })
    .where(and(eq(users.id, userId), sql`${users.aiQueriesUsed} < ${limit}`))
    .returning({ id: users.id });
  return Boolean(reserved);
}

/** Release a previously reserved AI credit if the upstream provider fails before returning a result (Phase 7). */
async function refundAiQuota(userId: number): Promise<void> {
  await db
    .update(users)
    .set({ aiQueriesUsed: sql`GREATEST(${users.aiQueriesUsed} - 1, 0)` })
    .where(eq(users.id, userId))
    .catch(() => {});
}

apiRouter.get('/ai/conversations', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const mode = req.query.mode ? String(req.query.mode) : undefined;
    const convs = mode
      ? await db
          .select()
          .from(aiConversations)
          .where(and(eq(aiConversations.userId, user.id), eq(aiConversations.mode, mode)))
          .orderBy(desc(aiConversations.createdAt))
      : await db
          .select()
          .from(aiConversations)
          .where(eq(aiConversations.userId, user.id))
          .orderBy(desc(aiConversations.createdAt));
    res.json({ conversations: convs });
  } catch (error) {
    console.error('List conversations error:', error);
    res.status(500).json({ error: 'Failed to load conversations.' });
  }
});

apiRouter.get('/ai/conversations/:id/messages', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const convId = Number(req.params.id);
    const [conv] = await db
      .select()
      .from(aiConversations)
      .where(and(eq(aiConversations.id, convId), eq(aiConversations.userId, user.id)))
      .limit(1);
    if (!conv) return res.status(404).json({ error: 'Conversation not found.' });

    const messages = await db
      .select()
      .from(aiMessages)
      .where(eq(aiMessages.conversationId, convId))
      .orderBy(aiMessages.createdAt);
    res.json({ conversation: conv, messages });
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({ error: 'Failed to load messages.' });
  }
});

apiRouter.patch('/ai/conversations/:id/save', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const convId = Number(req.params.id);
    const { isSaved } = req.body ?? {};
    const [updated] = await db
      .update(aiConversations)
      .set({ isSaved: Boolean(isSaved) })
      .where(and(eq(aiConversations.id, convId), eq(aiConversations.userId, user.id)))
      .returning();
    res.json({ conversation: updated });
  } catch (error) {
    console.error('Save conversation error:', error);
    res.status(500).json({ error: 'Failed to update conversation.' });
  }
});

apiRouter.post('/ai/chat', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) {
      return res.status(429).json({
        error: `Monthly AI quota reached (${quota.used}/${quota.limit}). Upgrade your plan in Profile > Subscriptions.`,
      });
    }

    const { conversationId, message, mode = 'business', businessId, attachmentBase64, attachmentMimeType, attachmentName } = req.body ?? {};
    const messageStr = String(message ?? '');
    if (messageStr.trim().length === 0) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }
    if (messageStr.length > MAX_AI_PROMPT_CHARS) {
      return res.status(400).json({ error: `Message exceeds the ${MAX_AI_PROMPT_CHARS} character limit.` });
    }
    const reserved = await reserveAiQuota(user.id, quota.limit);
    if (!reserved) {
      return res.status(429).json({
        error: `Monthly AI quota reached (${quota.limit}/${quota.limit}). Upgrade your plan in Profile > Subscriptions.`,
      });
    }
    let quotaReserved = true;

    let convId = conversationId ? Number(conversationId) : null;
    if (convId) {
      const [existingConv] = await db
        .select()
        .from(aiConversations)
        .where(and(eq(aiConversations.id, convId), eq(aiConversations.userId, user.id)))
        .limit(1);
      if (!existingConv) convId = null;
    }

    if (!convId) {
      const [newConv] = await db
        .insert(aiConversations)
        .values({
          userId: user.id,
          businessId: businessId ? Number(businessId) : null,
          title: String(message).slice(0, 64),
          mode: mode === 'market_educator' ? 'market_educator' : 'business',
        })
        .returning();
      convId = newConv.id;
    }

    const historyRows = await db
      .select()
      .from(aiMessages)
      .where(eq(aiMessages.conversationId, convId))
      .orderBy(aiMessages.createdAt);

    let businessContext = '';
    if (businessId) {
      const [biz] = await db
        .select()
        .from(businesses)
        .where(and(eq(businesses.id, Number(businessId)), eq(businesses.userId, user.id)))
        .limit(1);
      if (biz) {
        businessContext = `Name: ${biz.name}, Industry: ${biz.industry}, Location: ${biz.location}, Stage: ${biz.stage}, Currency: ${biz.currency}, Target Market: ${biz.targetMarket}`;
      }
    }

    await db.insert(aiMessages).values({
      conversationId: convId,
      role: 'user',
      content: String(message),
      attachmentName: attachmentName ? String(attachmentName) : null,
    });

    let reply: string;
    try {
      reply = await generateChatResponse({
        history: historyRows.map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content,
        })),
        message: String(message),
        mode: mode === 'market_educator' ? 'market_educator' : 'business',
        businessContext,
        attachmentBase64,
        attachmentMimeType,
      });
    } catch (providerErr) {
      if (quotaReserved) {
        await refundAiQuota(user.id);
        quotaReserved = false;
      }
      throw providerErr;
    }

    const [assistantMsg] = await db
      .insert(aiMessages)
      .values({
        conversationId: convId,
        role: 'assistant',
        content: reply,
      })
      .returning();

    await awardUserXp(user.id, 15);

    res.json({ conversationId: convId, reply: assistantMsg });
  } catch (error: any) {
    console.error('AI chat error:', error);
    res.status(502).json({ error: 'AI Assistant is temporarily unavailable. Please try again.' });
  }
});

apiRouter.post('/ai/chat/stream', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) {
      return res.status(429).json({
        error: `Monthly AI quota reached (${quota.used}/${quota.limit}). Upgrade your plan in Profile > Subscriptions.`,
      });
    }

    const { conversationId, message, mode = 'business', businessId, attachmentBase64, attachmentMimeType, attachmentName } = req.body ?? {};
    const messageStr = String(message ?? '');
    if (messageStr.trim().length === 0) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }
    if (messageStr.length > MAX_AI_PROMPT_CHARS) {
      return res.status(400).json({ error: `Message exceeds the ${MAX_AI_PROMPT_CHARS} character limit.` });
    }
    const reserved = await reserveAiQuota(user.id, quota.limit);
    if (!reserved) {
      return res.status(429).json({
        error: `Monthly AI quota reached (${quota.limit}/${quota.limit}). Upgrade your plan in Profile > Subscriptions.`,
      });
    }

    let convId = conversationId ? Number(conversationId) : null;
    if (convId) {
      const [existingConv] = await db
        .select()
        .from(aiConversations)
        .where(and(eq(aiConversations.id, convId), eq(aiConversations.userId, user.id)))
        .limit(1);
      if (!existingConv) convId = null;
    }

    if (!convId) {
      const [newConv] = await db
        .insert(aiConversations)
        .values({
          userId: user.id,
          businessId: businessId ? Number(businessId) : null,
          title: String(message).slice(0, 64),
          mode: mode === 'market_educator' ? 'market_educator' : 'business',
        })
        .returning();
      convId = newConv.id;
    }

    const historyRows = await db
      .select()
      .from(aiMessages)
      .where(eq(aiMessages.conversationId, convId))
      .orderBy(aiMessages.createdAt);

    let businessContext = '';
    if (businessId) {
      const [biz] = await db
        .select()
        .from(businesses)
        .where(and(eq(businesses.id, Number(businessId)), eq(businesses.userId, user.id)))
        .limit(1);
      if (biz) {
        businessContext = `Name: ${biz.name}, Industry: ${biz.industry}, Location: ${biz.location}, Stage: ${biz.stage}, Currency: ${biz.currency}, Target Market: ${biz.targetMarket}`;
      }
    }

    await db.insert(aiMessages).values({
      conversationId: convId,
      role: 'user',
      content: String(message),
      attachmentName: attachmentName ? String(attachmentName) : null,
    });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`data: ${JSON.stringify({ type: 'meta', conversationId: convId })}\n\n`);

    let fullReply: string;
    try {
      fullReply = await streamChatResponse(
        {
          history: historyRows.map((m) => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: m.content,
          })),
          message: String(message),
          mode: mode === 'market_educator' ? 'market_educator' : 'business',
          businessContext,
          attachmentBase64,
          attachmentMimeType,
        },
        (chunkText) => {
          res.write(`data: ${JSON.stringify({ type: 'chunk', text: chunkText })}\n\n`);
        }
      );
    } catch (providerErr) {
      await refundAiQuota(user.id);
      throw providerErr;
    }

    const [assistantMsg] = await db
      .insert(aiMessages)
      .values({
        conversationId: convId,
        role: 'assistant',
        content: fullReply,
      })
      .returning();

    await awardUserXp(user.id, 15);

    res.write(`data: ${JSON.stringify({ type: 'done', conversationId: convId, reply: assistantMsg })}\n\n`);
    res.end();
  } catch (error: any) {
    console.error('AI stream chat error:', error);
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: 'Streaming failed. Please try again.' })}\n\n`);
      res.end();
    } else {
      res.status(502).json({ error: 'AI Assistant is temporarily unavailable. Please try again.' });
    }
  }
});

apiRouter.get('/ai/provider-status', (_req: Request, res: Response) => {
  const cfg = getOpenSourceAiConfig();
  res.json({
    openSourceConfigured: cfg.enabled,
    openSourceModel: cfg.enabled ? cfg.model : null,
    hasOpenSourceTts: cfg.hasOpenSourceTts,
    geminiConfigured: cfg.geminiConfigured,
    activeEngine: cfg.enabled ? 'Open-Source LLM + Neural Voice' : cfg.geminiConfigured ? 'Neural Studio Voice & AI' : 'Offline Open Brain',
  });
});

apiRouter.post('/chat', requireAuth, async (req: AuthRequest, res: Response) => {
  let reserved = false;
  const user = req.dbUser!;
  try {
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }
    const { message, history = [], mode = 'business', attachmentBase64, attachmentMimeType } = req.body ?? {};
    const cleanMsg = String(message || '').trim();
    if (!cleanMsg) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }
    if (cleanMsg.length > MAX_AI_PROMPT_CHARS) {
      return res.status(400).json({ error: `Message exceeds the ${MAX_AI_PROMPT_CHARS} character limit.` });
    }
    reserved = await reserveAiQuota(user.id, quota.limit);
    if (!reserved) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }
    // Ignore untrusted client-supplied system prompts; derive behavior strictly from server allowlisted mode.
    const replyText = await generateChatResponse({
      history: Array.isArray(history) ? history.slice(-8) : [],
      message: cleanMsg,
      mode: mode === 'market_educator' ? 'market_educator' : 'business',
      attachmentBase64: typeof attachmentBase64 === 'string' ? attachmentBase64 : undefined,
      attachmentMimeType: typeof attachmentMimeType === 'string' ? attachmentMimeType : undefined,
    });
    reserved = false;
    res.json({
      reply: {
        id: Date.now(),
        role: 'assistant',
        content: replyText,
        createdAt: new Date().toISOString(),
      },
    });
  } catch (error: any) {
    if (reserved) await refundAiQuota(user.id);
    console.error('Chat route error:', error);
    res.status(502).json({ error: 'AI Assistant could not respond.' });
  }
});

apiRouter.post('/ai/tts', requireAuth, async (req: AuthRequest, res: Response) => {
  let reserved = false;
  const user = req.dbUser!;
  try {
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }
    const { text, voice, style, language, expressive } = req.body ?? {};
    const raw = String(text || '').trim();
    if (!raw) {
      return res.status(400).json({ error: 'Text is required for speech generation.' });
    }
    reserved = await reserveAiQuota(user.id, quota.limit);
    if (!reserved) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }
    const audio = await synthesizeNaturalSpeech({
      text: raw.slice(0, 900),
      voice: typeof voice === 'string' ? voice : 'Kore',
      style: typeof style === 'string' ? style.slice(0, 300) : undefined,
      language: typeof language === 'string' ? language.slice(0, 16) : 'en-US',
      expressive: Boolean(expressive),
    });
    reserved = false;
    res.json(audio);
  } catch (error: any) {
    if (reserved) await refundAiQuota(user.id);
    console.error('AI TTS error:', error);
    res.status(503).json({ error: 'Voice synthesis unavailable.' });
  }
});

apiRouter.post('/ai/call-reply', requireAuth, async (req: AuthRequest, res: Response) => {
  let reserved = false;
  const user = req.dbUser!;
  try {
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }
    const { message, history = [] } = req.body ?? {};
    const cleanMsg = String(message || '').trim();
    if (!cleanMsg) {
      return res.status(400).json({ error: 'Message is required.' });
    }
    if (cleanMsg.length > MAX_AI_PROMPT_CHARS) {
      return res.status(400).json({ error: `Message exceeds the ${MAX_AI_PROMPT_CHARS} character limit.` });
    }
    reserved = await reserveAiQuota(user.id, quota.limit);
    if (!reserved) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }
    const voicePrompt = `PHONE CALL SPEECH RULES (CRITICAL):
- You are talking OUT LOUD on a live voice call like a real human friend and Zimbabwe business partner.
- Reply in 2 to 4 natural, warm spoken sentences ONLY.
- NEVER use bullet points, asterisks, hashtags, markdown, or emojis.
- Write out numbers naturally and keep rhythm conversational with pauses like commas.`;

    const replyText = await generateChatResponse({
      history: Array.isArray(history) ? history.slice(-6) : [],
      message: cleanMsg,
      mode: 'business',
      customSystemPrompt: voicePrompt,
    });
    reserved = false;
    const cfg = getOpenSourceAiConfig();
    res.json({
      replyText,
      provider: cfg.enabled ? `opensource:${cfg.model}` : 'studio-ai',
    });
  } catch (error: any) {
    if (reserved) await refundAiQuota(user.id);
    console.error('AI call reply error:', error);
    res.status(503).json({ error: 'Voice AI is temporarily unavailable. Please try again.' });
  }
});

// ================= BUSINESS PLAN GENERATOR =================

apiRouter.get('/business-plans', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const plans = await db
      .select()
      .from(businessPlans)
      .where(eq(businessPlans.userId, req.dbUser!.id))
      .orderBy(desc(businessPlans.updatedAt));
    res.json({ plans });
  } catch (error) {
    console.error('List plans error:', error);
    res.status(500).json({ error: 'Failed to load business plans.' });
  }
});

apiRouter.post('/business-plans/generate', requireAuth, async (req: AuthRequest, res: Response) => {
  let reserved = false;
  const user = req.dbUser!;
  try {
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }

    const { businessName, industry, location, currency, description, targetMarket, availableCapital, objectives, businessId } = req.body ?? {};
    if (!businessName || !industry || !description || !targetMarket || !availableCapital || !objectives) {
      return res.status(400).json({ error: 'Please complete all required business plan fields.' });
    }
    const combinedLen = String(description).length + String(targetMarket).length + String(objectives).length;
    if (combinedLen > MAX_AI_PROMPT_CHARS) {
      return res.status(400).json({ error: `Business plan inputs exceed the ${MAX_AI_PROMPT_CHARS} character limit.` });
    }
    reserved = await reserveAiQuota(user.id, quota.limit);
    if (!reserved) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }

    const sections = await generateBusinessPlanAI({
      businessName: String(businessName),
      industry: String(industry),
      location: String(location || 'Harare, Zimbabwe'),
      currency: String(currency || 'USD'),
      description: String(description),
      targetMarket: String(targetMarket),
      availableCapital: String(availableCapital),
      objectives: String(objectives),
    });

    const ownedBusinessId = await verifyOwnedBusinessId(user.id, businessId);
    const [created] = await db
      .insert(businessPlans)
      .values({
        userId: user.id,
        businessId: ownedBusinessId,
        businessName: String(businessName),
        industry: String(industry),
        location: String(location || 'Harare, Zimbabwe'),
        currency: String(currency || 'USD'),
        availableCapital: String(availableCapital),
        targetMarket: String(targetMarket),
        objectives: String(objectives),
        sections,
      })
      .returning();

    reserved = false;
    await awardUserXp(user.id, 150, {
      key: 'business_planner',
      title: 'BUSINESS PLANNER',
      description: 'Generated a complete 13-section business plan.',
    });

    res.status(201).json({ plan: created });
  } catch (error: any) {
    if (reserved) await refundAiQuota(user.id);
    console.error('Generate plan error:', error);
    res.status(502).json({ error: 'Failed to generate business plan.' });
  }
});

apiRouter.patch('/business-plans/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid business plan ID.' });
    }
    const { sections, businessName } = req.body ?? {};
    const [updated] = await db
      .update(businessPlans)
      .set({
        sections,
        businessName: businessName ? String(businessName) : undefined,
        updatedAt: new Date(),
      })
      .where(and(eq(businessPlans.id, id), eq(businessPlans.userId, req.dbUser!.id)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Business plan not found.' });
    res.json({ plan: updated });
  } catch (error) {
    console.error('Update plan error:', error);
    res.status(500).json({ error: 'Failed to save business plan edits.' });
  }
});

// ================= BUSINESS IDEA LAB =================

apiRouter.get('/ideas', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const ideas = await db
      .select()
      .from(businessIdeas)
      .where(eq(businessIdeas.userId, req.dbUser!.id))
      .orderBy(desc(businessIdeas.createdAt));
    res.json({ ideas });
  } catch (error) {
    console.error('List ideas error:', error);
    res.status(500).json({ error: 'Failed to load business ideas.' });
  }
});

apiRouter.post('/ideas/generate', requireAuth, async (req: AuthRequest, res: Response) => {
  let reserved = false;
  const user = req.dbUser!;
  try {
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) return res.status(429).json({ error: 'Monthly AI quota reached.' });

    const { capitalTier = 'low', industry = '', location = 'Harare, Zimbabwe', skills = '' } = req.body ?? {};
    if (String(industry).length + String(skills).length > MAX_AI_PROMPT_CHARS) {
      return res.status(400).json({ error: `Idea inputs exceed the ${MAX_AI_PROMPT_CHARS} character limit.` });
    }
    reserved = await reserveAiQuota(user.id, quota.limit);
    if (!reserved) return res.status(429).json({ error: 'Monthly AI quota reached.' });

    const generated = await generateBusinessIdeasAI({
      capitalTier: capitalTier === 'zero' || capitalTier === 'growth' ? capitalTier : 'low',
      industry: String(industry),
      location: String(location),
      skills: String(skills),
    });

    const savedRows = await db
      .insert(businessIdeas)
      .values(
        generated.map((idea: any) => ({
          userId: user.id,
          title: String(idea.title),
          capitalTier: String(capitalTier),
          industry: String(industry || 'General'),
          location: String(location),
          estimatedCost: String(idea.estimatedCost),
          targetMarket: String(idea.targetMarket),
          revenueModel: String(idea.revenueModel),
          monetisation: String(idea.monetisation),
          description: String(idea.description),
        }))
      )
      .returning();

    reserved = false;
    await awardUserXp(user.id, 100, {
      key: 'first_business_idea',
      title: 'FIRST BUSINESS IDEA',
      description: 'Explored tailored venture opportunities in the Idea Lab.',
    });

    res.status(201).json({ ideas: savedRows });
  } catch (error: any) {
    if (reserved) await refundAiQuota(user.id);
    console.error('Generate ideas error:', error);
    res.status(502).json({ error: 'Failed to generate ideas.' });
  }
});

apiRouter.delete('/ideas/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid idea ID.' });
    }
    const [deleted] = await db
      .delete(businessIdeas)
      .where(and(eq(businessIdeas.id, id), eq(businessIdeas.userId, req.dbUser!.id)))
      .returning({ id: businessIdeas.id });
    if (!deleted) {
      return res.status(404).json({ error: 'Idea not found.' });
    }
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete idea error:', error);
    res.status(500).json({ error: 'Failed to delete idea.' });
  }
});

// ================= FINANCIAL MANAGEMENT & INVOICES =================

apiRouter.get('/finance', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    const [transactions, budgets, userInvoices] = await Promise.all([
      db.select().from(financialTransactions).where(eq(financialTransactions.userId, userId)).orderBy(desc(financialTransactions.txDate), desc(financialTransactions.createdAt)),
      db.select().from(financialBudgets).where(eq(financialBudgets.userId, userId)).orderBy(desc(financialBudgets.createdAt)),
      db.select().from(invoices).where(eq(invoices.userId, userId)).orderBy(desc(invoices.createdAt)),
    ]);
    res.json({ transactions, budgets, invoices: userInvoices });
  } catch (error) {
    console.error('Finance fetch error:', error);
    res.status(500).json({ error: 'Failed to load financial records.' });
  }
});

apiRouter.post('/finance/transactions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const { type, category, amount, currency, description, recordSource, txDate, receiptRef, businessId } = req.body ?? {};
    if (!type || !category || amount === undefined || !description || !txDate) {
      return res.status(400).json({ error: 'Missing required transaction fields.' });
    }
    const numAmount = Number(amount);
    if (Number.isNaN(numAmount) || numAmount < 0) {
      return res.status(400).json({ error: 'Amount must be a valid non-negative number.' });
    }

    const ownedBusinessId = await verifyOwnedBusinessId(user.id, businessId);
    const [created] = await db
      .insert(financialTransactions)
      .values({
        userId: user.id,
        businessId: ownedBusinessId,
        type: ['income', 'expense', 'sale'].includes(type) ? type : 'expense',
        category: String(category),
        amount: numAmount,
        currency: String(currency || 'USD'),
        description: String(description),
        recordSource: recordSource === 'ai_estimate' ? 'ai_estimate' : 'actual',
        txDate: String(txDate),
        receiptRef: String(receiptRef || ''),
      })
      .returning();

    await awardUserXp(user.id, 40, {
      key: 'financial_thinker',
      title: 'FINANCIAL THINKER',
      description: 'Logged real financial transactions in Vusani Finance.',
    });

    res.status(201).json({ transaction: created });
  } catch (error) {
    console.error('Create transaction error:', error);
    res.status(500).json({ error: 'Failed to record transaction.' });
  }
});

apiRouter.delete('/finance/transactions/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid transaction ID.' });
    }
    const [deleted] = await db
      .delete(financialTransactions)
      .where(and(eq(financialTransactions.id, id), eq(financialTransactions.userId, req.dbUser!.id)))
      .returning({ id: financialTransactions.id });
    if (!deleted) return res.status(404).json({ error: 'Transaction not found.' });
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete transaction error:', error);
    res.status(500).json({ error: 'Failed to delete transaction.' });
  }
});

apiRouter.post('/finance/budgets', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { category, limitAmount, period, currency, businessId } = req.body ?? {};
    if (!category || !limitAmount) return res.status(400).json({ error: 'Category and limit amount required.' });
    const ownedBusinessId = await verifyOwnedBusinessId(req.dbUser!.id, businessId);
    const [created] = await db
      .insert(financialBudgets)
      .values({
        userId: req.dbUser!.id,
        businessId: ownedBusinessId,
        category: String(category),
        limitAmount: Number(limitAmount),
        period: String(period || 'Monthly'),
        currency: String(currency || 'USD'),
      })
      .returning();
    res.status(201).json({ budget: created });
  } catch (error) {
    console.error('Create budget error:', error);
    res.status(500).json({ error: 'Failed to create budget.' });
  }
});

apiRouter.post('/finance/invoices', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { clientName, clientEmail, items, currency, dueDate, businessId } = req.body ?? {};
    if (!clientName || !Array.isArray(items) || items.length === 0 || !dueDate) {
      return res.status(400).json({ error: 'Client name, items, and due date are required.' });
    }
    const cleanItems = items.map((it: any) => ({
      description: String(it.description || 'Item'),
      quantity: Math.max(1, Number(it.quantity || 1)),
      unitPrice: Math.max(0, Number(it.unitPrice || 0)),
    }));
    const totalAmount = cleanItems.reduce((sum, it) => sum + it.quantity * it.unitPrice, 0);
    const invoiceNumber = `INV-${Date.now().toString().slice(-6)}`;
    const ownedBusinessId = await verifyOwnedBusinessId(req.dbUser!.id, businessId);

    const [created] = await db
      .insert(invoices)
      .values({
        userId: req.dbUser!.id,
        businessId: ownedBusinessId,
        invoiceNumber,
        clientName: String(clientName),
        clientEmail: String(clientEmail || ''),
        items: cleanItems,
        totalAmount,
        currency: String(currency || 'USD'),
        status: 'draft',
        dueDate: String(dueDate),
      })
      .returning();

    res.status(201).json({ invoice: created });
  } catch (error) {
    console.error('Create invoice error:', error);
    res.status(500).json({ error: 'Failed to create invoice.' });
  }
});

apiRouter.patch('/finance/invoices/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid invoice ID.' });
    }
    const { status } = req.body ?? {};
    if (!['draft', 'sent', 'paid'].includes(status)) {
      return res.status(400).json({ error: 'Invalid invoice status.' });
    }
    const [updated] = await db
      .update(invoices)
      .set({ status })
      .where(and(eq(invoices.id, id), eq(invoices.userId, req.dbUser!.id)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Invoice not found.' });
    res.json({ invoice: updated });
  } catch (error) {
    console.error('Update invoice error:', error);
    res.status(500).json({ error: 'Failed to update invoice.' });
  }
});

// ================= AI MARKETING & DESIGN STUDIO =================

apiRouter.get('/creative', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const assets = await db
      .select()
      .from(creativeAssets)
      .where(eq(creativeAssets.userId, req.dbUser!.id))
      .orderBy(desc(creativeAssets.createdAt));
    res.json({ assets });
  } catch (error) {
    console.error('List creative assets error:', error);
    res.status(500).json({ error: 'Failed to load creative studio assets.' });
  }
});

apiRouter.post('/creative/generate', requireAuth, async (req: AuthRequest, res: Response) => {
  let reserved = false;
  const user = req.dbUser!;
  try {
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) return res.status(429).json({ error: 'Monthly AI quota reached.' });

    const { businessName, assetType, platform, offerDetails, tone, primaryColor, accentColor, businessId } = req.body ?? {};
    if (!businessName || !offerDetails) {
      return res.status(400).json({ error: 'Business name and campaign details are required.' });
    }
    if (String(offerDetails).length > MAX_AI_PROMPT_CHARS) {
      return res.status(400).json({ error: `Campaign details exceed the ${MAX_AI_PROMPT_CHARS} character limit.` });
    }
    reserved = await reserveAiQuota(user.id, quota.limit);
    if (!reserved) return res.status(429).json({ error: 'Monthly AI quota reached.' });

    const generated = await generateCreativeStudioAssetAI({
      businessName: String(businessName),
      assetType: String(assetType || 'social_graphic'),
      platform: String(platform || 'instagram'),
      offerDetails: String(offerDetails),
      tone: String(tone || 'Confident, modern African startup'),
      primaryColor: String(primaryColor || '#0F5F2F'),
      accentColor: String(accentColor || '#B7F36B'),
    });

    // Sanitize SVG to strip scripts, embedded HTML, external refs, event handlers, and javascript: URIs
    const safeSvg = String(generated.svgMarkup || '')
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
      .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
      .replace(/<(?:iframe|object|embed|link)[^>]*\/?>/gi, '')
      .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
      .replace(/\son\w+\s*=\s*'[^']*'/gi, '')
      .replace(/(?:href|xlink:href)\s*=\s*["']\s*(?:javascript:|data:text\/html)[^"']*["']/gi, '');

    let verifiedBusinessId: number | null = null;
    if (businessId !== undefined && businessId !== null && businessId !== '') {
      const bId = Number(businessId);
      if (Number.isInteger(bId) && bId > 0) {
        const [ownedBiz] = await db
          .select({ id: businesses.id })
          .from(businesses)
          .where(and(eq(businesses.id, bId), eq(businesses.userId, user.id)))
          .limit(1);
        if (ownedBiz) verifiedBusinessId = ownedBiz.id;
      }
    }

    const [created] = await db
      .insert(creativeAssets)
      .values({
        userId: user.id,
        businessId: verifiedBusinessId,
        assetType: String(assetType || 'social_graphic'),
        platform: String(platform || 'instagram'),
        title: String(generated.title || businessName),
        slogan: String(generated.slogan || ''),
        caption: String(generated.caption || ''),
        svgMarkup: safeSvg,
        palette: Array.isArray(generated.palette) ? generated.palette : ['#0F5F2F', '#B7F36B', '#F7F7F0'],
        calendarItems: Array.isArray(generated.calendarItems) ? generated.calendarItems : [],
      })
      .returning();

    reserved = false;
    await awardUserXp(user.id, 90, {
      key: 'marketing_creator',
      title: 'MARKETING CREATOR',
      description: 'Created a campaign asset in the AI Marketing & Design Studio.',
    });

    res.status(201).json({ asset: created });
  } catch (error: any) {
    if (reserved) await refundAiQuota(user.id);
    console.error('Creative generation error:', error);
    res.status(502).json({ error: 'Failed to generate creative asset.' });
  }
});

// ================= DOCUMENT GENERATOR =================

apiRouter.get('/documents', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const docs = await db
      .select()
      .from(generatedDocuments)
      .where(eq(generatedDocuments.userId, req.dbUser!.id))
      .orderBy(desc(generatedDocuments.createdAt));
    res.json({ documents: docs });
  } catch (error) {
    console.error('List documents error:', error);
    res.status(500).json({ error: 'Failed to load documents.' });
  }
});

apiRouter.post('/documents/generate', requireAuth, async (req: AuthRequest, res: Response) => {
  let reserved = false;
  const user = req.dbUser!;
  try {
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) return res.status(429).json({ error: 'Monthly AI quota reached.' });

    const { docType, businessName, recipientOrPartner, location, details, currency, businessId } = req.body ?? {};
    if (!docType || !businessName || !details) {
      return res.status(400).json({ error: 'Document type, business name, and details are required.' });
    }
    if (String(details).length > MAX_AI_PROMPT_CHARS) {
      return res.status(400).json({ error: `Document details exceed the ${MAX_AI_PROMPT_CHARS} character limit.` });
    }
    reserved = await reserveAiQuota(user.id, quota.limit);
    if (!reserved) return res.status(429).json({ error: 'Monthly AI quota reached.' });

    const generated = await generateBusinessDocumentAI({
      docType: String(docType),
      businessName: String(businessName),
      recipientOrPartner: String(recipientOrPartner || ''),
      location: String(location || 'Harare, Zimbabwe'),
      details: String(details),
      currency: String(currency || 'USD'),
    });

    const ownedBusinessId = await verifyOwnedBusinessId(user.id, businessId);
    const [created] = await db
      .insert(generatedDocuments)
      .values({
        userId: user.id,
        businessId: ownedBusinessId,
        docType: String(docType),
        title: generated.title,
        content: generated.content,
        requiresLegalReview: generated.requiresLegalReview,
      })
      .returning();

    reserved = false;
    await awardUserXp(user.id, 60);

    res.status(201).json({ document: created });
  } catch (error: any) {
    if (reserved) await refundAiQuota(user.id);
    console.error('Generate document error:', error);
    res.status(502).json({ error: 'Failed to generate document.' });
  }
});

apiRouter.patch('/documents/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid document ID.' });
    }
    const { title, content } = req.body ?? {};
    const [updated] = await db
      .update(generatedDocuments)
      .set({
        title: title ? String(title) : undefined,
        content: content !== undefined ? String(content) : undefined,
      })
      .where(and(eq(generatedDocuments.id, id), eq(generatedDocuments.userId, req.dbUser!.id)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Document not found.' });
    res.json({ document: updated });
  } catch (error) {
    console.error('Update document error:', error);
    res.status(500).json({ error: 'Failed to update document.' });
  }
});

// ================= CONSULTANCY MARKETPLACE =================

apiRouter.get('/consultancy', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const [services, requests] = await Promise.all([
      db.select().from(consultancyServices).orderBy(desc(consultancyServices.createdAt)),
      db.select().from(consultancyRequests).where(eq(consultancyRequests.userId, req.dbUser!.id)).orderBy(desc(consultancyRequests.createdAt)),
    ]);
    res.json({ services, requests });
  } catch (error) {
    console.error('Consultancy list error:', error);
    res.status(500).json({ error: 'Failed to load consultancy services.' });
  }
});

apiRouter.post('/consultancy/requests', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { serviceId, projectTitle, brief, budgetUsd } = req.body ?? {};
    if (!serviceId || !projectTitle || !brief) {
      return res.status(400).json({ error: 'Service, project title, and brief are required.' });
    }
    const [created] = await db
      .insert(consultancyRequests)
      .values({
        userId: req.dbUser!.id,
        serviceId: Number(serviceId),
        projectTitle: String(projectTitle),
        brief: String(brief),
        budgetUsd: Number(budgetUsd || 0),
        status: 'submitted',
      })
      .returning();
    await awardUserXp(req.dbUser!.id, 40);
    res.status(201).json({ request: created });
  } catch (error) {
    console.error('Consultancy request error:', error);
    res.status(500).json({ error: 'Failed to submit consultancy request.' });
  }
});

// ================= VUSANI MARKETPLACE =================

const MARKET_DELIVERY_FEE_USD = 2.0;
const SELLER_DELIVERY_BONUS_RATE = 0.1;

function roundMoney(v: number): number {
  return Math.round(v * 100) / 100;
}

apiRouter.get('/marketplace', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    const isAdmin = req.dbUser!.role === 'admin';
    const [listings, allUserListings, reviews, trackingRows] = await Promise.all([
      db
        .select()
        .from(marketplaceListings)
        .where(eq(marketplaceListings.moderationStatus, 'approved'))
        .orderBy(desc(marketplaceListings.isBoosted), desc(marketplaceListings.createdAt)),
      db.select().from(marketplaceListings).where(eq(marketplaceListings.sellerUserId, userId)),
      db.select().from(marketplaceReviews).orderBy(desc(marketplaceReviews.createdAt)).limit(50),
      db.select().from(deliveryTracking),
    ]);

    const myListingIds = allUserListings.map((l) => l.id);
    const rawOrders = isAdmin
      ? await db.select().from(marketplaceOrders).orderBy(desc(marketplaceOrders.createdAt)).limit(100)
      : myListingIds.length > 0
        ? await db
            .select()
            .from(marketplaceOrders)
            .where(
              or(
                eq(marketplaceOrders.buyerUserId, userId),
                eq(marketplaceOrders.sellerUserId, userId),
                inArray(marketplaceOrders.listingId, myListingIds)
              )
            )
            .orderBy(desc(marketplaceOrders.createdAt))
        : await db
            .select()
            .from(marketplaceOrders)
            .where(
              or(
                eq(marketplaceOrders.buyerUserId, userId),
                eq(marketplaceOrders.sellerUserId, userId)
              )
            )
            .orderBy(desc(marketplaceOrders.createdAt));

    const allListingById = new Map<number, (typeof listings)[number]>();
    for (const l of listings) allListingById.set(l.id, l);
    for (const l of allUserListings) allListingById.set(l.id, l);

    const trackingByOrderId = new Map<number, (typeof trackingRows)[number]>();
    for (const tr of trackingRows) trackingByOrderId.set(tr.orderId, tr);

    const enrichedOrders = rawOrders.map((o) => {
      const lst = allListingById.get(o.listingId);
      const tr = trackingByOrderId.get(o.id) || null;
      const sellerId = o.sellerUserId ?? lst?.sellerUserId ?? 0;
      const isMySellerOrder = sellerId === userId;
      const productAmount = Number(o.amountUsd || Math.max(0, o.totalUsd - (o.deliveryFeeUsd ?? MARKET_DELIVERY_FEE_USD)));
      const deliveryFee = Number(o.deliveryFeeUsd ?? MARKET_DELIVERY_FEE_USD);
      const deliveryBonus = Number(o.sellerDeliveryBonusUsd ?? roundMoney(deliveryFee * SELLER_DELIVERY_BONUS_RATE));
      const vusaniKeep = Number(o.vusaniDeliveryKeepUsd ?? roundMoney(deliveryFee - deliveryBonus));
      // Trim sensitive fields: sellers never see buyer exact GPS/address or rider tracking; buyers never see seller private phone/EcoCash.
      return {
        id: o.id,
        buyerUserId: o.buyerUserId,
        sellerUserId: sellerId,
        listingId: o.listingId,
        quantity: o.quantity,
        status: o.status,
        createdAt: o.createdAt,
        totalUsd: roundMoney(o.totalUsd),
        amountUsd: roundMoney(productAmount),
        deliveryFeeUsd: roundMoney(deliveryFee),
        sellerDeliveryBonusUsd: isMySellerOrder || isAdmin ? roundMoney(deliveryBonus) : 0,
        vusaniDeliveryKeepUsd: isAdmin ? roundMoney(vusaniKeep) : 0,
        deliveryAddress: isAdmin || o.buyerUserId === userId ? o.deliveryAddress : '',
        buyerLat: isAdmin ? o.buyerLat : null,
        buyerLng: isAdmin ? o.buyerLng : null,
        listingTitle: lst?.title || `Product #${o.listingId}`,
        productImageUrl: lst?.imageUrl || '',
        productCity: lst?.city || lst?.location || 'Harare',
        sellerBusiness: lst?.businessName || 'Vusani Seller',
        isSellerOrder: isMySellerOrder,
        tracking: isAdmin && tr ? { lat: tr.lat, lng: tr.lng, updatedAt: tr.updatedAt } : null,
      };
    });

    const todayKey = new Date().toISOString().slice(0, 10);
    const sellerOrders = enrichedOrders.filter(
      (o) => o.isSellerOrder && o.status !== 'cancelled'
    );
    const todaySellerOrders = sellerOrders.filter((o) => {
      const created = o.createdAt ? new Date(o.createdAt).toISOString().slice(0, 10) : '';
      return created === todayKey;
    });

    const sellerStats = {
      todaySalesUsd: roundMoney(todaySellerOrders.reduce((s, o) => s + o.amountUsd, 0)),
      todayDeliveryBonusUsd: roundMoney(todaySellerOrders.reduce((s, o) => s + o.sellerDeliveryBonusUsd, 0)),
      totalProductEarningsUsd: roundMoney(sellerOrders.reduce((s, o) => s + o.amountUsd, 0)),
      totalDeliveryBonusUsd: roundMoney(sellerOrders.reduce((s, o) => s + o.sellerDeliveryBonusUsd, 0)),
      totalSellerEarningsUsd: roundMoney(
        sellerOrders.reduce((s, o) => s + o.amountUsd + o.sellerDeliveryBonusUsd, 0)
      ),
      pendingPrepareCount: sellerOrders.filter((o) =>
        ['new', 'paid', 'preparing'].includes(o.status)
      ).length,
    };

    // Trim seller private contact/EcoCash numbers from public buyer listing rows
    const trimmedListings = listings.map((l) => ({
      id: l.id,
      sellerUserId: l.sellerUserId,
      businessName: l.businessName,
      title: l.title,
      listingType: l.listingType,
      category: l.category,
      location: l.location,
      city: l.city,
      priceUsd: l.priceUsd,
      stock: l.stock,
      description: l.description,
      imageUrl: l.imageUrl,
      isBoosted: l.isBoosted,
      isVerifiedSeller: l.isVerifiedSeller,
      ratingAvg: l.ratingAvg,
      reviewCount: l.reviewCount,
      createdAt: l.createdAt,
    }));

    res.json({
      listings: trimmedListings,
      myListings: allUserListings,
      orders: enrichedOrders,
      reviews,
      sellerStats,
      deliveryFeeUsd: MARKET_DELIVERY_FEE_USD,
      sellerDeliveryBonusRate: SELLER_DELIVERY_BONUS_RATE,
      wishlistListingIds: req.dbUser!.wishlistListingIds || [],
    });
  } catch (error) {
    console.error('Marketplace load error:', error);
    res.status(500).json({ error: 'Failed to load marketplace.' });
  }
});

apiRouter.post('/marketplace/listings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const userRole = String(user.role || 'buyer');
    const isSeller =
      userRole === 'seller' ||
      userRole === 'business_owner' ||
      userRole === 'service_provider' ||
      userRole === 'admin';
    if (!isSeller) {
      return res.status(403).json({
        error: 'Only Seller accounts can list products. Please sign in with a Seller account.',
      });
    }
    const ALLOWED_LISTING_KEYS = new Set([
      'businessName',
      'title',
      'listingType',
      'category',
      'location',
      'city',
      'priceUsd',
      'stock',
      'lat',
      'lng',
      'description',
      'imageUrl',
      'sellerWhatsapp',
      'sellerEcocash',
      'isBoosted',
    ]);
    const unknownListingKey = findUnknownKey(req.body, ALLOWED_LISTING_KEYS);
    if (unknownListingKey) {
      return res.status(400).json({ error: `Unexpected field: ${unknownListingKey}` });
    }
    const {
      businessName,
      title,
      listingType,
      category,
      location,
      city,
      priceUsd,
      stock,
      lat,
      lng,
      description,
      imageUrl,
      sellerWhatsapp,
      sellerEcocash,
      isBoosted,
    } = req.body ?? {};
    const cleanTitle = normalizeUserText(title, 120);
    if (cleanTitle.length < 3) {
      return res.status(400).json({ error: 'Product name must be between 3 and 120 characters.' });
    }
    const priceNum = Number(priceUsd);
    if (!Number.isFinite(priceNum) || priceNum <= 0 || priceNum > 1_000_000) {
      return res.status(400).json({ error: 'Enter a valid positive product price.' });
    }
    const cleanStock = Math.floor(Number(stock ?? 1));
    if (!Number.isInteger(cleanStock) || cleanStock < 0 || cleanStock > 1_000_000) {
      return res.status(400).json({ error: 'Stock must be zero or a positive whole number.' });
    }
    const photoCheck = isValidImageDataUrlOrUrl(imageUrl);
    if (!photoCheck.ok) {
      return res.status(400).json({ error: 'Product photo must be a real JPEG, PNG, or WebP image (no SVG/scripts).' });
    }

    const parsedLat = lat !== undefined && lat !== null && lat !== '' && Number.isFinite(Number(lat)) ? Number(lat) : null;
    const parsedLng = lng !== undefined && lng !== null && lng !== '' && Number.isFinite(Number(lng)) ? Number(lng) : null;
    const cleanCity = normalizeUserText(city || user.city || 'Harare', 80);
    const cleanBusiness = normalizeUserText(businessName || user.displayName || 'Vusani Seller', 80);
    const cleanCategory = normalizeUserText(category || 'General', 40);

    const existingSellerListings = await db
      .select({ id: marketplaceListings.id })
      .from(marketplaceListings)
      .where(eq(marketplaceListings.sellerUserId, user.id));

    const canBoost = user.subscriptionTier !== 'free' || user.xp >= 500;
    const isVerified = user.xp >= 500 || user.subscriptionTier !== 'free';

    const [created] = await db
      .insert(marketplaceListings)
      .values({
        sellerUserId: user.id,
        businessName: cleanBusiness,
        title: cleanTitle,
        listingType: listingType === 'service' ? 'service' : 'product',
        category: cleanCategory,
        location: normalizeUserText(location || `${cleanCity}, Zimbabwe`, 120),
        city: cleanCity,
        priceUsd: roundMoney(priceNum),
        stock: cleanStock,
        lat: parsedLat,
        lng: parsedLng,
        description: normalizeUserText(description || cleanTitle, 1500),
        imageUrl: photoCheck.value,
        sellerWhatsapp: normalizeUserText(sellerWhatsapp, 40),
        sellerEcocash: normalizeUserText(sellerEcocash, 40),
        isBoosted: Boolean(isBoosted) && canBoost,
        isVerifiedSeller: isVerified,
      })
      .returning();

    await awardUserXp(user.id, 80);

    if (existingSellerListings.length === 0 && user.referredByUserId) {
      const [referrer] = await db
        .select()
        .from(users)
        .where(eq(users.id, user.referredByUserId))
        .limit(1);
      if (referrer) {
        await db
          .update(users)
          .set({
            referralProWeeksGranted: (referrer.referralProWeeksGranted || 0) + 1,
            subscriptionTier: referrer.subscriptionTier === 'free' ? 'professional' : referrer.subscriptionTier,
          })
          .where(eq(users.id, referrer.id));
        await awardUserXp(referrer.id, 50, {
          key: `referral_listing_${created.id}`,
          title: '1 WEEK VUSANI PRO FREE (REFERRAL)',
          description: `Your referred friend listed "${created.title}" on Vusani Marketplace.`,
        });
      }
    }

    res.status(201).json({ listing: created });
  } catch (error) {
    console.error('Create listing error:', error);
    res.status(500).json({ error: 'Failed to publish product.' });
  }
});

apiRouter.post('/marketplace/listings/:id/boost', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    if (user.subscriptionTier === 'free' && user.xp < 500) {
      return res.status(403).json({
        error: 'Boost Listing requires Vusani Pro ($3/mo) or 500+ XP.',
      });
    }
    const listingId = Number(req.params.id);
    if (!Number.isInteger(listingId) || listingId <= 0) {
      return res.status(400).json({ error: 'Invalid listing ID.' });
    }
    const [existing] = await db
      .select()
      .from(marketplaceListings)
      .where(and(eq(marketplaceListings.id, listingId), eq(marketplaceListings.sellerUserId, user.id)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Seller listing not found.' });

    const [updated] = await db
      .update(marketplaceListings)
      .set({ isBoosted: !existing.isBoosted })
      .where(eq(marketplaceListings.id, listingId))
      .returning();
    res.json({ listing: updated });
  } catch (error) {
    console.error('Boost listing error:', error);
    res.status(500).json({ error: 'Failed to update listing boost.' });
  }
});

apiRouter.post('/marketplace/wishlist/toggle', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const listingId = Number(req.body?.listingId);
    if (!listingId) return res.status(400).json({ error: 'Valid listingId required.' });
    const current = Array.isArray(user.wishlistListingIds) ? user.wishlistListingIds : [];
    const next = current.includes(listingId)
      ? current.filter((id) => id !== listingId)
      : [...current, listingId];
    await db.update(users).set({ wishlistListingIds: next }).where(eq(users.id, user.id));
    res.json({ wishlistListingIds: next, saved: next.includes(listingId) });
  } catch (error) {
    console.error('Wishlist toggle error:', error);
    res.status(500).json({ error: 'Failed to update wishlist.' });
  }
});

apiRouter.post('/marketplace/orders', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (hasForbiddenPinField(req.body)) {
      return res.status(400).json({ error: 'Never enter or send a mobile money PIN to Vusani.' });
    }
    if (req.body?.currency && String(req.body.currency).trim().toUpperCase() !== 'USD') {
      return res.status(400).json({ error: 'Marketplace launch accepts USD only.' });
    }
    const {
      listingId,
      quantity,
      note,
      paymentMethod,
      buyerLat,
      buyerLng,
      deliveryAddress,
      selectedSize,
      selectedColour,
    } = req.body ?? {};
    let validatedMethod = 'paynow';
    if (paymentMethod !== undefined && String(paymentMethod).trim() !== '') {
      const methodCheck = validateMarketplacePaymentMethod(paymentMethod);
      if (!methodCheck.ok) {
        return res.status(400).json({ error: methodCheck.error });
      }
      validatedMethod = methodCheck.method;
    }
    const parsedListingId = Number(listingId);
    if (!Number.isInteger(parsedListingId) || parsedListingId <= 0) {
      return res.status(400).json({ error: 'Valid product ID is required.' });
    }
    const qty = Number(quantity ?? 1);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 100) {
      return res.status(400).json({ error: 'Quantity must be a whole number between 1 and 100.' });
    }
    const cleanSelectedSize = normalizeUserText(selectedSize, 16);
    const cleanSelectedColour = normalizeUserText(selectedColour, 24);
    const rawIdempKey = String(
      req.headers['idempotency-key'] || req.headers['x-idempotency-key'] || req.body?.idempotencyKey || ''
    ).trim();
    const orderIdempotencyKey =
      /^[A-Za-z0-9._:-]{8,120}$/.test(rawIdempKey) ? rawIdempKey : null;
    if (orderIdempotencyKey) {
      const [existingOrder] = await db
        .select()
        .from(marketplaceOrders)
        .where(
          and(
            eq(marketplaceOrders.idempotencyKey, orderIdempotencyKey),
            eq(marketplaceOrders.buyerUserId, req.dbUser!.id)
          )
        )
        .limit(1);
      if (existingOrder) {
        return res.status(200).json({ order: existingOrder, duplicate: true });
      }
    }

    const [listing] = await db
      .select()
      .from(marketplaceListings)
      .where(eq(marketplaceListings.id, parsedListingId))
      .limit(1);
    if (!listing) return res.status(404).json({ error: 'Product not found.' });
    if (listing.sellerUserId === req.dbUser!.id) {
      return res.status(400).json({ error: 'You cannot purchase your own listing.' });
    }

    if (listing.stock < qty) {
      return res.status(409).json({
        error: listing.stock <= 0 ? 'This product is out of stock.' : `Only ${listing.stock} left in stock.`,
      });
    }

    // Server-authoritative split: NEVER trust price/fees/status sent by the client.
    const amountUsd = roundMoney(Number(listing.priceUsd) * qty);
    const deliveryFeeUsd = MARKET_DELIVERY_FEE_USD;
    const sellerDeliveryBonusUsd = roundMoney(deliveryFeeUsd * SELLER_DELIVERY_BONUS_RATE);
    const vusaniDeliveryKeepUsd = roundMoney(deliveryFeeUsd - sellerDeliveryBonusUsd);
    const totalUsd = roundMoney(amountUsd + deliveryFeeUsd);

    const parsedBuyerLat =
      buyerLat !== undefined && buyerLat !== null && buyerLat !== '' && Number.isFinite(Number(buyerLat))
        ? Number(buyerLat)
        : null;
    const parsedBuyerLng =
      buyerLng !== undefined && buyerLng !== null && buyerLng !== '' && Number.isFinite(Number(buyerLng))
        ? Number(buyerLng)
        : null;

    const secureRef = `VUS-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    // Atomic transaction ensures failed order inserts roll back listing, variant, and bundle stock decrements
    const created = await db.transaction(async (tx) => {
      const lockedRes = await tx.execute(
        sql`SELECT * FROM marketplace_listings WHERE id = ${listing.id} FOR UPDATE`
      );
      const lockedListing = lockedRes.rows?.[0] as any;
      if (!lockedListing) return null;
      if (lockedListing.is_paused) {
        throw Object.assign(new Error('This listing is currently paused.'), { status: 409 });
      }

      const variants = Array.isArray(lockedListing.variants_json) ? [...lockedListing.variants_json] : [];
      if (variants.length > 0 && (cleanSelectedSize || cleanSelectedColour)) {
        const vIdx = variants.findIndex(
          (v: any) =>
            (!cleanSelectedSize || String(v.size || '') === cleanSelectedSize) &&
            (!cleanSelectedColour || String(v.colour || '') === cleanSelectedColour)
        );
        if (vIdx === -1) {
          throw Object.assign(new Error('Selected size/colour is unavailable.'), { status: 409 });
        }
        if (Number(variants[vIdx].stock) < qty) {
          throw Object.assign(new Error('Just sold out for that size/colour.'), { status: 409 });
        }
        variants[vIdx] = { ...variants[vIdx], stock: Number(variants[vIdx].stock) - qty };
        await tx.execute(
          sql`UPDATE marketplace_listings SET variants_json = ${JSON.stringify(variants)}::jsonb WHERE id = ${listing.id}`
        );
      }

      const [reserved] = await tx
        .update(marketplaceListings)
        .set({ stock: sql`${marketplaceListings.stock} - ${qty}` })
        .where(and(eq(marketplaceListings.id, listing.id), sql`${marketplaceListings.stock} >= ${qty}`))
        .returning();

      if (!reserved) return null;

      if (lockedListing.is_bundle && Array.isArray(lockedListing.bundle_items_json)) {
        for (const item of lockedListing.bundle_items_json) {
          const need = Number(item?.qty || 1) * qty;
          const compDec = await tx.execute(sql`
            UPDATE marketplace_listings
            SET stock = stock - ${need}
            WHERE id = ${Number(item?.listingId)} AND stock >= ${need}
            RETURNING stock
          `);
          if (!compDec.rows?.length) {
            throw Object.assign(new Error(`Just sold out: ${item?.title || 'bundle item'}.`), { status: 409 });
          }
        }
      }

      const [ord] = await tx
        .insert(marketplaceOrders)
        .values({
          buyerUserId: req.dbUser!.id,
          sellerUserId: listing.sellerUserId,
          listingId: listing.id,
          orderType: 'order',
          quantity: qty,
          amountUsd,
          deliveryFeeUsd,
          sellerDeliveryBonusUsd,
          vusaniDeliveryKeepUsd,
          totalUsd,
          buyerLat: parsedBuyerLat,
          buyerLng: parsedBuyerLng,
          deliveryAddress: normalizeUserText(deliveryAddress, 240),
          note: normalizeUserText(note, 500),
          status: 'awaiting_payment', // Never mark 'paid' until server confirms payment gateway
          paymentMethod: validatedMethod,
          paymentRef: secureRef,
          idempotencyKey: orderIdempotencyKey,
        })
        .returning();

      await tx.execute(sql`
        UPDATE marketplace_orders
        SET currency = 'USD',
            selected_size = ${cleanSelectedSize},
            selected_colour = ${cleanSelectedColour},
            expires_at = now() + make_interval(mins => ${ORDER_RESERVATION_MINUTES})
        WHERE id = ${ord.id}
      `);

      if (listing.lat !== null && listing.lng !== null) {
        await tx
          .insert(deliveryTracking)
          .values({ orderId: ord.id, lat: listing.lat, lng: listing.lng })
          .onConflictDoNothing();
      }
      return ord;
    });

    if (!created) {
      return res.status(409).json({ error: 'Stock changed — please refresh and try again.' });
    }

    res.status(201).json({ order: created });
  } catch (error: any) {
    if (error?.status && error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('Create marketplace order error:', error);
    res.status(500).json({ error: 'Failed to place order.' });
  }
});

apiRouter.patch('/marketplace/orders/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    const isAdmin = req.dbUser!.role === 'admin';
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid order ID.' });
    }
    const { status } = req.body ?? {};
    const requested = String(status || '').trim();

    const [order] = await db
      .select()
      .from(marketplaceOrders)
      .where(eq(marketplaceOrders.id, orderId))
      .limit(1);
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    const [listing] = await db
      .select()
      .from(marketplaceListings)
      .where(eq(marketplaceListings.id, order.listingId))
      .limit(1);

    const isSeller = (order.sellerUserId ?? listing?.sellerUserId) === userId;
    const isBuyer = order.buyerUserId === userId;
    if (!isSeller && !isBuyer && !isAdmin) {
      return res.status(403).json({ error: 'Not authorized to update this order.' });
    }

    // Role-strict transitions: Vusani internal rider statuses are admin-only!
    const sellerAllowed = ['preparing', 'ready_for_pickup'];
    const buyerAllowed = ['cancelled'];
    const adminAllowed = ['paid', 'preparing', 'ready_for_pickup', 'picked_up', 'on_the_way', 'delivered', 'cancelled'];

    let allowed = false;
    if (isAdmin && adminAllowed.includes(requested)) allowed = true;
    else if (isSeller && sellerAllowed.includes(requested) && ['paid', 'preparing'].includes(order.status)) allowed = true;
    else if (isBuyer && buyerAllowed.includes(requested) && ['new', 'awaiting_payment', 'paid', 'preparing'].includes(order.status)) {
      allowed = true;
    }

    if (!allowed) {
      return res.status(403).json({
        error: 'Status change not allowed for your role. Only Vusani admin can update rider delivery progress.',
      });
    }

    // Require verified handover codes before transitioning to picked_up or delivered
    if (requested === 'picked_up' || requested === 'delivered') {
      return res.status(400).json({
        error:
          requested === 'picked_up'
            ? 'Enter the seller 6-digit pickup code via POST /api/marketplace/orders/:id/handover/pickup.'
            : 'Enter the buyer 6-digit delivery code via POST /api/marketplace/orders/:id/handover/delivery (or have the buyer confirm receipt).',
      });
    }

    if (requested === 'cancelled') {
      const cancelled = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(marketplaceOrders)
          .set({ status: 'cancelled' })
          .where(
            and(
              eq(marketplaceOrders.id, orderId),
              inArray(marketplaceOrders.status, ['new', 'awaiting_payment', 'paid', 'preparing'])
            )
          )
          .returning();
        if (!updated) return null;
        const fullOrdRes = await tx.execute(
          sql`SELECT * FROM marketplace_orders WHERE id = ${updated.id} LIMIT 1`
        );
        await restoreOrderStockTx(tx, fullOrdRes.rows?.[0] || updated);
        // Move any active escrow hold to refund_pending and invalidate unused handover codes
        await tx.execute(sql`
          UPDATE escrow_holds
          SET status = CASE WHEN status IN ('held', 'frozen') THEN 'refund_pending' ELSE status END,
              frozen_reason = 'Order cancelled after payment — refund review required.',
              updated_at = now()
          WHERE order_id = ${updated.id}
        `);
        await tx.execute(sql`
          UPDATE order_handover_codes
          SET invalidated_at = COALESCE(invalidated_at, now()),
              code_ciphertext = ''
          WHERE order_id = ${updated.id} AND consumed_at IS NULL
        `);
        return updated;
      });
      if (!cancelled) {
        return res.status(409).json({ error: 'Order cannot be cancelled in its current status.' });
      }
      return res.json({ order: cancelled });
    }

    const [updated] = await db
      .update(marketplaceOrders)
      .set({ status: requested })
      .where(and(eq(marketplaceOrders.id, orderId), eq(marketplaceOrders.status, order.status)))
      .returning();

    if (!updated) {
      return res.status(409).json({ error: 'Order status changed concurrently. Please refresh.' });
    }
    res.json({ order: updated });
  } catch (error) {
    console.error('Order status update error:', error);
    res.status(500).json({ error: 'Failed to update order status.' });
  }
});

apiRouter.get('/marketplace/orders/:id/tracking', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    const isAdmin = req.dbUser!.role === 'admin';
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid order ID.' });
    }

    const [order] = await db
      .select()
      .from(marketplaceOrders)
      .where(eq(marketplaceOrders.id, orderId))
      .limit(1);
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    const [listing] = await db
      .select()
      .from(marketplaceListings)
      .where(eq(marketplaceListings.id, order.listingId))
      .limit(1);

    const isSeller = (order.sellerUserId ?? listing?.sellerUserId) === userId;
    const isBuyer = order.buyerUserId === userId;
    if (!isSeller && !isBuyer && !isAdmin) {
      return res.status(403).json({ error: 'Not authorized to view tracking for this order.' });
    }

    const [tracking] = await db
      .select()
      .from(deliveryTracking)
      .where(eq(deliveryTracking.orderId, orderId))
      .limit(1);

    // Exact GPS coordinates & live rider tracking are strictly restricted to Vusani admin/internal riders
    if (!isAdmin && !isBuyer) {
      return res.json({
        orderId,
        status: order.status,
        pickup: null,
        dropoff: null,
        tracking: null,
      });
    }

    res.json({
      orderId,
      status: order.status,
      pickup:
        isAdmin && listing && listing.lat !== null && listing.lng !== null
          ? { lat: listing.lat, lng: listing.lng, label: listing.businessName || listing.title }
          : null,
      dropoff:
        order.buyerLat !== null && order.buyerLng !== null
          ? { lat: order.buyerLat, lng: order.buyerLng, label: order.deliveryAddress || 'Buyer drop-off' }
          : null,
      tracking: isAdmin && tracking ? { lat: tracking.lat, lng: tracking.lng, updatedAt: tracking.updatedAt } : null,
    });
  } catch (error) {
    console.error('Delivery tracking read error:', error);
    res.status(500).json({ error: 'Failed to load live tracking.' });
  }
});

apiRouter.post('/admin/orders/:id/tracking', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid order ID.' });
    }
    const { lat, lng, status } = req.body ?? {};
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
      return res.status(400).json({ error: 'Valid rider lat and lng are required.' });
    }

    const [order] = await db
      .select()
      .from(marketplaceOrders)
      .where(eq(marketplaceOrders.id, orderId))
      .limit(1);
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    const [existing] = await db
      .select()
      .from(deliveryTracking)
      .where(eq(deliveryTracking.orderId, orderId))
      .limit(1);

    let tracking;
    if (existing) {
      [tracking] = await db
        .update(deliveryTracking)
        .set({ lat: Number(lat), lng: Number(lng), updatedAt: new Date() })
        .where(eq(deliveryTracking.orderId, orderId))
        .returning();
    } else {
      [tracking] = await db
        .insert(deliveryTracking)
        .values({ orderId, lat: Number(lat), lng: Number(lng) })
        .returning();
    }

    if (status && ['picked_up', 'delivered'].includes(String(status))) {
      return res.status(400).json({
        error: 'Pickup and delivery require 6-digit handover code verification.',
      });
    }
    if (status && String(status) === 'on_the_way') {
      await db
        .update(marketplaceOrders)
        .set({ status: 'on_the_way' })
        .where(and(eq(marketplaceOrders.id, orderId), eq(marketplaceOrders.status, 'picked_up')));
    }

    res.json({ tracking });
  } catch (error) {
    console.error('Admin tracking update error:', error);
    res.status(500).json({ error: 'Failed to update rider location.' });
  }
});

apiRouter.post('/marketplace/reviews', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { listingId, rating, comment } = req.body ?? {};
    const parsedListingId = Number(listingId);
    if (!Number.isInteger(parsedListingId) || parsedListingId <= 0) {
      return res.status(400).json({ error: 'Valid listingId is required.' });
    }
    const cleanComment = String(comment || '').trim().slice(0, 800);
    if (!cleanComment) return res.status(400).json({ error: 'Rating and comment required.' });
    const numRating = Math.min(5, Math.max(1, Math.round(Number(rating || 5))));

    const [listing] = await db
      .select({ id: marketplaceListings.id, sellerUserId: marketplaceListings.sellerUserId })
      .from(marketplaceListings)
      .where(eq(marketplaceListings.id, parsedListingId))
      .limit(1);
    if (!listing) return res.status(404).json({ error: 'Listing not found.' });
    if (listing.sellerUserId === req.dbUser!.id) {
      return res.status(403).json({ error: 'You cannot review your own listing.' });
    }
    const [existingReview] = await db
      .select({ id: marketplaceReviews.id })
      .from(marketplaceReviews)
      .where(and(eq(marketplaceReviews.listingId, parsedListingId), eq(marketplaceReviews.userId, req.dbUser!.id)))
      .limit(1);
    if (existingReview) {
      return res.status(409).json({ error: 'You have already reviewed this listing.' });
    }

    const [created] = await db
      .insert(marketplaceReviews)
      .values({
        listingId: parsedListingId,
        userId: req.dbUser!.id,
        authorName: req.dbUser!.displayName || req.dbUser!.email.split('@')[0],
        rating: numRating,
        comment: cleanComment,
      })
      .returning();

    const allReviews = await db
      .select()
      .from(marketplaceReviews)
      .where(eq(marketplaceReviews.listingId, parsedListingId));
    const avg = allReviews.reduce((s, r) => s + r.rating, 0) / allReviews.length;
    await db
      .update(marketplaceListings)
      .set({ ratingAvg: Number(avg.toFixed(1)), reviewCount: allReviews.length })
      .where(eq(marketplaceListings.id, parsedListingId));

    res.status(201).json({ review: created });
  } catch (error) {
    console.error('Review error:', error);
    res.status(500).json({ error: 'Failed to submit review.' });
  }
});

// ================= VUSANI CONNECT (B2B NETWORKING & VOICE NOTES) =================

apiRouter.get('/connect', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const [userBiz, blockedRows] = await Promise.all([
      db.select({ name: businesses.name }).from(businesses).where(eq(businesses.userId, req.dbUser!.id)),
      db.select({ blockedUserId: blockedUsers.blockedUserId }).from(blockedUsers).where(eq(blockedUsers.blockerUserId, req.dbUser!.id)),
    ]);
    const myBizNames = userBiz.map((b) => b.name).filter(Boolean);
    const blockedSet = new Set(blockedRows.map((b) => b.blockedUserId));

    const [allPosts, messages] = await Promise.all([
      db.select().from(connectPosts).where(eq(connectPosts.isFlagged, false)).orderBy(desc(connectPosts.createdAt)),
      myBizNames.length > 0
        ? db
            .select()
            .from(connectMessages)
            .where(or(eq(connectMessages.senderUserId, req.dbUser!.id), inArray(connectMessages.recipientBusiness, myBizNames)))
            .orderBy(desc(connectMessages.createdAt))
        : db
            .select()
            .from(connectMessages)
            .where(eq(connectMessages.senderUserId, req.dbUser!.id))
            .orderBy(desc(connectMessages.createdAt)),
    ]);
    const posts = allPosts.filter((p) => !blockedSet.has(p.userId));
    res.json({ posts, messages });
  } catch (error) {
    console.error('Connect fetch error:', error);
    res.status(500).json({ error: 'Failed to load Vusani Connect.' });
  }
});

apiRouter.post('/connect/posts', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { businessName, postType, title, content, location } = req.body ?? {};
    const cleanBiz = String(businessName || '').trim().slice(0, 120);
    const cleanTitle = String(title || '').trim().slice(0, 140);
    const cleanContent = String(content || '').trim().slice(0, 2000);
    if (!cleanBiz || cleanTitle.length < 3 || cleanContent.length < 5) {
      return res.status(400).json({ error: 'Business name, title, and content are required.' });
    }
    const [created] = await db
      .insert(connectPosts)
      .values({
        userId: req.dbUser!.id,
        authorName: req.dbUser!.displayName || req.dbUser!.email.split('@')[0],
        businessName: cleanBiz,
        postType: ['announcement', 'collaboration', 'partnership', 'youth_story'].includes(postType)
          ? postType
          : 'collaboration',
        title: cleanTitle,
        content: cleanContent,
        location: String(location || 'Harare, Zimbabwe').trim().slice(0, 120),
      })
      .returning();
    await awardUserXp(req.dbUser!.id, 50);
    res.status(201).json({ post: created });
  } catch (error) {
    console.error('Create connect post error:', error);
    res.status(500).json({ error: 'Failed to publish post.' });
  }
});

apiRouter.delete('/connect/posts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ error: 'Invalid post ID.' });
    }
    const [existing] = await db.select().from(connectPosts).where(eq(connectPosts.id, postId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Post not found.' });
    if (req.dbUser!.role !== 'admin' && existing.userId !== req.dbUser!.id) {
      return res.status(403).json({ error: 'You do not have permission to delete this post.' });
    }
    await db.delete(connectPosts).where(eq(connectPosts.id, postId));
    if (req.dbUser!.role === 'admin' && existing.userId !== req.dbUser!.id) {
      await logAdminAudit({
        adminUserId: req.dbUser!.id,
        action: 'admin_delete_connect_post',
        targetType: 'connect_post',
        targetId: postId,
        detailsJson: { title: existing.title, authorUserId: existing.userId },
      });
    }
    res.json({ deleted: true, id: postId });
  } catch (error) {
    console.error('Delete connect post error:', error);
    res.status(500).json({ error: 'Failed to delete post.' });
  }
});

apiRouter.post('/connect/messages', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { recipientBusiness, subject, body, voiceDataUrl, voiceDurationSec } = req.body ?? {};
    const rawVoice = voiceDataUrl ? String(voiceDataUrl).trim() : '';
    if (rawVoice && !/^data:audio\/[a-zA-Z0-9.+-]+;base64,/i.test(rawVoice)) {
      return res.status(400).json({ error: 'Invalid voice note format.' });
    }
    if (rawVoice && rawVoice.length > 2_000_000) {
      return res.status(413).json({ error: 'Voice note exceeds the maximum allowed size.' });
    }
    const cleanVoice = rawVoice;
    const cleanDuration = Math.min(60, Math.max(0, Number(voiceDurationSec || 0)));
    const cleanRecipient = String(recipientBusiness || '').trim().slice(0, 120);
    const cleanSubject = String(subject || '').trim().slice(0, 140);
    const finalBody = String(body || (cleanVoice ? `Voice note (${cleanDuration}s)` : '')).trim().slice(0, 2000);
    if (!cleanRecipient || !cleanSubject || (!finalBody && !cleanVoice)) {
      return res.status(400).json({ error: 'Recipient, subject, and message or voice note required.' });
    }
    const [created] = await db
      .insert(connectMessages)
      .values({
        senderUserId: req.dbUser!.id,
        senderName: req.dbUser!.displayName || req.dbUser!.email.split('@')[0],
        recipientBusiness: cleanRecipient,
        subject: cleanSubject,
        body: finalBody,
        voiceDataUrl: cleanVoice,
        voiceDurationSec: cleanDuration,
      })
      .returning();
    res.status(201).json({ message: created });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({ error: 'Failed to send message.' });
  }
});

const ALLOWED_REPORT_TARGETS = new Set(['connect_post', 'connect_message', 'listing', 'video', 'user', 'job']);

apiRouter.post('/moderation/reports', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { targetType, targetId, reason } = req.body ?? {};
    const cleanType = String(targetType || '').trim();
    const parsedTargetId = Number(targetId);
    const cleanReason = String(reason || '').trim().slice(0, 500);
    if (!ALLOWED_REPORT_TARGETS.has(cleanType)) {
      return res.status(400).json({ error: 'Unsupported report target type.' });
    }
    if (!Number.isInteger(parsedTargetId) || parsedTargetId <= 0) {
      return res.status(400).json({ error: 'Valid numeric targetId is required.' });
    }
    if (cleanReason.length < 3) {
      return res.status(400).json({ error: 'Please provide a clear report reason.' });
    }
    const [created] = await db
      .insert(moderationReports)
      .values({
        reporterUserId: req.dbUser!.id,
        targetType: cleanType,
        targetId: parsedTargetId,
        reason: cleanReason,
      })
      .returning();
    res.status(201).json({ report: created });
  } catch (error) {
    console.error('Report error:', error);
    res.status(500).json({ error: 'Failed to file report.' });
  }
});

// ================= BUSINESS ACADEMY (LMS) =================

apiRouter.get('/academy', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const [courses, enrollments] = await Promise.all([
      db.select().from(academyCourses).where(eq(academyCourses.isPublished, true)).orderBy(academyCourses.id),
      db.select().from(academyEnrollments).where(eq(academyEnrollments.userId, req.dbUser!.id)),
    ]);
    // Never expose correct quiz answer indexes to clients
    const sanitizedCourses = courses.map((course) => ({
      ...course,
      quiz: Array.isArray(course.quiz)
        ? course.quiz.map((q) => ({
            question: q.question,
            options: Array.isArray(q.options) ? q.options : [],
          }))
        : [],
    }));
    res.json({ courses: sanitizedCourses, enrollments });
  } catch (error) {
    console.error('Academy load error:', error);
    res.status(500).json({ error: 'Failed to load courses.' });
  }
});

apiRouter.post('/academy/progress', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const { courseId, lessonId, quizAnswers } = req.body ?? {};
    const cid = Number(courseId);
    if (!Number.isInteger(cid) || cid <= 0) {
      return res.status(400).json({ error: 'Invalid course ID.' });
    }
    const [course] = await db.select().from(academyCourses).where(eq(academyCourses.id, cid)).limit(1);
    if (!course) return res.status(404).json({ error: 'Course not found.' });

    const validLessonIds = new Set(
      (Array.isArray(course.lessons) ? course.lessons : []).map((l) => String(l.id))
    );
    let cleanLessonId: string | null = null;
    if (lessonId !== undefined && lessonId !== null && lessonId !== '') {
      const candidate = String(lessonId);
      if (!validLessonIds.has(candidate)) {
        return res.status(400).json({ error: 'Invalid lesson ID for this course.' });
      }
      cleanLessonId = candidate;
    }

    // Server-side quiz grading only (client-supplied quizScore is ignored)
    let gradedScore: number | null = null;
    if (quizAnswers !== undefined && quizAnswers !== null) {
      const quizList = Array.isArray(course.quiz) ? course.quiz : [];
      if (quizList.length === 0) {
        return res.status(400).json({ error: 'This course has no assessment quiz.' });
      }
      const answersObj = typeof quizAnswers === 'object' ? (quizAnswers as Record<string, unknown>) : {};
      let correct = 0;
      for (let i = 0; i < quizList.length; i++) {
        const picked = Number(answersObj[String(i)]);
        if (Number.isInteger(picked) && picked === quizList[i].correctIndex) {
          correct += 1;
        }
      }
      gradedScore = Math.round((correct / quizList.length) * 100);
    }

    const existing = await db
      .select()
      .from(academyEnrollments)
      .where(and(eq(academyEnrollments.userId, user.id), eq(academyEnrollments.courseId, cid)))
      .limit(1);

    const prevLessons: string[] = existing[0]?.completedLessonIds ?? [];
    let completedLessonIds: string[] = prevLessons;
    let addedNewLesson = false;
    if (cleanLessonId && !completedLessonIds.includes(cleanLessonId)) {
      completedLessonIds = [...completedLessonIds, cleanLessonId];
      addedNewLesson = true;
    }

    const prevScore = existing[0]?.quizScore ?? null;
    const nextScore =
      gradedScore !== null ? (prevScore === null ? gradedScore : Math.max(prevScore, gradedScore)) : prevScore;
    const newlyPassedQuiz = gradedScore !== null && gradedScore >= 50 && (prevScore === null || prevScore < 50);

    const allLessonsDone = validLessonIds.size > 0 && completedLessonIds.length >= validLessonIds.size;
    const passedQuiz = nextScore !== null && nextScore >= 50;
    const certificateCode =
      allLessonsDone && passedQuiz
        ? existing[0]?.certificateCode ||
          `VUS-${cid}-${user.id}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
        : existing[0]?.certificateCode || null;

    if (existing.length > 0) {
      const [updated] = await db
        .update(academyEnrollments)
        .set({
          completedLessonIds,
          quizScore: nextScore,
          certificateCode,
          completedAt: certificateCode && !existing[0].completedAt ? new Date() : existing[0].completedAt,
        })
        .where(eq(academyEnrollments.id, existing[0].id))
        .returning();
      const xpToAward = (addedNewLesson ? 35 : 0) + (newlyPassedQuiz ? 50 : 0);
      if (xpToAward > 0) await awardUserXp(user.id, xpToAward);
      return res.json({
        enrollment: updated,
        quizScore: gradedScore,
        xpAwarded: xpToAward,
      });
    } else {
      const [created] = await db
        .insert(academyEnrollments)
        .values({
          userId: user.id,
          courseId: cid,
          completedLessonIds,
          quizScore: nextScore,
          certificateCode,
          completedAt: certificateCode ? new Date() : null,
        })
        .returning();
      const xpToAward = (addedNewLesson ? 45 : 0) + (newlyPassedQuiz ? 50 : 0);
      if (xpToAward > 0) await awardUserXp(user.id, xpToAward);
      return res.status(201).json({
        enrollment: created,
        quizScore: gradedScore,
        xpAwarded: xpToAward,
      });
    }
  } catch (error) {
    console.error('Academy progress error:', error);
    res.status(500).json({ error: 'Failed to update course progress.' });
  }
});

apiRouter.get('/academy/certificates/verify/:code', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const code = String(req.params.code || '').trim().slice(0, 64);
    if (!/^VUS-[A-Za-z0-9-]+$/.test(code)) {
      return res.status(400).json({ valid: false, error: 'Invalid certificate code format.' });
    }
    const [row] = await db
      .select({
        certificateCode: academyEnrollments.certificateCode,
        completedAt: academyEnrollments.completedAt,
        quizScore: academyEnrollments.quizScore,
        courseTitle: academyCourses.title,
        holderName: users.displayName,
      })
      .from(academyEnrollments)
      .innerJoin(academyCourses, eq(academyEnrollments.courseId, academyCourses.id))
      .innerJoin(users, eq(academyEnrollments.userId, users.id))
      .where(eq(academyEnrollments.certificateCode, code))
      .limit(1);

    if (!row) return res.status(404).json({ valid: false, error: 'Certificate not found.' });
    res.json({ valid: true, certificate: row });
  } catch (error) {
    console.error('Verify certificate error:', error);
    res.status(500).json({ valid: false, error: 'Failed to verify certificate.' });
  }
});

// ================= LIVE REAL-WORLD MARKET DATA & SIMULATOR =================

apiRouter.get('/market-hub/live', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const symbol = String(req.query.symbol || 'BTCUSD');
    const interval = String(req.query.interval || '15m');
    const snapshot = await getLiveMarketSnapshot(symbol, interval);
    res.json(snapshot);
  } catch (error) {
    console.error('Live market hub error:', error);
    res.status(500).json({ error: 'Failed to load live market feeds.' });
  }
});

apiRouter.get('/market-hub/simulator', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const trades = await db
      .select()
      .from(virtualTrades)
      .where(eq(virtualTrades.userId, req.dbUser!.id))
      .orderBy(desc(virtualTrades.createdAt));
    res.json({
      virtualBalance: req.dbUser!.virtualBalance,
      trades,
    });
  } catch (error) {
    console.error('Paper trading load error:', error);
    res.status(500).json({ error: 'Failed to load paper trading desk.' });
  }
});

const ALLOWED_MARKET_SYMBOLS = new Set(MARKET_UNIVERSE.map((m) => m.id));

apiRouter.post('/market-hub/simulator/trade', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const { symbol, direction, units, notes, journalReason } = req.body ?? {};
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    const cleanDirection = String(direction || '').trim().toUpperCase();
    const qty = Number(units);

    if (!ALLOWED_MARKET_SYMBOLS.has(cleanSymbol)) {
      return res.status(400).json({ error: 'Unsupported market symbol.' });
    }
    if (cleanDirection !== 'BUY' && cleanDirection !== 'SELL') {
      return res.status(400).json({ error: 'Direction must be BUY or SELL.' });
    }
    if (!Number.isFinite(qty) || qty < 0.01 || qty > 100000) {
      return res.status(400).json({ error: 'Units must be between 0.01 and 100,000.' });
    }

    // Authoritative server-side live quote (never trust client-supplied entryPrice)
    const snapshot = await getLiveMarketSnapshot(cleanSymbol, '15m');
    const liveQuote = snapshot.quotes.find((q) => q.symbol === cleanSymbol);
    const livePrice = Number(liveQuote?.price || 0);
    if (!Number.isFinite(livePrice) || livePrice <= 0) {
      return res.status(503).json({ error: 'Live market price temporarily unavailable. Try again shortly.' });
    }

    const positionCost = qty * livePrice;
    if (positionCost > user.virtualBalance * 5) {
      return res.status(400).json({ error: 'Simulated position exceeds virtual margin limit.' });
    }

    const [created] = await db
      .insert(virtualTrades)
      .values({
        userId: user.id,
        symbol: cleanSymbol,
        direction: cleanDirection,
        units: qty,
        entryPrice: livePrice,
        notes: String(notes || journalReason || 'Educational simulated practice position').slice(0, 600),
        journalReason: String(journalReason || notes || '').slice(0, 600),
      })
      .returning();

    await awardUserXp(user.id, 25);
    res.status(201).json({ trade: created, virtualBalance: user.virtualBalance });
  } catch (error) {
    console.error('Virtual trade error:', error);
    res.status(500).json({ error: 'Failed to place virtual practice trade.' });
  }
});

apiRouter.post('/market-hub/simulator/close/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const tradeId = Number(req.params.id);
    if (!Number.isInteger(tradeId) || tradeId <= 0) {
      return res.status(400).json({ error: 'Invalid trade ID.' });
    }
    const { journalLesson } = req.body ?? {};

    const [openTrade] = await db
      .select()
      .from(virtualTrades)
      .where(and(eq(virtualTrades.id, tradeId), eq(virtualTrades.userId, user.id)))
      .limit(1);

    if (!openTrade) return res.status(404).json({ error: 'Virtual trade not found.' });
    if (openTrade.status === 'closed') {
      return res.status(409).json({ error: 'Virtual trade is already closed.' });
    }

    // Authoritative server-side live exit price (never trust client-supplied exitPrice)
    const snapshot = await getLiveMarketSnapshot(openTrade.symbol, '15m');
    const liveQuote = snapshot.quotes.find((q) => q.symbol === openTrade.symbol);
    const closePrice = Number(liveQuote?.price || 0);
    if (!Number.isFinite(closePrice) || closePrice <= 0) {
      return res.status(503).json({ error: 'Live market price temporarily unavailable. Try again shortly.' });
    }

    const pnl = Number(
      (
        openTrade.direction === 'BUY'
          ? (closePrice - openTrade.entryPrice) * openTrade.units
          : (openTrade.entryPrice - closePrice) * openTrade.units
      ).toFixed(2)
    );

    const outcome = await db.transaction(async (tx) => {
      const [closedTrade] = await tx
        .update(virtualTrades)
        .set({
          exitPrice: closePrice,
          pnl,
          status: 'closed',
          journalLesson: journalLesson ? String(journalLesson).slice(0, 600) : openTrade.journalLesson,
          closedAt: new Date(),
        })
        .where(
          and(
            eq(virtualTrades.id, tradeId),
            eq(virtualTrades.userId, user.id),
            eq(virtualTrades.status, 'open')
          )
        )
        .returning();

      if (!closedTrade) return null;

      const [updatedUser] = await tx
        .update(users)
        .set({
          virtualBalance: sql`GREATEST(0, ROUND((${users.virtualBalance} + ${pnl})::numeric, 2)::real)`,
        })
        .where(eq(users.id, user.id))
        .returning({ virtualBalance: users.virtualBalance });

      return { trade: closedTrade, virtualBalance: updatedUser.virtualBalance };
    });

    if (!outcome) {
      return res.status(409).json({ error: 'Virtual trade is already closed.' });
    }

    res.json(outcome);
  } catch (error) {
    console.error('Close virtual trade error:', error);
    res.status(500).json({ error: 'Failed to close virtual trade.' });
  }
});

apiRouter.patch('/market-hub/simulator/trade/:id/journal', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const tradeId = Number(req.params.id);
    if (!Number.isInteger(tradeId) || tradeId <= 0) {
      return res.status(400).json({ error: 'Invalid trade ID.' });
    }
    const { journalReason, journalLesson } = req.body ?? {};
    const [updated] = await db
      .update(virtualTrades)
      .set({
        journalReason: journalReason !== undefined ? String(journalReason).slice(0, 600) : undefined,
        journalLesson: journalLesson !== undefined ? String(journalLesson).slice(0, 600) : undefined,
      })
      .where(and(eq(virtualTrades.id, tradeId), eq(virtualTrades.userId, req.dbUser!.id)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Trade not found.' });
    res.json({ trade: updated });
  } catch (error) {
    console.error('Update trade journal error:', error);
    res.status(500).json({ error: 'Failed to save trade journal note.' });
  }
});

apiRouter.get('/market-hub/leaderboard', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const topTraders = await db
      .select({
        id: users.id,
        displayName: users.displayName,
        city: users.city,
        country: users.country,
        virtualBalance: users.virtualBalance,
        xp: users.xp,
        streakDays: users.streakDays,
      })
      .from(users)
      .orderBy(desc(users.virtualBalance), desc(users.xp))
      .limit(10);
    res.json({ traders: topTraders });
  } catch (error) {
    console.error('Market leaderboard error:', error);
    res.status(500).json({ error: 'Failed to load traders leaderboard.' });
  }
});

apiRouter.get('/market-hub/lessons/progress', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userAchievements = await db
      .select()
      .from(achievements)
      .where(eq(achievements.userId, req.dbUser!.id));
    const completedLessonIds = userAchievements
      .filter((a) => a.badgeKey.startsWith('market_lesson_'))
      .map((a) => a.badgeKey.replace('market_lesson_', ''));
    res.json({ completedLessonIds });
  } catch (error) {
    console.error('Market lessons progress error:', error);
    res.status(500).json({ error: 'Failed to load Market Hub lesson progress.' });
  }
});

apiRouter.post('/market-hub/lessons/complete', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const rawId = String(req.body?.lessonId || '').trim();
    const match = /^(?:lesson-)?([1-9]|[12][0-9]|30)$/.exec(rawId);
    if (!match) {
      return res.status(400).json({ error: 'Valid lessonId (1–30) is required.' });
    }
    const lessonNum = Number(match[1]);
    const lessonTitle = String(req.body?.lessonTitle || `Market Hub Lesson ${lessonNum}`).trim();
    const badgeKey = `market_lesson_${rawId.slice(0, 40)}`;

    // Fixed server-controlled rewards (client xpReward / virtualBonus are ignored)
    const safeXp = lessonNum === 30 ? 500 : lessonNum === 20 ? 200 : lessonNum === 10 ? 100 : 25;
    const safeVirtual = lessonNum === 30 ? 1000 : lessonNum === 20 ? 500 : lessonNum === 10 ? 600 : 100;

    let alreadyCompleted = false;
    let xpAwarded = 0;
    let virtualBonusAdded = 0;
    let nextVirtualBalance = user.virtualBalance;

    try {
      await db.transaction(async (tx) => {
        await tx.insert(achievements).values({
          userId: user.id,
          badgeKey,
          title: `Market Lesson: ${lessonTitle.slice(0, 56)}`,
          description: 'Completed an interactive Market Hub trading lesson.',
          xpAwarded: safeXp,
        });

        const [updatedUser] = await tx
          .update(users)
          .set({
            xp: sql`${users.xp} + ${safeXp}`,
            virtualBalance: sql`ROUND((${users.virtualBalance} + ${safeVirtual})::numeric, 2)::real`,
          })
          .where(eq(users.id, user.id))
          .returning({ virtualBalance: users.virtualBalance });

        xpAwarded = safeXp;
        virtualBonusAdded = safeVirtual;
        nextVirtualBalance = updatedUser.virtualBalance;
      });
    } catch (insertErr: any) {
      if (insertErr?.code === '23505' || insertErr?.cause?.code === '23505') {
        alreadyCompleted = true;
      } else {
        throw insertErr;
      }
    }

    if (!alreadyCompleted) {
      await touchUserLoginActivity(user.id);
      const currentBadges = await db
        .select()
        .from(achievements)
        .where(eq(achievements.userId, user.id));
      const updatedCount = currentBadges.filter((a) => a.badgeKey.startsWith('market_lesson_')).length;

      if (updatedCount >= 4 && !currentBadges.some((a) => a.badgeKey === 'market_hub_graduate')) {
        await awardUserXp(user.id, 50, {
          key: 'market_hub_graduate',
          title: 'Vusani Market Scholar',
          description: 'Completed 4+ interactive lessons on the Vusani Market Hub.',
        });
        xpAwarded += 50;
      }

      if (
        (lessonNum === 30 || updatedCount >= 30) &&
        !currentBadges.some((a) => a.badgeKey === 'vusani_trader_certified')
      ) {
        await awardUserXp(user.id, 0, {
          key: 'vusani_trader_certified',
          title: 'Vusani Trader (Level 3 Certified)',
          description: 'Passed all 30 Virtual Forex & Market School lessons.',
        });
      }
    }

    const refreshed = await db
      .select()
      .from(achievements)
      .where(eq(achievements.userId, user.id));
    const completedLessonIds = refreshed
      .filter((a) => a.badgeKey.startsWith('market_lesson_'))
      .map((a) => a.badgeKey.replace('market_lesson_', ''));

    res.json({
      completedLessonIds,
      xpAwarded,
      virtualBonusAdded,
      virtualBalance: nextVirtualBalance,
      alreadyCompleted,
    });
  } catch (error) {
    console.error('Complete market lesson error:', error);
    res.status(500).json({ error: 'Failed to record Market Hub lesson completion.' });
  }
});

// ================= VUSANI PAYMENTS HUB =================

apiRouter.get('/payments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orders = await db
      .select()
      .from(paymentOrders)
      .where(eq(paymentOrders.userId, req.dbUser!.id))
      .orderBy(desc(paymentOrders.createdAt));

    res.json({
      orders,
      gateways: {
        paynowZimbabweConfigured: Boolean(env.PAYNOW_INTEGRATION_ID && env.PAYNOW_INTEGRATION_KEY),
        paynowReturnUrlConfigured: Boolean(env.PAYNOW_RETURN_URL),
        internationalCardsConfigured: Boolean(env.STRIPE_SECRET_KEY),
      },
    });
  } catch (error) {
    console.error('Payments load error:', error);
    res.status(500).json({ error: 'Failed to load payment history.' });
  }
});

apiRouter.post('/payments/initiate', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const { serviceType, description, amountUsd, currency, method, mobileNumber } = req.body ?? {};
    const validMethods = ['ecocash', 'onemoney', 'innbucks', 'visa', 'mastercard', 'paynow_zim'];
    if (!serviceType || !description || !validMethods.includes(method)) {
      return res.status(400).json({ error: 'Valid service and payment method are required.' });
    }
    const [subSetting] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'subscriptions'))
      .limit(1);
    const subs = (subSetting?.value as Record<string, { priceUsd?: number }>) || {};
    const priced = resolveServerPaymentPrice({
      serviceType,
      currency,
      clientAmountUsd: amountUsd,
      subscriptionSettings: subs,
    });
    if (!priced.ok) {
      return res.status(400).json({ error: priced.error });
    }
    const amount = priced.amountUsd;
    // Never accept or store raw card numbers/CVV
    if (req.body.cardNumber || req.body.cvv) {
      return res.status(400).json({ error: 'Card numbers and CVV must only be handled by hosted PCI-compliant checkout gateways.' });
    }

    const amountRounded = Math.round(amount * 100) / 100;
    const isZimMethod = ['ecocash', 'onemoney', 'innbucks', 'paynow_zim'].includes(method);
    const gatewayConfigured = isZimMethod
      ? Boolean(env.PAYNOW_INTEGRATION_ID && env.PAYNOW_INTEGRATION_KEY)
      : Boolean(env.STRIPE_SECRET_KEY);

    if (gatewayConfigured && amountRounded < 1) {
      return res.status(400).json({ error: 'Minimum payment is $1.00 USD.' });
    }

    const reference = `VUS-${Date.now()}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    const status = gatewayConfigured ? 'awaiting_verification' : 'pending_gateway_setup';
    const gatewayNotice = gatewayConfigured
      ? `Initiated via ${method.toUpperCase()}${mobileNumber ? ` (${String(mobileNumber).slice(-4)})` : ''}. Awaiting verified server webhook confirmation.`
      : `${method.toUpperCase()} merchant onboarding & API credentials (${isZimMethod ? 'PAYNOW_INTEGRATION_ID / PAYNOW_INTEGRATION_KEY' : 'STRIPE_SECRET_KEY'}) are required before live charges can be verified. Transaction recorded cleanly without fake approval.`;

    const [created] = await db
      .insert(paymentOrders)
      .values({
        userId: user.id,
        reference,
        serviceType: priced.serviceKey,
        description: normalizeUserText(description || priced.label, 180) || priced.label,
        amountUsd: amountRounded,
        currency: priced.currency,
        method,
        status,
        gatewayNotice,
      })
      .returning();

    if (!gatewayConfigured) {
      return res.status(201).json({
        order: created,
        gatewayConfigured: false,
        redirectUrl: null,
        instructions: null,
        returnUrl: env.PAYNOW_RETURN_URL || undefined,
      });
    }

    const checkout = await startCheckout({
      reference,
      amountUsd: amountRounded,
      description: String(description),
      method,
      email: String(user.email || '').trim(),
      phone: String(mobileNumber || ''),
    });

    if (checkout.ok === false) {
      if (checkout.rejected) {
        await db
          .update(paymentOrders)
          .set({ status: 'failed', gatewayNotice: checkout.error })
          .where(
            and(
              eq(paymentOrders.id, created.id),
              inArray(paymentOrders.status, [
                'pending',
                'awaiting_verification',
                'pending_gateway_setup',
              ])
            )
          );
      }
      return res.status(502).json({ error: checkout.error, reference });
    }

    res.status(201).json({
      order: created,
      gatewayConfigured: true,
      redirectUrl: checkout.redirectUrl,
      instructions: checkout.instructions,
      returnUrl: env.PAYNOW_RETURN_URL || undefined,
    });
  } catch (error) {
    console.error('Payment initiate error:', error);
    res.status(500).json({ error: 'Failed to create payment order.' });
  }
});

// Documented provider webhook verification (Stripe HMAC-SHA256 on raw body, or Paynow SHA-512 form hash)
apiRouter.post(
  '/payments/webhook',
  express.urlencoded({ extended: false }),
  async (req: Request, res: Response) => {
    try {
      const stripeSig = req.headers['stripe-signature'] as string | undefined;
      const body = (req.body || {}) as Record<string, any>;

      let provider: 'stripe' | 'paynow' | null = null;
      let reference = '';
      let isPaidFinal = false;
      let isFailedFinal = false;
      let paidAmountUsd: number | null = null;
      let providerEventNote = '';

      let providerCurrency = '';
      let providerPaymentId = '';
      if (stripeSig) {
        const stripeSecret = env.STRIPE_WEBHOOK_SECRET;
        if (!stripeSecret) {
          return res.status(503).json({ error: 'Stripe webhook secret is not configured.' });
        }
        const rawBody = (req as any).rawBody as Buffer | undefined;
        if (!rawBody || !Buffer.isBuffer(rawBody)) {
          return res.status(400).json({ error: 'Raw request body unavailable for Stripe signature check.' });
        }
        if (!verifyStripeWebhookSignature(rawBody, stripeSig, stripeSecret)) {
          return res.status(401).json({ error: 'Invalid Stripe webhook signature.' });
        }
        provider = 'stripe';
        const eventType = String(body.type || '');
        const obj = (body.data?.object || {}) as Record<string, any>;
        providerCurrency = String(obj.currency || '').trim().toUpperCase();
        reference = String(
          obj.metadata?.reference ||
            obj.client_reference_id ||
            obj.payment_intent_data?.metadata?.reference ||
            ''
        ).trim();
        if (eventType === 'checkout.session.completed') {
          isPaidFinal = String(obj.payment_status || '').toLowerCase() === 'paid';
          providerPaymentId = String(obj.payment_intent || '').trim();
          if (typeof obj.amount_total === 'number') {
            paidAmountUsd = obj.amount_total / 100;
          }
        } else if (eventType === 'payment_intent.succeeded') {
          isPaidFinal = true;
          providerPaymentId = String(obj.id || '').trim();
          if (typeof obj.amount_received === 'number') {
            paidAmountUsd = obj.amount_received / 100;
          } else if (typeof obj.amount === 'number') {
            paidAmountUsd = obj.amount / 100;
          }
        } else if (
          eventType === 'payment_intent.payment_failed' ||
          eventType === 'checkout.session.expired'
        ) {
          isFailedFinal = true;
        } else {
          return res.json({ received: true, ignored: true });
        }
        providerEventNote = `Stripe webhook verified event: ${eventType}`;
      } else if (typeof body.hash === 'string') {
        const paynowKey = env.PAYNOW_INTEGRATION_KEY;
        if (!paynowKey) {
          return res.status(503).json({ error: 'Paynow integration key is not configured.' });
        }
        if (!verifyPaynowSignature(body, paynowKey)) {
          return res.status(401).json({ error: 'Invalid Paynow webhook signature.' });
        }
        provider = 'paynow';
        reference = String(body.reference || '').trim();
        providerCurrency = String(body.currency || '').trim().toUpperCase();
        const pnStatus = String(body.status || '').trim().toLowerCase();
        isPaidFinal = isPaynowPaidStatus(pnStatus);
        isFailedFinal = pnStatus === 'cancelled' || pnStatus === 'failed';
        if (body.amount !== undefined) {
          paidAmountUsd = Number(body.amount);
        }
        providerPaymentId = String(body.paynowreference || '').trim();
        providerEventNote = `Paynow webhook verified status: ${pnStatus || 'unknown'}`;
      } else {
        return res.status(400).json({
          error: 'Unsupported webhook format. Provide a verified Stripe-Signature header or Paynow signed form payload.',
        });
      }

      if (!isValidPaymentReference(reference)) {
        return res.status(400).json({ error: 'Invalid or missing transaction reference.' });
      }

      const [existing] = await db
        .select()
        .from(paymentOrders)
        .where(eq(paymentOrders.reference, reference))
        .limit(1);

      if (!existing) {
        if (provider === 'paynow') {
          const mpOutcome = await applyMarketplacePaymentVerification({
            reference,
            providerReference: providerPaymentId,
            rawStatus: String(body.status || ''),
            receivedAmountUsd: paidAmountUsd,
            currency: providerCurrency || 'USD',
            source: 'webhook',
          });
          if (!mpOutcome.matched) {
            return res.status(404).json({ error: 'Order reference not found.', attemptStatus: 'unmatched' });
          }
          return res.json({
            verified: mpOutcome.attemptStatus === 'paid' && mpOutcome.orderStatus === 'paid',
            provider,
            marketplace: true,
            ...mpOutcome,
          });
        }
        return res.status(404).json({ error: 'Order reference not found.' });
      }
      if (
        existing.status === 'verified' ||
        existing.status === 'refund_requested' ||
        existing.status === 'refunded'
      ) {
        return res.json({ verified: true, duplicate: true, provider, order: existing });
      }

      if (!isPaidFinal && !isFailedFinal) {
        return res.json({ verified: false, ignored: true, provider, status: existing.status });
      }

      if (isPaidFinal) {
        if (provider === 'stripe' && providerCurrency !== 'USD') {
          return res.status(400).json({ error: 'Webhook currency must be USD.' });
        }
        if (provider === 'paynow' && providerCurrency && providerCurrency !== 'USD') {
          return res.status(400).json({ error: 'Paynow webhook currency must be USD.' });
        }
        if (paidAmountUsd === null || !verifyExactUsdAmount(paidAmountUsd, existing.amountUsd)) {
          return res.status(400).json({ error: 'Webhook amount does not match order amount.' });
        }
      }

      const nextStatus = isPaidFinal ? 'verified' : 'failed';
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(paymentOrders)
          .set({
            status: nextStatus,
            gatewayNotice: providerEventNote,
          })
          .where(
            and(
              eq(paymentOrders.id, existing.id),
              inArray(paymentOrders.status, [
                'pending',
                'awaiting_verification',
                'pending_gateway_setup',
              ])
            )
          )
          .returning();

        if (!row) return existing;

        // Record balanced authoritative double-entry ledger legs and upgrade tier only after verified provider payment
        if (nextStatus === 'verified') {
          await recordDoubleEntry(tx, {
            userId: row.userId,
            reference: row.reference,
            creditEntryType: 'payment_order_verified',
            debitEntryType: 'payment_order_clearing',
            amountUsd: Number(row.amountUsd),
            description: `Verified ${provider} payment: ${row.serviceType}`,
            metadata: {
              provider,
              providerPaymentId: providerPaymentId || null,
              serviceType: row.serviceType,
              orderId: row.id,
            },
          });
          const svc = String(row.serviceType || '').toLowerCase();
          const targetTier =
            svc === 'subscription_business' || svc === 'business'
              ? 'business'
              : svc === 'subscription_professional' || svc === 'professional'
                ? 'professional'
                : null;
          if (targetTier) {
            await tx
              .update(users)
              .set({ subscriptionTier: targetTier })
              .where(eq(users.id, row.userId));
          }
        }
        return row;
      });

      res.json({ verified: nextStatus === 'verified', provider, order: updated });
    } catch (error) {
      console.error('Webhook error:', error);
      res.status(500).json({ error: 'Webhook verification failed.' });
    }
  }
);

apiRouter.post('/payments/:id/refund-request', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid payment order ID.' });
    }
    const [existing] = await db
      .select()
      .from(paymentOrders)
      .where(and(eq(paymentOrders.id, orderId), eq(paymentOrders.userId, req.dbUser!.id)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Payment order not found.' });
    if (existing.status !== 'verified') {
      return res.status(400).json({ error: 'Only verified settled payments are eligible for a refund request.' });
    }
    const [updated] = await db
      .update(paymentOrders)
      .set({
        status: 'refund_requested',
        gatewayNotice: 'Refund requested — awaiting administrator and payment gateway review.',
      })
      .where(and(eq(paymentOrders.id, existing.id), eq(paymentOrders.status, 'verified')))
      .returning();
    if (!updated) return res.status(409).json({ error: 'Refund already requested or processed.' });

    await createNotification({
      userId: req.dbUser!.id,
      category: 'payment',
      title: 'Refund request submitted',
      body: `We received your refund request for payment ${existing.reference} ($${existing.amountUsd.toFixed(2)}).`,
    });
    res.json({ order: updated });
  } catch (error) {
    console.error('Refund error:', error);
    res.status(500).json({ error: 'Failed to process refund request.' });
  }
});

apiRouter.patch('/admin/payments/:id/refund', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid payment order ID.' });
    }
    const decision = String(req.body?.decision || '').trim();
    if (decision !== 'approve' && decision !== 'decline') {
      return res.status(400).json({ error: 'Decision must be approve or decline.' });
    }
    const requestedAmountUsd =
      req.body?.amountUsd !== undefined ? Number(req.body.amountUsd) : undefined;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;

    const result = await processAdminRefundDecision({
      orderId,
      adminUserId: req.dbUser!.id,
      decision,
      requestedAmountUsd,
      reason,
    });
    if (!result.ok && result.refundState === 'FAILED') {
      return res.status(result.httpStatus || 400).json({
        error: result.error || 'Refund could not be completed.',
        refundState: result.refundState,
        order: result.order,
      });
    }
    if (result.order) {
      await createNotification({
        userId: result.order.userId,
        category: 'payment',
        title:
          result.refundState === 'SUCCEEDED'
            ? 'Refund confirmed'
            : result.refundState === 'RECONCILIATION_REQUIRED'
              ? 'Refund awaiting provider confirmation'
              : 'Refund declined',
        body:
          result.refundState === 'SUCCEEDED'
            ? `Your refund for ${result.order.reference} was confirmed by the payment provider.`
            : result.refundState === 'RECONCILIATION_REQUIRED'
              ? `Your refund request for ${result.order.reference} is awaiting payment provider confirmation.`
              : `Your refund request for ${result.order.reference} was declined.`,
      });
    }
    return res.status(result.httpStatus || 200).json(result);
  } catch (error) {
    console.error('Admin refund decision error:', error);
    res.status(500).json({ error: 'Failed to update refund request.' });
  }
});

apiRouter.post('/admin/payments/:id/refund/reconcile', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid payment order ID.' });
    }
    const resolution = String(req.body?.resolution || '').trim().toUpperCase();
    if (resolution !== 'SUCCEEDED' && resolution !== 'FAILED') {
      return res.status(400).json({ error: 'Resolution must be SUCCEEDED or FAILED.' });
    }
    const result = await reconcilePendingRefund({
      orderId,
      adminUserId: req.dbUser!.id,
      resolution,
      providerRefundRef: typeof req.body?.providerRefundRef === 'string' ? req.body.providerRefundRef : undefined,
      amountUsd: req.body?.amountUsd !== undefined ? Number(req.body.amountUsd) : undefined,
      note: String(req.body?.note || ''),
    });
    if (!result.ok) {
      return res.status(result.httpStatus || 400).json({ error: result.error, refundState: result.refundState });
    }
    return res.json(result);
  } catch (error) {
    console.error('Refund reconciliation error:', error);
    res.status(500).json({ error: 'Failed to reconcile refund.' });
  }
});

// ================= GAMIFICATION LEADERBOARD =================

apiRouter.get('/gamification/leaderboard', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const topUsers = await db
      .select({
        id: users.id,
        displayName: users.displayName,
        city: users.city,
        country: users.country,
        role: users.role,
        xp: users.xp,
        streakDays: users.streakDays,
      })
      .from(users)
      .orderBy(desc(users.xp))
      .limit(15);
    res.json({ leaderboard: topUsers });
  } catch (error) {
    console.error('Leaderboard error:', error);
    res.status(500).json({ error: 'Failed to load leaderboard.' });
  }
});

// ================= ADMIN PANEL =================

apiRouter.get(
  '/admin/wallet-reconciliation',
  requireAuth,
  requireAdmin,
  async (_req: AuthRequest, res: Response) => {
    try {
      const [
        walletBalances,
        ledgerSummary,
        pendingVideoSales,
        pendingTutorialSales,
        pendingWithdrawals,
      ] = await Promise.all([
        db
          .select({
            usersWithBalance: sql<number>`
              COUNT(*) FILTER (
                WHERE ${users.realBalanceUsd} <> 0
              )::int
            `,
            totalWalletBalanceUsd: sql<number>`
              COALESCE(SUM(${users.realBalanceUsd}), 0)::float
            `,
          })
          .from(users),
        db
          .select({
            type: walletLedger.type,
            direction: walletLedger.direction,
            entries: sql<number>`COUNT(*)::int`,
            totalUsd: sql<number>`
              COALESCE(SUM(${walletLedger.amountUsd}), 0)::float
            `,
          })
          .from(walletLedger)
          .groupBy(walletLedger.type, walletLedger.direction),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(videoSales)
          .where(eq(videoSales.status, 'pending')),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(tutorialSales)
          .where(eq(tutorialSales.status, 'pending')),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(withdrawals)
          .where(eq(withdrawals.status, 'pending')),
      ]);

      return res.json({
        generatedAt: new Date().toISOString(),
        reconciliationStatus: 'REVIEW_REQUIRED',
        wallet: {
          usersWithNonZeroBalance:
            Number(walletBalances[0]?.usersWithBalance || 0),
          totalRealBalanceUsd:
            Number(Number(walletBalances[0]?.totalWalletBalanceUsd || 0).toFixed(2)),
        },
        ledger: {
          entriesByTypeAndDirection: ledgerSummary.map((entry) => ({
            type: entry.type,
            direction: entry.direction,
            entries: Number(entry.entries || 0),
            totalUsd: Number(Number(entry.totalUsd || 0).toFixed(2)),
          })),
          warning:
            'The existing wallet ledger is not yet a complete record of all real-wallet credits and debits. Do not use its total as the authoritative wallet balance.',
        },
        outstanding: {
          pendingVideoSales:
            Number(pendingVideoSales[0]?.count || 0),
          pendingTutorialSales:
            Number(pendingTutorialSales[0]?.count || 0),
          pendingWithdrawals:
            Number(pendingWithdrawals[0]?.count || 0),
        },
        nextStep:
          'Complete transaction coverage and historical reconciliation before making the ledger authoritative.',
      });
    } catch (error) {
      console.error('Wallet reconciliation report error:', error);
      return res.status(500).json({
        error: 'Failed to generate wallet reconciliation report.',
      });
    }
  }
);

apiRouter.get(
  '/admin/security-summary',
  requireAuth,
  requireAdmin,
  async (_req: AuthRequest, res: Response) => {
    try {
      await db.execute(sql`SELECT 1`);

      const [
        userStats,
        pendingVideoSales,
        pendingTutorialSales,
        pendingWithdrawals,
        mukandoPending,
        mukandoRecon,
      ] = await Promise.all([
        db
          .select({
            unverifiedUsers: sql<number>`COUNT(*) FILTER (WHERE ${users.isGuest} = false AND ${users.emailVerified} = false)::int`,
            activeAdmins: sql<number>`COUNT(*) FILTER (WHERE ${users.role} = 'admin' AND ${users.isSuspended} = false)::int`,
            suspendedUsers: sql<number>`COUNT(*) FILTER (WHERE ${users.isSuspended} = true)::int`,
            staleGuestAccounts: sql<number>`COUNT(*) FILTER (WHERE ${users.isGuest} = true AND ${users.createdAt} < NOW() - INTERVAL '7 days')::int`,
          })
          .from(users),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(videoSales)
          .where(eq(videoSales.status, 'pending')),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(tutorialSales)
          .where(eq(tutorialSales.status, 'pending')),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(withdrawals)
          .where(eq(withdrawals.status, 'pending')),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(mukandoContributions)
          .where(eq(mukandoContributions.status, 'PENDING')),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(mukandoPayouts)
          .where(eq(mukandoPayouts.status, 'RECONCILIATION_REQUIRED')),
      ]);

      const now = Date.now();
      const activeLockedAccounts = await countActiveLoginLockouts(LOGIN_MAX_FAILURES);
      const storageHealth = getStorageHealthReport();

      let activeChunkSessions = 0;
      let staleChunkSessions = 0;
      if (fs.existsSync(VIDEO_CHUNKS_DIR)) {
        for (const name of fs.readdirSync(VIDEO_CHUNKS_DIR)) {
          const dirPath = path.resolve(VIDEO_CHUNKS_DIR, name);
          if (!dirPath.startsWith(VIDEO_CHUNKS_DIR + path.sep)) continue;
          try {
            const st = fs.statSync(dirPath);
            if (!st.isDirectory()) continue;
            activeChunkSessions += 1;
            if (now - st.mtimeMs > STALE_CHUNK_MAX_AGE_MS) {
              staleChunkSessions += 1;
            }
          } catch {
            // Skip transient entries
          }
        }
      }

      return res.json({
        status: 'ok',
        generatedAt: new Date().toISOString(),
        uptimeSeconds: Math.round(process.uptime()),
        database: 'ok',
        auth: {
          activeLockedAccounts,
          unverifiedUsers: Number(userStats[0]?.unverifiedUsers || 0),
          activeAdmins: Number(userStats[0]?.activeAdmins || 0),
          suspendedUsers: Number(userStats[0]?.suspendedUsers || 0),
          staleGuestAccounts: Number(userStats[0]?.staleGuestAccounts || 0),
        },
        finance: {
          pendingVideoSales: Number(pendingVideoSales[0]?.count || 0),
          pendingTutorialSales: Number(pendingTutorialSales[0]?.count || 0),
          pendingWithdrawals: Number(pendingWithdrawals[0]?.count || 0),
          mukandoPendingContributions: Number(mukandoPending[0]?.count || 0),
          mukandoReconciliationRequired: Number(mukandoRecon[0]?.count || 0),
        },
        uploads: {
          activeChunkSessions,
          staleChunkSessions,
          storageMode: storageHealth.mode,
          storageDurable: storageHealth.durable,
          storageWarning: storageHealth.warning,
        },
        readinessNote:
          'Verify live payment provider credentials, outbound email delivery, durable object storage, and shared rate limiting before real-money launch.',
      });
    } catch (error) {
      console.error('Security summary error:', error);
      return res.status(500).json({ error: 'Failed to load security summary.' });
    }
  }
);

apiRouter.get(
  '/admin/reconciliation',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    try {
      const staleMinutes = Number(req.query.staleMinutes ?? 30);
      const report = await runFinancialReconciliationReport({
        staleMinutes: Number.isFinite(staleMinutes) ? staleMinutes : 30,
      });
      return res.json(report);
    } catch (error) {
      console.error('Reconciliation dashboard error:', error);
      return res.status(500).json({ error: 'Failed to load financial reconciliation report.' });
    }
  }
);

apiRouter.post(
  '/admin/reconciliation/adjust',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    try {
      const targetUserId = Number(req.body?.targetUserId);
      const amountUsd = Number(req.body?.amountUsd);
      const direction = String(req.body?.direction || '').trim().toLowerCase();
      const reason = String(req.body?.reason || '').trim();
      const relatedReference = req.body?.relatedReference
        ? String(req.body.relatedReference).trim().slice(0, 120)
        : undefined;

      if (!Number.isSafeInteger(targetUserId) || targetUserId <= 0) {
        return res.status(400).json({ error: 'Valid target user ID is required.' });
      }
      if (!Number.isFinite(amountUsd) || amountUsd <= 0 || amountUsd > 100000) {
        return res.status(400).json({ error: 'Adjustment amount must be positive and within limits.' });
      }
      if (direction !== 'credit' && direction !== 'debit') {
        return res.status(400).json({ error: 'Direction must be credit or debit.' });
      }

      const result = await recordReconciliationAdjustment({
        adminUserId: req.dbUser!.id,
        targetUserId,
        direction,
        amountUsd,
        reason,
        relatedReference,
      });
      return res.status(201).json(result);
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Could not record adjustment.' });
    }
  }
);

apiRouter.get(
  '/admin/monitoring',
  requireAuth,
  requireAdmin,
  async (_req: AuthRequest, res: Response) => {
    try {
      const [dbIntegrity, reconciliation] = await Promise.all([
        verifyDatabaseIntegrity().catch((err) => ({
          checkedAt: new Date().toISOString(),
          ok: false,
          error: (err as Error)?.message || 'Verification unavailable',
        })),
        runFinancialReconciliationReport({ staleMinutes: 30 }).catch(() => null),
      ]);
      return res.json({
        monitoring: getMonitoringSnapshot(),
        aiUsage: getAiUsageReport(),
        databaseIntegrity: dbIntegrity,
        storage: getStorageHealthReport(),
        reconciliationStatus: reconciliation?.status ?? 'UNAVAILABLE',
        reconciliationDiscrepancyCount: reconciliation?.discrepancies.length ?? 0,
      });
    } catch (error) {
      console.error('Admin monitoring error:', error);
      return res.status(500).json({ error: 'Failed to load monitoring snapshot.' });
    }
  }
);

apiRouter.get('/admin/overview', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const [allUsers, allBusinesses, allListings, allOrders, allConsultancy, allCourses, allPayments, allReports, settingsRows, inquiries] =
      await Promise.all([
        db.select().from(users).orderBy(desc(users.createdAt)),
        db.select().from(businesses).orderBy(desc(businesses.createdAt)),
        db.select().from(marketplaceListings).orderBy(desc(marketplaceListings.createdAt)),
        db.select().from(marketplaceOrders).orderBy(desc(marketplaceOrders.createdAt)),
        db.select().from(consultancyRequests).orderBy(desc(consultancyRequests.createdAt)),
        db.select().from(academyCourses).orderBy(academyCourses.id),
        db.select().from(paymentOrders).orderBy(desc(paymentOrders.createdAt)),
        db.select().from(moderationReports).orderBy(desc(moderationReports.createdAt)),
        db.select().from(platformSettings),
        db.select().from(contactInquiries).orderBy(desc(contactInquiries.createdAt)),
      ]);

    res.json({
      users: allUsers.map(sanitizeUser),
      businesses: allBusinesses,
      listings: allListings,
      orders: allOrders,
      consultancyRequests: allConsultancy,
      courses: allCourses,
      payments: allPayments,
      reports: allReports,
      settings: settingsRows,
      inquiries,
    });
  } catch (error) {
    console.error('Admin overview error:', error);
    res.status(500).json({ error: 'Failed to load admin overview.' });
  }
});

apiRouter.patch('/admin/users/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { role, subscriptionTier, isSuspended } = req.body ?? {};
    const allowedAdminRoles = [
      'buyer',
      'seller',
      'entrepreneur',
      'business_owner',
      'service_provider',
      'customer',
      'student',
      'admin',
    ];
    const nextRole =
      role !== undefined && allowedAdminRoles.includes(String(role)) ? String(role) : undefined;
    const allowedTiers = ['free', 'professional', 'business'];
    const nextTier =
      subscriptionTier !== undefined && allowedTiers.includes(String(subscriptionTier))
        ? String(subscriptionTier)
        : undefined;
    const targetUserId = Number(req.params.id);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }
    const isSelf = targetUserId === req.dbUser!.id;
    if (isSelf && nextRole !== undefined && nextRole !== 'admin') {
      return res.status(400).json({ error: 'Administrators cannot remove their own admin role.' });
    }
    if (isSelf && isSuspended === true) {
      return res.status(400).json({ error: 'Administrators cannot suspend their own account.' });
    }

    const txResult = await db.transaction(async (tx) => {
      const [target] = await tx
        .select()
        .from(users)
        .where(eq(users.id, targetUserId))
        .for('update')
        .limit(1);
      if (!target) return { notFound: true as const };

      const removingAdminPrivilege =
        target.role === 'admin' &&
        !target.isSuspended &&
        ((nextRole !== undefined && nextRole !== 'admin') || isSuspended === true);

      if (removingAdminPrivilege) {
        const [{ activeAdmins }] = await tx
          .select({ activeAdmins: sql<number>`COUNT(*)::int` })
          .from(users)
          .where(and(eq(users.role, 'admin'), eq(users.isSuspended, false)));
        if (Number(activeAdmins || 0) <= 1) {
          return { lastAdmin: true as const };
        }
      }

      const roleChanged = nextRole !== undefined && nextRole !== target.role;
      const suspensionChanged =
        isSuspended !== undefined && Boolean(isSuspended) !== Boolean(target.isSuspended);

      const [updated] = await tx
        .update(users)
        .set({
          role: nextRole,
          subscriptionTier: nextTier,
          isSuspended: isSuspended !== undefined ? Boolean(isSuspended) : undefined,
          ...(roleChanged || suspensionChanged
            ? { sessionVersion: sql`${users.sessionVersion} + 1` }
            : {}),
        })
        .where(eq(users.id, targetUserId))
        .returning();

      return { updated };
    });

    if ('notFound' in txResult) return res.status(404).json({ error: 'User not found.' });
    if ('lastAdmin' in txResult) {
      return res.status(409).json({ error: 'Cannot remove or suspend the last active administrator.' });
    }
    const updated = txResult.updated!;
    await logAdminAudit({
      adminUserId: req.dbUser!.id,
      action: 'admin_update_user',
      targetType: 'user',
      targetId: targetUserId,
      detailsJson: { role: nextRole, subscriptionTier: nextTier, isSuspended: isSuspended !== undefined ? Boolean(isSuspended) : undefined },
    });
    if (isSuspended !== undefined) {
      await createNotification({
        userId: targetUserId,
        category: 'account',
        title: Boolean(isSuspended) ? 'Account suspended' : 'Account restored',
        body: Boolean(isSuspended)
          ? 'Your account has been suspended by an administrator. Contact Vusani Support for help.'
          : 'Your account access has been restored.',
      });
    }
    res.json({ user: sanitizeUser(updated) });
  } catch (error) {
    console.error('Admin update user error:', error);
    res.status(500).json({ error: 'Failed to update user.' });
  }
});

apiRouter.patch('/admin/listings/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid listing ID.' });
    const { moderationStatus, isVerifiedSeller } = req.body ?? {};
    const allowedStatuses = ['pending', 'approved', 'rejected', 'flagged'];
    const nextModStatus =
      moderationStatus !== undefined && allowedStatuses.includes(String(moderationStatus))
        ? String(moderationStatus)
        : undefined;
    if (moderationStatus !== undefined && !nextModStatus) {
      return res.status(400).json({ error: 'Invalid moderation status.' });
    }
    const [updated] = await db
      .update(marketplaceListings)
      .set({
        moderationStatus: nextModStatus,
        isVerifiedSeller: isVerifiedSeller !== undefined ? Boolean(isVerifiedSeller) : undefined,
      })
      .where(eq(marketplaceListings.id, id))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Listing not found.' });
    await logAdminAudit({
      adminUserId: req.dbUser!.id,
      action: 'admin_moderate_listing',
      targetType: 'listing',
      targetId: id,
      detailsJson: { moderationStatus: nextModStatus, isVerifiedSeller },
    });
    res.json({ listing: updated });
  } catch (error) {
    console.error('Admin listing error:', error);
    res.status(500).json({ error: 'Failed to moderate listing.' });
  }
});

apiRouter.patch('/admin/reports/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid report ID.' });
    const { status } = req.body ?? {};
    const allowedReportStatuses = ['open', 'reviewing', 'resolved', 'dismissed'];
    const nextStatus = String(status || 'resolved');
    if (!allowedReportStatuses.includes(nextStatus)) {
      return res.status(400).json({ error: 'Invalid report status.' });
    }
    const [updated] = await db
      .update(moderationReports)
      .set({ status: nextStatus })
      .where(eq(moderationReports.id, id))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Report not found.' });
    await logAdminAudit({
      adminUserId: req.dbUser!.id,
      action: 'admin_resolve_report',
      targetType: 'report',
      targetId: id,
      detailsJson: { status: nextStatus },
    });
    res.json({ report: updated });
  } catch (error) {
    console.error('Admin report error:', error);
    res.status(500).json({ error: 'Failed to resolve report.' });
  }
});

apiRouter.put('/admin/settings/:key', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const key = String(req.params.key).trim();
    if (!/^[a-zA-Z0-9_-]{2,80}$/.test(key)) {
      return res.status(400).json({ error: 'Invalid setting key.' });
    }
    const { value } = req.body ?? {};
    const [updated] = await db
      .insert(platformSettings)
      .values({ key, value, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value, updatedAt: new Date() },
      })
      .returning();
    await logAdminAudit({
      adminUserId: req.dbUser!.id,
      action: 'admin_update_setting',
      targetType: 'setting',
      targetId: key,
    });
    res.json({ setting: updated });
  } catch (error) {
    console.error('Admin settings error:', error);
    res.status(500).json({ error: 'Failed to update platform setting.' });
  }
});

apiRouter.get('/admin/audit-logs', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const logs = await db
      .select()
      .from(adminAuditLogs)
      .orderBy(desc(adminAuditLogs.createdAt))
      .limit(100);
    res.json({ readOnly: true, logs });
  } catch (error) {
    console.error('Admin audit logs error:', error);
    res.status(500).json({ error: 'Failed to load audit logs.' });
  }
});

apiRouter.get('/admin/withdrawals', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(withdrawals)
      .orderBy(desc(withdrawals.createdAt))
      .limit(100);
    res.json({ withdrawals: rows });
  } catch (error) {
    console.error('Admin list withdrawals error:', error);
    res.status(500).json({ error: 'Failed to load withdrawals.' });
  }
});

apiRouter.patch('/admin/withdrawals/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid withdrawal ID.' });
    }
    const { status, reference } = req.body ?? {};
    if (status !== 'sent' && status !== 'rejected') {
      return res.status(400).json({ error: 'Status must be "sent" or "rejected".' });
    }
    const confirmRef = typeof reference === 'string' ? reference.trim().slice(0, 120) : '';
    if (status === 'sent' && !confirmRef) {
      return res.status(400).json({ error: 'Provider payout confirmation reference is required.' });
    }

    const updated = await db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(withdrawals)
        .where(eq(withdrawals.id, id))
        .for('update')
        .limit(1);

      if (!current || current.status !== 'pending') {
        return null;
      }

      const [row] = await tx
        .update(withdrawals)
        .set({
          status,
          providerReference: status === 'sent' ? confirmRef : null,
        })
        .where(and(eq(withdrawals.id, id), eq(withdrawals.status, 'pending')))
        .returning();

      if (!row) return null;

      // Atomically refund balance and append immutable ledger credit once on rejection
      if (status === 'rejected') {
        await tx
          .update(users)
          .set({
            realBalanceUsd: sql`ROUND((${users.realBalanceUsd} + ${row.amountUsd})::numeric, 2)::real`,
          })
          .where(eq(users.id, row.userId));

        // Do not ignore conflicts: a ledger conflict must roll back the refund transaction.
        await tx.insert(walletLedger).values({
          userId: row.userId,
          groupId: null,
          cycleNumber: null,
          type: 'WITHDRAWAL_REFUND',
          direction: 'CREDIT',
          amountUsd: Number(row.amountUsd.toFixed(2)),
          reference: `${row.reference}-REFUND`,
          metadataJson: {
            source: 'admin_withdrawal_rejection',
            withdrawalId: row.id,
          },
        });

        await recordFinancialEntry(tx, {
          userId: row.userId,
          reference: row.reference,
          entryType: 'withdrawal_refund',
          direction: 'credit',
          amountUsd: Number(row.amountUsd),
          description: 'Rejected withdrawal refund.',
          metadata: {
            withdrawalId: row.id,
            adminUserId: req.dbUser!.id,
          },
        });
      }
      return row;
    });

    if (!updated) {
      return res.status(409).json({ error: 'Withdrawal not found or already processed.' });
    }

    await logAdminAudit({
      adminUserId: req.dbUser!.id,
      action: status === 'sent' ? 'admin_confirm_withdrawal' : 'admin_reject_withdrawal',
      targetType: 'withdrawal',
      targetId: id,
      detailsJson: { status, amountUsd: updated.amountUsd, reference: confirmRef || null },
    });
    await createNotification({
      userId: updated.userId,
      category: 'withdrawal',
      title: status === 'sent' ? 'Withdrawal sent' : 'Withdrawal refunded',
      body:
        status === 'sent'
          ? `Your $${Number(updated.amountUsd).toFixed(2)} ${updated.method} payout to ${updated.phone} was confirmed (Ref: ${confirmRef}).`
          : `Your $${Number(updated.amountUsd).toFixed(2)} withdrawal was declined and refunded back to your wallet balance.`,
    });

    res.json({ withdrawal: updated });
  } catch (error) {
    console.error('Admin withdrawal update error:', error);
    res.status(500).json({ error: 'Failed to update withdrawal.' });
  }
});

apiRouter.get(
  '/admin/payments/reconciliation',
  requireAuth,
  requireAdmin,
  async (_req: AuthRequest, res: Response) => {
    try {
      const [videoRows, tutorialRows] = await Promise.all([
        db
          .select({
            id: videoSales.id,
            reference: videoSales.reference,
            amountUsd: videoSales.amountUsd,
            buyerUserId: videoSales.buyerUserId,
            sellerUserId: videoSales.sellerUserId,
            status: videoSales.status,
            createdAt: videoSales.createdAt,
          })
          .from(videoSales)
          .where(eq(videoSales.status, 'pending'))
          .orderBy(desc(videoSales.createdAt))
          .limit(100),
        db
          .select({
            id: tutorialSales.id,
            reference: tutorialSales.reference,
            amountUsd: tutorialSales.amountUsd,
            buyerUserId: tutorialSales.buyerUserId,
            sellerUserId: tutorialSales.sellerUserId,
            status: tutorialSales.status,
            createdAt: tutorialSales.createdAt,
          })
          .from(tutorialSales)
          .where(eq(tutorialSales.status, 'pending'))
          .orderBy(desc(tutorialSales.createdAt))
          .limit(100),
      ]);

      const payments = [
        ...videoRows.map((row) => ({ ...row, type: 'video' as const })),
        ...tutorialRows.map((row) => ({ ...row, type: 'tutorial' as const })),
      ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

      return res.json({
        totalPending: payments.length,
        payments,
        generatedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error('Payment reconciliation listing failed:', error);
      return res.status(500).json({ error: 'Unable to retrieve pending payments.' });
    }
  }
);

// ================= IN-APP NOTIFICATIONS (CARD 19) =================

apiRouter.get('/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const items = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.dbUser!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    const unreadCount = items.filter((n) => !n.isRead).length;
    res.json({ notifications: items, unreadCount });
  } catch (error) {
    console.error('List notifications error:', error);
    res.status(500).json({ error: 'Failed to load notifications.' });
  }
});

apiRouter.patch('/notifications/read-all', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, req.dbUser!.id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Read-all notifications error:', error);
    res.status(500).json({ error: 'Failed to update notifications.' });
  }
});

apiRouter.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid notification ID.' });
    }
    const [updated] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.dbUser!.id)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Notification not found.' });
    res.json({ notification: updated });
  } catch (error) {
    console.error('Read notification error:', error);
    res.status(500).json({ error: 'Failed to mark notification read.' });
  }
});

apiRouter.post('/admin/courses', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { title, category, instructor, durationMinutes, level, description, lessons, quiz } = req.body ?? {};
    if (!title || !category || !description) {
      return res.status(400).json({ error: 'Course title, category, and description required.' });
    }
    const [created] = await db
      .insert(academyCourses)
      .values({
        title: String(title),
        category: String(category),
        instructor: String(instructor || 'Vusani Academy Faculty'),
        durationMinutes: Number(durationMinutes || 45),
        level: String(level || 'Beginner'),
        description: String(description),
        lessons: Array.isArray(lessons) && lessons.length > 0 ? lessons : [
          {
            id: `l-${Date.now()}`,
            title: 'Core Foundations',
            summary: String(description),
            keyTakeaways: ['Practical framework application'],
            videoDuration: '15 min',
          },
        ],
        quiz: Array.isArray(quiz) && quiz.length > 0 ? quiz : [
          {
            question: `What is the primary goal of ${title}?`,
            options: ['Apply structured business execution', 'Skip planning completely'],
            correctIndex: 0,
          },
        ],
      })
      .returning();
    await logAdminAudit({
      adminUserId: req.dbUser!.id,
      action: 'admin_create_course',
      targetType: 'academy_course',
      targetId: created.id,
      detailsJson: { title: created.title },
    });
    res.status(201).json({ course: created });
  } catch (error) {
    console.error('Admin create course error:', error);
    res.status(500).json({ error: 'Failed to create course.' });
  }
});

apiRouter.patch('/admin/courses/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const courseId = Number(req.params.id);
    if (!Number.isInteger(courseId) || courseId <= 0) {
      return res.status(400).json({ error: 'Invalid course ID.' });
    }
    const { title, description, isPublished, level, instructor } = req.body ?? {};
    const updates: Record<string, unknown> = {};
    if (title !== undefined) updates.title = String(title).trim().slice(0, 140);
    if (description !== undefined) updates.description = String(description).trim().slice(0, 1200);
    if (level !== undefined) updates.level = String(level).trim().slice(0, 40);
    if (instructor !== undefined) updates.instructor = String(instructor).trim().slice(0, 100);
    if (typeof isPublished === 'boolean') updates.isPublished = isPublished;

    const [updated] = await db
      .update(academyCourses)
      .set(updates)
      .where(eq(academyCourses.id, courseId))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Course not found.' });

    await logAdminAudit({
      adminUserId: req.dbUser!.id,
      action: 'admin_update_course',
      targetType: 'academy_course',
      targetId: courseId,
      detailsJson: { updatedFields: Object.keys(updates) },
    });
    res.json({ course: updated });
  } catch (error) {
    console.error('Admin update course error:', error);
    res.status(500).json({ error: 'Failed to update course.' });
  }
});

apiRouter.delete('/admin/courses/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const courseId = Number(req.params.id);
    if (!Number.isInteger(courseId) || courseId <= 0) {
      return res.status(400).json({ error: 'Invalid course ID.' });
    }
    const [deleted] = await db
      .delete(academyCourses)
      .where(eq(academyCourses.id, courseId))
      .returning({ id: academyCourses.id, title: academyCourses.title });
    if (!deleted) return res.status(404).json({ error: 'Course not found.' });

    await logAdminAudit({
      adminUserId: req.dbUser!.id,
      action: 'admin_delete_course',
      targetType: 'academy_course',
      targetId: courseId,
      detailsJson: { title: deleted.title },
    });
    res.json({ deleted: true, id: deleted.id });
  } catch (error) {
    console.error('Admin delete course error:', error);
    res.status(500).json({ error: 'Failed to delete course.' });
  }
});

// ================= REAL VIDEO MARKETPLACE & PAYNOW (90% SELLER / 10% ORPHANS) =================

const VIDEO_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'videos');
try {
  fs.mkdirSync(VIDEO_UPLOAD_DIR, { recursive: true });
} catch {
  // ignore if read-only filesystem
}

const ALLOWED_VIDEO_MIME_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-m4v': '.m4v',
};

// Shared Paynow signing and verification helpers imported from ./paynow.ts.

async function settlePaidVideoSale(reference: string, paidAmountUsd: number) {
  return db.transaction(async (tx) => {
    const [sale] = await tx
      .select()
      .from(videoSales)
      .where(eq(videoSales.reference, reference))
      .for('update')
      .limit(1);

    if (!sale) {
      return { outcome: 'not_found' as const };
    }
    if (sale.status === 'paid') {
      return { outcome: 'already_paid' as const };
    }
    if (sale.status !== 'pending') {
      return { outcome: 'not_pending' as const };
    }
    if (!verifyExactUsdAmount(paidAmountUsd, sale.amountUsd)) {
      return { outcome: 'amount_mismatch' as const };
    }

    const [seller] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, sale.sellerUserId))
      .limit(1);
    const [video] = await tx
      .select({ id: videos.id })
      .from(videos)
      .where(eq(videos.id, sale.videoId))
      .limit(1);
    if (!seller || !video) {
      throw new Error('Payment settlement failed: seller or video missing.');
    }

    const [paidSale] = await tx
      .update(videoSales)
      .set({ status: 'paid' })
      .where(and(eq(videoSales.id, sale.id), eq(videoSales.status, 'pending')))
      .returning();

    if (!paidSale) {
      return { outcome: 'already_paid' as const };
    }

    await tx
      .update(videos)
      .set({ sales: sql`${videos.sales} + 1` })
      .where(eq(videos.id, paidSale.videoId));

    const [creditedSeller] = await tx
      .update(users)
      .set({
        realBalanceUsd: sql`ROUND((${users.realBalanceUsd} + ${paidSale.sellerEarningsUsd})::numeric, 2)::real`,
      })
      .where(eq(users.id, paidSale.sellerUserId))
      .returning({ id: users.id });

    if (!creditedSeller) {
      throw new Error('Video seller account not found.');
    }

    // Do not ignore conflicts: a ledger conflict must roll back the settlement transaction.
    await tx.insert(walletLedger).values({
      userId: paidSale.sellerUserId,
      groupId: null,
      cycleNumber: null,
      type: 'VIDEO_SALE',
      direction: 'CREDIT',
      amountUsd: Number(paidSale.sellerEarningsUsd.toFixed(2)),
      reference: paidSale.reference,
      metadataJson: {
        source: 'video_marketplace',
        videoId: paidSale.videoId,
        buyerUserId: paidSale.buyerUserId,
      },
    });

    await recordFinancialEntry(tx, {
      userId: paidSale.sellerUserId,
      reference: paidSale.reference,
      entryType: 'video_sale_earning',
      direction: 'credit',
      amountUsd: Number(paidSale.sellerEarningsUsd),
      description: 'Earnings from a Vusani video sale.',
      metadata: {
        videoId: paidSale.videoId,
        buyerUserId: paidSale.buyerUserId,
      },
    });

    const [orphanSetting] = await tx
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'orphan_fund_total_usd'))
      .for('update')
      .limit(1);

    const prevOrphanTotal = Number((orphanSetting?.value as any)?.totalUsd || 0);
    const nextOrphanTotal = Number((prevOrphanTotal + paidSale.orphanShareUsd).toFixed(2));
    await tx
      .insert(platformSettings)
      .values({
        key: 'orphan_fund_total_usd',
        value: { totalUsd: nextOrphanTotal },
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: { totalUsd: nextOrphanTotal }, updatedAt: new Date() },
      });

    return { outcome: 'paid' as const, sale: paidSale };
  });
}

const VIDEO_CHUNKS_DIR = path.resolve(VIDEO_UPLOAD_DIR, 'chunks');
const MAX_VIDEO_BYTES = 500 * 1024 * 1024; // 500 MB
const MAX_VIDEO_DURATION_SEC = 185; // 3 minutes (5s grace for container rounding)
const DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB chunks (well below Cloud Run 32 MB request cap)
const ALLOWED_VIDEO_UPLOAD_MIMES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
  'application/octet-stream',
]);
const MAX_ACTIVE_CHUNK_SESSIONS_PER_USER = 3;
const STALE_CHUNK_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function cleanupStaleVideoChunks(): void {
  try {
    if (!fs.existsSync(VIDEO_CHUNKS_DIR)) return;
    const cutoff = Date.now() - STALE_CHUNK_MAX_AGE_MS;
    for (const name of fs.readdirSync(VIDEO_CHUNKS_DIR)) {
      const dirPath = path.resolve(VIDEO_CHUNKS_DIR, name);
      if (!dirPath.startsWith(VIDEO_CHUNKS_DIR + path.sep)) continue;
      try {
        const st = fs.statSync(dirPath);
        if (st.isDirectory() && st.mtimeMs < cutoff) {
          fs.rmSync(dirPath, { recursive: true, force: true });
        }
      } catch {
        // Ignore transient filesystem races
      }
    }
  } catch (err) {
    console.warn('Stale video chunk cleanup skipped:', err);
  }
}

function countUserActiveChunkSessions(userId: number): number {
  if (!fs.existsSync(VIDEO_CHUNKS_DIR)) return 0;
  let count = 0;
  for (const name of fs.readdirSync(VIDEO_CHUNKS_DIR)) {
    const ownerPath = path.resolve(VIDEO_CHUNKS_DIR, name, '.owner');
    if (!ownerPath.startsWith(VIDEO_CHUNKS_DIR + path.sep)) continue;
    try {
      if (fs.existsSync(ownerPath)) {
        const ownerId = Number(fs.readFileSync(ownerPath, 'utf8').trim());
        if (ownerId === userId) count += 1;
      }
    } catch {
      // Skip unreadable entries
    }
  }
  return count;
}

cleanupStaleVideoChunks();
setInterval(cleanupStaleVideoChunks, 60 * 60 * 1000).unref();

interface UploadLogEntry {
  id: string;
  ts: string;
  userId: number | null;
  isGuest: boolean;
  fileSize: number;
  mimeType: string;
  endpoint: string;
  httpStatus: number;
  reason: string;
  stack?: string;
  uploadId?: string;
}

async function recordUploadLog(entry: Omit<UploadLogEntry, 'id' | 'ts'>): Promise<void> {
  try {
    const [existing] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'video_upload_logs'))
      .limit(1);
    const list: UploadLogEntry[] = Array.isArray((existing?.value as any)?.logs)
      ? (existing!.value as any).logs
      : [];
    const next: UploadLogEntry[] = [
      {
        id: crypto.randomUUID(),
        ts: new Date().toISOString(),
        ...entry,
      },
      ...list,
    ].slice(0, 200);
    await db
      .insert(platformSettings)
      .values({ key: 'video_upload_logs', value: { logs: next }, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: { logs: next }, updatedAt: new Date() },
      });
  } catch (err) {
    console.warn('Upload log persist failed:', (err as Error)?.message);
  }
}

async function transcodeVideoInBackground(opts: {
  baseId: string;
  rawPath: string;
  rawFilename: string;
  out720Name: string;
  out480Name: string;
  posterName: string;
  userId: number | null;
}): Promise<void> {
  const { baseId, rawPath, rawFilename, out720Name, out480Name, posterName, userId } = opts;
  const out720Path = path.resolve(VIDEO_UPLOAD_DIR, out720Name);
  const out480Path = path.resolve(VIDEO_UPLOAD_DIR, out480Name);
  const posterPath = path.resolve(VIDEO_UPLOAD_DIR, posterName);
  const rawMediaUrl = `/api/videos/media/${rawFilename}`;
  const out720Url = `/api/videos/media/${out720Name}`;

  try {
    // 720p H.264 capped around ~1.4 Mbps video + 96k audio (~11MB/min, always under 15MB/min!)
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        rawPath,
        '-vf',
        "scale='min(720,iw)':-2",
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-b:v',
        '1400k',
        '-maxrate',
        '1700k',
        '-bufsize',
        '2800k',
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-movflags',
        '+faststart',
        '-map_metadata',
        '-1',
        out720Path,
      ],
      { timeout: 180000 }
    );

    // 480p Data Saver variant (best-effort)
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        out720Path,
        '-vf',
        "scale='min(480,iw)':-2",
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-b:v',
        '650k',
        '-maxrate',
        '800k',
        '-bufsize',
        '1400k',
        '-c:a',
        'aac',
        '-b:a',
        '64k',
        '-movflags',
        '+faststart',
        '-map_metadata',
        '-1',
        out480Path,
      ],
      { timeout: 120000 }
    ).catch(() => {});

    // Poster frame JPEG (best-effort)
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-ss',
        '0.5',
        '-i',
        out720Path,
        '-frames:v',
        '1',
        '-vf',
        "scale='min(480,iw)':-2",
        '-q:v',
        '4',
        '-map_metadata',
        '-1',
        posterPath,
      ],
      { timeout: 20000 }
    ).catch(() => {});

    // Point any video row still referencing the raw file to the transcoded 720p stream
    const rows = await db
      .select()
      .from(videos)
      .where(or(eq(videos.videoUrl, rawMediaUrl), eq(videos.videoUrl, out720Url)));
    for (const row of rows) {
      const nextStatus =
        row.status === 'processing' ? (row.forSale ? 'review_pending' : 'free') : row.status;
      await db
        .update(videos)
        .set({ videoUrl: out720Url, status: nextStatus })
        .where(eq(videos.id, row.id));
    }

    // Remove oversized original raw file once 720p is safely saved
    await fs.promises.unlink(rawPath).catch(() => {});
  } catch (ffErr) {
    const err = ffErr as Error;
    console.warn(`Async FFmpeg transcode fallback (${baseId}):`, err?.message);
    await recordUploadLog({
      userId,
      isGuest: false,
      fileSize: 0,
      mimeType: 'video/transcode',
      endpoint: '/api/videos/transcode',
      httpStatus: 500,
      reason: `FFmpeg fallback: ${err?.message || 'unknown'}`,
      stack: err?.stack?.slice(0, 500),
      uploadId: baseId,
    });
    // Mark any processing row live using the validated uploaded stream so user isn't stuck forever
    await db
      .update(videos)
      .set({ status: 'free' })
      .where(and(eq(videos.videoUrl, rawMediaUrl), eq(videos.status, 'processing'), eq(videos.forSale, false)))
      .catch(() => {});
  }
}

// Admin: inspect last 50 failed video upload attempts
apiRouter.get('/admin/upload-logs', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const [row] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'video_upload_logs'))
      .limit(1);
    const logs: UploadLogEntry[] = Array.isArray((row?.value as any)?.logs)
      ? (row!.value as any).logs
      : [];
    const failed = logs.filter((l) => Number(l.httpStatus) >= 400).slice(0, 50);
    res.json({ failed, totalLogged: logs.length });
  } catch (err) {
    res.status(500).json({ error: 'Could not load upload logs.' });
  }
});

function extractLocalVideoBaseId(filename: string): string {
  const safe = path.basename(filename);
  return safe
    .replace(/-raw\.(mp4|webm|mov)$/i, '')
    .replace(/-480\.mp4$/i, '')
    .replace(/-poster\.jpg$/i, '')
    .replace(/\.(mp4|webm|mov)$/i, '');
}

function localVideoVariantUrls(baseId: string, extraFilename?: string): string[] {
  const urls = new Set<string>([
    `/api/videos/media/${baseId}.mp4`,
    `/api/videos/media/${baseId}.mov`,
    `/api/videos/media/${baseId}.webm`,
    `/api/videos/media/${baseId}-raw.mp4`,
    `/api/videos/media/${baseId}-raw.mov`,
    `/api/videos/media/${baseId}-raw.webm`,
    `/api/videos/media/${baseId}-480.mp4`,
    `/api/videos/media/${baseId}-poster.jpg`,
  ]);
  if (extraFilename) {
    urls.add(`/api/videos/media/${path.basename(extraFilename)}`);
  }
  return Array.from(urls);
}

function readLocalVideoOwnerId(baseId: string): number | null {
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(baseId)) return null;
  const ownerFile = path.resolve(VIDEO_UPLOAD_DIR, `${baseId}.owner`);
  if (!ownerFile.startsWith(VIDEO_UPLOAD_DIR + path.sep) || !fs.existsSync(ownerFile)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(ownerFile, 'utf8')) as { userId?: number };
    const id = Number(parsed?.userId);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

// Step 1: Initialize resumable chunked upload session (up to 500MB, max 3 minutes)
apiRouter.post('/videos/upload/init', requireAuth, async (req: AuthRequest, res: Response) => {
  const user = req.dbUser!;
  const { fileSize, mimeType, durationSec, uploadId: existingId } = req.body ?? {};
  const sizeNum = Number(fileSize || 0);
  const durNum = Number(durationSec || 0);
  const cleanMime = String(mimeType || 'video/mp4').split(';')[0].trim().toLowerCase().slice(0, 80);

  if (!ALLOWED_VIDEO_UPLOAD_MIMES.has(cleanMime)) {
    await recordUploadLog({
      userId: user.id,
      isGuest: Boolean(user.isGuest),
      fileSize: sizeNum,
      mimeType: cleanMime,
      endpoint: '/api/videos/upload/init',
      httpStatus: 400,
      reason: `Unsupported video MIME type: ${cleanMime}`,
    });
    return res.status(400).json({
      error: 'Please upload an MP4, MOV, or WebM video file.',
      code: 'INVALID_MIME',
    });
  }
  if (durNum > MAX_VIDEO_DURATION_SEC) {
    await recordUploadLog({
      userId: user.id,
      isGuest: Boolean(user.isGuest),
      fileSize: sizeNum,
      mimeType: cleanMime,
      endpoint: '/api/videos/upload/init',
      httpStatus: 400,
      reason: `Video too long (${Math.round(durNum)}s > 180s max)`,
    });
    return res.status(400).json({ error: 'Video too long, max 3 min', code: 'TOO_LONG' });
  }
  if (!Number.isFinite(sizeNum) || sizeNum <= 0 || sizeNum > MAX_VIDEO_BYTES) {
    await recordUploadLog({
      userId: user.id,
      isGuest: Boolean(user.isGuest),
      fileSize: sizeNum,
      mimeType: cleanMime,
      endpoint: '/api/videos/upload/init',
      httpStatus: 413,
      reason: `Invalid size: ${sizeNum} bytes`,
    });
    return res.status(413).json({
      error: 'Please pick a valid MP4 or MOV video up to 500MB.',
      code: 'SIZE_LIMIT',
    });
  }

  const safeId =
    typeof existingId === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(existingId)
      ? existingId
      : crypto.randomUUID();
  const chunkDir = path.resolve(VIDEO_CHUNKS_DIR, safeId);
  if (!chunkDir.startsWith(VIDEO_CHUNKS_DIR + path.sep)) {
    return res.status(400).json({ error: 'Invalid upload session.' });
  }
  const ownerFile = path.resolve(chunkDir, '.owner');
  if (fs.existsSync(ownerFile)) {
    const ownerId = Number(fs.readFileSync(ownerFile, 'utf8').trim());
    if (ownerId !== user.id && user.role !== 'admin') {
      return res.status(403).json({ error: 'You do not own this upload session.' });
    }
  } else {
    cleanupStaleVideoChunks();
    if (user.role !== 'admin' && countUserActiveChunkSessions(user.id) >= MAX_ACTIVE_CHUNK_SESSIONS_PER_USER) {
      return res.status(429).json({
        error: 'Too many active uploads. Please finish or wait for an existing upload to expire.',
        code: 'UPLOAD_LIMIT',
      });
    }
    fs.mkdirSync(chunkDir, { recursive: true });
    fs.writeFileSync(ownerFile, String(user.id), 'utf8');
  }

  const uploadedChunks: number[] = [];
  for (const name of fs.readdirSync(chunkDir)) {
    const m = /^(\d+)\.part$/.exec(name);
    if (m) uploadedChunks.push(Number(m[1]));
  }
  uploadedChunks.sort((a, b) => a - b);

  res.json({
    uploadId: safeId,
    chunkSizeBytes: DEFAULT_CHUNK_BYTES,
    uploadedChunks,
  });
});

// Step 2: Upload a single 4MB chunk (fast, resumable, well under proxy body limits)
apiRouter.put(
  '/videos/upload/chunk/:uploadId/:chunkIndex',
  requireAuth,
  express.raw({ type: ['video/*', 'application/octet-stream'], limit: '8mb' }),
  async (req: AuthRequest, res: Response) => {
    const user = req.dbUser!;
    const uploadId = String(req.params.uploadId || '');
    const chunkIndex = Number(req.params.chunkIndex);
    if (
      !/^[a-zA-Z0-9-]{8,64}$/.test(uploadId) ||
      !Number.isInteger(chunkIndex) ||
      chunkIndex < 0 ||
      chunkIndex > 150
    ) {
      return res.status(400).json({ error: 'Invalid chunk reference.' });
    }
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      return res.status(400).json({ error: 'Empty chunk payload.' });
    }

    const chunkDir = path.resolve(VIDEO_CHUNKS_DIR, uploadId);
    const chunkPath = path.resolve(chunkDir, `${chunkIndex}.part`);
    if (
      !chunkDir.startsWith(VIDEO_CHUNKS_DIR + path.sep) ||
      !chunkPath.startsWith(chunkDir + path.sep)
    ) {
      return res.status(400).json({ error: 'Invalid upload path.' });
    }
    const ownerFile = path.resolve(chunkDir, '.owner');
    if (!fs.existsSync(ownerFile)) {
      return res.status(404).json({ error: 'Upload session not found. Please start upload again.' });
    }
    const ownerId = Number(fs.readFileSync(ownerFile, 'utf8').trim());
    if (ownerId !== user.id && user.role !== 'admin') {
      return res.status(403).json({ error: 'You do not own this upload session.' });
    }
    try {
      await fs.promises.writeFile(chunkPath, buf);
      res.json({ ok: true, chunkIndex, bytesWritten: buf.length });
    } catch (err) {
      const e = err as Error;
      await recordUploadLog({
        userId: user.id,
        isGuest: Boolean(user.isGuest),
        fileSize: buf.length,
        mimeType: String(req.headers['content-type'] || 'application/octet-stream'),
        endpoint: '/api/videos/upload/chunk',
        httpStatus: 500,
        reason: e.message || 'Chunk write failed',
        stack: e.stack?.slice(0, 500),
        uploadId,
      });
      res.status(500).json({ error: 'Failed to store video chunk.' });
    }
  }
);

// Step 3: Assemble chunks, return immediately, transcode 720p/480p/poster asynchronously
apiRouter.post('/videos/upload/complete/:uploadId', requireAuth, async (req: AuthRequest, res: Response) => {
  const user = req.dbUser!;
  const uploadId = String(req.params.uploadId || '');
  const { totalChunks, fileSize, mimeType } = req.body ?? {};
  const count = Number(totalChunks || 0);
  if (
    !/^[a-zA-Z0-9-]{8,64}$/.test(uploadId) ||
    !Number.isInteger(count) ||
    count <= 0 ||
    count > 150
  ) {
    return res.status(400).json({ error: 'Invalid upload completion request.' });
  }

  const chunkDir = path.resolve(VIDEO_CHUNKS_DIR, uploadId);
  if (!chunkDir.startsWith(VIDEO_CHUNKS_DIR + path.sep) || !fs.existsSync(chunkDir)) {
    return res.status(404).json({ error: 'Upload session expired. Please retry.' });
  }
  const ownerFile = path.resolve(chunkDir, '.owner');
  if (!fs.existsSync(ownerFile)) {
    return res.status(403).json({ error: 'Upload session ownership could not be verified.' });
  }
  const ownerId = Number(fs.readFileSync(ownerFile, 'utf8').trim());
  if (ownerId !== user.id && user.role !== 'admin') {
    return res.status(403).json({ error: 'You do not own this upload session.' });
  }
  const cleanMime = String(mimeType || 'video/mp4').split(';')[0].trim().toLowerCase().slice(0, 80);
  if (!ALLOWED_VIDEO_UPLOAD_MIMES.has(cleanMime)) {
    return res.status(400).json({ error: 'Please upload an MP4, MOV, or WebM video file.', code: 'INVALID_MIME' });
  }

  const lockPath = path.resolve(chunkDir, '.finalizing');
  let lockFd: number | null = null;
  try {
    lockFd = fs.openSync(lockPath, 'wx');
    fs.writeFileSync(lockFd, `${process.pid}:${Date.now()}`, 'utf8');
  } catch (lockErr: any) {
    if (lockErr?.code === 'EEXIST') {
      return res.status(409).json({
        error: 'This upload is already being finalized. Please wait a moment.',
        code: 'ALREADY_FINALIZING',
      });
    }
    return res.status(500).json({ error: 'Unable to lock upload session for assembly.' });
  }

  try {
    fs.mkdirSync(VIDEO_UPLOAD_DIR, { recursive: true });
    // Read first chunk header to verify real video container magic bytes
    const firstPath = path.resolve(chunkDir, '0.part');
    if (!fs.existsSync(firstPath)) {
      return res.status(400).json({ error: 'Missing first chunk. Please retry.' });
    }
    const headerBuf = await fs.promises.readFile(firstPath);
    const realExt = detectRealVideoExt(headerBuf);
    if (!realExt) {
      await recordUploadLog({
        userId: user.id,
        isGuest: Boolean(user.isGuest),
        fileSize: Number(fileSize || 0),
        mimeType: String(mimeType || 'unknown'),
        endpoint: '/api/videos/upload/complete',
        httpStatus: 400,
        reason: 'Invalid container magic bytes',
        uploadId,
      });
      return res.status(400).json({ error: 'Please pick a real MP4, MOV, or WebM video.' });
    }

    const baseId = crypto.randomUUID();
    const rawFilename = `${baseId}-raw${realExt}`;
    const out720Name = `${baseId}.mp4`;
    const out480Name = `${baseId}-480.mp4`;
    const posterName = `${baseId}-poster.jpg`;
    const rawPath = path.resolve(VIDEO_UPLOAD_DIR, rawFilename);

    let assembledBytes = 0;
    const writeStream = fs.createWriteStream(rawPath);
    for (let i = 0; i < count; i++) {
      const partPath = path.resolve(chunkDir, `${i}.part`);
      if (!fs.existsSync(partPath)) {
        writeStream.destroy();
        await fs.promises.rm(rawPath, { force: true }).catch(() => {});
        return res.status(409).json({
          error: `Missing chunk ${i + 1}. Tap Retry to resume.`,
          missingChunk: i,
        });
      }
      const chunkBuf = await fs.promises.readFile(partPath);
      assembledBytes += chunkBuf.length;
      if (assembledBytes > MAX_VIDEO_BYTES) {
        writeStream.destroy();
        await fs.promises.rm(rawPath, { force: true }).catch(() => {});
        await fs.promises.rm(chunkDir, { recursive: true, force: true }).catch(() => {});
        return res.status(413).json({ error: 'Assembled video exceeds the 500MB limit.' });
      }
      await new Promise<void>((resolve, reject) => {
        writeStream.write(chunkBuf, (err) => (err ? reject(err) : resolve()));
      });
    }
    await new Promise<void>((resolve, reject) => {
      writeStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
    });

    // Record durable server-side uploader ownership marker (fail closed if write fails).
    try {
      await fs.promises.writeFile(
        path.resolve(VIDEO_UPLOAD_DIR, `${baseId}.owner`),
        JSON.stringify({ userId: user.id, baseId, createdAt: new Date().toISOString() }),
        'utf8'
      );
    } catch {
      await fs.promises.rm(rawPath, { force: true }).catch(() => {});
      return res.status(500).json({ error: 'Could not record video ownership. Please retry upload.' });
    }

    // Clean up temporary chunks immediately
    await fs.promises.rm(chunkDir, { recursive: true, force: true }).catch(() => {});

    await recordUploadLog({
      userId: user.id,
      isGuest: Boolean(user.isGuest),
      fileSize: Number(fileSize || 0),
      mimeType: String(mimeType || 'video/mp4'),
      endpoint: '/api/videos/upload/complete',
      httpStatus: 201,
      reason: 'Assembled OK, queued async 720p/480p encode',
      uploadId,
    });

    // Kick off async background FFmpeg transcoding (never blocks HTTP response!)
    setImmediate(() => {
      void transcodeVideoInBackground({
        baseId,
        rawPath,
        rawFilename,
        out720Name,
        out480Name,
        posterName,
        userId: user.id,
      });
    });

    res.status(201).json({
      videoUrl: `/api/videos/media/${rawFilename}`,
      targetUrl720: `/api/videos/media/${out720Name}`,
      dataSaverUrl: `/api/videos/media/${out480Name}`,
      posterUrl: `/api/videos/media/${posterName}`,
      processingStatus: 'processing',
      uploadId: baseId,
    });
  } catch (err) {
    const e = err as Error;
    await recordUploadLog({
      userId: user.id,
      isGuest: Boolean(user.isGuest),
      fileSize: Number(fileSize || 0),
      mimeType: String(mimeType || 'unknown'),
      endpoint: '/api/videos/upload/complete',
      httpStatus: 500,
      reason: e.message || 'Assembly error',
      stack: e.stack?.slice(0, 500),
      uploadId,
    });
    res.status(500).json({ error: 'Server error assembling video. Tap Retry to resume.' });
  } finally {
    if (lockFd !== null) {
      try {
        fs.closeSync(lockFd);
      } catch {
        // Ignore close failure
      }
    }
    if (fs.existsSync(lockPath)) {
      await fs.promises.rm(lockPath, { force: true }).catch(() => {});
    }
  }
});

// Legacy single-shot endpoint (small files only, async encode)
apiRouter.post(
  '/videos/upload',
  requireAuth,
  express.raw({ type: ['video/*', 'application/octet-stream'], limit: '30mb' }),
  async (req: AuthRequest, res: Response) => {
    const user = req.dbUser!;
    try {
      const contentMime = String(req.headers['content-type'] || 'application/octet-stream')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const buf = req.body;
      const check = validateUploadedFile({
        category: 'video',
        declaredMime: contentMime,
        buffer: buf,
        maxBytes: 30 * 1024 * 1024,
      });
      if (!check.ok) {
        recordOperationalEvent(
          'upload_rejected',
          `Rejected video upload: ${check.code}`,
          { code: check.code, mime: contentMime },
          (req as any).requestId
        );
        return res.status(400).json({ error: check.error, code: check.code });
      }
      const realExt = check.ext;
      fs.mkdirSync(VIDEO_UPLOAD_DIR, { recursive: true });
      const baseId = crypto.randomUUID();
      const rawFilename = `${baseId}-raw${realExt}`;
      const out720Name = `${baseId}.mp4`;
      const out480Name = `${baseId}-480.mp4`;
      const posterName = `${baseId}-poster.jpg`;
      const rawPath = path.resolve(VIDEO_UPLOAD_DIR, rawFilename);
      await fs.promises.writeFile(rawPath, buf);
      try {
        await fs.promises.writeFile(
          path.resolve(VIDEO_UPLOAD_DIR, `${baseId}.owner`),
          JSON.stringify({ userId: user.id, baseId, createdAt: new Date().toISOString() }),
          'utf8'
        );
      } catch {
        await fs.promises.rm(rawPath, { force: true }).catch(() => {});
        return res.status(500).json({ error: 'Could not record video ownership. Please retry upload.' });
      }

      setImmediate(() => {
        void transcodeVideoInBackground({
          baseId,
          rawPath,
          rawFilename,
          out720Name,
          out480Name,
          posterName,
          userId: user.id,
        });
      });

      res.status(201).json({
        videoUrl: `/api/videos/media/${rawFilename}`,
        targetUrl720: `/api/videos/media/${out720Name}`,
        dataSaverUrl: `/api/videos/media/${out480Name}`,
        posterUrl: `/api/videos/media/${posterName}`,
        processingStatus: 'processing',
      });
    } catch (error) {
      const e = error as Error;
      await recordUploadLog({
        userId: user.id,
        isGuest: Boolean(user.isGuest),
        fileSize: Buffer.isBuffer(req.body) ? req.body.length : 0,
        mimeType: String(req.headers['content-type'] || 'unknown'),
        endpoint: '/api/videos/upload',
        httpStatus: 500,
        reason: e.message || 'Upload failed',
        stack: e.stack?.slice(0, 500),
      });
      res.status(500).json({ error: 'Failed to store uploaded video.' });
    }
  }
);

apiRouter.get('/videos/media/:filename', async (req: Request, res: Response) => {
  const rawName = String(req.params.filename || '');
  const safeName = path.basename(rawName);
  if (
    safeName !== rawName ||
    !/^[a-zA-Z0-9._-]+$/.test(safeName) ||
    !/\.(mp4|mov|webm|jpg)$/i.test(safeName)
  ) {
    return res.status(400).json({ error: 'Invalid filename.' });
  }
  const targetPath = path.resolve(VIDEO_UPLOAD_DIR, safeName);
  if (!targetPath.startsWith(VIDEO_UPLOAD_DIR + path.sep) || !fs.existsSync(targetPath)) {
    return res.status(404).json({ error: 'Video not found.' });
  }

  // Gate paid and unpublished reel videos behind server-verified ownership/purchase across ALL variants (Claude H1)
  try {
    const canonicalName = safeName
      .replace(/-480\.mp4$/i, '.mp4')
      .replace(/-poster\.jpg$/i, '.mp4');
    const baseId = extractLocalVideoBaseId(safeName);
    const variantUrls = Array.from(
      new Set([
        `/api/videos/media/${canonicalName}`,
        ...localVideoVariantUrls(baseId, safeName),
      ])
    );
    const matchingVideos = await db
      .select()
      .from(videos)
      .where(inArray(videos.videoUrl, variantUrls));

    if (matchingVideos.length === 0) {
      // Unpublished local upload: allow preview only for its recorded uploader or admin.
      const resolvedUser = await resolveOptionalAuthUser(req);
      if (!resolvedUser) {
        return res.status(401).json({ error: 'Sign in to preview your uploaded video.' });
      }
      const ownerId = readLocalVideoOwnerId(baseId);
      if (resolvedUser.role !== 'admin' && ownerId !== resolvedUser.id) {
        return res.status(403).json({ error: 'You do not have access to this uploaded file.' });
      }
    }

    const paidRows = matchingVideos.filter((v) => v.forSale && Number(v.priceUsd) > 0);
    if (paidRows.length > 0) {
      const resolvedUser = await resolveOptionalAuthUser(req);
      if (!resolvedUser) {
        return res.status(401).json({ error: 'Sign in and unlock this reel to watch.' });
      }
      const requestedVideoIdRaw = req.query.videoId;
      let targetPaidRows = paidRows;
      if (requestedVideoIdRaw !== undefined && requestedVideoIdRaw !== '') {
        const requestedVideoId = Number(requestedVideoIdRaw);
        if (!Number.isInteger(requestedVideoId) || requestedVideoId <= 0) {
          return res.status(400).json({ error: 'Invalid video reference.' });
        }
        const specific = paidRows.find((v) => v.id === requestedVideoId);
        if (!specific) {
          return res.status(403).json({ error: 'This media file does not belong to the requested listing.' });
        }
        targetPaidRows = [specific];
      }
      const isAuthorizedOwnerOrAdmin =
        resolvedUser.role === 'admin' || targetPaidRows.every((v) => resolvedUser.id === v.sellerUserId);
      if (!isAuthorizedOwnerOrAdmin) {
        const paidIds = targetPaidRows.map((v) => v.id);
        const [paid] = await db
          .select({ id: videoSales.id })
          .from(videoSales)
          .where(
            and(
              inArray(videoSales.videoId, paidIds),
              eq(videoSales.buyerUserId, resolvedUser.id),
              eq(videoSales.status, 'paid')
            )
          )
          .limit(1);
        if (!paid) {
          return res.status(403).json({ error: 'Unlock this paid reel before streaming.' });
        }
      }
    }
  } catch {
    return res.status(500).json({ error: 'Could not verify video access.' });
  }

  // Support Data Saver ?q=480p automatic smaller stream selection
  let servedPath = targetPath;
  if (req.query.q === '480p' && safeName.endsWith('.mp4') && !safeName.endsWith('-480.mp4')) {
    const saverCandidate = path.resolve(VIDEO_UPLOAD_DIR, safeName.replace(/\.mp4$/i, '-480.mp4'));
    if (saverCandidate.startsWith(VIDEO_UPLOAD_DIR + path.sep) && fs.existsSync(saverCandidate)) {
      servedPath = saverCandidate;
    }
  }

  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(servedPath);
});

apiRouter.get('/videos', async (req: AuthRequest, res: Response) => {
  try {
    const allVideos = await withDbRetry(() =>
      db
        .select()
        .from(videos)
        .where(ne(videos.status, 'hidden'))
        .orderBy(desc(videos.createdAt))
    );

    const [orphanSetting] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'orphan_fund_total_usd'))
      .limit(1);

    const allLikes = await db.select().from(videoLikes);
    const allComments = await db
      .select()
      .from(videoComments)
      .orderBy(desc(videoComments.createdAt))
      .limit(250);

    const likesCountByVideo: Record<number, number> = {};
    for (const lk of allLikes) {
      likesCountByVideo[lk.videoId] = (likesCountByVideo[lk.videoId] || 0) + 1;
    }

    const commentsByVideo: Record<number, Array<{ id: number; authorName: string; text: string; createdAt: Date }>> = {};
    for (const cm of allComments) {
      if (!commentsByVideo[cm.videoId]) commentsByVideo[cm.videoId] = [];
      if (commentsByVideo[cm.videoId].length < 25) {
        commentsByVideo[cm.videoId].push({
          id: cm.id,
          authorName: cm.authorName,
          text: cm.text,
          createdAt: cm.createdAt,
        });
      }
    }

    let realBalanceUsd = 0;
    let purchasedVideoIds: number[] = [];
    let likedVideoIds: number[] = [];
    let mySales: any[] = [];

    // Optionally resolve current user via Bearer (local or Supabase) or cookie without rejecting public browsing
    const resolvedUser = await resolveOptionalAuthUser(req);
    if (resolvedUser) {
      realBalanceUsd = Number(resolvedUser.realBalanceUsd || 0);
      const paidRows = await db
        .select()
        .from(videoSales)
        .where(and(eq(videoSales.buyerUserId, resolvedUser.id), eq(videoSales.status, 'paid')));
      purchasedVideoIds = paidRows.map((r) => r.videoId);
      likedVideoIds = allLikes.filter((lk) => lk.userId === resolvedUser.id).map((lk) => lk.videoId);

      mySales = await db
        .select()
        .from(videoSales)
        .where(and(eq(videoSales.sellerUserId, resolvedUser.id), eq(videoSales.status, 'paid')))
        .orderBy(desc(videoSales.createdAt));
    }

    res.json({
      videos: allVideos
        .filter((v) => {
          const isOwner = Boolean(
            resolvedUser && (resolvedUser.id === v.sellerUserId || resolvedUser.role === 'admin')
          );
          if ((v.status === 'review_pending' || v.status === 'processing') && !isOwner) return false;
          return true;
        })
        .map((v) => {
          const isPaid = Boolean(v.forSale && Number(v.priceUsd) > 0);
          const isOwner = Boolean(
            resolvedUser && (resolvedUser.id === v.sellerUserId || resolvedUser.role === 'admin')
          );
          const isUnlocked = !isPaid || isOwner || purchasedVideoIds.includes(v.id);
          return {
            ...v,
            videoUrl: isUnlocked ? v.videoUrl : '', // Never expose raw paid video URL before purchase
            likesCount: likesCountByVideo[v.id] || 0,
            likedByMe: likedVideoIds.includes(v.id),
            comments: (commentsByVideo[v.id] || []).slice().reverse(),
          };
        }),
      realBalanceUsd,
      purchasedVideoIds,
      mySales,
      orphanFundUsd: Number((orphanSetting?.value as any)?.totalUsd || 0),
      paynowConfigured: Boolean(env.PAYNOW_INTEGRATION_ID && env.PAYNOW_INTEGRATION_KEY),
    });
  } catch (error) {
    if (isTransientDbConnectionError(error)) {
      return res.status(503).json({ error: 'Database is starting up. Please retry in a moment.', videos: [] });
    }
    console.error('Load videos error:', error);
    res.status(500).json({ error: 'Failed to load videos.' });
  }
});

apiRouter.post('/videos', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const { title, category, description, videoUrl, forSale, agreedToSell, priceUsd, processingStatus } = req.body ?? {};
    const wantsToSell = Boolean(forSale);
    const hasAgreed = Boolean(agreedToSell);
    const numericPrice = Number(priceUsd || 0);

    // Free reels: caption is OPTIONAL (can be empty!)
    // Exclusive reels: caption required (min 10 chars so buyer knows the value)
    const rawCaption = String(title || description || '').trim();
    if (wantsToSell && rawCaption.length < 10) {
      return res.status(400).json({ error: 'Exclusive reels need a caption of at least 10 characters.' });
    }
    const cleanTitle = (rawCaption || 'Untitled Reel').slice(0, 140);

    let cleanUrl = String(videoUrl || '').trim();
    if (!cleanUrl) {
      return res.status(400).json({ error: 'A valid video URL is required.' });
    }
    if (cleanUrl && !cleanUrl.startsWith('/api/videos/media/') && !cleanUrl.startsWith('https://')) {
      return res.status(400).json({ error: 'Invalid video URL.' });
    }

    // Claude H1: Prevent users from relisting another creator's uploaded video URL or variant.
    if (cleanUrl.startsWith('/api/videos/media/')) {
      const rawTail = cleanUrl.slice('/api/videos/media/'.length).split(/[?#]/)[0];
      const requestedFile = path.basename(rawTail);
      if (
        !requestedFile ||
        requestedFile !== rawTail ||
        !/^[a-zA-Z0-9._-]+$/.test(requestedFile) ||
        !/\.(mp4|mov|webm)$/i.test(requestedFile)
      ) {
        return res.status(400).json({ error: 'Invalid uploaded video filename.' });
      }
      const targetFile = path.resolve(VIDEO_UPLOAD_DIR, requestedFile);
      if (!targetFile.startsWith(VIDEO_UPLOAD_DIR + path.sep) || !fs.existsSync(targetFile)) {
        return res.status(404).json({ error: 'Uploaded video file was not found.' });
      }
      cleanUrl = `/api/videos/media/${requestedFile}`;
      const baseId = extractLocalVideoBaseId(requestedFile);
      const ownerId = readLocalVideoOwnerId(baseId);
      if (user.role !== 'admin' && ownerId !== user.id) {
        return res.status(403).json({ error: 'You can only publish videos that you uploaded.' });
      }
      const variantUrls = localVideoVariantUrls(baseId, requestedFile);
      const [existingVariantRow] = await db
        .select({ id: videos.id })
        .from(videos)
        .where(inArray(videos.videoUrl, variantUrls))
        .limit(1);
      if (existingVariantRow) {
        return res.status(409).json({ error: 'This video file has already been published.' });
      }
    } else {
      // External HTTPS URL: reject duplicate URLs (and duplicate Supabase Storage object paths).
      let parsedExternal: URL;
      try {
        parsedExternal = new URL(cleanUrl);
      } catch {
        return res.status(400).json({ error: 'Invalid video URL.' });
      }
      if (parsedExternal.protocol !== 'https:') {
        return res.status(400).json({ error: 'External video URLs must use HTTPS.' });
      }
      const [exactDup] = await db
        .select({ id: videos.id })
        .from(videos)
        .where(eq(videos.videoUrl, cleanUrl))
        .limit(1);
      if (exactDup) {
        return res.status(409).json({ error: 'This video URL has already been published.' });
      }
      const normalizedExternal = `${parsedExternal.origin}${parsedExternal.pathname}`;
      if (parsedExternal.pathname.includes('/storage/v1/object/')) {
        const [storageDup] = await db
          .select({ id: videos.id })
          .from(videos)
          .where(sql`split_part(${videos.videoUrl}, '?', 1) = ${normalizedExternal}`)
          .limit(1);
        if (storageDup) {
          return res.status(409).json({ error: 'This video file has already been published.' });
        }
      }
    }

    if (wantsToSell) {
      if (!hasAgreed) {
        return res.status(400).json({ error: 'You must agree to the creator selling terms before listing a paid reel.' });
      }
      if (!Number.isFinite(numericPrice) || numericPrice < 1 || numericPrice > 50) {
        return res.status(400).json({ error: 'Set a price between $1 and $50 USD.' });
      }
    }

    // Backend moderation/safety stays invisible on free uploads
    const combinedText = `${rawCaption} ${String(description || '')}`.toLowerCase();
    const childFlag = /\b(child porn|minor sex|underage|csam|exploit child)\b/i.test(combinedText);
    const copyrightFlag = /\b(full movie download|pirated|leaked film|stolen clip)\b/i.test(combinedText);
    const watermarkFlag = /\b(tiktok watermark|capcut watermark|shutterstock|getty)\b/i.test(combinedText);
    const flagged = childFlag || copyrightFlag || watermarkFlag;

    const status =
      processingStatus === 'processing'
        ? 'processing'
        : wantsToSell || flagged
          ? 'review_pending'
          : 'free';

    const [created] = await db
      .insert(videos)
      .values({
        sellerUserId: user.id,
        creatorName: user.displayName || 'Vusani Creator',
        creatorCity: user.city || 'Harare',
        title: cleanTitle,
        category: String(category || 'Business').slice(0, 60),
        description: String(description || rawCaption).slice(0, 500),
        videoUrl: cleanUrl,
        priceUsd: wantsToSell ? Number(numericPrice.toFixed(2)) : 0,
        forSale: wantsToSell,
        agreedToSell: wantsToSell ? hasAgreed : false,
        status,
        views: 0,
        sales: 0,
      })
      .returning();

    res.status(201).json({
      video: created,
      moderationStatus: status === 'processing' ? 'processing' : status === 'review_pending' ? 'review_pending' : 'live',
      moderationReasons: flagged ? ['Safety review queued'] : wantsToSell ? ['Exclusive check before sale'] : [],
      flags: { childFlag, copyrightFlag, watermarkFlag },
    });
  } catch (error: any) {
    if (error?.code === '23505' || error?.cause?.code === '23505') {
      return res.status(409).json({ error: 'This video file has already been published.' });
    }
    console.error('Create video listing error:', error);
    res.status(500).json({ error: 'Failed to publish video.' });
  }
});

apiRouter.post('/videos/:id/view', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid video ID.' });
    }
    const [updated] = await db
      .update(videos)
      .set({ views: sql`${videos.views} + 1` })
      .where(eq(videos.id, id))
      .returning({ id: videos.id, views: videos.views });
    if (!updated) return res.status(404).json({ error: 'Video not found.' });
    // Watching is FREE and earns $0 / 0 credits
    res.json({ views: updated.views, earnedUsd: 0 });
  } catch (error) {
    console.error('View increment error:', error);
    res.status(500).json({ error: 'Failed to update view count.' });
  }
});

apiRouter.post('/paynow', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const buyer = req.dbUser!;
    const { videoId, phone, method } = req.body ?? {};
    const parsedVideoId = Number(videoId);
    if (!Number.isInteger(parsedVideoId) || parsedVideoId <= 0) {
      return res.status(400).json({ success: false, error: 'Valid videoId is required.' });
    }

    const [video] = await db.select().from(videos).where(eq(videos.id, parsedVideoId)).limit(1);
    if (!video || !video.forSale || video.priceUsd < 1) {
      return res.status(400).json({ success: false, error: 'This video is not listed for paid purchase.' });
    }
    if (video.sellerUserId === buyer.id) {
      return res.status(400).json({ success: false, error: 'You cannot purchase your own video.' });
    }

    const integrationId = env.PAYNOW_INTEGRATION_ID;
    const integrationKey = env.PAYNOW_INTEGRATION_KEY;
    if (!integrationId || !integrationKey) {
      return res.status(400).json({
        success: false,
        error: 'Payment failed — Paynow merchant keys (PAYNOW_INTEGRATION_ID & PAYNOW_INTEGRATION_KEY) are not configured on the server. No money moved.',
      });
    }

    const payMethod = ['ecocash', 'onemoney', 'innbucks', 'paynow'].includes(String(method))
      ? String(method)
      : 'ecocash';
    const cleanPhone = String(phone || '').replace(/[^\d+]/g, '').slice(0, 20);
    if (payMethod !== 'paynow' && cleanPhone.length < 9) {
      return res.status(400).json({
        success: false,
        error: 'Enter a valid Zimbabwe mobile number (e.g. 0771234567) for EcoCash/OneMoney payment.',
      });
    }

    const price = Number(video.priceUsd.toFixed(2));
    const sellerEarnings = Number((price * 0.9).toFixed(2));
    const orphanShare = Number((price - sellerEarnings).toFixed(2));
    const reference = `VUSVID-${video.id}-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const baseAppUrl = env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const returnUrl = env.PAYNOW_RETURN_URL || `${baseAppUrl}/#/reels`;
    const resultUrl = `${baseAppUrl}/api/paynow/result`;

    const isMobileExpress = payMethod === 'ecocash' || payMethod === 'onemoney' || payMethod === 'innbucks';
    const endpoint = isMobileExpress
      ? 'https://www.paynow.co.zw/interface/remotetransaction'
      : 'https://www.paynow.co.zw/interface/initiatetransaction';

    const payloadFields: Record<string, string> = {
      id: integrationId,
      reference,
      amount: price.toFixed(2),
      additionalinfo: `Vusani Video: ${video.title.slice(0, 80)}`,
      returnurl: returnUrl,
      resulturl: resultUrl,
      authemail: buyer.email.includes('@') ? buyer.email : 'buyer@vusani.local',
      status: 'Message',
      ...(isMobileExpress ? { phone: cleanPhone, method: payMethod } : {}),
    };
    // Create pending video sale BEFORE contacting Paynow so fast callbacks find the record.
    const [pendingSale] = await db
      .insert(videoSales)
      .values({
        videoId: video.id,
        buyerUserId: buyer.id,
        sellerUserId: video.sellerUserId,
        reference,
        method: payMethod,
        phone: cleanPhone,
        amountUsd: price,
        sellerEarningsUsd: sellerEarnings,
        orphanShareUsd: orphanShare,
        pollUrl: '',
        status: 'pending',
      })
      .returning();

    if (!pendingSale) {
      return res.status(500).json({
        success: false,
        error: 'Unable to create payment order.',
      });
    }

    const hash = signPaynowFields(payloadFields, integrationKey);
    const bodyParams = new URLSearchParams({ ...payloadFields, hash });

    let parsed: Record<string, string>;
    try {
      const pnRes = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: bodyParams.toString(),
        signal: AbortSignal.timeout(15000),
      });
      const rawText = await pnRes.text();
      parsed = parsePaynowFormResponse(rawText);
    } catch (fetchErr) {
      // Ambiguous network error or timeout: keep order pending for reconciliation.
      console.error('Paynow video initiation ambiguous failure (kept pending):', fetchErr);
      return res.status(504).json({
        success: false,
        status: 'pending_reconciliation',
        reference,
        error: 'Paynow response timed out or was ambiguous. Your order remains pending for reconciliation.',
      });
    }

    if ((parsed.status || '').toLowerCase() !== 'ok') {
      await db
        .update(videoSales)
        .set({ status: 'failed' })
        .where(and(eq(videoSales.reference, reference), eq(videoSales.status, 'pending')));
      return res.status(400).json({
        success: false,
        error: parsed.error || 'Payment failed - Paynow rejected transaction. No money moved.',
      });
    }

    if (!parsed.pollurl || !parseSafePaynowPollUrl(parsed.pollurl)) {
      await db
        .update(videoSales)
        .set({ status: 'failed' })
        .where(and(eq(videoSales.reference, reference), eq(videoSales.status, 'pending')));
      return res.status(502).json({
        success: false,
        error: 'Paynow did not return a valid polling URL.',
      });
    }

    await db
      .update(videoSales)
      .set({ pollUrl: parsed.pollurl })
      .where(and(eq(videoSales.reference, reference), eq(videoSales.status, 'pending')));

    res.json({
      success: true,
      status: 'pending_confirmation',
      reference,
      pollUrl: parsed.pollurl,
      browserUrl: parsed.browserurl ? parseSafePaynowPollUrl(parsed.browserurl)?.toString() || null : null,
      instructions: parsed.instructions || `Approve the $${price.toFixed(2)} prompt on your phone, then click Check Payment Status.`,
    });
  } catch (error) {
    console.error('Paynow video payment error:', error);
    res.status(500).json({ success: false, error: 'Payment failed - no money moved.' });
  }
});

apiRouter.post('/paynow/poll', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const buyer = req.dbUser!;
    const reference = String(req.body?.reference || '').trim();
    if (!isValidPaymentReference(reference)) {
      return res.status(400).json({ paid: false, error: 'Valid transaction reference is required.' });
    }

    const [sale] = await db
      .select()
      .from(videoSales)
      .where(and(eq(videoSales.reference, reference), eq(videoSales.buyerUserId, buyer.id)))
      .limit(1);

    if (!sale) {
      return res.status(404).json({ paid: false, error: 'Payment record not found.' });
    }
    if (sale.status === 'paid') {
      return res.json({ paid: true, status: 'paid', sellerEarningsUsd: sale.sellerEarningsUsd });
    }
    if (!sale.pollUrl) {
      return res.json({ paid: false, status: sale.status });
    }

    // Strict SSRF check on pollUrl: HTTPS only on paynow.co.zw or its subdomains
    const parsedPoll = parseSafePaynowPollUrl(sale.pollUrl);
    if (!parsedPoll) {
      return res.status(400).json({ paid: false, error: 'Invalid Paynow poll host.' });
    }

    const pollRes = await fetch(parsedPoll.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(15000),
    });
    const rawPoll = await pollRes.text();
    const fields = parsePaynowFormResponse(rawPoll);
    const pnStatus = (fields.status || '').toLowerCase();

    if (pnStatus === 'awaiting delivery') {
      return res.json({
        paid: false,
        status: 'awaiting_delivery',
        message: 'Payment is awaiting final confirmation.',
      });
    }

    if (pnStatus === 'paid') {
      const key = env.PAYNOW_INTEGRATION_KEY;
      if (!key || !verifyPaynowSignature(fields, key)) {
        return res.status(502).json({
          paid: false,
          error: 'Paynow response signature verification failed.',
        });
      }
      if (!verifyExactUsdAmount(fields.amount, sale.amountUsd)) {
        return res.status(409).json({
          paid: false,
          status: 'amount_mismatch',
          error: 'Payment amount does not match the order.',
        });
      }
      const result = await settlePaidVideoSale(sale.reference, Number(fields.amount));
      if (
        result.outcome === 'amount_mismatch' ||
        result.outcome === 'not_found' ||
        result.outcome === 'not_pending'
      ) {
        return res.status(409).json({
          paid: false,
          status: result.outcome,
        });
      }
      return res.json({
        paid: true,
        status: 'paid',
        duplicate: result.outcome === 'already_paid',
        sellerEarningsUsd: sale.sellerEarningsUsd,
        message: `Payment verified! Seller earned $${sale.sellerEarningsUsd.toFixed(2)} (90%) and $${sale.orphanShareUsd.toFixed(2)} (10%) went to Vusani Orphans.`,
      });
    }

    if (pnStatus === 'cancelled' || pnStatus === 'failed') {
      await db
        .update(videoSales)
        .set({ status: 'failed' })
        .where(and(eq(videoSales.id, sale.id), eq(videoSales.status, 'pending')));
      return res.json({ paid: false, status: 'failed', error: 'Payment cancelled or failed - no money moved.' });
    }

    res.json({ paid: false, status: fields.status || 'pending' });
  } catch (error) {
    console.error('Paynow poll error:', error);
    res.status(500).json({ paid: false, error: 'Failed to verify Paynow status.' });
  }
});

apiRouter.post('/paynow/result', express.urlencoded({ extended: false }), async (req: Request, res: Response) => {
  try {
    const key = env.PAYNOW_INTEGRATION_KEY;
    if (!key) return res.status(400).send('Paynow not configured');

    const body = (req.body || {}) as Record<string, string>;
    if (!verifyPaynowSignature(body, key)) {
      return res.status(401).send('Invalid signature');
    }

    const reference = String(body.reference || '').trim();
    const status = String(body.status || '').trim().toLowerCase();
    if (!isValidPaymentReference(reference)) {
      return res.status(400).send('Invalid reference');
    }

    if (status === 'awaiting delivery') {
      return res.send('Payment pending final confirmation.');
    }

    // Do not credit funds for "awaiting delivery"; require final "paid" status.
    if (isPaynowPaidStatus(status)) {
      const callbackCurrency = String(body.currency || '').trim().toUpperCase();
      if (callbackCurrency && callbackCurrency !== 'USD') {
        return res.status(400).send('Invalid payment currency.');
      }
      const paidAmountUsd = Number(body.amount);
      if (body.amount === undefined || !Number.isFinite(paidAmountUsd) || paidAmountUsd <= 0) {
        return res.status(400).send('Missing or invalid payment amount.');
      }

      if (reference.startsWith('VUSANI-')) {
        const result = await settleMukandoContribution({
          reference,
          paidAmountUsd,
          providerStatus: status,
          rawPayload: body,
        });
        if (result.outcome === 'amount_mismatch' || result.outcome === 'not_found') {
          return res.status(400).send('Payment verification failed');
        }
        return res.send('OK');
      }
      if (reference.startsWith('VUSTUT-')) {
        const result = await settlePaidTutorialSale(reference, paidAmountUsd);
        if (result.outcome === 'amount_mismatch' || result.outcome === 'not_found') {
          return res.status(400).send('Tutorial payment verification failed.');
        }
        return res.send('OK');
      }
      if (reference.startsWith('VUSVID-')) {
        const result = await settlePaidVideoSale(reference, paidAmountUsd);
        if (result.outcome === 'amount_mismatch' || result.outcome === 'not_found') {
          return res.status(400).send('Video payment verification failed.');
        }
        return res.send('OK');
      }
      return res.status(404).send('Unknown payment reference.');
    }

    if (status === 'cancelled' || status === 'failed') {
      if (reference.startsWith('VUSVID-')) {
        await db
          .update(videoSales)
          .set({ status: 'failed' })
          .where(and(eq(videoSales.reference, reference), eq(videoSales.status, 'pending')));
      } else if (reference.startsWith('VUSTUT-')) {
        await db
          .update(tutorialSales)
          .set({ status: 'failed' })
          .where(and(eq(tutorialSales.reference, reference), eq(tutorialSales.status, 'pending')));
      } else if (reference.startsWith('VUSANI-')) {
        await settleMukandoContribution({
          reference,
          providerStatus: status,
          rawPayload: body,
        });
      }
      return res.send('OK');
    }

    res.send('Payment not settled');
  } catch (error) {
    console.error('Paynow result callback error:', error);
    res.status(500).send('Error');
  }
});

// Toggle real video like (persisted in video_likes)
apiRouter.post('/videos/:id/like', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const videoId = Number(req.params.id);
    if (!Number.isInteger(videoId) || videoId <= 0) {
      return res.status(400).json({ error: 'Invalid video ID.' });
    }

    const [vid] = await db.select({ id: videos.id }).from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!vid) return res.status(404).json({ error: 'Video not found.' });

    const [existing] = await db
      .select()
      .from(videoLikes)
      .where(and(eq(videoLikes.videoId, videoId), eq(videoLikes.userId, user.id)))
      .limit(1);

    let liked = false;
    if (existing) {
      await db.delete(videoLikes).where(eq(videoLikes.id, existing.id));
      liked = false;
    } else {
      await db.insert(videoLikes).values({ videoId, userId: user.id }).onConflictDoNothing();
      liked = true;
    }

    const rows = await db.select({ id: videoLikes.id }).from(videoLikes).where(eq(videoLikes.videoId, videoId));
    res.json({ liked, likesCount: rows.length });
  } catch (error) {
    console.error('Toggle video like error:', error);
    res.status(500).json({ error: 'Failed to update like.' });
  }
});

// Post real video comment (persisted in video_comments)
apiRouter.post('/videos/:id/comments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const videoId = Number(req.params.id);
    if (!Number.isInteger(videoId) || videoId <= 0) {
      return res.status(400).json({ error: 'Invalid video ID.' });
    }

    const cleanText = String(req.body?.text || '').trim().slice(0, 400);
    if (!cleanText) {
      return res.status(400).json({ error: 'Comment text cannot be empty.' });
    }

    const [vid] = await db
      .select({ id: videos.id, status: videos.status, sellerUserId: videos.sellerUserId })
      .from(videos)
      .where(eq(videos.id, videoId))
      .limit(1);
    if (!vid) return res.status(404).json({ error: 'Video not found.' });
    if (
      ['hidden', 'review_pending', 'processing'].includes(vid.status) &&
      user.role !== 'admin' &&
      vid.sellerUserId !== user.id
    ) {
      return res.status(403).json({ error: 'Comments are unavailable for this video.' });
    }

    const [created] = await db
      .insert(videoComments)
      .values({
        videoId,
        userId: user.id,
        authorName: user.displayName || 'Vusani Member',
        text: cleanText,
      })
      .returning();

    res.status(201).json({
      comment: {
        id: created.id,
        authorName: created.authorName,
        text: created.text,
        createdAt: created.createdAt,
      },
    });
  } catch (error) {
    console.error('Post comment error:', error);
    res.status(500).json({ error: 'Failed to post comment.' });
  }
});

// Real Wallet & EcoCash Withdrawal routes
apiRouter.get('/wallet', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const [freshUser] = await db
      .select({ realBalanceUsd: users.realBalanceUsd })
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);

    const history = await db
      .select()
      .from(withdrawals)
      .where(eq(withdrawals.userId, user.id))
      .orderBy(desc(withdrawals.createdAt));

    const [orphanSetting] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'orphan_fund_total_usd'))
      .limit(1);

    res.json({
      realBalanceUsd: Number(freshUser?.realBalanceUsd || 0),
      withdrawals: history,
      orphanFundUsd: Number((orphanSetting?.value as any)?.totalUsd || 0),
    });
  } catch (error) {
    console.error('Load wallet error:', error);
    res.status(500).json({ error: 'Failed to load wallet.' });
  }
});

// Immutable financial ledger history (personal earnings, withdrawal holds & refunds)
apiRouter.get('/wallet/financial-ledger', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    const rows = await db
      .select({
        id: financialLedger.id,
        reference: financialLedger.reference,
        entryType: financialLedger.entryType,
        direction: financialLedger.direction,
        amountCents: financialLedger.amountCents,
        currency: financialLedger.currency,
        description: financialLedger.description,
        createdAt: financialLedger.createdAt,
      })
      .from(financialLedger)
      .where(eq(financialLedger.userId, userId))
      .orderBy(desc(financialLedger.createdAt))
      .limit(100);

    const aggRes = await db.execute(sql`
      SELECT COALESCE(
        SUM(CASE WHEN direction = 'credit' THEN amount_cents ELSE -amount_cents END),
        0
      ) AS balance_cents
      FROM financial_ledger
      WHERE user_id = ${userId}
    `);
    const balanceCents = Number((aggRes.rows?.[0] as any)?.balance_cents || 0);

    return res.json({
      readOnly: true,
      ledgerBalanceUsd: Number((balanceCents / 100).toFixed(2)),
      transactions: rows.map((row) => ({
        ...row,
        amountUsd: Number((row.amountCents / 100).toFixed(2)),
      })),
    });
  } catch (error) {
    console.error('Financial ledger error:', error);
    return res.status(500).json({ error: 'Unable to load transaction history.' });
  }
});

// Server-side Wallet & Credits Reconciliation (read-only)
apiRouter.get('/wallet/reconciliation', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const [freshUser, paidVidSales, paidTutSales, userWithdrawals, recentCredits, ledgerAgg] = await Promise.all([
      db.select({ realBalanceUsd: users.realBalanceUsd, aiCredits: users.aiCredits }).from(users).where(eq(users.id, user.id)).limit(1),
      db.select().from(videoSales).where(and(eq(videoSales.sellerUserId, user.id), eq(videoSales.status, 'paid'))).orderBy(desc(videoSales.createdAt)),
      db.select().from(tutorialSales).where(and(eq(tutorialSales.sellerUserId, user.id), eq(tutorialSales.status, 'paid'))).orderBy(desc(tutorialSales.createdAt)),
      db.select().from(withdrawals).where(eq(withdrawals.userId, user.id)).orderBy(desc(withdrawals.createdAt)),
      db.select().from(creditEvents).where(eq(creditEvents.userId, user.id)).orderBy(desc(creditEvents.createdAt)).limit(50),
      db.execute(sql`
        SELECT
          COUNT(*)::int AS entry_count,
          COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_cents ELSE -amount_cents END), 0)::bigint AS balance_cents
        FROM financial_ledger
        WHERE user_id = ${user.id}
      `),
    ]);

    const videoEarnedUsd = Number(paidVidSales.reduce((s, r) => s + Number(r.sellerEarningsUsd || 0), 0).toFixed(2));
    const tutorialEarnedUsd = Number(paidTutSales.reduce((s, r) => s + Number(r.sellerEarningsUsd || 0), 0).toFixed(2));
    const withdrawnOrPendingUsd = Number(
      userWithdrawals
        .filter((w) => w.status === 'pending' || w.status === 'sent')
        .reduce((s, w) => s + Number(w.amountUsd || 0), 0)
        .toFixed(2)
    );
    const expectedBalanceUsd = Number((videoEarnedUsd + tutorialEarnedUsd - withdrawnOrPendingUsd).toFixed(2));
    const realBalanceUsd = Number(freshUser[0]?.realBalanceUsd ?? 0);
    const discrepancyUsd = Number((realBalanceUsd - expectedBalanceUsd).toFixed(2));

    const ledgerRow = (ledgerAgg.rows?.[0] || {}) as Record<string, unknown>;
    const ledgerEntryCount = Number(ledgerRow.entry_count || 0);
    const ledgerBalanceUsd = Number((Number(ledgerRow.balance_cents || 0) / 100).toFixed(2));
    const ledgerDiscrepancyUsd = Number((realBalanceUsd - ledgerBalanceUsd).toFixed(2));

    res.json({
      realBalanceUsd,
      expectedBalanceUsd,
      discrepancyUsd,
      ledgerBalanceUsd,
      ledgerDiscrepancyUsd,
      ledgerEntryCount,
      ledgerReadyToMigrate: Math.abs(ledgerDiscrepancyUsd) < 0.01 && Math.abs(discrepancyUsd) < 0.01,
      totals: {
        videoEarnedUsd,
        tutorialEarnedUsd,
        withdrawnOrPendingUsd,
      },
      aiCredits: Number(freshUser[0]?.aiCredits ?? 0),
      videoSales: paidVidSales.slice(0, 25),
      tutorialSales: paidTutSales.slice(0, 25),
      withdrawals: userWithdrawals.slice(0, 25),
      creditEvents: recentCredits,
    });
  } catch (error) {
    console.error('Wallet reconciliation error:', error);
    res.status(500).json({ error: 'Failed to load wallet reconciliation.' });
  }
});

// Delete uploaded video (owner or admin only) + safely remove disk artifacts
apiRouter.delete('/videos/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const videoId = Number(req.params.id);
    if (!Number.isInteger(videoId) || videoId <= 0) {
      return res.status(400).json({ error: 'Invalid video ID.' });
    }
    const [vid] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!vid) return res.status(404).json({ error: 'Video not found.' });
    if (req.dbUser!.role !== 'admin' && vid.sellerUserId !== req.dbUser!.id) {
      return res.status(403).json({ error: 'You can only delete your own videos.' });
    }

    await db.delete(videos).where(eq(videos.id, videoId));

    const tryUnlink = (url?: string | null) => {
      if (!url || !url.startsWith('/api/videos/media/')) return;
      const base = path.basename(url.slice('/api/videos/media/'.length));
      if (!/^[a-zA-Z0-9._-]+$/.test(base)) return;
      const full = path.resolve(VIDEO_UPLOAD_DIR, base);
      if (full.startsWith(VIDEO_UPLOAD_DIR + path.sep) && fs.existsSync(full)) {
        try {
          fs.unlinkSync(full);
        } catch {
          // ignore unlink error
        }
      }
      if (base.endsWith('.mp4') && !base.endsWith('-480.mp4')) {
        const saver = path.resolve(VIDEO_UPLOAD_DIR, base.replace(/\.mp4$/i, '-480.mp4'));
        if (saver.startsWith(VIDEO_UPLOAD_DIR + path.sep) && fs.existsSync(saver)) {
          try {
            fs.unlinkSync(saver);
          } catch {
            // ignore unlink error
          }
        }
      }
    };
    tryUnlink(vid.videoUrl);
    if (vid.videoUrl.startsWith('/api/videos/media/')) {
      const deletedBaseId = extractLocalVideoBaseId(vid.videoUrl.slice('/api/videos/media/'.length));
      for (const suffix of ['.mp4', '.mov', '.webm', '-raw.mp4', '-raw.mov', '-raw.webm', '-480.mp4', '-poster.jpg', '.owner']) {
        tryUnlink(`/api/videos/media/${deletedBaseId}${suffix}`);
      }
    }

    if (req.dbUser!.role === 'admin' && vid.sellerUserId !== req.dbUser!.id) {
      await logAdminAudit({
        adminUserId: req.dbUser!.id,
        action: 'admin_delete_video',
        targetType: 'video',
        targetId: videoId,
      });
    }

    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete video error:', error);
    res.status(500).json({ error: 'Failed to delete video.' });
  }
});

apiRouter.get('/withdrawals', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const history = await db
      .select()
      .from(withdrawals)
      .where(eq(withdrawals.userId, req.dbUser!.id))
      .orderBy(desc(withdrawals.createdAt))
      .limit(100);
    res.json({ withdrawals: history });
  } catch (error) {
    console.error('List withdrawals error:', error);
    res.status(500).json({ error: 'Failed to load withdrawals.' });
  }
});

apiRouter.post('/withdrawals', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const rawAmount = Number(req.body?.amount);
    const cleanPhone = String(req.body?.phone || '')
      .replace(/[^\d+]/g, '')
      .slice(0, 20);
    const cleanMethod = ['EcoCash', 'OneMoney', 'InnBucks'].includes(
      String(req.body?.method)
    )
      ? String(req.body.method)
      : 'EcoCash';
    const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();

    if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      return res.status(400).json({
        error: 'A valid Idempotency-Key header is required.',
      });
    }
    if (cleanPhone.length < 9) {
      return res.status(400).json({
        error: 'Enter your EcoCash / mobile number (e.g. 0771234567).',
      });
    }
    if (!Number.isFinite(rawAmount) || rawAmount < 1) {
      return res.status(400).json({
        error: 'Minimum withdrawal is $1.00 USD.',
      });
    }
    const cleanAmount = Number(rawAmount.toFixed(2));
    const fingerprint = JSON.stringify({
      amount: cleanAmount,
      phone: cleanPhone,
      method: cleanMethod,
    });

    const result = await db.transaction(async (tx) => {
      // Reserve this key first. The primary key prevents concurrent duplicate withdrawals.
      const [reserved] = await tx
        .insert(idempotencyKeys)
        .values({
          key: idempotencyKey,
          userId: user.id,
          action: 'withdrawal',
          responseJson: {
            state: 'PROCESSING',
            fingerprint,
          },
        })
        .onConflictDoNothing()
        .returning({ key: idempotencyKeys.key });

      if (!reserved) {
        const [existing] = await tx
          .select()
          .from(idempotencyKeys)
          .where(eq(idempotencyKeys.key, idempotencyKey))
          .limit(1);

        if (
          !existing ||
          existing.userId !== user.id ||
          existing.action !== 'withdrawal'
        ) {
          return {
            statusCode: 409,
            body: { error: 'This request key cannot be reused.' },
            replayed: true,
          };
        }

        const saved = existing.responseJson as any;
        if (saved?.fingerprint !== fingerprint) {
          return {
            statusCode: 409,
            body: {
              error: 'Request details changed. Submit a new withdrawal request.',
            },
            replayed: true,
          };
        }
        if (saved?.state === 'PROCESSING') {
          return {
            statusCode: 409,
            body: {
              error: 'This withdrawal request is still being processed. Retry shortly using the same key.',
            },
            replayed: true,
          };
        }

        return {
          statusCode: Number(saved.statusCode || 200),
          body: saved.body,
          replayed: true,
        };
      }

      const [debited] = await tx
        .update(users)
        .set({
          realBalanceUsd: sql`ROUND((${users.realBalanceUsd} - ${cleanAmount})::numeric, 2)::real`,
        })
        .where(and(eq(users.id, user.id), sql`${users.realBalanceUsd} >= ${cleanAmount}`))
        .returning({ realBalanceUsd: users.realBalanceUsd });

      if (!debited) {
        const [curr] = await tx
          .select({ realBalanceUsd: users.realBalanceUsd })
          .from(users)
          .where(eq(users.id, user.id))
          .limit(1);
        const body = {
          error: `You only have $${Number(curr?.realBalanceUsd || 0).toFixed(2)}. You cannot withdraw more than you earned.`,
        };
        await tx
          .update(idempotencyKeys)
          .set({
            responseJson: {
              state: 'COMPLETED',
              fingerprint,
              statusCode: 400,
              body,
            },
          })
          .where(eq(idempotencyKeys.key, idempotencyKey));
        return {
          statusCode: 400,
          body,
          replayed: false,
        };
      }

      const reference = `VUSWDR-${user.id}-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const [created] = await tx
        .insert(withdrawals)
        .values({
          userId: user.id,
          amountUsd: cleanAmount,
          phone: cleanPhone,
          method: cleanMethod,
          status: 'pending',
          reference,
        })
        .returning();

      // Do not ignore conflicts: a ledger conflict must roll back the debit and withdrawal.
      await tx.insert(walletLedger).values({
        userId: user.id,
        groupId: null,
        cycleNumber: null,
        type: 'WITHDRAWAL',
        direction: 'DEBIT',
        amountUsd: cleanAmount,
        reference,
        metadataJson: {
          source: 'withdrawal_request',
          withdrawalId: created.id,
          method: cleanMethod,
          phone: cleanPhone,
        },
      });

      await recordFinancialEntry(tx, {
        userId: user.id,
        reference,
        entryType: 'withdrawal_hold',
        direction: 'debit',
        amountUsd: cleanAmount,
        description: 'Funds reserved for withdrawal.',
        metadata: {
          withdrawalId: created.id,
          method: cleanMethod,
        },
      });

      const body = {
        withdrawal: created,
        realBalanceUsd: Number(debited.realBalanceUsd),
        message: `Withdraw request for $${cleanAmount.toFixed(2)} to ${cleanPhone} sent! Vusani team will send via ${cleanMethod} soon.`,
      };

      await tx
        .update(idempotencyKeys)
        .set({
          responseJson: {
            state: 'COMPLETED',
            fingerprint,
            statusCode: 201,
            body,
          },
        })
        .where(eq(idempotencyKeys.key, idempotencyKey));

      return {
        statusCode: 201,
        body,
        replayed: false,
      };
    });

    // Only create a notification for the original successful request.
    if (
      !result.replayed &&
      result.statusCode === 201 &&
      result.body?.withdrawal
    ) {
      await createNotification({
        userId: user.id,
        category: 'withdrawal',
        title: 'Withdrawal request submitted',
        body: `We received your $${cleanAmount.toFixed(2)} ${cleanMethod} withdrawal to ${cleanPhone}${result.body.withdrawal?.reference ? ` (Ref: ${result.body.withdrawal.reference})` : ''}.`,
      });
    }

    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error('Create withdrawal error:', error);
    res.status(500).json({ error: 'Failed to submit withdrawal request.' });
  }
});

async function settlePaidTutorialSale(reference: string, paidAmountUsd: number) {
  return db.transaction(async (tx) => {
    const [sale] = await tx
      .select()
      .from(tutorialSales)
      .where(eq(tutorialSales.reference, reference))
      .for('update')
      .limit(1);

    if (!sale) {
      return { outcome: 'not_found' as const };
    }
    if (sale.status === 'paid') {
      return { outcome: 'already_paid' as const };
    }
    if (sale.status !== 'pending') {
      return { outcome: 'not_pending' as const };
    }
    if (!verifyExactUsdAmount(paidAmountUsd, sale.amountUsd)) {
      return { outcome: 'amount_mismatch' as const };
    }

    const [seller] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, sale.sellerUserId))
      .limit(1);
    const [tut] = await tx
      .select({ id: tutorials.id })
      .from(tutorials)
      .where(eq(tutorials.id, sale.tutorialId))
      .limit(1);
    if (!seller || !tut) {
      throw new Error('Payment settlement failed: seller or tutorial missing.');
    }

    const [paidSale] = await tx
      .update(tutorialSales)
      .set({ status: 'paid' })
      .where(and(eq(tutorialSales.id, sale.id), eq(tutorialSales.status, 'pending')))
      .returning();

    if (!paidSale) {
      return { outcome: 'already_paid' as const };
    }

    await tx
      .update(tutorials)
      .set({ sales: sql`${tutorials.sales} + 1` })
      .where(eq(tutorials.id, paidSale.tutorialId));

    const [creditedSeller] = await tx
      .update(users)
      .set({
        realBalanceUsd: sql`ROUND((${users.realBalanceUsd} + ${paidSale.sellerEarningsUsd})::numeric, 2)::real`,
      })
      .where(eq(users.id, paidSale.sellerUserId))
      .returning({ id: users.id });

    if (!creditedSeller) {
      throw new Error('Tutorial seller account not found.');
    }

    // Do not ignore conflicts: a ledger conflict must roll back the settlement transaction.
    await tx.insert(walletLedger).values({
      userId: paidSale.sellerUserId,
      groupId: null,
      cycleNumber: null,
      type: 'TUTORIAL_SALE',
      direction: 'CREDIT',
      amountUsd: Number(paidSale.sellerEarningsUsd.toFixed(2)),
      reference: paidSale.reference,
      metadataJson: {
        source: 'tutorial_marketplace',
        tutorialId: paidSale.tutorialId,
        buyerUserId: paidSale.buyerUserId,
      },
    });

    await recordFinancialEntry(tx, {
      userId: paidSale.sellerUserId,
      reference: paidSale.reference,
      entryType: 'tutorial_sale_earning',
      direction: 'credit',
      amountUsd: Number(paidSale.sellerEarningsUsd),
      description: 'Earnings from a Vusani tutorial sale.',
      metadata: {
        tutorialId: paidSale.tutorialId,
        buyerUserId: paidSale.buyerUserId,
      },
    });

    const [orphanSetting] = await tx
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'orphan_fund_total_usd'))
      .for('update')
      .limit(1);

    const prevOrphanTotal = Number((orphanSetting?.value as any)?.totalUsd || 0);
    const nextOrphanTotal = Number((prevOrphanTotal + paidSale.orphanShareUsd).toFixed(2));
    await tx
      .insert(platformSettings)
      .values({
        key: 'orphan_fund_total_usd',
        value: { totalUsd: nextOrphanTotal },
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: { totalUsd: nextOrphanTotal }, updatedAt: new Date() },
      });

    return { outcome: 'paid' as const, sale: paidSale };
  });
}

// Vusani Tutorials (Free + Paid Paynow Unlock)
apiRouter.get('/tutorials', async (req: AuthRequest, res: Response) => {
  try {
    const rows = await withDbRetry(() => db.select().from(tutorials).orderBy(tutorials.id));

    let currentUserId: number | null = null;
    let isAdmin = false;
    let purchasedTutorialIds: number[] = [];

    const resolvedUser = await resolveOptionalAuthUser(req);
    if (resolvedUser) {
      currentUserId = resolvedUser.id;
      isAdmin = resolvedUser.role === 'admin';
      const paidRows = await db
        .select()
        .from(tutorialSales)
        .where(and(eq(tutorialSales.buyerUserId, resolvedUser.id), eq(tutorialSales.status, 'paid')));
      purchasedTutorialIds = paidRows.map((r) => r.tutorialId);
    }

    const visibleRows = rows.filter((t) => {
      if (t.status === 'published' || !t.status) return true;
      return isAdmin || (currentUserId !== null && t.sellerUserId === currentUserId);
    });

    res.json({
      tutorials: visibleRows.map((t) => {
        const unlocked =
          t.type === 'free' ||
          isAdmin ||
          (currentUserId !== null && (t.sellerUserId === currentUserId || purchasedTutorialIds.includes(t.id)));
        return {
          ...t,
          unlocked,
          moduleCount: Array.isArray(t.modules) ? t.modules.length : 0,
          modules: unlocked ? t.modules : [],
        };
      }),
      purchasedTutorialIds,
      paynowConfigured: Boolean(env.PAYNOW_INTEGRATION_ID && env.PAYNOW_INTEGRATION_KEY),
    });
  } catch (error) {
    if (isTransientDbConnectionError(error)) {
      return res.status(503).json({ error: 'Database is starting up. Please retry in a moment.', tutorials: [] });
    }
    console.error('Load tutorials error:', error);
    res.status(500).json({ error: 'Failed to load tutorials.' });
  }
});

// Tutorial Requests (counted for admin via platformSettings JSON)
apiRouter.get('/tutorials/requests', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const [row] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'tutorial_requests_log'))
      .limit(1);
    const list = Array.isArray((row?.value as any)?.items) ? (row!.value as any).items : [];
    const counts: Record<string, number> = {};
    for (const item of list) {
      const k = String(item?.topic || '').trim().toLowerCase();
      if (k) counts[k] = (counts[k] || 0) + 1;
    }
    const isAdmin = req.dbUser?.role === 'admin';
    res.json({
      total: list.length,
      counts,
      requests: list.slice(0, 50).map((item: any) =>
        isAdmin
          ? item
          : {
              id: item.id,
              topic: item.topic,
              category: item.category,
              createdAt: item.createdAt,
            }
      ),
    });
  } catch {
    res.json({ total: 0, counts: {}, requests: [] });
  }
});

apiRouter.post('/tutorials/requests', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const topic = String(req.body?.topic || '').trim().slice(0, 120);
    const category = String(req.body?.category || 'General').trim().slice(0, 40);
    if (topic.length < 3) {
      return res.status(400).json({ error: 'Please write at least 3 characters for the topic.' });
    }
    const [row] = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'tutorial_requests_log'))
      .limit(1);
    const prev = Array.isArray((row?.value as any)?.items) ? (row!.value as any).items : [];
    const user = req.dbUser!;
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      topic,
      category,
      userId: user.id,
      createdAt: new Date().toISOString(),
    };
    const nextItems = [entry, ...prev].slice(0, 200);
    if (row) {
      await db
        .update(platformSettings)
        .set({ value: { items: nextItems } })
        .where(eq(platformSettings.key, 'tutorial_requests_log'));
    } else {
      await db.insert(platformSettings).values({
        key: 'tutorial_requests_log',
        value: { items: nextItems },
      });
    }
    res.status(201).json({ request: entry, total: nextItems.length });
  } catch (err) {
    console.error('Save tutorial request error:', err);
    res.status(500).json({ error: 'Could not save tutorial request.' });
  }
});

// Creator Tutorial Submission (90/10 split, requires 5-8 steps/checklist, stored as review_pending)
apiRouter.post('/tutorials', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const title = String(req.body?.title || '').trim().slice(0, 140);
    const summary = String(req.body?.summary || '').trim().slice(0, 500);
    const duration = String(req.body?.duration || '5 min').trim().slice(0, 30);
    const level = String(req.body?.level || 'Beginner').trim().slice(0, 24);
    const type = req.body?.type === 'paid' ? 'paid' : 'free';
    const priceUsd = type === 'paid' ? Number(req.body?.priceUsd || 0) : 0;
    const rawSteps = Array.isArray(req.body?.steps) ? req.body.steps : [];
    const cleanSteps = rawSteps.map((s: any) => String(s || '').trim()).filter(Boolean).slice(0, 8);

    if (title.length < 3) {
      return res.status(400).json({ error: 'Enter a clear tutorial title.' });
    }
    if (cleanSteps.length < 5) {
      return res.status(400).json({ error: 'Include between 5 and 8 checklist steps.' });
    }
    if (type === 'paid' && (!Number.isFinite(priceUsd) || priceUsd < 5 || priceUsd > 10)) {
      return res.status(400).json({ error: 'Paid full courses must be priced between $5 and $10 USD.' });
    }

    const [created] = await db
      .insert(tutorials)
      .values({
        sellerUserId: user.id,
        title,
        instructor: user.displayName || 'Vusani Creator',
        type,
        priceUsd: type === 'paid' ? Number(priceUsd.toFixed(2)) : 0,
        duration,
        level,
        summary,
        status: 'review_pending',
        modules: [
          {
            title: 'Lesson 1 — Step-by-Step Guide (Review Pending)',
            lesson: summary || title,
            checklist: cleanSteps,
          },
        ],
        sales: 0,
      })
      .returning();

    res.status(201).json({
      tutorial: created,
      reviewStatus: 'review_pending',
      creatorSplitPct: 90,
      orphanSplitPct: 10,
    });
  } catch (err) {
    console.error('Create tutorial error:', err);
    res.status(500).json({ error: 'Could not submit tutorial.' });
  }
});

apiRouter.delete('/tutorials/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const tutorialId = Number(req.params.id);
    if (!Number.isInteger(tutorialId) || tutorialId <= 0) {
      return res.status(400).json({ error: 'Invalid tutorial ID.' });
    }
    const [existing] = await db.select().from(tutorials).where(eq(tutorials.id, tutorialId)).limit(1);
    if (!existing) return res.status(404).json({ error: 'Tutorial not found.' });
    if (user.role !== 'admin' && existing.sellerUserId !== user.id) {
      return res.status(403).json({ error: 'You do not have permission to delete this tutorial.' });
    }
    await db.delete(tutorials).where(eq(tutorials.id, tutorialId));
    if (user.role === 'admin' && existing.sellerUserId !== user.id) {
      await logAdminAudit({
        adminUserId: user.id,
        action: 'admin_delete_tutorial',
        targetType: 'tutorial',
        targetId: tutorialId,
        detailsJson: { title: existing.title, sellerUserId: existing.sellerUserId },
      });
    }
    res.json({ deleted: true, id: tutorialId });
  } catch (err) {
    console.error('Delete tutorial error:', err);
    res.status(500).json({ error: 'Could not delete tutorial.' });
  }
});

apiRouter.patch('/admin/tutorials/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const tutorialId = Number(req.params.id);
    if (!Number.isInteger(tutorialId) || tutorialId <= 0) {
      return res.status(400).json({ error: 'Invalid tutorial ID.' });
    }
    const status = String(req.body?.status || '').trim();
    if (!['review_pending', 'published', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Invalid tutorial review status.' });
    }
    const [updated] = await db
      .update(tutorials)
      .set({ status })
      .where(eq(tutorials.id, tutorialId))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Tutorial not found.' });

    await logAdminAudit({
      adminUserId: req.dbUser!.id,
      action: 'admin_moderate_tutorial',
      targetType: 'tutorial',
      targetId: tutorialId,
      detailsJson: { status, title: updated.title },
    });
    res.json({ tutorial: updated });
  } catch (err) {
    console.error('Admin moderate tutorial error:', err);
    res.status(500).json({ error: 'Failed to update tutorial status.' });
  }
});

apiRouter.post('/tutorials/paynow', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const buyer = req.dbUser!;
    const tutorialId = Number(req.body?.tutorialId);
    if (!Number.isInteger(tutorialId) || tutorialId <= 0) {
      return res.status(400).json({ success: false, error: 'Valid tutorialId is required.' });
    }

    const [tut] = await db.select().from(tutorials).where(eq(tutorials.id, tutorialId)).limit(1);
    if (!tut || tut.type !== 'paid' || tut.priceUsd < 1) {
      return res.status(400).json({ success: false, error: 'This tutorial is already free.' });
    }

    const integrationId = env.PAYNOW_INTEGRATION_ID;
    const integrationKey = env.PAYNOW_INTEGRATION_KEY;
    if (!integrationId || !integrationKey) {
      return res.status(400).json({
        success: false,
        error: 'Payment failed — Paynow merchant keys (PAYNOW_INTEGRATION_ID & PAYNOW_INTEGRATION_KEY) are not configured on the server. No money moved.',
      });
    }

    const payMethod = ['ecocash', 'onemoney', 'innbucks', 'paynow'].includes(String(req.body?.method))
      ? String(req.body.method)
      : 'ecocash';
    const cleanPhone = String(req.body?.phone || '').replace(/[^\d+]/g, '').slice(0, 20);
    if (payMethod !== 'paynow' && cleanPhone.length < 9) {
      return res.status(400).json({
        success: false,
        error: 'Enter a valid Zimbabwe mobile number (e.g. 0771234567) for EcoCash/OneMoney payment.',
      });
    }

    const price = Number(tut.priceUsd.toFixed(2));
    const sellerEarnings = Number((price * 0.9).toFixed(2));
    const orphanShare = Number((price - sellerEarnings).toFixed(2));
    const reference = `VUSTUT-${tut.id}-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const baseAppUrl = env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const returnUrl = env.PAYNOW_RETURN_URL || `${baseAppUrl}/#/tutorials`;
    const resultUrl = `${baseAppUrl}/api/paynow/result`;

    const isMobileExpress = payMethod === 'ecocash' || payMethod === 'onemoney' || payMethod === 'innbucks';
    const endpoint = isMobileExpress
      ? 'https://www.paynow.co.zw/interface/remotetransaction'
      : 'https://www.paynow.co.zw/interface/initiatetransaction';

    const payloadFields: Record<string, string> = {
      id: integrationId,
      reference,
      amount: price.toFixed(2),
      additionalinfo: `Vusani Tutorial: ${tut.title.slice(0, 80)}`,
      returnurl: returnUrl,
      resulturl: resultUrl,
      authemail: buyer.email.includes('@') ? buyer.email : 'buyer@vusani.local',
      status: 'Message',
      ...(isMobileExpress ? { phone: cleanPhone, method: payMethod } : {}),
    };
    // Create pending tutorial sale BEFORE contacting Paynow so fast callbacks find the record.
    const [pendingSale] = await db
      .insert(tutorialSales)
      .values({
        tutorialId: tut.id,
        buyerUserId: buyer.id,
        sellerUserId: tut.sellerUserId,
        reference,
        method: payMethod,
        phone: cleanPhone,
        amountUsd: price,
        sellerEarningsUsd: sellerEarnings,
        orphanShareUsd: orphanShare,
        pollUrl: '',
        status: 'pending',
      })
      .returning();

    if (!pendingSale) {
      return res.status(500).json({
        success: false,
        error: 'Unable to create tutorial payment order.',
      });
    }

    const hash = signPaynowFields(payloadFields, integrationKey);
    const bodyParams = new URLSearchParams({ ...payloadFields, hash });

    let parsed: Record<string, string>;
    try {
      const pnRes = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: bodyParams.toString(),
        signal: AbortSignal.timeout(15000),
      });
      const rawText = await pnRes.text();
      parsed = parsePaynowFormResponse(rawText);
    } catch (fetchErr) {
      // Ambiguous network error or timeout: keep order pending for reconciliation.
      console.error('Paynow tutorial initiation ambiguous failure (kept pending):', fetchErr);
      return res.status(504).json({
        success: false,
        status: 'pending_reconciliation',
        reference,
        error: 'Paynow response timed out or was ambiguous. Your order remains pending for reconciliation.',
      });
    }

    if ((parsed.status || '').toLowerCase() !== 'ok') {
      await db
        .update(tutorialSales)
        .set({ status: 'failed' })
        .where(and(eq(tutorialSales.reference, reference), eq(tutorialSales.status, 'pending')));
      return res.status(400).json({
        success: false,
        error: parsed.error || 'Payment failed - Paynow rejected transaction. No money moved.',
      });
    }

    if (!parsed.pollurl || !parseSafePaynowPollUrl(parsed.pollurl)) {
      await db
        .update(tutorialSales)
        .set({ status: 'failed' })
        .where(and(eq(tutorialSales.reference, reference), eq(tutorialSales.status, 'pending')));
      return res.status(502).json({
        success: false,
        error: 'Paynow did not return a valid polling URL.',
      });
    }

    await db
      .update(tutorialSales)
      .set({ pollUrl: parsed.pollurl })
      .where(and(eq(tutorialSales.reference, reference), eq(tutorialSales.status, 'pending')));

    res.json({
      success: true,
      reference,
      browserUrl: parsed.browserurl ? parseSafePaynowPollUrl(parsed.browserurl)?.toString() || null : null,
      instructions: parsed.instructions || `Approve the $${price.toFixed(2)} prompt on your phone, then click Check Payment Status.`,
    });
  } catch (error) {
    console.error('Tutorial paynow error:', error);
    res.status(500).json({ success: false, error: 'Payment failed - no money moved.' });
  }
});

apiRouter.post('/tutorials/paynow/poll', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const buyer = req.dbUser!;
    const reference = String(req.body?.reference || '').trim();
    if (!isValidPaymentReference(reference)) {
      return res.status(400).json({ paid: false, error: 'Valid transaction reference is required.' });
    }

    const [sale] = await db
      .select()
      .from(tutorialSales)
      .where(and(eq(tutorialSales.reference, reference), eq(tutorialSales.buyerUserId, buyer.id)))
      .limit(1);

    if (!sale) {
      return res.status(404).json({ paid: false, error: 'Payment record not found.' });
    }
    if (sale.status === 'paid') {
      return res.json({ paid: true, status: 'paid' });
    }
    if (!sale.pollUrl) {
      return res.json({ paid: false, status: sale.status });
    }

    const parsedPoll = parseSafePaynowPollUrl(sale.pollUrl);
    if (!parsedPoll) {
      return res.status(400).json({ paid: false, error: 'Invalid Paynow poll host.' });
    }

    const pollRes = await fetch(parsedPoll.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(15000),
    });
    const rawPoll = await pollRes.text();
    const fields = parsePaynowFormResponse(rawPoll);
    const pnStatus = (fields.status || '').toLowerCase();

    if (pnStatus === 'awaiting delivery') {
      return res.json({
        paid: false,
        status: 'awaiting_delivery',
        message: 'Payment is awaiting final confirmation.',
      });
    }

    if (pnStatus === 'paid') {
      const key = env.PAYNOW_INTEGRATION_KEY;
      if (!key || !verifyPaynowSignature(fields, key)) {
        return res.status(502).json({
          paid: false,
          error: 'Paynow response signature verification failed.',
        });
      }
      if (!verifyExactUsdAmount(fields.amount, sale.amountUsd)) {
        return res.status(409).json({
          paid: false,
          status: 'amount_mismatch',
          error: 'Provider amount does not match the tutorial price.',
        });
      }
      const result = await settlePaidTutorialSale(sale.reference, Number(fields.amount));
      if (
        result.outcome === 'amount_mismatch' ||
        result.outcome === 'not_found' ||
        result.outcome === 'not_pending'
      ) {
        return res.status(409).json({
          paid: false,
          status: result.outcome,
        });
      }
      return res.json({
        paid: true,
        status: 'paid',
        duplicate: result.outcome === 'already_paid',
        message: 'Payment verified! Full tutorial unlocked.',
      });
    }

    if (pnStatus === 'cancelled' || pnStatus === 'failed') {
      await db
        .update(tutorialSales)
        .set({ status: 'failed' })
        .where(and(eq(tutorialSales.id, sale.id), eq(tutorialSales.status, 'pending')));
      return res.json({ paid: false, status: 'failed', error: 'Payment cancelled or failed - no money moved.' });
    }

    res.json({ paid: false, status: fields.status || 'pending' });
  } catch (error) {
    console.error('Tutorial Paynow poll error:', error);
    res.status(500).json({ paid: false, error: 'Failed to verify Paynow status.' });
  }
});
