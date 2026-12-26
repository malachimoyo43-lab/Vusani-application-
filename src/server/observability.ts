import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Structured logging, request correlation, error counters, and incident tracking (V6 Problem 13).
 * Never logs passwords, session tokens, API keys, cookies, or authorization headers.
 */

export type OperationalEventType =
  | 'auth_failure'
  | 'payment_error'
  | 'webhook_delay'
  | 'db_failure'
  | 'ai_error'
  | 'server_5xx'
  | 'reconciliation_discrepancy'
  | 'rate_limit_hit'
  | 'upload_rejected';

interface IncidentEntry {
  id: string;
  type: OperationalEventType;
  message: string;
  requestId?: string;
  meta?: Record<string, string | number | boolean | null>;
  timestamp: string;
}

const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'cookie',
  'set-cookie',
  'secret',
  'apikey',
  'api_key',
  'signature',
  'stripe-signature',
  'sessionsecret',
]);

function redactObject(input: unknown, depth = 0): unknown {
  if (depth > 4 || input === null || typeof input !== 'object') return input;
  if (Array.isArray(input)) return input.slice(0, 20).map((item) => redactObject(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactObject(v, depth + 1);
    }
  }
  return out;
}

export function logStructured(
  level: 'info' | 'warn' | 'error',
  message: string,
  context?: Record<string, unknown>
): void {
  const payload = {
    level,
    message,
    timestamp: new Date().toISOString(),
    ...(context ? (redactObject(context) as Record<string, unknown>) : {}),
  };
  const line = JSON.stringify(payload);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

const counters: Record<OperationalEventType, number> = {
  auth_failure: 0,
  payment_error: 0,
  webhook_delay: 0,
  db_failure: 0,
  ai_error: 0,
  server_5xx: 0,
  reconciliation_discrepancy: 0,
  rate_limit_hit: 0,
  upload_rejected: 0,
};

const ALERT_THRESHOLDS: Partial<Record<OperationalEventType, number>> = {
  auth_failure: 25,
  payment_error: 5,
  db_failure: 5,
  ai_error: 10,
  server_5xx: 10,
  reconciliation_discrepancy: 1,
};

const recentIncidents: IncidentEntry[] = [];
const MAX_INCIDENTS = 100;

export function recordOperationalEvent(
  type: OperationalEventType,
  message: string,
  meta?: Record<string, string | number | boolean | null>,
  requestId?: string
): void {
  counters[type] = (counters[type] || 0) + 1;
  const entry: IncidentEntry = {
    id: crypto.randomUUID(),
    type,
    message: String(message || '').slice(0, 240),
    requestId,
    meta,
    timestamp: new Date().toISOString(),
  };
  recentIncidents.unshift(entry);
  if (recentIncidents.length > MAX_INCIDENTS) {
    recentIncidents.length = MAX_INCIDENTS;
  }
  const threshold = ALERT_THRESHOLDS[type];
  if (threshold && counters[type] >= threshold && counters[type] % threshold === 0) {
    logStructured('warn', `[ALERT] Operational threshold reached for ${type}`, {
      eventType: type,
      count: counters[type],
      threshold,
      requestId: requestId || null,
    });
  }
}

export function attachRequestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = String(req.headers['x-request-id'] || '').trim();
  const safeId = /^[A-Za-z0-9._-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  (req as any).requestId = safeId;
  res.setHeader('X-Request-Id', safeId);

  const startedAt = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - startedAt;
    if (res.statusCode >= 500) {
      recordOperationalEvent(
        'server_5xx',
        `HTTP ${res.statusCode} on ${req.method} ${req.path}`,
        { status: res.statusCode, durationMs },
        safeId
      );
    } else if (res.statusCode === 429) {
      recordOperationalEvent(
        'rate_limit_hit',
        `HTTP 429 on ${req.method} ${req.path}`,
        { status: 429, durationMs },
        safeId
      );
    }
  });
  next();
}

export function getMonitoringSnapshot() {
  const activeAlerts: Array<{ type: OperationalEventType; count: number; threshold: number }> = [];
  for (const [type, threshold] of Object.entries(ALERT_THRESHOLDS) as Array<[OperationalEventType, number]>) {
    if ((counters[type] || 0) >= threshold) {
      activeAlerts.push({ type, count: counters[type], threshold });
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    counters: { ...counters },
    activeAlerts,
    recentIncidents: recentIncidents.slice(0, 40),
  };
}
