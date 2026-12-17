import { APP_CONFIG } from './config.ts';
import { getTalkMode, TalkMode } from './talkMode.ts';

export interface DecisionAnalysis {
  scenario: string;
  riskLevel: 'safe' | 'careful' | 'dangerous';
  riskLabel: string;
  goodPoints: string[];
  badPoints: string[];
  advice: string;
  saferPlan: string[];
  math: {
    costUsd: number;
    expectedSalesUsd: number;
    netProfitUsd: number;
    worstLossUsd: number;
    costZig: number;
    expectedSalesZig: number;
    netProfitZig: number;
    worstLossZig: number;
  };
}

export interface ScamAnalysis {
  verdict: 'safe' | 'warning' | 'danger';
  verdictLabel: string;
  redFlags: string[];
  advice: string;
  whatsappReportText: string;
}

export function analyzeBusinessDecision(input: {
  scenario: string;
  costUsd: number;
  expectedSalesUsd: number;
  zigRate?: number;
  talkMode?: TalkMode;
}): DecisionAnalysis {
  const mode = input.talkMode || getTalkMode();
  const rate = input.zigRate && input.zigRate > 0 ? input.zigRate : APP_CONFIG.defaultZigRate;
  const cost = Math.max(0, Number(input.costUsd || 0));
  const expected = Math.max(0, Number(input.expectedSalesUsd || 0));
  const profit = expected - cost;
  const worstLoss = cost * 0.65;
  const lower = input.scenario.toLowerCase();

  let riskLevel: 'safe' | 'careful' | 'dangerous' = 'careful';
  if (lower.includes('borrow') || lower.includes('loan shark') || lower.includes('all my savings') || profit <= 0 || cost > 300 && expected < cost * 1.2) {
    riskLevel = 'dangerous';
  } else if (cost <= 50 || profit >= cost * 0.4) {
    riskLevel = 'safe';
  }

  const riskLabel =
    riskLevel === 'safe'
      ? '🟢 Safe — Low Risk'
      : riskLevel === 'careful'
        ? '🟡 Careful — Test Small First'
        : '🔴 Dangerous — High Risk of Loss';

  const isPerishable = /tomato|milk|meat|chicken|fish|bread|veg|fruit|salad/.test(lower);
  const isCreditOrLoan = /loan|borrow|credit|interest|chimbadzo/.test(lower);

  const goodPoints =
    mode === 'friend'
      ? [
          profit > 0
            ? `If everything sells well, you walk away with $${profit.toFixed(2)} (${Math.round(profit * rate)} ZiG) profit!`
            : `It helps you test what buyers in your area actually want.`,
          expected >= cost * 1.3 ? `Profit margin looks healthy compared to what you spend.` : `Good hands-on learning if you start with a small batch.`,
          isPerishable ? `Food and daily goods sell fast when fresh and priced fairly.` : `Non-perishable stock won't rot if a weekend is quiet.`,
        ]
      : [
          `Projected gross contribution: $${profit.toFixed(2)} USD (${Math.round(profit * rate)} ZiG) at ${cost > 0 ? ((profit / cost) * 100).toFixed(0) : 0}% markup.`,
          isPerishable ? `High daily demand category with fast cash conversion potential.` : `Lower inventory obsolescence risk across multi-week cycles.`,
        ];

  const badPoints =
    mode === 'friend'
      ? [
          `If sales move slow, you could lose around $${worstLoss.toFixed(2)} of your cash.`,
          isPerishable ? `Stock can spoil fast if ZESA goes out or buyers come slow.` : `Your cash gets tied up inside stock if people take long to buy.`,
          isCreditOrLoan ? `High loan interest will eat your profit even on slow days!` : `Don't forget kombi transport and EcoCash 2% fees.`,
        ]
      : [
          `Downside capital exposure if demand stalls: ~$${worstLoss.toFixed(2)} USD (${Math.round(worstLoss * rate)} ZiG).`,
          isPerishable ? `Spoilage and cold-chain disruption (power cuts) threaten net margin.` : `Working capital lock-up if stock turnover exceeds 14 days.`,
          isCreditOrLoan ? `Debt service obligations persist regardless of weekly sales volume.` : `Transaction & transport slippage (~3–5%) not yet deducted.`,
        ];

  const advice =
    mode === 'friend'
      ? riskLevel === 'dangerous'
        ? `Shamwari, slow down on this one! Putting $${cost.toFixed(2)} in right now is risky. Rather start with a small test of $${Math.min(25, Math.max(10, Math.round(cost * 0.25)))} first.`
        : riskLevel === 'careful'
          ? `This can work nicely, but don't put ALL your cash in on Day 1. Collect pre-orders on WhatsApp before buying full stock!`
          : `Looking sharp! Your numbers make sense. Go ahead, keep transport money separate, and log every sale in Vusani.`
      : riskLevel === 'dangerous'
        ? `Recommendation: Defer full capital deployment. Downside exposure outweighs margin; execute a 20% pilot batch first.`
        : riskLevel === 'careful'
          ? `Recommendation: Proceed cautiously with validated customer pre-orders covering at least 50% of direct cost.`
          : `Recommendation: Favorable unit economics. Execute with disciplined ledger tracking and EcoCash fee buffers.`;

  const testAmount = Math.max(10, Math.round(cost * 0.25));
  const saferPlan =
    mode === 'friend'
      ? [
          `Step 1: Start small with just $${testAmount} (${Math.round(testAmount * rate)} ZiG) instead of $${cost.toFixed(2)}.`,
          `Step 2: Post on WhatsApp Status & ask 10 friends to pre-order with a $2 deposit.`,
          `Step 3: Once that first small batch finishes and makes profit, use the profit to buy bigger!`,
        ]
      : [
          `Phase 1 (Pilot): Deploy $${testAmount} USD (~25% of planned capital) to validate real conversion speed.`,
          `Phase 2 (Pre-Order Hedge): Secure 30%–50% advance customer commitments before scaling inventory.`,
          `Phase 3 (Scale): Reinvest verified net profit logged in Vusani Finance rather than external credit.`,
        ];

  return {
    scenario: input.scenario,
    riskLevel,
    riskLabel,
    goodPoints,
    badPoints,
    advice,
    saferPlan,
    math: {
      costUsd: cost,
      expectedSalesUsd: expected,
      netProfitUsd: profit,
      worstLossUsd: worstLoss,
      costZig: Math.round(cost * rate),
      expectedSalesZig: Math.round(expected * rate),
      netProfitZig: Math.round(profit * rate),
      worstLossZig: Math.round(worstLoss * rate),
    },
  };
}

export function analyzeScamRisk(messageText: string, talkMode?: TalkMode): ScamAnalysis {
  const mode = talkMode || getTalkMode();
  const text = messageText.trim();
  const lower = text.toLowerCase();
  const redFlags: string[] = [];

  if (/ecocash pin|otp|password|secret code|cvv|send pin|dial \*151/.test(lower)) {
    redFlags.push('Asks for your EcoCash PIN, OTP, or bank secret code — 100% SCAM.');
  }
  if (/pay.*(?:fee|first|deposit|register|uniform|medical|agent|processing|delivery fee)|send \$\d+.*(?:register|get job|unlock|release)/.test(lower)) {
    redFlags.push('Asks you to pay money upfront to get a job, loan, prize, or registration.');
  }
  if (/double your money|guaranteed.*profit|100% return|invest \$?\d+ get \$?\d+|crypto signal.*guaranteed/.test(lower)) {
    redFlags.push('Promises guaranteed or doubled money quickly (classic Ponzi / investment scam).');
  }
  if (/urgent|today only|last chance|within 1 hour|expires in|don't tell anyone/.test(lower)) {
    redFlags.push('Uses fake rush/pressure so you pay before thinking or checking.');
  }
  if (/whatsapp only|no office|dm for address|won a prize|congratulations you won|mukuru agent fee/.test(lower)) {
    redFlags.push('No verifiable physical office or claims you won money you never entered for.');
  }

  let verdict: 'safe' | 'warning' | 'danger' = 'safe';
  if (redFlags.length >= 2 || redFlags.some((f) => f.includes('100% SCAM') || f.includes('upfront'))) {
    verdict = 'danger';
  } else if (redFlags.length === 1 || text.length > 0 && /pay|send money|deposit|register/.test(lower)) {
    verdict = 'warning';
    if (redFlags.length === 0) {
      redFlags.push('Mentions payment or deposits — always verify the person and company address in person first.');
    }
  }

  const verdictLabel =
    verdict === 'danger'
      ? '🚨 DANGER — Likely Scam! Do NOT Pay'
      : verdict === 'warning'
        ? '⚠️ CAREFUL — Verify Before Paying Any Dollar'
        : '✅ Looks Normal — Still Stay Careful';

  const advice =
    mode === 'friend'
      ? verdict === 'danger'
        ? `Shamwari, STOP! Keep your wallet closed! Do NOT send EcoCash, InnBucks, or cash to this person. Block them and report them right away.`
        : verdict === 'warning'
          ? `Be careful before sending a single cent! Meet at a real registered office, ask for a receipt, or use Vusani's protected checkout.`
          : `No obvious scam tricks jumped out, but never share your EcoCash PIN and never pay strangers upfront without seeing the real goods.`
      : verdict === 'danger'
        ? `High-probability fraud indicator detected. Do not remit any advance payment or credentials. Report the sender immediately.`
        : verdict === 'warning'
          ? `Moderate verification warning. Independently verify business registration, physical address, and corporate bank credentials prior to payment.`
          : `No immediate fraud keywords detected. Standard due diligence remains advised prior to fund transfer.`;

  return {
    verdict,
    verdictLabel,
    redFlags,
    advice,
    whatsappReportText: `🚨 Vusani Scam Check Report:\nVerdict: ${verdictLabel}\nRed Flags:\n${redFlags.map((r) => `• ${r}`).join('\n') || '• Suspicious payment request'}\n\nMessage Checked:\n"${text.slice(0, 300)}"`,
  };
}
