import { buildMemorySummary, getUserMemory } from './assistantMemory.ts';
import { getLocalFinanceData, readJson, saveLocalFinanceData, writeJson } from './offlineStore.ts';
import { getPlannerItems } from './planner.ts';
import { analyzeBusinessDecision, DecisionAnalysis } from './decisionHelper.ts';
import { generateBrainReply } from './offlineBrain.ts';
import { getTalkMode } from './talkMode.ts';

export const CALL_HISTORY_KEY = 'vusani_call_history';

export interface CallLogEntry {
  id: string;
  date: string;
  durationSec: number;
  transcript: Array<{ role: 'user' | 'vusani'; text: string }>;
  summaryPoints: string[];
  actionItems: string[];
  loggedSalesCount: number;
}

export function getCallHistory(): CallLogEntry[] {
  const list = readJson<CallLogEntry[]>(CALL_HISTORY_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function saveCallLog(entry: CallLogEntry): CallLogEntry[] {
  const next = [entry, ...getCallHistory()].slice(0, 20);
  writeJson(CALL_HISTORY_KEY, next);
  return next;
}

export function buildCallWelcomeLine(): string {
  const mem = getUserMemory();
  const mode = getTalkMode();
  const today = new Date().toISOString().slice(0, 10);
  const todayTasks = getPlannerItems().filter((i) => i.date === today && !i.done);

  if (mode === 'professional') {
    return `Good day ${mem.fullName || 'Founder'}. Vusani voice advisory is live for ${mem.businessName || 'your enterprise'}. ${
      todayTasks.length > 0 ? `You have ${todayTasks.length} scheduled task(s) today.` : ''
    } How can I assist you right now?`;
  }

  return `Mhoro ${mem.fullName || 'shamwari'}! Sharp sharp — I'm right here on the line. ${
    todayTasks.length > 0
      ? `You have ${todayTasks.length} thing${todayTasks.length > 1 ? 's' : ''} on My Day today. `
      : ''
  }Tell me what's happening with ${mem.businessName || mem.whatTheySell || 'business'} — you can also say "I sold tomatoes for 10 dollars" and I will write it down for you!`;
}

export function processCallUtterance(spokenText: string): {
  replyText: string;
  autoLoggedSale?: { amount: number; description: string };
  decisionCard?: DecisionAnalysis;
  plannerReadout?: string[];
} {
  const lower = spokenText.toLowerCase();
  const mode = getTalkMode();

  // 1. Auto-log spoken sale: "I sold 5 chickens for $35" or "I sold tomatoes for 10"
  const saleMatch = spokenText.match(/\bi sold\s+(.+?)\s+(?:for|at)\s+\$?(\d+(?:\.\d+)?)/i);
  if (saleMatch) {
    const desc = saleMatch[1].trim();
    const amount = Number(saleMatch[2]);
    if (amount > 0) {
      const fin = getLocalFinanceData();
      const newTx = {
        id: -Date.now(),
        type: 'sale' as const,
        category: 'Sales',
        amount,
        currency: 'USD',
        description: `${desc} (Logged via Call Vusani)`,
        recordSource: 'actual' as const,
        txDate: new Date().toISOString().slice(0, 10),
        receiptRef: `CALL-${String(Date.now()).slice(-4)}`,
        offlinePending: true,
      };
      saveLocalFinanceData({ transactions: [newTx, ...fin.transactions] });
      const replyText =
        mode === 'friend'
          ? `Nice one! I wrote $${amount.toFixed(2)} for "${desc}" straight into your Vusani Finance book! Keep going!`
          : `Recorded $${amount.toFixed(2)} USD sale for "${desc}" directly into your Finance Ledger.`;
      return { replyText, autoLoggedSale: { amount, description: desc } };
    }
  }

  // 2. Read Today's Planner
  if (/my day|schedule|planner|tasks? today|appointments?/.test(lower)) {
    const today = new Date().toISOString().slice(0, 10);
    const items = getPlannerItems().filter((i) => i.date === today);
    const pending = items.filter((i) => !i.done);
    if (pending.length === 0) {
      return {
        replyText:
          mode === 'friend'
            ? `Your My Day list is totally clear right now! Tell me if you want to add something for tomorrow.`
            : `All scheduled tasks for today are currently completed.`,
        plannerReadout: [],
      };
    }
    const listText = pending.map((i) => `${i.time} ${i.title}`).join(', ');
    return {
      replyText:
        mode === 'friend'
          ? `Here is what's on your plate today: ${listText}. Want me to help with any of them?`
          : `Pending tasks on your schedule today: ${listText}.`,
      plannerReadout: pending.map((i) => `${i.time} · ${i.title}`),
    };
  }

  // 3. Quick Decision Helper on Call
  if (/should i |worth it|buy stock|invest \$?\d+|spend \$?\d+/.test(lower)) {
    const numMatch = spokenText.match(/\$?(\d+(?:\.\d+)?)/);
    const cost = numMatch ? Number(numMatch[1]) : 40;
    const analysis = analyzeBusinessDecision({
      scenario: spokenText,
      costUsd: cost,
      expectedSalesUsd: Math.round(cost * 1.45),
      talkMode: mode,
    });
    return {
      replyText: `${analysis.riskLabel}. ${analysis.advice} Expected profit if it sells is $${analysis.math.netProfitUsd.toFixed(2)}.`,
      decisionCard: analysis,
    };
  }

  // 4. General intelligent offline brain answer (spoken concisely for voice)
  const memSummary = buildMemorySummary();
  const full = generateBrainReply(spokenText, 'business', { talkMode: mode });
  const concise = full
    .split('\n\n')
    .slice(0, 3)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    replyText: concise || (memSummary ? `Let's work on that for your business right away.` : full),
  };
}
