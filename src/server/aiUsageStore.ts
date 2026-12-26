import { recordOperationalEvent, logStructured } from './observability.ts';

/**
 * Server-side AI usage accounting & daily/global quota enforcement (V6 Problem 12).
 * Tracks provider, model, operation, estimated tokens, status, and latency per user.
 */

export interface AiUsageRecord {
  userId: number;
  provider: string;
  model: string;
  operation: string;
  estimatedTokens: number;
  status: 'ok' | 'error' | 'quota_blocked';
  latencyMs: number;
  timestamp: string;
}

const DAILY_USER_LIMIT = Math.max(
  10,
  Number(process.env.AI_USER_DAILY_LIMIT || 120) || 120
);
const GLOBAL_DAILY_LIMIT = Math.max(
  100,
  Number(process.env.AI_GLOBAL_DAILY_LIMIT || 10_000) || 10_000
);

interface DailyWindow {
  day: string;
  globalCalls: number;
  globalEstimatedTokens: number;
  perUserCalls: Map<number, number>;
}

let currentWindow: DailyWindow = {
  day: new Date().toISOString().slice(0, 10),
  globalCalls: 0,
  globalEstimatedTokens: 0,
  perUserCalls: new Map(),
};

const recentUsage: AiUsageRecord[] = [];
const MAX_RECENT_USAGE = 200;

function ensureTodayWindow(): DailyWindow {
  const today = new Date().toISOString().slice(0, 10);
  if (currentWindow.day !== today) {
    currentWindow = {
      day: today,
      globalCalls: 0,
      globalEstimatedTokens: 0,
      perUserCalls: new Map(),
    };
  }
  return currentWindow;
}

export function estimateTokens(text: string): number {
  const len = String(text || '').length;
  return Math.max(1, Math.ceil(len / 4));
}

export function checkDailyAndGlobalAiLimit(
  userId: number,
  isAdmin = false
): { allowed: true } | { allowed: false; error: string; scope: 'user_daily' | 'global_daily' } {
  const win = ensureTodayWindow();
  if (win.globalCalls >= GLOBAL_DAILY_LIMIT) {
    recordOperationalEvent('ai_error', 'Global daily AI call ceiling reached', {
      day: win.day,
      globalCalls: win.globalCalls,
      limit: GLOBAL_DAILY_LIMIT,
    });
    return {
      allowed: false,
      scope: 'global_daily',
      error: 'AI assistant is temporarily at today’s platform capacity. Please try again tomorrow.',
    };
  }
  const userCalls = win.perUserCalls.get(userId) || 0;
  const userLimit = isAdmin ? DAILY_USER_LIMIT * 5 : DAILY_USER_LIMIT;
  if (userCalls >= userLimit) {
    return {
      allowed: false,
      scope: 'user_daily',
      error: `Daily AI limit (${userLimit} requests) reached. Please try again tomorrow.`,
    };
  }
  return { allowed: true };
}

export function recordAiUsage(entry: Omit<AiUsageRecord, 'timestamp'>): void {
  const win = ensureTodayWindow();
  if (entry.status === 'ok') {
    win.globalCalls += 1;
    win.globalEstimatedTokens += Math.max(0, Math.floor(entry.estimatedTokens || 0));
    win.perUserCalls.set(entry.userId, (win.perUserCalls.get(entry.userId) || 0) + 1);
  } else if (entry.status === 'error') {
    recordOperationalEvent('ai_error', `AI call failed (${entry.operation})`, {
      provider: entry.provider,
      model: entry.model,
      latencyMs: entry.latencyMs,
    });
  }
  const stamped: AiUsageRecord = {
    ...entry,
    timestamp: new Date().toISOString(),
  };
  recentUsage.unshift(stamped);
  if (recentUsage.length > MAX_RECENT_USAGE) {
    recentUsage.length = MAX_RECENT_USAGE;
  }

  const pct = win.globalCalls / GLOBAL_DAILY_LIMIT;
  if (pct >= 0.8 && pct < 1 && win.globalCalls % 25 === 0) {
    logStructured('warn', 'AI daily global usage approaching configured limit', {
      day: win.day,
      globalCalls: win.globalCalls,
      limit: GLOBAL_DAILY_LIMIT,
    });
  }
}

export function getAiUsageReport() {
  const win = ensureTodayWindow();
  return {
    day: win.day,
    globalCalls: win.globalCalls,
    globalDailyLimit: GLOBAL_DAILY_LIMIT,
    userDailyLimit: DAILY_USER_LIMIT,
    globalEstimatedTokens: win.globalEstimatedTokens,
    activeUsersToday: win.perUserCalls.size,
    recentUsage: recentUsage.slice(0, 30),
  };
}
