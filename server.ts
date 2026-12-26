import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { apiRouter } from './src/server/routes.ts';
import { shopRouter } from './src/server/shopRoutes.ts';
import { mukandoRouter } from './src/server/mukandoRoutes.ts';
import { mukandoMoneyRouter } from './src/server/mukandoMoneyRoutes.ts';
import { jobsRouter } from './src/server/jobsRoutes.ts';
import { apiGate } from './src/server/apiGate.ts';
import { handleAppleCallback, handleGoogleCallback } from './src/server/socialAuth.ts';
import { ensureMarketplaceSchema } from './src/db/ensureMarketplace.ts';
import {
  blockPrototypePollution,
  createRateLimiter,
  isAllowedCorsOrigin,
} from './src/server/security.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  await ensureMarketplaceSchema();
  const app = express();
  const PORT = 3000;

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers (no X-Frame-Options so AI Studio preview iframe works cleanly)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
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

  // Rate limits (keyed by platform-trusted IP via trust proxy=1)
  const authLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: 'Too many sign-in attempts. Please wait a few minutes before trying again.',
  });
  const moneyLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    max: 30,
    message: 'Too many checkout or payment requests. Please wait a moment.',
  });
  const uploadLimiter = createRateLimiter({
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
  app.use('/api/auth/social', authLimiter);
  app.use('/api/auth/email-otp/send', authLimiter);
  app.use('/api/auth/email-otp/verify', authLimiter);
  app.use('/api/marketplace/orders', moneyLimiter);
  app.use('/api/payments', moneyLimiter);
  app.use('/api/paynow', moneyLimiter);
  app.use('/api/contributions/pay', moneyLimiter);
  app.use('/api/videos/upload', uploadLimiter);
  app.use('/api', generalApiLimiter);
  app.use('/api', apiGate);

  app.use('/api/mukando', mukandoRouter);
  app.use('/api', mukandoMoneyRouter);
  app.use('/api', jobsRouter);
  app.use('/api', shopRouter);
  app.use('/api', apiRouter);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // OAuth popup callback routes (register with and without trailing slash; Apple uses form_post)
  app.get(['/auth/callback/google', '/auth/callback/google/'], handleGoogleCallback);
  app.post(
    ['/auth/callback/apple', '/auth/callback/apple/'],
    express.urlencoded({ extended: false }),
    handleAppleCallback
  );
  app.get(['/auth/callback/apple', '/auth/callback/apple/'], handleAppleCallback);

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Vusani Business Assistant server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
