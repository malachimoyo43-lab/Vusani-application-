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
      return `Mhoro ${who}!${emoji ? ' ☀️' : ''} Rise before the kombi queues — let's make today's first dollar!`;
    }
    if (fun.greetingStyle === 'chill') {
      return `Morning ${who}${emoji ? ' ☕' : ''}. Smooth start today — step by step.`;
    }
    return `Mhoro ${who}!${emoji ? ' 🚀' : ''} Fresh morning, fresh chances for ${mem.businessName || 'your hustle'}.`;
  }

  if (hour < 17) {
    if (fun.greetingStyle === 'funny') {
      return `Zviri sei ${who}?${emoji ? ' 🌞' : ''} Hope EcoCash is ringing louder than ZESA notifications today!`;
    }
    if (fun.greetingStyle === 'chill') {
      return `Afternoon ${who}${emoji ? ' 🌿' : ''}. Keep steady — how are sales moving?`;
    }
    return `Good afternoon ${who}!${emoji ? ' 💪' : ''} Let's push strong before close of business.`;
  }

  if (fun.greetingStyle === 'funny') {
    return `Manheru ${who}!${emoji ? ' 🌙' : ''} Time to count the cash box and check what sold best today.`;
  }
  if (fun.greetingStyle === 'chill') {
    return `Evening ${who}${emoji ? ' ✨' : ''}. Take a breath, log today's numbers, and plan tomorrow.`;
  }
  return `Good evening ${who}!${emoji ? ' 🔥' : ''} How was business today? Let's wrap up cleanly.`;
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
    return `Quick Friend Tip: Log even a $2 sale or expense in Finance today so Vusani can help you count your real profit!`;
  }

  const friendTips = [
    `Post 1 clean photo of ${mem.whatTheySell || 'what you sell'} on WhatsApp Status right now with a clear USD price — people buy faster when they see the price!`,
    `Put your profit and your restock money in TWO separate pockets today so you never run out of stock.`,
    `Say thank you to one buyer from this week — happy Zimbabwe buyers bring their friends!`,
    `Before paying any stranger or agent today, paste their message into Vusani Scam Checker first.`,
  ];
  return friendTips[daySeed % friendTips.length];
}
