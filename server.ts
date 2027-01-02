import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { apiRouter } from './src/server/routes.ts';
import { shopRouter } from './src/server/shopRoutes.ts';
import { mukandoRouter } from './src/server/mukandoRoutes.ts';
import { mukandoMoneyRouter } from './src/server/mukandoMoneyRoutes.ts';
import { walletRouter } from './src/server/walletRoutes.ts';
import { jobsRouter } from './src/server/jobsRoutes.ts';
import { apiGate } from './src/server/apiGate.ts';
import { ensureMarketplaceSchema } from './src/db/ensureMarketplace.ts';
import { assertRequiredSchema } from './src/db/index.ts';
import { verifyDatabaseIntegrity } from './src/db/migrationVerifier.ts';
import { getSessionSecret } from './src/lib/session.ts';
import { attachRequestId, logStructured } from './src/server/observability.ts';
import { startScheduledReconciliationJob } from './src/server/reconciliationService.ts';
import { startOrderExpiryJob } from './src/server/paymentService.ts';
import { startEscrowReleaseJob } from './src/server/escrowService.ts';
import { startMarketplaceReconciliationJob } from './src/server/marketplaceReconciliationService.ts';
import {
  blockPrototypePollution,
  createRateLimiter,
  createSharedRateLimiter,
  isAllowedCorsOrigin,
  resolveTrustProxySetting,
} from './src/server/security.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  getSessionSecret();
  await ensureMarketplaceSchema();
  await assertRequiredSchema();
  try {
    const integrity = await verifyDatabaseIntegrity();
    if (!integrity.ok) {
      logStructured('warn', 'Database integrity verification reported missing protections', {
        missingColumns: integrity.missingColumns,
        missingCheckConstraints: integrity.missingCheckConstraints,
        missingUniqueProtections: integrity.missingUniqueProtections,
        migrationUpToDate: integrity.migrationUpToDate,
      });
      if (process.env.REQUIRE_MIGRATION_VERSION === 'true') {
        throw new Error('Database integrity check failed under REQUIRE_MIGRATION_VERSION=true.');
      }
    } else if (process.env.REQUIRE_MIGRATION_VERSION === 'true' && !integrity.migrationUpToDate) {
      throw new Error(
        `Database migration version missing: expected ${integrity.expectedMigrationVersion}.`
      );
    }
  } catch (err) {
    if (process.env.REQUIRE_MIGRATION_VERSION === 'true') throw err;
    logStructured('warn', 'Database integrity verification skipped during startup', {
      error: (err as Error)?.message || String(err),
    });
  }
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.set('trust proxy', resolveTrustProxySetting());
  app.disable('x-powered-by');
  app.use(attachRequestId);

  // Security headers with per-request nonce CSP (no X-Frame-Options so AI Studio preview iframe works cleanly)
  app.use((req, res, next) => {
    const isProd = process.env.NODE_ENV === 'production';
    const cspNonce = crypto.randomBytes(16).toString('base64');
    res.locals.cspNonce = cspNonce;

    const approvedScriptOrigins =
      'https://maps.googleapis.com https://maps.gstatic.com https://js.stripe.com';
    const scriptSrc = isProd
      ? `script-src 'self' 'nonce-${cspNonce}' ${approvedScriptOrigins}`
      : `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${approvedScriptOrigins}`;

    const isApiRequest = (req.path || '').startsWith('/api');
    const customAncestors = String(process.env.ALLOWED_FRAME_ANCESTORS || '').trim();
    const allowAiStudioPreview = !isProd || process.env.AI_STUDIO_PREVIEW === 'true';
    const frameAncestors = isApiRequest
      ? "frame-ancestors 'none'"
      : customAncestors
        ? `frame-ancestors 'self' ${customAncestors}`
        : allowAiStudioPreview
          ? "frame-ancestors 'self' https://aistudio.google.com https://*.googleusercontent.com"
          : "frame-ancestors 'self'";

    const cspHeaderName =
      process.env.CSP_REPORT_ONLY === 'true'
        ? 'Content-Security-Policy-Report-Only'
        : 'Content-Security-Policy';

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
    res.setHeader(
      cspHeaderName,
      `default-src 'self'; object-src 'none'; base-uri 'self'; ${frameAncestors}; form-action 'self' https://www.paynow.co.zw https://checkout.stripe.com; img-src 'self' data: blob: https:; media-src 'self' blob: https:; font-src 'self' data: https:; style-src 'self' 'unsafe-inline' https:; ${scriptSrc}; connect-src 'self' https: wss:`
    );
    if (isProd && (req.secure || req.headers['x-forwarded-proto'] === 'https')) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Strict CORS allowlist (never reflect arbitrary origins with credentials)
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isAllowedCorsOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Idempotency-Key, X-Idempotency-Key, Stripe-Signature');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  // Never cache private API responses across users
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  app.use(
    express.json({
      limit: '6mb',
      verify: (req, _res, buf) => {
        if ((req.url || '').split('?')[0].replace(/\/+$/, '') === '/api/payments/webhook') {
          (req as any).rawBody = Buffer.from(buf);
        }
      },
    })
  );
  app.use(blockPrototypePollution);

  // Shared DB-backed rate limits for sensitive routes (multi-instance & restart safe)
  const authLimiter = createSharedRateLimiter({
    bucket: 'auth',
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: 'Too many sign-in attempts. Please wait a few minutes before trying again.',
  });
  const moneyLimiter = createSharedRateLimiter({
    bucket: 'money',
    windowMs: 5 * 60 * 1000,
    max: 30,
    message: 'Too many checkout or payment requests. Please wait a moment.',
  });
  const uploadLimiter = createSharedRateLimiter({
    bucket: 'upload',
    windowMs: 10 * 60 * 1000,
    max: 15,
    message: 'Upload limit reached. Please wait a few minutes.',
  });
  const generalApiLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 160,
  });

  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/register', authLimiter);
  app.use('/api/auth/guest', authLimiter);
  app.use('/api/auth/forgot-password', authLimiter);
  app.use('/api/auth/reset-password', authLimiter);
  app.use('/api/auth/verify-email', authLimiter);
  app.use('/api/auth/email-otp/send', authLimiter);
  app.use('/api/auth/email-otp/verify', authLimiter);
  const webhookLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 180,
    message: 'Webhook rate limit reached.',
  });
  app.use('/api/payments/webhook', webhookLimiter);
  app.use('/api/paynow/result', webhookLimiter);
  app.use('/api/marketplace/orders', moneyLimiter);
  app.use('/api/payments', (req, res, next) => {
    if (req.path.replace(/\/+$/, '') === '/webhook') return next();
    return moneyLimiter(req, res, next);
  });
  app.use('/api/paynow', (req, res, next) => {
    if (req.path.replace(/\/+$/, '') === '/result') return next();
    return moneyLimiter(req, res, next);
  });
  app.use('/api/contributions/pay', moneyLimiter);
  app.use('/api/videos/upload', uploadLimiter);
  app.use('/api', generalApiLimiter);
  app.use('/api', apiGate);

  app.use('/api/mukando', mukandoRouter);
  app.use('/api', mukandoMoneyRouter);
  app.use('/api', walletRouter);
  app.use('/api', jobsRouter);
  app.use('/api', shopRouter);
  app.use('/api', apiRouter);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    const indexPath = path.join(distPath, 'index.html');
    const cachedIndexHtml = fs.existsSync(indexPath)
      ? fs.readFileSync(indexPath, 'utf8')
      : '';
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const nonce = String(res.locals?.cspNonce || '');
      if (!cachedIndexHtml || !nonce) {
        return res.sendFile(indexPath);
      }
      const htmlWithNonce = cachedIndexHtml.replace(
        /<script\b(?![^>]*\bnonce=)/gi,
        `<script nonce="${nonce}"`
      );
      res.type('html').send(htmlWithNonce);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  startScheduledReconciliationJob();
  startOrderExpiryJob();
  startEscrowReleaseJob();
  startMarketplaceReconciliationJob();

  app.listen(PORT, '0.0.0.0', () => {
    logStructured('info', 'Vusani Business Assistant server started', {
      port: PORT,
      env: process.env.NODE_ENV || 'development',
    });
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
