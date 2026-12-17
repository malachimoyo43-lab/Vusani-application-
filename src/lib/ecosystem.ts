import { APP_CONFIG } from './config.ts';
import { readJson, writeJson } from './offlineStore.ts';

export const MUKANDO_GROUPS_KEY = 'vusani_mukando_groups';
export const MUKANDO_PAYMENTS_KEY = 'vusani_mukando_payments';
export const EMERGENCY_FUND_KEY = 'vusani_emergency_fund';

export const MUKANDO_SAFETY_FEE_RATE = 0.0002; // 0.02% Vusani Safety Fee ($0.02 per $100)

export interface MukandoGroup {
  id: string;
  name: string;
  members: string[];
  contributionUsd: number;
  cycle: 'weekly' | 'monthly';
  currentRound: number;
  payoutIndex: number;
  poolHeldUsd: number;
  paidThisRound: string[];
  payoutHistory: Array<{ round: number; recipient: string; grossUsd: number; feeUsd: number; netUsd: number; date: string }>;
  createdAt: string;
}

export interface MukandoPaymentRecord {
  id: string;
  groupId: string;
  groupName: string;
  memberName: string;
  amountUsd: number;
  feeUsd: number;
  method: string;
  date: string;
}

export interface EmergencyFundState {
  goalUsd: number;
  savedUsd: number;
  deposits: Array<{ id: string; amountUsd: number; note: string; date: string }>;
}

const SEED_GROUPS: MukandoGroup[] = [
  {
    id: 'muk-1',
    name: 'Mbare Market Sisters Mukando',
    members: ['You', 'Rudo M.', 'Tsitsi K.', 'Nyasha B.', 'Tariro P.'],
    contributionUsd: 20,
    cycle: 'weekly',
    currentRound: 1,
    payoutIndex: 0,
    poolHeldUsd: 80,
    paidThisRound: ['Rudo M.', 'Tsitsi K.', 'Nyasha B.', 'Tariro P.'],
    payoutHistory: [],
    createdAt: new Date().toISOString(),
  },
];

export function getMukandoGroups(): MukandoGroup[] {
  const saved = readJson<MukandoGroup[] | null>(MUKANDO_GROUPS_KEY, null);
  if (Array.isArray(saved) && saved.length > 0) return saved;
  writeJson(MUKANDO_GROUPS_KEY, SEED_GROUPS);
  return SEED_GROUPS;
}

export function getMukandoPayments(): MukandoPaymentRecord[] {
  const list = readJson<MukandoPaymentRecord[]>(MUKANDO_PAYMENTS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function createMukandoGroup(input: {
  name: string;
  membersCsv: string;
  contributionUsd: number;
  cycle: 'weekly' | 'monthly';
}): MukandoGroup[] {
  const members = input.membersCsv
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const safeMembers = members.length >= 2 ? members.slice(0, 20) : ['You', 'Member 2', 'Member 3', 'Member 4', 'Member 5'];
  const created: MukandoGroup = {
    id: `muk-${Date.now()}`,
    name: input.name.trim() || 'My Vusani Mukando',
    members: safeMembers,
    contributionUsd: Math.max(5, Number(input.contributionUsd || 20)),
    cycle: input.cycle,
    currentRound: 1,
    payoutIndex: 0,
    poolHeldUsd: 0,
    paidThisRound: [],
    payoutHistory: [],
    createdAt: new Date().toISOString(),
  };
  const next = [created, ...getMukandoGroups()];
  writeJson(MUKANDO_GROUPS_KEY, next);
  return next;
}

export function contributeToMukando(
  groupId: string,
  memberName: string,
  method = 'ecocash'
): { groups: MukandoGroup[]; autoPaidOut?: { recipient: string; netUsd: number; feeUsd: number } } {
  const groups = getMukandoGroups();
  let autoPaidOut: { recipient: string; netUsd: number; feeUsd: number } | undefined;
  const payments = getMukandoPayments();

  const next = groups.map((g) => {
    if (g.id !== groupId) return g;
    if (g.paidThisRound.includes(memberName)) return g;

    const updatedPaid = [...g.paidThisRound, memberName];
    const newPool = Number((g.poolHeldUsd + g.contributionUsd).toFixed(2));
    const feeOnContribution = Number((g.contributionUsd * MUKANDO_SAFETY_FEE_RATE).toFixed(4));

    payments.unshift({
      id: `mp-${Date.now()}`,
      groupId: g.id,
      groupName: g.name,
      memberName,
      amountUsd: g.contributionUsd,
      feeUsd: feeOnContribution,
      method,
      date: new Date().toISOString(),
    });

    // When every member has contributed, Vusani automatically pays out the full pool minus 0.02% safety fee!
    if (updatedPaid.length >= g.members.length) {
      const gross = newPool;
      const feeUsd = Number(Math.max(0.01, gross * MUKANDO_SAFETY_FEE_RATE).toFixed(2));
      const netUsd = Number((gross - feeUsd).toFixed(2));
      const recipient = g.members[g.payoutIndex % g.members.length];
      autoPaidOut = { recipient, netUsd, feeUsd };
      return {
        ...g,
        poolHeldUsd: 0,
        paidThisRound: [],
        currentRound: g.currentRound + 1,
        payoutIndex: (g.payoutIndex + 1) % g.members.length,
        payoutHistory: [
          {
            round: g.currentRound,
            recipient,
            grossUsd: gross,
            feeUsd,
            netUsd,
            date: new Date().toISOString(),
          },
          ...g.payoutHistory,
        ],
      };
    }

    return {
      ...g,
      paidThisRound: updatedPaid,
      poolHeldUsd: newPool,
    };
  });

  writeJson(MUKANDO_GROUPS_KEY, next);
  writeJson(MUKANDO_PAYMENTS_KEY, payments.slice(0, 60));
  return { groups: next, autoPaidOut };
}

export function getEmergencyFund(): EmergencyFundState {
  const raw = readJson<Partial<EmergencyFundState>>(EMERGENCY_FUND_KEY, {});
  return {
    goalUsd: Number(raw.goalUsd ?? 250),
    savedUsd: Number(raw.savedUsd ?? 35),
    deposits: Array.isArray(raw.deposits) ? raw.deposits : [],
  };
}

export function addEmergencyDeposit(amountUsd: number, note: string): EmergencyFundState {
  const curr = getEmergencyFund();
  const next: EmergencyFundState = {
    ...curr,
    savedUsd: Number((curr.savedUsd + Math.max(0, amountUsd)).toFixed(2)),
    deposits: [
      { id: `ef-${Date.now()}`, amountUsd, note: note || 'Weekly business shield', date: new Date().toISOString() },
      ...curr.deposits,
    ].slice(0, 30),
  };
  writeJson(EMERGENCY_FUND_KEY, next);
  return next;
}

export const ZIM_PRICE_BENCHMARKS = [
  { item: 'Tomatoes (1 Crate)', harareMbareUsd: 12, retailUsd: 16, unitTip: 'Sell in $1 bags of 6–8' },
  { item: 'Broiler Chickens (Live/Dressed)', harareMbareUsd: 5.8, retailUsd: 7.0, unitTip: 'Pre-orders keep feed cost low' },
  { item: 'Roller Meal (10kg)', harareMbareUsd: 6.2, retailUsd: 7.5, unitTip: 'Fast traffic item for tuckshops' },
  { item: 'Cooking Oil (2L)', harareMbareUsd: 3.4, retailUsd: 4.0, unitTip: 'Watch USD replacement cost' },
  { item: 'Baobab Powder (1kg Bulk)', harareMbareUsd: 4.0, retailUsd: 9.0, unitTip: 'Sealed 250g packs earn 2x' },
  { item: 'Eggs (1 Crate / 30)', harareMbareUsd: 4.5, retailUsd: 5.5, unitTip: 'Offer 6-egg packs at $1.25' },
  { item: 'Thrift Clothes Bale (45kg Mix)', harareMbareUsd: 110, retailUsd: 240, unitTip: 'Top 15 pieces recover full bale' },
].map((row) => ({
  ...row,
  harareZig: Math.round(row.harareMbareUsd * APP_CONFIG.defaultZigRate),
  retailZig: Math.round(row.retailUsd * APP_CONFIG.defaultZigRate),
}));

export const ZIM_MENTORS = [
  {
    name: 'Nyasha Chirwa',
    specialty: 'Food Stalls & Catering',
    city: 'Harare',
    phone: '+263771000248',
    tip: 'Built 3 busy CBD lunch kitchens starting with $80 capital.',
  },
  {
    name: 'Blessing Ndlovu',
    specialty: 'Poultry & Agribusiness',
    city: 'Bulawayo',
    phone: '+263775839686',
    tip: 'Runs 500-bird broiler cycles with zero unsold birds using pre-orders.',
  },
  {
    name: 'Tatenda Gono',
    specialty: 'ZIMRA, PBC & Retail Tuckshops',
    city: 'Mutare',
    phone: '+263782216626',
    tip: 'Helps informal traders formalize cleanly and open supplier accounts.',
  },
];
