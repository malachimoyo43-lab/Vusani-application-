import { getLocalFinanceData, getLocalWorkspace, readJson, STORAGE_KEYS, writeJson } from './offlineStore.ts';
import { getTalkMode, getTalkModePromptRules, TalkLanguage, TalkMode } from './talkMode.ts';

export const MEMORY_STORAGE_KEY = 'vusani_user_memory';
export const AI_HISTORY_KEY = 'vusani_ai_history';

export interface DailyCheckIn {
  date: string;
  mood: string;
  note: string;
}

export interface UserBusinessMemory {
  uid: string;
  fullName: string;
  businessName: string;
  businessType: string;
  location: string;
  whatTheySell: string;
  monthlyIncomeGoal: string;
  biggestChallenge: string;
  language: TalkLanguage;
  onboardingCompleted: boolean;
  goals: string[];
  venturesCreated: Array<{ name: string; type: string; status: string; date: string }>;
  lessonsTouched: Array<{ title: string; status: 'started' | 'completed'; date: string }>;
  marketsViewed: Array<{ symbolOrTitle: string; saved?: boolean; date: string }>;
  dailyCheckIns: DailyCheckIn[];
  rememberedFacts: string[];
  updatedAt: string;
}

export interface SavedAiChatEntry {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode: string;
  timestamp: string;
}

function getActiveUid(): string {
  const storedUser = readJson<any | null>(STORAGE_KEYS.USER, null);
  return String(storedUser?.uid || storedUser?.id || 'guest-default');
}

export function createEmptyMemory(uid?: string): UserBusinessMemory {
  const storedUser = readJson<any | null>(STORAGE_KEYS.USER, null);
  const resolvedUid = uid || getActiveUid();
  return {
    uid: resolvedUid,
    fullName: storedUser?.displayName || storedUser?.name || (storedUser?.isGuest ? 'Guest Founder' : 'Founder'),
    businessName: '',
    businessType: '',
    location: storedUser?.city || 'Harare',
    whatTheySell: '',
    monthlyIncomeGoal: '$500',
    biggestChallenge: '',
    language: 'mix',
    onboardingCompleted: false,
    goals: [],
    venturesCreated: [],
    lessonsTouched: [],
    marketsViewed: [],
    dailyCheckIns: [],
    rememberedFacts: [],
    updatedAt: new Date().toISOString(),
  };
}

export function getUserMemory(uidOverride?: string): UserBusinessMemory {
  const uid = uidOverride || getActiveUid();
  const map = readJson<Record<string, UserBusinessMemory>>(MEMORY_STORAGE_KEY, {});
  if (map && typeof map === 'object' && map[uid]) {
    return {
      ...createEmptyMemory(uid),
      ...map[uid],
      uid,
      goals: Array.isArray(map[uid].goals) ? map[uid].goals : [],
      venturesCreated: Array.isArray(map[uid].venturesCreated) ? map[uid].venturesCreated : [],
      lessonsTouched: Array.isArray(map[uid].lessonsTouched) ? map[uid].lessonsTouched : [],
      marketsViewed: Array.isArray(map[uid].marketsViewed) ? map[uid].marketsViewed : [],
      dailyCheckIns: Array.isArray(map[uid].dailyCheckIns) ? map[uid].dailyCheckIns : [],
      rememberedFacts: Array.isArray(map[uid].rememberedFacts) ? map[uid].rememberedFacts : [],
    };
  }
  return createEmptyMemory(uid);
}

export function saveUserMemory(patch: Partial<UserBusinessMemory>, uidOverride?: string): UserBusinessMemory {
  const uid = uidOverride || getActiveUid();
  const map = readJson<Record<string, UserBusinessMemory>>(MEMORY_STORAGE_KEY, {});
  const current = getUserMemory(uid);
  const next: UserBusinessMemory = {
    ...current,
    ...patch,
    uid,
    updatedAt: new Date().toISOString(),
  };
  writeJson(MEMORY_STORAGE_KEY, {
    ...(map && typeof map === 'object' ? map : {}),
    [uid]: next,
  });
  return next;
}

export function getAiHistory(uidOverride?: string): SavedAiChatEntry[] {
  const uid = uidOverride || getActiveUid();
  const map = readJson<Record<string, SavedAiChatEntry[]>>(AI_HISTORY_KEY, {});
  const list = map && typeof map === 'object' ? map[uid] : [];
  return Array.isArray(list) ? list : [];
}

export function appendAiHistory(entry: Omit<SavedAiChatEntry, 'id' | 'timestamp'>, uidOverride?: string): SavedAiChatEntry[] {
  const uid = uidOverride || getActiveUid();
  const map = readJson<Record<string, SavedAiChatEntry[]>>(AI_HISTORY_KEY, {});
  const current = getAiHistory(uid);
  const next = [
    ...current,
    {
      ...entry,
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    },
  ].slice(-50); // keep last 50 messages per user
  writeJson(AI_HISTORY_KEY, {
    ...(map && typeof map === 'object' ? map : {}),
    [uid]: next,
  });
  return next;
}

export function getRecentAssistantAnswers(count = 10): string[] {
  return getAiHistory()
    .filter((m) => m.role === 'assistant')
    .slice(-count)
    .map((m) => m.content);
}

export function learnFactsFromMessage(message: string): string[] {
  const text = message.trim();
  const updated: string[] = [];
  const mem = getUserMemory();

  const sellMatch = text.match(/\bi (?:now )?sell ([^.!?\n]{3,60})/i);
  if (sellMatch) {
    const item = sellMatch[1].trim();
    saveUserMemory({ whatTheySell: item });
    updated.push(`Updated what you sell: ${item}`);
  }

  const basedMatch = text.match(/\bi (?:am based|live|operate|am) in ([a-zA-Z\s]{3,35})/i);
  if (basedMatch) {
    const loc = basedMatch[1].trim();
    saveUserMemory({ location: loc });
    updated.push(`Updated location: ${loc}`);
  }

  const bizMatch = text.match(/\bmy business (?:name )?is ([^.!?\n]{2,50})/i);
  if (bizMatch) {
    const bName = bizMatch[1].trim();
    saveUserMemory({ businessName: bName });
    updated.push(`Updated business name: ${bName}`);
  }

  const goalMatch = text.match(/\bmy (?:monthly )?goal is (\$?\d[\d,]*(?:\s*(?:usd|zig|a month|per month))?)/i);
  if (goalMatch) {
    const g = goalMatch[1].trim();
    saveUserMemory({
      monthlyIncomeGoal: g,
      goals: [g, ...mem.goals.filter((x) => x !== g)].slice(0, 8),
    });
    updated.push(`Updated monthly goal: ${g}`);
  }

  const struggleMatch = text.match(/\bmy (?:biggest )?(?:struggle|challenge|problem) is ([^.!?\n]{4,80})/i);
  if (struggleMatch) {
    const ch = struggleMatch[1].trim();
    saveUserMemory({ biggestChallenge: ch });
    updated.push(`Saved current challenge: ${ch}`);
  }

  if (updated.length > 0) {
    const latest = getUserMemory();
    const facts = Array.from(new Set([...updated, ...latest.rememberedFacts])).slice(0, 12);
    saveUserMemory({ rememberedFacts: facts });
  }
  return updated;
}

export function recordVentureInMemory(name: string, type: string, status = 'Active') {
  const mem = getUserMemory();
  const next = [{ name, type, status, date: new Date().toISOString().slice(0, 10) }, ...mem.venturesCreated.filter((v) => v.name !== name)].slice(0, 15);
  saveUserMemory({
    businessName: mem.businessName || name,
    businessType: mem.businessType || type,
    venturesCreated: next,
  });
}

export function recordLessonInMemory(title: string, status: 'started' | 'completed') {
  const mem = getUserMemory();
  const next = [{ title, status, date: new Date().toISOString().slice(0, 10) }, ...mem.lessonsTouched.filter((l) => l.title !== title)].slice(0, 20);
  saveUserMemory({ lessonsTouched: next });
}

export function recordMarketInMemory(symbolOrTitle: string, saved = false) {
  const mem = getUserMemory();
  const next = [{ symbolOrTitle, saved, date: new Date().toISOString().slice(0, 10) }, ...mem.marketsViewed.filter((m) => m.symbolOrTitle !== symbolOrTitle)].slice(0, 20);
  saveUserMemory({ marketsViewed: next });
}

export function recordDailyCheckIn(mood: string, note: string) {
  const mem = getUserMemory();
  const today = new Date().toISOString().slice(0, 10);
  const next = [{ date: today, mood, note }, ...mem.dailyCheckIns.filter((c) => c.date !== today)].slice(0, 30);
  saveUserMemory({ dailyCheckIns: next });
}

export function getLiveBusinessSnapshot() {
  const ws = getLocalWorkspace();
  const fin = getLocalFinanceData();
  const txs = Array.isArray(fin.transactions) ? fin.transactions : [];
  const actuals = txs.filter((t) => t?.recordSource === 'actual');
  const salesCount = actuals.filter((t) => t?.type === 'sale' || t?.type === 'income').length;
  const revenue = actuals
    .filter((t) => t?.type === 'sale' || t?.type === 'income')
    .reduce((s, t) => s + Number(t.amount || 0), 0);
  const expenses = actuals
    .filter((t) => t?.type === 'expense')
    .reduce((s, t) => s + Number(t.amount || 0), 0);
  const recentTx = txs[0];
  return {
    businessesCount: Array.isArray(ws.businesses) ? ws.businesses.length : 0,
    primaryBusiness: ws.businesses?.[0] || null,
    salesCount,
    txCount: txs.length,
    revenue,
    expenses,
    netProfit: revenue - expenses,
    recentTx,
  };
}

export function buildMemorySummary(): string {
  const mem = getUserMemory();
  const snap = getLiveBusinessSnapshot();
  const parts: string[] = [];
  if (mem.fullName) parts.push(`Founder: ${mem.fullName}`);
  if (mem.businessName || snap.primaryBusiness?.name) {
    parts.push(`Business: ${mem.businessName || snap.primaryBusiness?.name}`);
  }
  if (mem.businessType || snap.primaryBusiness?.industry) {
    parts.push(`Type: ${mem.businessType || snap.primaryBusiness?.industry}`);
  }
  if (mem.whatTheySell) parts.push(`Sells: ${mem.whatTheySell}`);
  if (mem.location) parts.push(`Location: ${mem.location}`);
  if (mem.monthlyIncomeGoal) parts.push(`Monthly Goal: ${mem.monthlyIncomeGoal}`);
  if (mem.biggestChallenge) parts.push(`Current Challenge: ${mem.biggestChallenge}`);
  if (snap.txCount > 0) {
    parts.push(`Recorded Revenue: $${snap.revenue.toFixed(2)}, Expenses: $${snap.expenses.toFixed(2)}, Net: $${snap.netProfit.toFixed(2)} (${snap.txCount} ledger entries)`);
  }
  if (mem.lessonsTouched.length > 0) {
    parts.push(`Recent Academy Lesson: ${mem.lessonsTouched[0].title} (${mem.lessonsTouched[0].status})`);
  }
  return parts.join('\n');
}

export function buildPersonalizedPrompt(options?: { talkMode?: TalkMode; shortMode?: boolean; friendChatMode?: boolean }): string {
  const mem = getUserMemory();
  const mode = options?.talkMode || getTalkMode();
  const snap = getLiveBusinessSnapshot();
  const history = getAiHistory().slice(-6);

  const talkRules = getTalkModePromptRules(mode, mem.language, Boolean(options?.shortMode));
  const friendAddon = options?.friendChatMode
    ? '\nEXTRA CONTEXT: User tapped "My Friend" check-in mode. Listen warmly, ask how they are feeling about work and life, celebrate small wins, and give gentle practical encouragement.'
    : '';

  const historyBlock =
    history.length > 0
      ? `\nRecent chat memory:\n${history.map((h) => `${h.role === 'user' ? 'User' : 'Vusani'}: ${h.content.slice(0, 180)}`).join('\n')}`
      : '';

  return `You are Vusani Business Assistant for Vusani Youth Movement in Zimbabwe — a personal partner who remembers this user deeply.
Vusani Contact: Vusaniyouthmovement@gmail.com | +263 78 221 6626 | +263 77 583 9686
Your 3-part mission:
1. Help ORPHANS — school fees, food, shelter, mentorship, counselling, and finding sponsors.
2. Help SMALL BUSINESSES / SMALL SHOPS — pricing, marketing, Paynow/EcoCash, budgeting, growing customers.
3. Help YOUTH — jobs, CVs, business ideas, leadership.

${talkRules}${friendAddon}

USER MEMORY PROFILE:
${buildMemorySummary() || 'New founder setting up their venture in Zimbabwe.'}
Active Ventures: ${mem.venturesCreated.map((v) => `${v.name} (${v.type})`).join(', ') || snap.primaryBusiness?.name || 'None recorded yet'}
Remembered Facts: ${mem.rememberedFacts.join(' | ') || 'None yet'}
${historyBlock}

INSTRUCTIONS:
- Address the user personally using their name (${mem.fullName || 'Founder'}), business (${mem.businessName || 'their hustle'}), what they sell (${mem.whatTheySell || 'their products'}), and location (${mem.location || 'Zimbabwe'}).
- Reference their real numbers when relevant ($${snap.revenue.toFixed(2)} recorded revenue, $${snap.expenses.toFixed(2)} expenses).
- Use realistic Zimbabwe business figures in USD and ZiG, Paynow/EcoCash/InnBucks considerations, ZIMRA/PBC rules where relevant.
- Always answer simply and warmly in clear English (+ gentle Shona if helpful), never say you are stuck (connect to the Vusani team when needed), and end with one clear next step: "Do you want me to..."`;
}

export function buildMemoryWelcome(userName?: string): string {
  const mem = getUserMemory();
  const snap = getLiveBusinessSnapshot();
  const history = getAiHistory();
  const lastUserMsg = [...history].reverse().find((m) => m.role === 'user');
  const mode = getTalkMode();
  const name = userName || mem.fullName || 'Founder';
  const biz = mem.businessName || snap.primaryBusiness?.name || mem.businessType || 'your business';

  if (mode === 'professional') {
    const ledgerNote =
      snap.txCount > 0
        ? `Your ledger currently reflects $${snap.revenue.toFixed(2)} in recorded inflows and $${snap.netProfit.toFixed(2)} net profit.`
        : 'Your ledger has no transactions logged yet.';
    const topicNote = lastUserMsg
      ? ` Last session focused on "${lastUserMsg.content.slice(0, 65)}".`
      : '';
    return `Welcome back, ${name}. Vusani is ready to advise ${biz}${mem.location ? ` (${mem.location})` : ''}.${topicNote} ${ledgerNote} How would you like to proceed today?`;
  }

  const greetingPrefix =
    mem.language === 'ndebele'
      ? `Salibonani ${name}!`
      : mem.language === 'english'
        ? `Welcome back ${name}!`
        : `Mhoro ${name}!`;

  if (lastUserMsg) {
    const sellPart = mem.whatTheySell ? ` with your ${mem.whatTheySell}` : '';
    const ledgerPart =
      snap.salesCount > 0
        ? ` I see you've logged $${snap.revenue.toFixed(2)} in sales already — sharp sharp!`
        : '';
    return `${greetingPrefix} Last time we talked about "${lastUserMsg.content.slice(0, 55)}". How are things moving${sellPart} in ${mem.location || 'town'}?${ledgerPart}`;
  }

  if (mem.businessName || mem.whatTheySell) {
    return `${greetingPrefix} Good to see you back at ${biz}! ${
      mem.biggestChallenge
        ? `Ready to tackle "${mem.biggestChallenge}" together today?`
        : `What are we selling or planning today?`
    }`;
  }

  return `${greetingPrefix} I'm your Vusani business friend. Tell me what you sell or what's on your mind today and we will plan it step by step!`;
}
