import express, { Router, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { and, desc, eq, inArray, ne, or, sql } from 'drizzle-orm';

const execFileAsync = promisify(execFile);
import { db, isTransientDbConnectionError, withDbRetry } from '../db/index.ts';
import {
  parsePaynowFormResponse,
  parseSafePaynowPollUrl,
  signPaynowFields,
  verifyPaynowSignature,
} from './paynow.ts';
import { settleMukandoContribution } from './mukandoMoneyRoutes.ts';
import {
  academyCourses,
  academyEnrollments,
  achievements,
  adminAuditLogs,
  aiConversations,
  aiMessages,
  businesses,
  businessIdeas,
  businessPlans,
  connectMessages,
  connectPosts,
  consultancyRequests,
  consultancyServices,
  contactInquiries,
  creativeAssets,
  deliveryTracking,
  financialBudgets,
  financialTransactions,
  generatedDocuments,
  invoices,
  marketplaceListings,
  marketplaceOrders,
  marketplaceReviews,
  moderationReports,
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
  withdrawals,
} from '../db/schema.ts';
import {
  awardUserXp,
  ensureEcosystemCatalogSeeded,
  touchUserLoginActivity,
} from '../db/users.ts';
import {
  hashPassword,
  sanitizeUser,
  signSessionToken,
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
import {
  detectRealVideoExt,
  isReservedName,
  isValidImageDataUrlOrUrl,
  normalizeUserText,
} from './security.ts';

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

apiRouter.get('/health', (_req, res) => {
  const envStatus = checkEnv({ strict: false });
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    aiProvider: envStatus.activeAiProvider,
  });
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
    const rawPassword = String(password || '');
    if (isReservedName(cleanName)) {
      return res.status(400).json({ error: 'That display name is reserved. Please choose another name.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (rawPassword.length < 6 || rawPassword.length > 128) {
      return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
    }

    const requestedRole = String(role || 'buyer').trim().toLowerCase();
    if (!ALLOWED_SIGNUP_ROLES.includes(requestedRole)) {
      return res.status(400).json({ error: 'Signup role must be Buyer or Seller.' });
    }

    if (acceptedTerms === false) {
      return res.status(400).json({ error: 'Please accept the Terms of Service and Privacy Policy.' });
    }
    if (ageConfirmed === false) {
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

    const token = signSessionToken({
      userId: created.id,
      uid: created.uid,
      isGuest: false,
    });

    setSessionCookie(req, res, token);
    res.status(201).json({ token, user: sanitizeUser(created) });
  } catch (error) {
    console.error('Vusani register error:', error);
    res.status(500).json({ error: 'Failed to create Vusani account.' });
  }
});

apiRouter.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const { email, password, expectedRole } = req.body ?? {};
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const rawPassword = String(password || '');

    if (!normalizedEmail || !rawPassword) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const [found] = await db
      .select()
      .from(users)
      .where(and(sql`lower(${users.email}) = ${normalizedEmail}`, eq(users.isGuest, false)))
      .limit(1);

    if (!found || !found.passwordHash || !verifyPassword(rawPassword, found.passwordHash)) {
      return res.status(401).json({ error: 'Invalid Vusani account email or password.' });
    }

    if (found.isSuspended) {
      return res.status(403).json({ error: 'Account is suspended by an administrator.' });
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

    const activeUser = (await touchUserLoginActivity(found.id)) || found;
    const token = signSessionToken({
      userId: activeUser.id,
      uid: activeUser.uid,
      isGuest: false,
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
    });

    setSessionCookie(req, res, token);
    res.status(201).json({ token, user: sanitizeUser(created) });
  } catch (error) {
    console.error('Guest session error:', error);
    res.status(500).json({ error: 'Failed to start guest session.' });
  }
});

apiRouter.post('/auth/logout', (req: Request, res: Response) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

apiRouter.post('/auth/forgot-password', async (req: Request, res: Response) => {
  try {
    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    res.json({
      message:
        'If a Vusani account matches that email, password recovery instructions have been queued with Vusani Support.',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Failed to process password recovery request.' });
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
    const rawPassword = String(password || '');

    if (cleanName.length < 2 || cleanName.length > 52) {
      return res.status(400).json({ error: 'Please enter a full name between 2 and 52 characters.' });
    }
    if (isReservedName(cleanName)) {
      return res.status(400).json({ error: 'That display name is reserved. Please choose another name.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (rawPassword.length < 6 || rawPassword.length > 128) {
      return res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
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
        role: assignedRole,
      })
      .where(eq(users.id, current.id))
      .returning();

    await awardUserXp(current.id, 50, {
      key: 'vusani_verified_founder',
      title: 'VUSANI FOUNDER ACCOUNT',
      description: 'Upgraded a Guest workspace into a permanent Vusani Account.',
    });

    const token = signSessionToken({
      userId: updated.id,
      uid: updated.uid,
      isGuest: false,
    });

    setSessionCookie(req, res, token);
    res.json({ token, user: sanitizeUser(updated) });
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
  try {
    const user = req.dbUser!;
    const { businessName, industry, revenueUsd, expensesUsd, txCount, plansCount } = req.body ?? {};
    const insights = await generateDashboardInsightsAI({
      businessName: businessName || 'My Venture',
      industry: industry || 'SME Commerce',
      revenueUsd: Number(revenueUsd || 0),
      expensesUsd: Number(expensesUsd || 0),
      txCount: Number(txCount || 0),
      plansCount: Number(plansCount || 0),
    });
    await db
      .update(users)
      .set({ aiQueriesUsed: sql`${users.aiQueriesUsed} + 1` })
      .where(eq(users.id, user.id));
    res.json({ insights });
  } catch (error: any) {
    console.error('AI dashboard insights error:', error);
    res.status(502).json({ error: error.message || 'AI insights unavailable.' });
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
  return { allowed: used < limit, limit, used };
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

    const { conversationId, message, mode = 'business', businessId, customSystemPrompt, attachmentBase64, attachmentMimeType, attachmentName } = req.body ?? {};
    if (!message || String(message).trim().length === 0) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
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

    const reply = await generateChatResponse({
      history: historyRows.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })),
      message: String(message),
      mode: mode === 'market_educator' ? 'market_educator' : 'business',
      businessContext,
      customSystemPrompt: typeof customSystemPrompt === 'string' ? customSystemPrompt.slice(0, 4000) : undefined,
      attachmentBase64,
      attachmentMimeType,
    });

    const [assistantMsg] = await db
      .insert(aiMessages)
      .values({
        conversationId: convId,
        role: 'assistant',
        content: reply,
      })
      .returning();

    await db
      .update(users)
      .set({ aiQueriesUsed: sql`${users.aiQueriesUsed} + 1` })
      .where(eq(users.id, user.id));

    await awardUserXp(user.id, 15);

    res.json({ conversationId: convId, reply: assistantMsg });
  } catch (error: any) {
    console.error('AI chat error:', error);
    res.status(502).json({ error: error.message || 'AI Assistant could not respond.' });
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

    const { conversationId, message, mode = 'business', businessId, customSystemPrompt, attachmentBase64, attachmentMimeType, attachmentName } = req.body ?? {};
    if (!message || String(message).trim().length === 0) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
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

    const fullReply = await streamChatResponse(
      {
        history: historyRows.map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content,
        })),
        message: String(message),
        mode: mode === 'market_educator' ? 'market_educator' : 'business',
        businessContext,
        customSystemPrompt: typeof customSystemPrompt === 'string' ? customSystemPrompt.slice(0, 4000) : undefined,
        attachmentBase64,
        attachmentMimeType,
      },
      (chunkText) => {
        res.write(`data: ${JSON.stringify({ type: 'chunk', text: chunkText })}\n\n`);
      }
    );

    const [assistantMsg] = await db
      .insert(aiMessages)
      .values({
        conversationId: convId,
        role: 'assistant',
        content: fullReply,
      })
      .returning();

    await db
      .update(users)
      .set({ aiQueriesUsed: sql`${users.aiQueriesUsed} + 1` })
      .where(eq(users.id, user.id));

    await awardUserXp(user.id, 15);

    res.write(`data: ${JSON.stringify({ type: 'done', conversationId: convId, reply: assistantMsg })}\n\n`);
    res.end();
  } catch (error: any) {
    console.error('AI stream chat error:', error);
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: error.message || 'Streaming failed.' })}\n\n`);
      res.end();
    } else {
      res.status(502).json({ error: error.message || 'AI Assistant could not respond.' });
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
  try {
    const user = req.dbUser!;
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }
    const { message, history = [], mode = 'business', customSystemPrompt, system, attachmentBase64, attachmentMimeType } = req.body ?? {};
    const cleanMsg = String(message || '').trim();
    if (!cleanMsg) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }
    const sysPrompt = typeof customSystemPrompt === 'string'
      ? customSystemPrompt.slice(0, 4000)
      : typeof system === 'string'
        ? system.slice(0, 4000)
        : undefined;
    const replyText = await generateChatResponse({
      history: Array.isArray(history) ? history.slice(-8) : [],
      message: cleanMsg,
      mode: mode === 'market_educator' ? 'market_educator' : 'business',
      customSystemPrompt: sysPrompt,
      attachmentBase64: typeof attachmentBase64 === 'string' ? attachmentBase64 : undefined,
      attachmentMimeType: typeof attachmentMimeType === 'string' ? attachmentMimeType : undefined,
    });
    await db
      .update(users)
      .set({ aiQueriesUsed: sql`${users.aiQueriesUsed} + 1` })
      .where(eq(users.id, user.id));
    res.json({
      reply: {
        id: Date.now(),
        role: 'assistant',
        content: replyText,
        createdAt: new Date().toISOString(),
      },
    });
  } catch (error: any) {
    console.error('Chat route error:', error);
    res.status(502).json({ error: error?.message || 'AI Assistant could not respond.' });
  }
});

apiRouter.post('/ai/tts', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }
    const { text, voice, style, language, expressive } = req.body ?? {};
    const raw = String(text || '').trim();
    if (!raw) {
      return res.status(400).json({ error: 'Text is required for speech generation.' });
    }
    const audio = await synthesizeNaturalSpeech({
      text: raw.slice(0, 900),
      voice: typeof voice === 'string' ? voice : 'Kore',
      style: typeof style === 'string' ? style.slice(0, 300) : undefined,
      language: typeof language === 'string' ? language.slice(0, 16) : 'en-US',
      expressive: Boolean(expressive),
    });
    await db
      .update(users)
      .set({ aiQueriesUsed: sql`${users.aiQueriesUsed} + 1` })
      .where(eq(users.id, user.id));
    res.json(audio);
  } catch (error: any) {
    console.error('AI TTS error:', error);
    res.status(503).json({ error: error?.message || 'Voice synthesis unavailable.' });
  }
});

apiRouter.post('/ai/call-reply', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.dbUser!;
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }
    const { message, history = [], customSystemPrompt } = req.body ?? {};
    const cleanMsg = String(message || '').trim();
    if (!cleanMsg) {
      return res.status(400).json({ error: 'Message is required.' });
    }
    const voicePrompt = `${customSystemPrompt ? `${String(customSystemPrompt).slice(0, 2400)}\n\n` : ''}PHONE CALL SPEECH RULES (CRITICAL):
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
    await db
      .update(users)
      .set({ aiQueriesUsed: sql`${users.aiQueriesUsed} + 1` })
      .where(eq(users.id, user.id));
    const cfg = getOpenSourceAiConfig();
    res.json({
      replyText,
      provider: cfg.enabled ? `opensource:${cfg.model}` : 'studio-ai',
    });
  } catch (error: any) {
    console.error('AI call reply error:', error);
    res.status(503).json({ error: error?.message || 'Voice AI unreachable.' });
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
  try {
    const user = req.dbUser!;
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) {
      return res.status(429).json({ error: 'Monthly AI quota reached.' });
    }

    const { businessName, industry, location, currency, description, targetMarket, availableCapital, objectives, businessId } = req.body ?? {};
    if (!businessName || !industry || !description || !targetMarket || !availableCapital || !objectives) {
      return res.status(400).json({ error: 'Please complete all required business plan fields.' });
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

    const [created] = await db
      .insert(businessPlans)
      .values({
        userId: user.id,
        businessId: businessId ? Number(businessId) : null,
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

    await db
      .update(users)
      .set({ aiQueriesUsed: sql`${users.aiQueriesUsed} + 1` })
      .where(eq(users.id, user.id));

    await awardUserXp(user.id, 150, {
      key: 'business_planner',
      title: 'BUSINESS PLANNER',
      description: 'Generated a complete 13-section business plan.',
    });

    res.status(201).json({ plan: created });
  } catch (error: any) {
    console.error('Generate plan error:', error);
    res.status(502).json({ error: error.message || 'Failed to generate business plan.' });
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
  try {
    const user = req.dbUser!;
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) return res.status(429).json({ error: 'Monthly AI quota reached.' });

    const { capitalTier = 'low', industry = '', location = 'Harare, Zimbabwe', skills = '' } = req.body ?? {};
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

    await db
      .update(users)
      .set({ aiQueriesUsed: sql`${users.aiQueriesUsed} + 1` })
      .where(eq(users.id, user.id));

    await awardUserXp(user.id, 100, {
      key: 'first_business_idea',
      title: 'FIRST BUSINESS IDEA',
      description: 'Explored tailored venture opportunities in the Idea Lab.',
    });

    res.status(201).json({ ideas: savedRows });
  } catch (error: any) {
    console.error('Generate ideas error:', error);
    res.status(502).json({ error: error.message || 'Failed to generate ideas.' });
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
  try {
    const user = req.dbUser!;
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) return res.status(429).json({ error: 'Monthly AI quota reached.' });

    const { businessName, assetType, platform, offerDetails, tone, primaryColor, accentColor, businessId } = req.body ?? {};
    if (!businessName || !offerDetails) {
      return res.status(400).json({ error: 'Business name and campaign details are required.' });
    }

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

    await db
      .update(users)
      .set({ aiQueriesUsed: sql`${users.aiQueriesUsed} + 1` })
      .where(eq(users.id, user.id));

    await awardUserXp(user.id, 90, {
      key: 'marketing_creator',
      title: 'MARKETING CREATOR',
      description: 'Created a campaign asset in the AI Marketing & Design Studio.',
    });

    res.status(201).json({ asset: created });
  } catch (error: any) {
    console.error('Creative generation error:', error);
    res.status(502).json({ error: error.message || 'Failed to generate creative asset.' });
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
  try {
    const user = req.dbUser!;
    const quota = await checkAiQuota(user.id, user.subscriptionTier, user.aiQueriesUsed);
    if (!quota.allowed) return res.status(429).json({ error: 'Monthly AI quota reached.' });

    const { docType, businessName, recipientOrPartner, location, details, currency, businessId } = req.body ?? {};
    if (!docType || !businessName || !details) {
      return res.status(400).json({ error: 'Document type, business name, and details are required.' });
    }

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

    await db
      .update(users)
      .set({ aiQueriesUsed: sql`${users.aiQueriesUsed} + 1` })
      .where(eq(users.id, user.id));

    await awardUserXp(user.id, 60);

    res.status(201).json({ document: created });
  } catch (error: any) {
    console.error('Generate document error:', error);
    res.status(502).json({ error: error.message || 'Failed to generate document.' });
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
    if (cleanTitle.length < 2) {
      return res.status(400).json({ error: 'Product name must be at least 2 characters.' });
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
    const {
      listingId,
      quantity,
      note,
      paymentMethod,
      paymentRef,
      buyerLat,
      buyerLng,
      deliveryAddress,
    } = req.body ?? {};
    const parsedListingId = Number(listingId);
    if (!Number.isInteger(parsedListingId) || parsedListingId <= 0) {
      return res.status(400).json({ error: 'Valid product ID is required.' });
    }
    const qty = Number(quantity ?? 1);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 100) {
      return res.status(400).json({ error: 'Quantity must be a whole number between 1 and 100.' });
    }

    const [listing] = await db
      .select()
      .from(marketplaceListings)
      .where(eq(marketplaceListings.id, parsedListingId))
      .limit(1);
    if (!listing) return res.status(404).json({ error: 'Product not found.' });

    if (listing.stock < qty) {
      return res.status(409).json({
        error: listing.stock <= 0 ? 'This product is out of stock.' : `Only ${listing.stock} left in stock.`,
      });
    }

    // Atomic conditional stock decrement prevents negative stock and double-tap overselling
    const [reserved] = await db
      .update(marketplaceListings)
      .set({ stock: sql`${marketplaceListings.stock} - ${qty}` })
      .where(and(eq(marketplaceListings.id, listing.id), sql`${marketplaceListings.stock} >= ${qty}`))
      .returning();

    if (!reserved) {
      return res.status(409).json({ error: 'Stock changed — please refresh and try again.' });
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

    const [created] = await db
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
        paymentMethod: normalizeUserText(paymentMethod || 'paynow', 40),
        paymentRef: secureRef,
      })
      .returning();

    // Seed initial pickup coordinate in delivery_tracking if product has lat/lng
    if (listing.lat !== null && listing.lng !== null) {
      await db
        .insert(deliveryTracking)
        .values({ orderId: created.id, lat: listing.lat, lng: listing.lng })
        .onConflictDoNothing();
    }

    res.status(201).json({ order: created });
  } catch (error) {
    console.error('Create marketplace order error:', error);
    res.status(500).json({ error: 'Failed to place order.' });
  }
});

apiRouter.patch('/marketplace/orders/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    const isAdmin = req.dbUser!.role === 'admin';
    const orderId = Number(req.params.id);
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
    else if (isSeller && sellerAllowed.includes(requested)) allowed = true;
    else if (isBuyer && buyerAllowed.includes(requested) && ['new', 'paid', 'preparing'].includes(order.status)) {
      allowed = true;
    }

    if (!allowed) {
      return res.status(403).json({
        error: 'Status change not allowed for your role. Only Vusani admin can update rider delivery progress.',
      });
    }

    const [updated] = await db
      .update(marketplaceOrders)
      .set({ status: requested })
      .where(eq(marketplaceOrders.id, orderId))
      .returning();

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

    if (status && ['picked_up', 'on_the_way', 'delivered'].includes(String(status))) {
      await db
        .update(marketplaceOrders)
        .set({ status: String(status) })
        .where(eq(marketplaceOrders.id, orderId));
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
    const numRating = Math.min(5, Math.max(1, Number(rating || 5)));
    if (!listingId || !comment) return res.status(400).json({ error: 'Rating and comment required.' });

    const [created] = await db
      .insert(marketplaceReviews)
      .values({
        listingId: Number(listingId),
        userId: req.dbUser!.id,
        authorName: req.dbUser!.displayName || req.dbUser!.email.split('@')[0],
        rating: numRating,
        comment: String(comment),
      })
      .returning();

    const allReviews = await db
      .select()
      .from(marketplaceReviews)
      .where(eq(marketplaceReviews.listingId, Number(listingId)));
    const avg = allReviews.reduce((s, r) => s + r.rating, 0) / allReviews.length;
    await db
      .update(marketplaceListings)
      .set({ ratingAvg: Number(avg.toFixed(1)), reviewCount: allReviews.length })
      .where(eq(marketplaceListings.id, Number(listingId)));

    res.status(201).json({ review: created });
  } catch (error) {
    console.error('Review error:', error);
    res.status(500).json({ error: 'Failed to submit review.' });
  }
});

// ================= VUSANI CONNECT (B2B NETWORKING & VOICE NOTES) =================

apiRouter.get('/connect', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userBiz = await db
      .select({ name: businesses.name })
      .from(businesses)
      .where(eq(businesses.userId, req.dbUser!.id));
    const myBizNames = userBiz.map((b) => b.name).filter(Boolean);

    const [posts, messages] = await Promise.all([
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
    res.json({ posts, messages });
  } catch (error) {
    console.error('Connect fetch error:', error);
    res.status(500).json({ error: 'Failed to load Vusani Connect.' });
  }
});

apiRouter.post('/connect/posts', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { businessName, postType, title, content, location } = req.body ?? {};
    if (!businessName || !title || !content) {
      return res.status(400).json({ error: 'Business name, title, and content are required.' });
    }
    const [created] = await db
      .insert(connectPosts)
      .values({
        userId: req.dbUser!.id,
        authorName: req.dbUser!.displayName || req.dbUser!.email.split('@')[0],
        businessName: String(businessName),
        postType: ['announcement', 'collaboration', 'partnership', 'youth_story'].includes(postType)
          ? postType
          : 'collaboration',
        title: String(title),
        content: String(content),
        location: String(location || 'Harare, Zimbabwe'),
      })
      .returning();
    await awardUserXp(req.dbUser!.id, 50);
    res.status(201).json({ post: created });
  } catch (error) {
    console.error('Create connect post error:', error);
    res.status(500).json({ error: 'Failed to publish post.' });
  }
});

apiRouter.post('/connect/messages', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { recipientBusiness, subject, body, voiceDataUrl, voiceDurationSec } = req.body ?? {};
    const cleanVoice = voiceDataUrl ? String(voiceDataUrl).slice(0, 2000000) : '';
    const cleanDuration = Math.min(60, Math.max(0, Number(voiceDurationSec || 0)));
    const finalBody = String(body || (cleanVoice ? `Voice note (${cleanDuration}s)` : '')).trim();
    if (!recipientBusiness || !subject || (!finalBody && !cleanVoice)) {
      return res.status(400).json({ error: 'Recipient, subject, and message or voice note required.' });
    }
    const [created] = await db
      .insert(connectMessages)
      .values({
        senderUserId: req.dbUser!.id,
        senderName: req.dbUser!.displayName || req.dbUser!.email.split('@')[0],
        recipientBusiness: String(recipientBusiness),
        subject: String(subject),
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

apiRouter.post('/moderation/reports', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { targetType, targetId, reason } = req.body ?? {};
    if (!targetType || !targetId || !reason) {
      return res.status(400).json({ error: 'Target and reason required.' });
    }
    const [created] = await db
      .insert(moderationReports)
      .values({
        reporterUserId: req.dbUser!.id,
        targetType: String(targetType),
        targetId: Number(targetId),
        reason: String(reason),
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
    if (!serviceType || !description || !amountUsd || !validMethods.includes(method)) {
      return res.status(400).json({ error: 'Valid service, amount, and payment method are required.' });
    }
    let amount = Number(amountUsd);
    const svcNorm = String(serviceType).trim().toLowerCase();
    if (svcNorm === 'subscription_professional' || svcNorm === 'professional' || svcNorm === 'subscription_business' || svcNorm === 'business') {
      const targetKey = svcNorm.includes('business') ? 'business' : 'professional';
      const [subSetting] = await db
        .select()
        .from(platformSettings)
        .where(eq(platformSettings.key, 'subscriptions'))
        .limit(1);
      const subs = (subSetting?.value as Record<string, { priceUsd?: number }>) || {};
      const serverPrice = Number(subs[targetKey]?.priceUsd ?? (targetKey === 'business' ? 15 : 3));
      if (!Number.isFinite(serverPrice) || serverPrice <= 0) {
        return res.status(400).json({ error: 'Subscription plan pricing is unavailable.' });
      }
      amount = serverPrice;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Amount must be greater than zero.' });
    }
    // Never accept or store raw card numbers/CVV
    if (req.body.cardNumber || req.body.cvv) {
      return res.status(400).json({ error: 'Card numbers and CVV must only be handled by hosted PCI-compliant checkout gateways.' });
    }

    const isZimMethod = ['ecocash', 'onemoney', 'innbucks', 'paynow_zim'].includes(method);
    const gatewayConfigured = isZimMethod
      ? Boolean(env.PAYNOW_INTEGRATION_ID && env.PAYNOW_INTEGRATION_KEY)
      : Boolean(env.STRIPE_SECRET_KEY);

    const reference = `VUS-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const status = gatewayConfigured ? 'awaiting_verification' : 'pending_gateway_setup';
    const gatewayNotice = gatewayConfigured
      ? `Initiated via ${method.toUpperCase()}${mobileNumber ? ` (${String(mobileNumber).slice(-4)})` : ''}. Awaiting verified server webhook confirmation.`
      : `${method.toUpperCase()} merchant onboarding & API credentials (${isZimMethod ? 'PAYNOW_INTEGRATION_ID / PAYNOW_INTEGRATION_KEY' : 'STRIPE_SECRET_KEY'}) are required before live charges can be verified. Transaction recorded cleanly without fake approval.`;

    const [created] = await db
      .insert(paymentOrders)
      .values({
        userId: user.id,
        reference,
        serviceType: String(serviceType),
        description: String(description),
        amountUsd: amount,
        currency: String(currency || 'USD'),
        method,
        status,
        gatewayNotice,
      })
      .returning();

    res.status(201).json({ order: created, gatewayConfigured, returnUrl: env.PAYNOW_RETURN_URL || undefined });
  } catch (error) {
    console.error('Payment initiate error:', error);
    res.status(500).json({ error: 'Failed to create payment order.' });
  }
});

// Server-side webhook verification endpoint (Paynow / Card Gateways)
apiRouter.post('/payments/webhook', async (req: Request, res: Response) => {
  try {
    const signature = req.headers['x-gateway-signature'] as string | undefined;
    const secret = env.PAYNOW_INTEGRATION_KEY || env.STRIPE_WEBHOOK_SECRET;
    if (!secret || !signature) {
      return res.status(400).json({ error: 'Gateway webhook secret or signature missing.' });
    }

    const expected = crypto
      .createHmac('sha256', secret)
      .update(JSON.stringify(req.body))
      .digest('hex');

    if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
      return res.status(401).json({ error: 'Invalid webhook signature.' });
    }

    const { reference, status, amount } = req.body ?? {};
    if (!reference) return res.status(400).json({ error: 'Missing transaction reference.' });

    const [existing] = await db
      .select()
      .from(paymentOrders)
      .where(eq(paymentOrders.reference, String(reference)))
      .limit(1);

    if (!existing) return res.status(404).json({ error: 'Order reference not found.' });
    if (existing.status === 'verified') {
      return res.json({ verified: true, duplicate: true, order: existing });
    }

    if (amount !== undefined && Math.round(Number(amount) * 100) !== Math.round(Number(existing.amountUsd) * 100)) {
      return res.status(400).json({ error: 'Webhook amount does not match order amount.' });
    }

    const nextStatus = status === 'paid' ? 'verified' : 'failed';
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(paymentOrders)
        .set({
          status: nextStatus,
          gatewayNotice: `Gateway webhook verified status: ${nextStatus}`,
        })
        .where(and(eq(paymentOrders.id, existing.id), ne(paymentOrders.status, 'verified')))
        .returning();

      if (!row) return existing;

      // Upgrade subscription tier entitlement atomically only after verified webhook payment
      if (nextStatus === 'verified') {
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

    res.json({ verified: true, order: updated });
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(500).json({ error: 'Webhook verification failed.' });
  }
});

apiRouter.post('/payments/:id/refund-request', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const [existing] = await db
      .select()
      .from(paymentOrders)
      .where(and(eq(paymentOrders.id, Number(req.params.id)), eq(paymentOrders.userId, req.dbUser!.id)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Payment order not found.' });
    if (existing.status !== 'verified') {
      return res.status(400).json({ error: 'Only verified settled payments are eligible for a refund.' });
    }
    const [updated] = await db
      .update(paymentOrders)
      .set({
        status: 'refunded',
        gatewayNotice: 'Refund requested and queued for merchant settlement reversal.',
      })
      .where(eq(paymentOrders.id, existing.id))
      .returning();
    res.json({ order: updated });
  } catch (error) {
    console.error('Refund error:', error);
    res.status(500).json({ error: 'Failed to process refund request.' });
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
    const [updated] = await db
      .update(users)
      .set({
        role: nextRole,
        subscriptionTier: nextTier,
        isSuspended: isSuspended !== undefined ? Boolean(isSuspended) : undefined,
      })
      .where(eq(users.id, targetUserId))
      .returning();
    if (!updated) return res.status(404).json({ error: 'User not found.' });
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
      const [row] = await tx
        .update(withdrawals)
        .set({
          status,
          reference: confirmRef || undefined,
        })
        .where(and(eq(withdrawals.id, id), eq(withdrawals.status, 'pending')))
        .returning();

      if (!row) return null;

      // Atomically refund balance on rejection (never double-refunds due to pending guard)
      if (status === 'rejected') {
        await tx
          .update(users)
          .set({
            realBalanceUsd: sql`ROUND((${users.realBalanceUsd} + ${row.amountUsd})::numeric, 2)::real`,
          })
          .where(eq(users.id, row.userId));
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

async function settlePaidVideoSale(reference: string) {
  return db.transaction(async (tx) => {
    const [paidSale] = await tx
      .update(videoSales)
      .set({ status: 'paid' })
      .where(and(eq(videoSales.reference, reference), eq(videoSales.status, 'pending')))
      .returning();

    if (!paidSale) return null;

    await tx
      .update(videos)
      .set({ sales: sql`${videos.sales} + 1` })
      .where(eq(videos.id, paidSale.videoId));

    await tx
      .update(users)
      .set({ realBalanceUsd: sql`${users.realBalanceUsd} + ${paidSale.sellerEarningsUsd}` })
      .where(eq(users.id, paidSale.sellerUserId));

    const [orphanSetting] = await tx
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'orphan_fund_total_usd'))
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

    return paidSale;
  });
}

const VIDEO_CHUNKS_DIR = path.resolve(VIDEO_UPLOAD_DIR, 'chunks');
const MAX_VIDEO_BYTES = 500 * 1024 * 1024; // 500 MB
const MAX_VIDEO_DURATION_SEC = 185; // 3 minutes (5s grace for container rounding)
const DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB chunks (well below Cloud Run 32 MB request cap)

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

// Step 1: Initialize resumable chunked upload session (up to 500MB, max 3 minutes)
apiRouter.post('/videos/upload/init', requireAuth, async (req: AuthRequest, res: Response) => {
  const user = req.dbUser!;
  const { fileSize, mimeType, durationSec, uploadId: existingId } = req.body ?? {};
  const sizeNum = Number(fileSize || 0);
  const durNum = Number(durationSec || 0);
  const cleanMime = String(mimeType || 'video/mp4').slice(0, 80);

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
  if (fs.existsSync(ownerFile)) {
    const ownerId = Number(fs.readFileSync(ownerFile, 'utf8').trim());
    if (ownerId !== user.id && user.role !== 'admin') {
      return res.status(403).json({ error: 'You do not own this upload session.' });
    }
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
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length === 0) {
        return res.status(400).json({ error: 'Empty video file.' });
      }
      const realExt = detectRealVideoExt(buf);
      if (!realExt) {
        return res.status(400).json({ error: 'Please upload a real MP4, WebM, or MOV video.' });
      }
      fs.mkdirSync(VIDEO_UPLOAD_DIR, { recursive: true });
      const baseId = crypto.randomUUID();
      const rawFilename = `${baseId}-raw${realExt}`;
      const out720Name = `${baseId}.mp4`;
      const out480Name = `${baseId}-480.mp4`;
      const posterName = `${baseId}-poster.jpg`;
      const rawPath = path.resolve(VIDEO_UPLOAD_DIR, rawFilename);
      await fs.promises.writeFile(rawPath, buf);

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
  if (!/^[a-zA-Z0-9._-]+$/.test(safeName)) {
    return res.status(400).json({ error: 'Invalid filename.' });
  }
  const targetPath = path.resolve(VIDEO_UPLOAD_DIR, safeName);
  if (!targetPath.startsWith(VIDEO_UPLOAD_DIR + path.sep) || !fs.existsSync(targetPath)) {
    return res.status(404).json({ error: 'Video not found.' });
  }

  // Gate paid reel videos behind server-verified ownership/purchase
  try {
    const mediaUrl = `/api/videos/media/${safeName.replace(/-480\.mp4$/i, '.mp4')}`;
    const [vid] = await db.select().from(videos).where(eq(videos.videoUrl, mediaUrl)).limit(1);
    if (vid && vid.forSale && Number(vid.priceUsd) > 0) {
      const resolvedUser = await resolveOptionalAuthUser(req);
      if (!resolvedUser) {
        return res.status(401).json({ error: 'Sign in and unlock this reel to watch.' });
      }
      if (resolvedUser.role !== 'admin' && resolvedUser.id !== vid.sellerUserId) {
        const [paid] = await db
          .select({ id: videoSales.id })
          .from(videoSales)
          .where(
            and(
              eq(videoSales.videoId, vid.id),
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

    const cleanUrl = String(videoUrl || '').trim();
    if (cleanUrl && !cleanUrl.startsWith('/api/videos/media/') && !cleanUrl.startsWith('https://')) {
      return res.status(400).json({ error: 'Invalid video URL.' });
    }

    if (wantsToSell) {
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
        agreedToSell: wantsToSell ? hasAgreed || true : false,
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
  } catch (error) {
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
    const hash = signPaynowFields(payloadFields, integrationKey);
    const bodyParams = new URLSearchParams({ ...payloadFields, hash });

    const pnRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: bodyParams.toString(),
    });
    const rawText = await pnRes.text();
    const parsed = parsePaynowFormResponse(rawText);

    if ((parsed.status || '').toLowerCase() !== 'ok') {
      return res.status(400).json({
        success: false,
        error: parsed.error || 'Payment failed - Paynow rejected transaction. No money moved.',
      });
    }

    await db.insert(videoSales).values({
      videoId: video.id,
      buyerUserId: buyer.id,
      sellerUserId: video.sellerUserId,
      reference,
      method: payMethod,
      phone: cleanPhone,
      amountUsd: price,
      sellerEarningsUsd: sellerEarnings,
      orphanShareUsd: orphanShare,
      pollUrl: parsed.pollurl || '',
      status: 'pending',
    });

    res.json({
      success: true,
      status: 'pending_confirmation',
      reference,
      pollUrl: parsed.pollurl || null,
      browserUrl: parsed.browserurl || null,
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
    if (!reference) {
      return res.status(400).json({ paid: false, error: 'Transaction reference is required.' });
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

    const pollRes = await fetch(parsedPoll.toString(), { method: 'GET' });
    const rawPoll = await pollRes.text();
    const fields = parsePaynowFormResponse(rawPoll);
    const pnStatus = (fields.status || '').toLowerCase();

    if (pnStatus === 'paid' || pnStatus === 'awaiting delivery') {
      await settlePaidVideoSale(sale.reference);
      return res.json({
        paid: true,
        status: 'paid',
        message: `Payment verified! Seller earned $${sale.sellerEarningsUsd.toFixed(2)} (90%) and $${sale.orphanShareUsd.toFixed(2)} (10%) went to Vusani Orphans.`,
      });
    }

    if (pnStatus === 'cancelled' || pnStatus === 'failed') {
      await db.update(videoSales).set({ status: 'failed' }).where(eq(videoSales.id, sale.id));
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

    const reference = String(body.reference || '');
    const status = String(body.status || '').toLowerCase();
    if (reference.startsWith('VUSANI-')) {
      const paidAmountUsd = body.amount !== undefined ? Number(body.amount) : undefined;
      const result = await settleMukandoContribution({
        reference,
        paidAmountUsd,
        providerStatus: status,
        rawPayload: body,
      });
      if (result.outcome === 'amount_mismatch') {
        return res.status(400).send('Amount mismatch');
      }
      return res.send('OK');
    }
    if (reference && (status === 'paid' || status === 'awaiting delivery')) {
      if (reference.startsWith('VUSTUT-')) {
        await settlePaidTutorialSale(reference);
      } else {
        await settlePaidVideoSale(reference);
      }
    } else if (reference && (status === 'cancelled' || status === 'failed')) {
      if (reference.startsWith('VUSTUT-')) {
        await db
          .update(tutorialSales)
          .set({ status: 'failed' })
          .where(and(eq(tutorialSales.reference, reference), eq(tutorialSales.status, 'pending')));
      } else {
        await db
          .update(videoSales)
          .set({ status: 'failed' })
          .where(and(eq(videoSales.reference, reference), eq(videoSales.status, 'pending')));
      }
    }
    res.send('OK');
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

    const [vid] = await db.select({ id: videos.id }).from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!vid) return res.status(404).json({ error: 'Video not found.' });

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
    if (vid.videoUrl.startsWith('/api/videos/media/') && vid.videoUrl.endsWith('.mp4')) {
      tryUnlink(vid.videoUrl.replace(/\.mp4$/i, '-poster.jpg'));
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
    const cleanPhone = String(req.body?.phone || '').replace(/[^\d+]/g, '').slice(0, 20);
    const cleanMethod = ['EcoCash', 'OneMoney', 'InnBucks'].includes(String(req.body?.method))
      ? String(req.body.method)
      : 'EcoCash';

    if (cleanPhone.length < 9) {
      return res.status(400).json({ error: 'Enter your EcoCash / mobile number (e.g. 0771234567).' });
    }
    if (!Number.isFinite(rawAmount) || rawAmount < 1) {
      return res.status(400).json({ error: 'Minimum withdraw is $1.00 USD.' });
    }
    const cleanAmount = Number(rawAmount.toFixed(2));

    const result = await db.transaction(async (tx) => {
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
        return { insufficient: true, balance: Number(curr?.realBalanceUsd || 0) };
      }

      const reference = `VUSWDR-${user.id}-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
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

      return { insufficient: false, withdrawal: created, balance: Number(debited.realBalanceUsd) };
    });

    if (result.insufficient) {
      return res.status(400).json({
        error: `You only have $${result.balance.toFixed(2)}. You cannot withdraw more than you earned.`,
      });
    }

    await createNotification({
      userId: user.id,
      category: 'withdrawal',
      title: 'Withdrawal request submitted',
      body: `We received your $${cleanAmount.toFixed(2)} ${cleanMethod} withdrawal to ${cleanPhone}${result.withdrawal?.reference ? ` (Ref: ${result.withdrawal.reference})` : ''}.`,
    });

    res.status(201).json({
      withdrawal: result.withdrawal,
      realBalanceUsd: result.balance,
      message: `Withdraw request for $${cleanAmount.toFixed(2)} to ${cleanPhone} sent! Vusani team will send via ${cleanMethod} soon.`,
    });
  } catch (error) {
    console.error('Create withdrawal error:', error);
    res.status(500).json({ error: 'Failed to submit withdrawal request.' });
  }
});

async function settlePaidTutorialSale(reference: string) {
  return db.transaction(async (tx) => {
    const [paidSale] = await tx
      .update(tutorialSales)
      .set({ status: 'paid' })
      .where(and(eq(tutorialSales.reference, reference), eq(tutorialSales.status, 'pending')))
      .returning();

    if (!paidSale) return null;

    await tx
      .update(tutorials)
      .set({ sales: sql`${tutorials.sales} + 1` })
      .where(eq(tutorials.id, paidSale.tutorialId));

    await tx
      .update(users)
      .set({ realBalanceUsd: sql`${users.realBalanceUsd} + ${paidSale.sellerEarningsUsd}` })
      .where(eq(users.id, paidSale.sellerUserId));

    const [orphanSetting] = await tx
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'orphan_fund_total_usd'))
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

    return paidSale;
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
    const hash = signPaynowFields(payloadFields, integrationKey);
    const bodyParams = new URLSearchParams({ ...payloadFields, hash });

    const pnRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: bodyParams.toString(),
    });
    const rawText = await pnRes.text();
    const parsed = parsePaynowFormResponse(rawText);

    if ((parsed.status || '').toLowerCase() !== 'ok') {
      return res.status(400).json({
        success: false,
        error: parsed.error || 'Payment failed - Paynow rejected transaction. No money moved.',
      });
    }

    await db.insert(tutorialSales).values({
      tutorialId: tut.id,
      buyerUserId: buyer.id,
      sellerUserId: tut.sellerUserId,
      reference,
      method: payMethod,
      phone: cleanPhone,
      amountUsd: price,
      sellerEarningsUsd: sellerEarnings,
      orphanShareUsd: orphanShare,
      pollUrl: parsed.pollurl || '',
      status: 'pending',
    });

    res.json({
      success: true,
      reference,
      browserUrl: parsed.browserurl || null,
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
    if (!reference) {
      return res.status(400).json({ paid: false, error: 'Transaction reference is required.' });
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

    const pollRes = await fetch(parsedPoll.toString(), { method: 'GET' });
    const rawPoll = await pollRes.text();
    const fields = parsePaynowFormResponse(rawPoll);
    const pnStatus = (fields.status || '').toLowerCase();

    if (pnStatus === 'paid' || pnStatus === 'awaiting delivery') {
      const paidAmt = fields.amount !== undefined ? Number(fields.amount) : null;
      if (paidAmt !== null && (!Number.isFinite(paidAmt) || Math.abs(paidAmt - sale.amountUsd) > 0.01)) {
        return res.status(409).json({
          paid: false,
          status: 'amount_mismatch',
          error: 'Paid amount did not match tutorial price. Contact support.',
        });
      }
      await settlePaidTutorialSale(sale.reference);
      return res.json({
        paid: true,
        status: 'paid',
        message: 'Payment verified! Full tutorial unlocked.',
      });
    }

    if (pnStatus === 'cancelled' || pnStatus === 'failed') {
      await db.update(tutorialSales).set({ status: 'failed' }).where(eq(tutorialSales.id, sale.id));
      return res.json({ paid: false, status: 'failed', error: 'Payment cancelled or failed - no money moved.' });
    }

    res.json({ paid: false, status: fields.status || 'pending' });
  } catch (error) {
    console.error('Tutorial Paynow poll error:', error);
    res.status(500).json({ paid: false, error: 'Failed to verify Paynow status.' });
  }
});
