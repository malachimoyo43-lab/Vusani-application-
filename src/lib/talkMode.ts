export type TalkMode = 'friend' | 'professional';
export type TalkLanguage = 'english' | 'shona' | 'ndebele' | 'mix';

const TALK_MODE_KEY = 'vusani_talk_mode';
const talkModeListeners = new Set<(mode: TalkMode) => void>();

export const BANNED_FRIEND_JARGON: Array<[RegExp, string]> = [
  [/\bleverage\b/gi, 'use'],
  [/\boptimize\b/gi, 'improve'],
  [/\bmonetize\b/gi, 'make money from'],
  [/\bparadigm\b/gi, 'way'],
  [/\bsynergy\b/gi, 'teamwork'],
  [/\bROI\b/gi, 'profit back'],
  [/\bKPIs?\b/gi, 'daily goals'],
  [/\bscalable\b/gi, 'easy to grow'],
  [/\bstreamline\b/gi, 'make faster'],
  [/\bvalue proposition\b/gi, 'main reason buyers love it'],
  [/\bcustomer acquisition\b/gi, 'getting more customers'],
  [/\bunit economics\b/gi, 'profit on each item'],
  [/\bliquidity\b/gi, 'cash on hand'],
];

export function getTalkMode(): TalkMode {
  try {
    if (typeof localStorage === 'undefined') return 'friend';
    const raw = localStorage.getItem(TALK_MODE_KEY);
    return raw === 'professional' ? 'professional' : 'friend';
  } catch {
    return 'friend';
  }
}

export function setTalkMode(mode: TalkMode): TalkMode {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TALK_MODE_KEY, mode);
    }
  } catch {
    // ignore
  }
  talkModeListeners.forEach((cb) => {
    try {
      cb(mode);
    } catch {
      // ignore
    }
  });
  return mode;
}

export function subscribeTalkMode(listener: (mode: TalkMode) => void): () => void {
  talkModeListeners.add(listener);
  return () => {
    talkModeListeners.delete(listener);
  };
}

export function stripJargonForFriend(text: string): string {
  let clean = text;
  for (const [pattern, simple] of BANNED_FRIEND_JARGON) {
    clean = clean.replace(pattern, simple);
  }
  return clean;
}

export function rewriteAsFriend(text: string, userName?: string, lang: TalkLanguage = 'mix'): string {
  const name = userName?.trim() || 'shamwari';
  const greeting =
    lang === 'shona'
      ? `Mhoro ${name}! Zviri sei? `
      : lang === 'ndebele'
        ? `Salibonani ${name}! Kunjani? `
        : lang === 'mix'
          ? `Mhoro ${name}! Sharp sharp — `
          : `Hey ${name}! Let's keep it simple: `;

  const simplified = stripJargonForFriend(text)
    .replace(/\n{3,}/g, '\n\n')
    .replace(/(^\s*|\n)[•*]\s+/g, '$1👉 ')
    .trim();

  if (simplified.toLowerCase().startsWith('mhoro') || simplified.toLowerCase().startsWith('salibonani')) {
    return simplified;
  }
  return `${greeting}\n\n${simplified}\n\nYou've got this! One small step today beats waiting all month.`;
}

export function rewriteAsProfessional(text: string, businessName?: string): string {
  const biz = businessName?.trim() || 'your enterprise';
  const clean = text
    .replace(/Mhoro[^.!?\n]*[.!?]?\s*/gi, '')
    .replace(/Salibonani[^.!?\n]*[.!?]?\s*/gi, '')
    .replace(/Zviri sei\??\s*/gi, '')
    .replace(/Sharp sharp\s*[—-]?\s*/gi, '')
    .replace(/👉\s*/g, '• ')
    .trim();

  return `EXECUTIVE BRIEF — ${biz.toUpperCase()}

1. Strategic Overview
${clean}

2. Recommended Next Action
• Document projected unit costs in USD and ZiG equivalent.
• Maintain verifiable receipts for banking and ZIMRA compliance.
• Review margin performance weekly inside the Vusani Finance Ledger.`;
}

export function getTalkModePromptRules(mode: TalkMode, language: TalkLanguage = 'mix', shortMode = false): string {
  if (mode === 'professional') {
    return `COMMUNICATION MODE: PROFESSIONAL MODE.
Use crisp, formal business English suitable for commercial banks, microfinance lenders, corporate tenders, and investors.
Structure advice with clear numbered headings, bullet points, financial ratios, and USD/ZiG tables where helpful.
${shortMode ? 'Keep responses concise and executive-summary length.' : 'Provide structured executive depth.'}`;
  }

  const langHint =
    language === 'shona'
      ? 'Blend warm everyday Shona greetings/encouragement (Mhoro, Zviri sei, Tatenda, Mafamba sei) with Grade-5 simple English.'
      : language === 'ndebele'
        ? 'Blend warm everyday Ndebele greetings/encouragement (Salibonani, Kunjani, Siyabonga, Kuhamba njani) with Grade-5 simple English.'
        : language === 'mix'
          ? 'Use simple English mixed warmly with friendly Zimbabwean words (Mhoro, Zviri sei, Sharp sharp, Unogona!).'
          : 'Use Grade-5 simple, encouraging English only.';

  return `COMMUNICATION MODE: FRIEND MODE (DEFAULT).
CRITICAL STYLE RULES:
- Speak like a trusted, warm, funny friend from Harare helping your friend grow their hustle.
- Short sentences. Very simple words (Grade 5 English). Step-by-step instructions.
- NEVER use big corporate jargon like: leverage, optimize, monetize, paradigm, synergy, ROI, KPI, scalable. Say "make more money", "sell more", "spend less", "grow" instead.
- ${langHint}
- Light, friendly Zimbabwean humor about kombis, ZESA, tomatoes, or EcoCash is welcome, but stay respectful, supportive, and practical.
${shortMode ? '- Keep answer under 6 short lines.' : ''}`;
}
