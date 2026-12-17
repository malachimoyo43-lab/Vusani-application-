import { getRecentAssistantAnswers, getUserMemory, getLiveBusinessSnapshot } from './assistantMemory.ts';
import { getTalkMode, stripJargonForFriend, TalkMode } from './talkMode.ts';

interface TopicModule {
  id: string;
  keywords: string[];
  friend: (ctx: BrainContext) => string[];
  pro: (ctx: BrainContext) => string[];
}

interface BrainContext {
  biz: string;
  what: string;
  loc: string;
  name: string;
  goal: string;
  challenge: string;
  rev: number;
  exp: number;
  net: number;
  message: string;
}

const OPENINGS_FRIEND = [
  (c: BrainContext) => `Mhoro ${c.name}! Good question for ${c.biz} in ${c.loc}.`,
  (c: BrainContext) => `Sharp sharp ${c.name} — let's break this down nicely for ${c.biz}:`,
  (c: BrainContext) => `Zviri sei ${c.name}? Here is a clear plan you can use today for ${c.what}:`,
  (c: BrainContext) => `Alright ${c.name}, let's sort this out step-by-step for ${c.biz} (${c.loc}):`,
];

const CLOSINGS_FRIEND = [
  (c: BrainContext) => `Try step 1 today and tell me how it goes, ${c.name}!`,
  (c: BrainContext) => `Your goal is ${c.goal} — small steady moves every day will get ${c.biz} there.`,
  () => `Want me to make a WhatsApp advert or price check for this? Just ask!`,
  (c: BrainContext) => `Remember to log every sale in Finance so we watch ${c.biz} grow.`,
];

const OPENINGS_PRO = [
  (c: BrainContext) => `STRATEGIC ADVISORY — ${c.biz.toUpperCase()} (${c.loc})`,
  (c: BrainContext) => `OPERATIONAL BRIEF FOR ${c.name.toUpperCase()} · ${c.biz.toUpperCase()}`,
  (c: BrainContext) => `VUSANI EXECUTIVE RESPONSE — ${c.biz.toUpperCase()}`,
];

const CLOSINGS_PRO = [
  (c: BrainContext) => `Current Ledger Snapshot: $${c.rev.toFixed(2)} revenue vs $${c.exp.toFixed(2)} expenses (Net $${c.net.toFixed(2)}).`,
  () => `You can export this guidance to PDF or convert it into action items in your Vusani Planner.`,
  (c: BrainContext) => `Target monthly benchmark remains ${c.goal}. Reconcile daily figures in Finance & Invoices.`,
];

const TOPIC_MODULES: TopicModule[] = [
  {
    id: 'orphan_support',
    keywords: ['orphan', 'orphans', 'school fees', 'fees', 'sponsor', 'shelter', 'counselling', 'counseling', 'food aid', 'vulnerable', 'help a child'],
    friend: () => [
      `1. You are not alone — Vusani Youth Movement walks with orphans and vulnerable youth for school fees, food packs, safe shelter referrals, counselling, and caring mentors.`,
      `2. Call or WhatsApp our Harare Support Desk directly right now: +263 78 221 6626 or +263 77 583 9686.`,
      `3. You can also send the student's name, age, school, and urgent need to Vusaniyouthmovement@gmail.com so our team matches a sponsor or emergency support.`,
      `Do you want me to help you write a short message to send to Vusani Youth Movement right now?`,
    ],
    pro: () => [
      `1. Orphan Welfare & Education Desk: Vusani Youth Movement coordinates tuition assistance, nutritional support, mentorship, and safeguarding referrals across Zimbabwe.`,
      `2. Direct Intake Channels: Call or WhatsApp +263 78 221 6626 / +263 77 583 9686 or email Vusaniyouthmovement@gmail.com with guardian details, school invoice, and town.`,
      `Do you want me to draft a formal sponsorship or welfare intake summary for the Vusani coordinator team?`,
    ],
  },
  {
    id: 'join_vusani',
    keywords: ['join vusani', 'youth movement', 'volunteer', 'member', 'donate', 'chapter'],
    friend: (c) => [
      `1. Welcome to Vusani Youth Movement ("Rise. Work. Build.")! Young founders, students, and community volunteers across ${c.loc} and Zimbabwe can join directly.`,
      `2. You can RSVP for local Harare & Bulawayo Youth Meetups inside Vusani Marketplace > Youth Movement, or share your story to inspire others.`,
      `3. Reach our coordination team on WhatsApp (+263 78 221 6626 / +263 77 583 9686) or email Vusaniyouthmovement@gmail.com to volunteer or start a chapter.`,
      `Do you want me to prepare a short introduction message to join the Vusani Youth Movement team?`,
    ],
    pro: () => [
      `1. Vusani Youth Movement Participation: Engage via entrepreneurship chapters, youth mentorship, community orphan outreach, and the Youth Marketplace.`,
      `2. Onboarding Desk: Email Vusaniyouthmovement@gmail.com or message +263 78 221 6626 / +263 77 583 9686 with your skills, city, and preferred chapter.`,
      `Do you want me to draft an outreach note to connect with our regional leadership?`,
    ],
  },
  {
    id: 'tomatoes_veg',
    keywords: ['tomato', 'tomatoes', 'veg', 'mbare', 'cabbage', 'onion', 'produce'],
    friend: (c) => [
      `1. Buy early at Mbare or your local wholesale around 5:30am so you pick firm, fresh crates before prices go up.`,
      `2. Sort into 3 heaps right away: Grade A (sell first at normal price), Ripe-today (sell fast as $1 combo bags before they spoil), and Sauce/Cooking bags.`,
      `3. Keep transport ($2-$4 kombi/pushcart) inside your price! Don't sell 100 tomatoes and forget you paid $3 to bring them home.`,
      `4. Post a crisp morning WhatsApp Status at 7:30am: "Fresh ${c.what || 'tomatoes'} just landed in ${c.loc} — $1 & $2 packs! EcoCash accepted."`,
    ],
    pro: (c) => [
      `1. Procurement & Shrinkage Control: Source Grade-A stock early-morning to hold spoilage below 8% of batch weight.`,
      `2. Dynamic Tiered Pricing: Separate firm stock (full margin) from fast-ripening stock (bundled clearance packs) to protect cash velocity.`,
      `3. Landed Cost Allocation: Amortize transport ($2–$5/crate) and packaging bags into per-unit cost prior to setting USD/ZiG shelf prices.`,
    ],
  },
  {
    id: 'poultry_chickens',
    keywords: ['chicken', 'chickens', 'broiler', 'poultry', 'eggs', 'layers', 'feed', 'chicks'],
    friend: (c) => [
      `1. Never buy chicks before locking in pre-orders! Ask 15 neighbours or workmates in ${c.loc} to book whole or cut chickens with a $2 deposit.`,
      `2. Watch your big cost: feed is ~65% of the money you spend. Count starter, grower, and finisher bags BEFORE starting the batch.`,
      `3. Keep the fowl run warm, dry, and clean (sawdust + clean water) — losing 5 chicks eats your profit fast.`,
      `4. Price in USD first (e.g. $6.50-$7.50 per bird) and add 2% if a customer pays via EcoCash so your feed money stays safe.`,
    ],
    pro: (c) => [
      `1. Feed Conversion & Cost Structure: Broiler feed typically represents 60%–68% of total cost per bird; secure full Starter/Grower/Finisher allocation upfront.`,
      `2. Pre-Sale Working Capital: Collect 30%–50% pre-order commitments by Week 4 to eliminate slaughter-week holding feed waste.`,
      `3. Biosecurity & Mortality Target: Maintain mortality under 4% through vaccination scheduling and temperature management.`,
    ],
  },
  {
    id: 'salon_hair',
    keywords: ['salon', 'hair', 'braid', 'braids', 'wig', 'nails', 'barber', 'makeup', 'beauty'],
    friend: (c) => [
      `1. Charge for YOUR time AND materials separately — many stylists forget braiding gel, hot water, electricity/solar, and rent.`,
      `2. Take a 50% EcoCash booking fee for long styles (knotless, wigs) so people don't book your Saturday and disappear.`,
      `3. Show before-and-after photos on WhatsApp Status every Friday at 11am and offer a "$2 off if you bring a friend" deal.`,
      `4. Keep a small tray of hair oil, edge control, or bonnets at your chair — easy extra $3-$5 profit per client!`,
    ],
    pro: (c) => [
      `1. Service Margin Accounting: Separate direct consumables (extensions, chemicals, styling products) from chair labor and utility overhead.`,
      `2. No-Show Mitigation: Enforce a non-refundable 30%–50% booking deposit via EcoCash or InnBucks for weekend slots.`,
      `3. Average Ticket Expansion: Cross-sell high-margin retail maintenance kits (bonnets, oils) at checkout to raise revenue per client by 15%–25%.`,
    ],
  },
  {
    id: 'tuckshop_grocery',
    keywords: ['tuckshop', 'tuck shop', 'spaza', 'grocery', 'bread', 'sugar', 'cooking oil', 'drinks'],
    friend: (c) => [
      `1. Fast-moving items (bread, milk, airtime, cooking oil, eggs) bring feet into ${c.biz}. High-profit snacks (sweets, airtime, cold drinks) make your real money.`,
      `2. STOP giving "ndichakupa mangwana" (credit) without writing it down — credit kills more Zimbabwe tuckshops than anything else!`,
      `3. Split your cash box every evening: Money to restock goes into ONE envelope; your profit stays separate.`,
      `4. Check expiry dates weekly and put older stock in front so nothing goes bad on the shelf.`,
    ],
    pro: (c) => [
      `1. Inventory Turnover Mix: Balance low-margin traffic builders (bread, maize meal, oil) with high-margin impulse items (beverages, airtime, snacks).`,
      `2. Receivables Discipline: Restrict informal credit or enforce weekly capped limits recorded in your Finance Ledger.`,
      `3. Daily Envelope Reconciliation: Ring-fence Cost of Goods Sold daily so working capital is never consumed as personal drawings.`,
    ],
  },
  {
    id: 'ecocash_innbucks_zig',
    keywords: ['ecocash', 'innbucks', 'onemoney', 'zig', 'rate', 'usd', 'paynow', 'fees', 'cash out', 'cashout'],
    friend: (c) => [
      `1. Always price your stock in USD first so inflation doesn't eat your capital while you sleep.`,
      `2. When taking EcoCash or InnBucks, add your 2% cash-out fee inside your price (e.g., if you need $10 clean, charge $10.25 or use our Smart Price Calculator).`,
      `3. For ZiG prices, check the real cost to replace your next stock today — don't use last month's ZiG rate or you won't be able to restock!`,
      `4. Keep screenshots of EcoCash/InnBucks messages or snap a photo right inside Vusani Finance Ledger.`,
    ],
    pro: (c) => [
      `1. Functional Currency Anchoring: Anchor unit costing in USD and index ZiG prices to daily stock-replacement reality.`,
      `2. Mobile Money Margin Protection: Gross up EcoCash/InnBucks quotes using Price = Target / (1 - FeeRate) to absorb 1.5%–3% liquidation costs.`,
      `3. Audit Trail: Reconcile digital wallet confirmations daily with issued ZIMRA-ready receipts.`,
    ],
  },
  {
    id: 'zimra_pbc_registration',
    keywords: ['zimra', 'pbc', 'register', 'registration', 'dcip', 'tax', 'license', 'council', 'bank', 'company'],
    friend: (c) => [
      `1. Step 1 — Name Search (DCIP): Pick 4 names for ${c.biz} so you reserve your official name first.`,
      `2. Step 2 — Register a PBC (Private Business Corporation): It's the cheapest, easiest legal company for 1–5 founders in Zimbabwe.`,
      `3. Step 3 — ZIMRA Tax Number (BPN): Needed if you want big shops, NGOs, or schools to buy from you and pay into a company bank account.`,
      `4. Never pay a "runner" $150 upfront on WhatsApp without checking our Scam Checker — ask Vusani first!`,
    ],
    pro: (c) => [
      `1. DCIP Name Reservation: Submit 3–4 prioritized names via the Department of Deeds, Companies & Intellectual Property (CV4).`,
      `2. Entity Structure (PBC vs Pvt Ltd): A Private Business Corporation (PBC) minimizes compliance overhead while enabling formal B2B contracting.`,
      `3. ZIMRA BPN & ITF263 Clearance: Register for a Business Partner Number and maintain quarterly QPD returns to bid on corporate tenders.`,
    ],
  },
  {
    id: 'whatsapp_marketing',
    keywords: ['whatsapp', 'marketing', 'advert', 'customers', 'sell more', 'status', 'catalog', 'buyers'],
    friend: (c) => [
      `1. Post on WhatsApp Status 3 times a day: 8:00am (what you sell), 1:00pm (happy buyer photo/review), 5:30pm ("only 3 left for ${c.loc} delivery!").`,
      `2. Put clear USD prices on your photos! People skip adverts that say "DM for price" because they think it's expensive or stress.`,
      `3. Ask every happy customer to save your number and drop 1 kind line you can screenshot for your Status.`,
      `4. Use our "Share to WhatsApp" button in Market Hub so buyers click straight to your chat with their order ready!`,
    ],
    pro: (c) => [
      `1. Conversion Funnel Optimization: Display transparent USD/ZiG pricing directly on WhatsApp Catalog listings to reduce inquiry drop-off.`,
      `2. Consistent Cadence: Schedule 3 daily touchpoints (Product Value, Social Proof, Scarcity/Cutoff) aimed at ${c.loc} buyers.`,
      `3. Referral Loops: Offer a 10% loyalty credit for existing clients who refer two paying customers.`,
    ],
  },
  {
    id: 'thrift_bales',
    keywords: ['thrift', 'bales', 'mabhero', 'clothes', 'shoes', 'sneakers', 'fashion', 'clothing'],
    friend: (c) => [
      `1. Open your bale fast and grade it into 3 groups: VIP clean items (cover the whole bale cost!), everyday $2–$5 items (pure profit), and slow items (sell in 3-for-$5 bundles).`,
      `2. Iron/steam the top 10 pieces and shoot bright photos near a window before posting on WhatsApp Status & Vusani Market Hub.`,
      `3. Pick ONE niche people trust you for in ${c.loc} (e.g., kids' winter wear or ladies' office dresses) so buyers come back every Friday.`,
    ],
    pro: (c) => [
      `1. Tiered Bale Recovery Model: Price the top 20% A-grade garments to recoup 100% of bale landed cost; monetize the middle 60% as net margin.`,
      `2. Visual Merchandising: Natural-light photography and clear size measurements cut return rates and speed up WhatsApp checkout.`,
      `3. Niche Positioning: Specializing by demographic (workwear, children, footwear) increases repeat buyer retention.`,
    ],
  },
  {
    id: 'food_stall_sadza',
    keywords: ['food', 'sadza', 'lunch', 'catering', 'snacks', 'maputi', 'freezit', 'samoosa', 'restaurant'],
    friend: (c) => [
      `1. Deliver lunch boxes right to offices, mechanics, and markets in ${c.loc} at 12:30pm instead of waiting for people to walk past.`,
      `2. Keep your menu small (2–3 super tasty dishes) so you don't waste firewood, gas, or meat at the end of the day.`,
      `3. Clean containers + cold drink + polite delivery wins repeat office groups — even 10 daily plates = $30–$50 daily sales!`,
    ],
    pro: (c) => [
      `1. Menu Engineering: Limit daily dishes to 2–3 high-turnover meals to curb gas/electricity waste and leftover shrinkage.`,
      `2. B2B Lunch Subscriptions: Lock in weekly prepaid office meal plans in ${c.loc} for predictable cashflow.`,
      `3. Food Safety & Licensing: Budget for municipal health compliance while scaling out of residential prep.`,
    ],
  },
  {
    id: 'mukando_savings',
    keywords: ['mukando', 'save', 'saving', 'savings', 'group', 'emergency', 'capital'],
    friend: (c) => [
      `1. Start a small Mukando inside Vusani Ecosystem where nobody can disappear with the group money — Vusani holds and pays out automatically on payout day.`,
      `2. Even putting aside $5 a week builds a $260 emergency shield in 1 year so you never borrow from loan sharks!`,
      `3. Agree on payout order and rules on Day 1 before putting the first dollar in.`,
    ],
    pro: (c) => [
      `1. Rotating Savings Discipline: Formalize group Mukando schedules with transparent payout order and automated ledger tracking inside Vusani Ecosystem (0.02% safety fee).`,
      `2. Working Capital Reserve: Target 4–6 weeks of operating expenses inside an Emergency Fund to avoid predatory informal interest rates.`,
    ],
  },
  {
    id: 'baobab_export',
    keywords: ['baobab', 'moringa', 'honey', 'export', 'zimtrade', 'wholesale'],
    friend: (c) => [
      `1. Clean packaging + batch date + weight makes rural or Mbare honey/baobab look like a $10 supermarket item!`,
      `2. Sell sealed 250g/500g packs to gyms, pharmacies, and health shops in ${c.loc} before chasing international shipping.`,
      `3. Keep your ZIMRA papers & ZimTrade notes organized as your volume grows above 50kg/month.`,
    ],
    pro: (c) => [
      `1. Value Addition & Packaging: Standardized moisture-sealed jars/pouches with batch codes unlock retail shelf margins 2x–3x above bulk commodity sales.`,
      `2. Domestic-to-Export Bridge: Establish steady Harare/Bulawayo retail traction while completing ZimTrade export readiness and phytosanitary documentation.`,
    ],
  },
  {
    id: 'loans_credit',
    keywords: ['loan', 'borrow', 'bank', 'microfinance', 'debt', 'interest', 'investor', 'funding'],
    friend: (c) => [
      `1. Rule #1: NEVER take a high-interest loan (like 15%–25% a month) for a business that isn't already selling daily!`,
      `2. Check your Loan Helper in Vusani Ecosystem first: if interest eats more than half your profit, grow with Mukando or pre-orders instead.`,
      `3. Switch to Professional Mode in Vusani whenever you want a clean 1-page plan to show a bank or family investor.`,
    ],
    pro: (c) => [
      `1. Debt Service Coverage: Only assume credit if projected net monthly cashflow exceeds monthly principal + interest by at least 1.5x.`,
      `2. Financial Documentation: Banks and MFIs require 3–6 months of consistent transaction history (exportable via Vusani Finance PDF), PBC registration, and cashflow forecasts.`,
    ],
  },
  {
    id: 'cv_jobs_interview',
    keywords: ['job', 'jobs', 'cv', 'resume', 'interview', 'apply', 'work', 'salary', 'scam'],
    friend: (c) => [
      `1. Open the Jobs tab in Vusani — every job is checked so fake "pay $20 registration fee" scammers get blocked!`,
      `2. Golden Rule: NEVER pay anyone EcoCash or cash to get a job interview. Real bosses pay YOU, not the other way around.`,
      `3. Keep your Job Profile updated with your real town (${c.loc}), clear phone/WhatsApp number, and 2 things you do best.`,
    ],
    pro: (c) => [
      `1. Application Readiness: Maintain a concise skills summary, verifiable references, and regional availability inside Vusani Jobs Profile.`,
      `2. Fraud Prevention: Legitimate Zimbabwean employers never request upfront administrative, medical, or uniform payments prior to a verified employment offer.`,
    ],
  },
  {
    id: 'market_trading',
    keywords: ['forex', 'crypto', 'gold', 'btc', 'xau', 'trade', 'trading', 'chart', 'candle', 'risk'],
    friend: (c) => [
      `1. Always remember: Vusani Markets uses play/virtual money ($10,000 practice) so you learn safely without losing real rent money!`,
      `2. Never risk more than $100–$200 (1%–2%) on one trade, and always set your Stop-Loss first.`,
      `3. Check the 15m and 1h chart first — don't jump in just because one green candle looks exciting.`,
    ],
    pro: (c) => [
      `1. Capital Preservation Rule: Restrict single-trade risk to 1%–2% of virtual equity ($100–$200 on a $10k account) with mandatory pre-entry stop-loss placement.`,
      `2. Multi-Timeframe Confluence: Align 15m execution entries with 1h EMA9/SMA20 structural bias and aim for >= 1:2 Risk-to-Reward.`,
    ],
  },
];

function wordOverlapRatio(a: string, b: string): number {
  const wordsA = new Set(a.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
  const wordsB = new Set(b.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  let shared = 0;
  wordsA.forEach((w) => {
    if (wordsB.has(w)) shared += 1;
  });
  return shared / Math.max(1, Math.min(wordsA.size, wordsB.size));
}

export function generateBrainReply(
  message: string,
  mode: 'business' | 'market_educator' = 'business',
  overrides?: { businessName?: string; industry?: string; location?: string; talkMode?: TalkMode }
): string {
  const mem = getUserMemory();
  const snap = getLiveBusinessSnapshot();
  const talkMode = overrides?.talkMode || getTalkMode();

  const ctx: BrainContext = {
    biz: overrides?.businessName || mem.businessName || snap.primaryBusiness?.name || 'your business',
    what: mem.whatTheySell || overrides?.industry || mem.businessType || 'your products',
    loc: overrides?.location || mem.location || 'Harare',
    name: mem.fullName || 'Founder',
    goal: mem.monthlyIncomeGoal || '$500/month',
    challenge: mem.biggestChallenge || 'getting steady daily customers',
    rev: snap.revenue,
    exp: snap.expenses,
    net: snap.netProfit,
    message,
  };

  const lower = message.toLowerCase();

  let matched: TopicModule | undefined;
  if (mode === 'market_educator') {
    matched = TOPIC_MODULES.find((m) => m.id === 'market_trading');
  } else {
    matched = TOPIC_MODULES.find((m) => m.keywords.some((kw) => lower.includes(kw)));
  }

  const recentAnswers = getRecentAssistantAnswers(10);
  const variationIndex = recentAnswers.length;

  const pickBodyLines = (): string[] => {
    if (matched) {
      return talkMode === 'professional' ? matched.pro(ctx) : matched.friend(ctx);
    }

    if (talkMode === 'professional') {
      const variants = [
        [
          `1. Revenue Acceleration for ${ctx.biz}: Focus on repeatable weekly demand in ${ctx.loc} for ${ctx.what}, supported by clear USD/ZiG pricing.`,
          `2. Cost & Margin Discipline: Track stock, transport, and mobile-money charges separately from personal spending inside Finance & Invoices.`,
          `3. Formalization Path: Progress through DCIP Name Search, PBC setup, and ZIMRA readiness to qualify for institutional buyers.`,
        ],
        [
          `1. Market Positioning (${ctx.loc}): Address your core bottleneck ("${ctx.challenge}") by packaging clear bundle offers with predictable delivery windows.`,
          `2. Cashflow Buffer: Target ${ctx.goal} by separating daily cost-of-goods replenishment from net retained profit.`,
          `3. Advisory Next Step: Use Decision Helper before committing capital above $50 to test best-case and downside scenarios.`,
        ],
      ];
      return variants[variationIndex % variants.length];
    }

    const friendVariants = [
      [
        `1. Keep it simple for ${ctx.biz}: Focus on selling ${ctx.what} to people around ${ctx.loc} who already need it every week.`,
        `2. Protect your cash box: Write every sale and kombi expense in Vusani Finance — never mix shop money with home groceries!`,
        `3. Solving "${ctx.challenge}": Try bundling 2 small items together for $2 or $5 today and share it on WhatsApp Status.`,
      ],
      [
        `1. Quick Win Today: Message 5 past or nearby customers in ${ctx.loc} personally — a friendly voice note beats 50 random adverts.`,
        `2. Double-Check Your Price: Make sure your price covers stock + transport + EcoCash fee so you still have money to restock tomorrow.`,
        `3. Watch Your Numbers: You have logged $${ctx.rev.toFixed(2)} in sales so far. Every $5 sale gets ${ctx.biz} closer to ${ctx.goal}!`,
      ],
      [
        `1. Smart Focus: Pick ONE high-demand item from ${ctx.what} and push it hard this week in ${ctx.loc}.`,
        `2. Zero-Stress Rule: Ask for small deposits on big orders so you never get stuck with unpaid stock.`,
        `3. Stay Safe: Before paying any new supplier or agent, test their message in our Scam Checker inside Vusani!`,
      ],
    ];
    return friendVariants[variationIndex % friendVariants.length];
  };

  let candidate = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    const idx = (variationIndex + attempt) % 4;
    const opening =
      talkMode === 'professional'
        ? OPENINGS_PRO[idx % OPENINGS_PRO.length](ctx)
        : OPENINGS_FRIEND[idx % OPENINGS_FRIEND.length](ctx);
    const closing =
      talkMode === 'professional'
        ? CLOSINGS_PRO[idx % CLOSINGS_PRO.length](ctx)
        : CLOSINGS_FRIEND[idx % CLOSINGS_FRIEND.length](ctx);
    const lines = pickBodyLines();
    const body = lines.join('\n\n');
    const raw = `${opening}\n\n${body}\n\n${closing}`;
    candidate = talkMode === 'friend' ? stripJargonForFriend(raw) : raw;

    const tooSimilar = recentAnswers.some((prev) => wordOverlapRatio(prev, candidate) > 0.85);
    if (!tooSimilar) break;
  }

  // Personalize final line if user has recorded ledger transactions and we haven't already mentioned it
  if (ctx.rev > 0 && !candidate.includes('$' + ctx.rev.toFixed(2))) {
    candidate +=
      talkMode === 'professional'
        ? `\n\n[Workspace Metrics: Recorded Revenue $${ctx.rev.toFixed(2)} · Net $${ctx.net.toFixed(2)}]`
        : `\n\n(P.S. Your Vusani book shows $${ctx.rev.toFixed(2)} in sales so far — keep going!)`;
  }

  return candidate;
}
