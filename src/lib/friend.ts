import { getUserMemory, getLiveBusinessSnapshot } from './assistantMemory.ts';
import { getFunPrefs } from './settings.ts';
import { getTalkMode, TalkMode } from './talkMode.ts';

export function getFriendTimeGreeting(name?: string, talkMode?: TalkMode): string {
  const mem = getUserMemory();
  const mode = talkMode || getTalkMode();
  const fun = getFunPrefs();
  const who = name || mem.fullName || 'Founder';
  const hour = new Date().getHours();
  const emoji = fun.emojiMode;

  if (mode === 'professional') {
    const tod = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    return `${tod}, ${who}.`;
  }

  if (hour < 12) {
    if (fun.greetingStyle === 'funny') {
      return `Good morning, ${who}. Ready to make today count?`;
    }
    if (fun.greetingStyle === 'chill') {
      return `Good morning, ${who}. Steady start today.`;
    }
    return `Good morning, ${who}. Ready for the day at ${mem.businessName || 'your business'}.`;
  }

  if (hour < 17) {
    if (fun.greetingStyle === 'funny') {
      return `Good afternoon, ${who}. Hope sales are going well today.`;
    }
    if (fun.greetingStyle === 'chill') {
      return `Good afternoon, ${who}. How are things moving today?`;
    }
    return `Good afternoon, ${who}. Let's finish the day cleanly.`;
  }

  if (fun.greetingStyle === 'funny') {
    return `Good evening, ${who}. Review today and see what worked best.`;
  }
  if (fun.greetingStyle === 'chill') {
    return `Good evening, ${who}. Log today's numbers and plan tomorrow.`;
  }
  return `Good evening, ${who}. Wrap up today's business records.`;
}

export function getDailyFriendNudge(talkMode?: TalkMode): string {
  const mode = talkMode || getTalkMode();
  const mem = getUserMemory();
  const snap = getLiveBusinessSnapshot();
  const daySeed = new Date().getDate();

  if (mode === 'professional') {
    const proTips = [
      `Daily Discipline: Reconcile USD, ZiG, and EcoCash receipts in Finance before closing.`,
      `Margin Check: Verify transport and mobile-money cashout fees are covered in today's pricing.`,
      `Growth Target: Contact 3 prospective B2B or repeat clients to sustain weekly cashflow.`,
      `Compliance Note: Keep DCIP/PBC and ZIMRA reference records organized in Zim Registration.`,
    ];
    return proTips[daySeed % proTips.length];
  }

  if (snap.salesCount === 0) {
    return `Tip: Log today's sales or expenses in Finance to track your actual profit.`;
  }

  const friendTips = [
    `Share a clear photo of ${mem.whatTheySell || 'your products'} with USD and ZiG pricing on WhatsApp Status.`,
    `Keep your profit separate from restock cash so inventory stays funded.`,
    `Follow up with a recent buyer to thank them and encourage repeat orders.`,
    `Before paying an unfamiliar supplier or agent, verify their details using the Scam Checker.`,
  ];
  return friendTips[daySeed % friendTips.length];
}
