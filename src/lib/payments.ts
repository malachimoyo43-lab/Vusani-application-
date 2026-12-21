import { APP_CONFIG } from './config.ts';
import { readJson, writeJson } from './offlineStore.ts';

export const PAYMENTS_KEY = 'vusani_payments';
export const WALLET_KEY = 'vusani_creator_wallet';

export type LocalPaymentMethod = 'ecocash' | 'onemoney' | 'innbucks' | 'paynow' | 'mukuru' | 'bank';

export interface LocalPaymentReceipt {
  id: string;
  receiptCode: string;
  title: string;
  amountUsd: number;
  amountZig: number;
  method: LocalPaymentMethod;
  mobileOrAccount: string;
  status: 'paid';
  createdAt: string;
}

export interface CreatorWallet {
  usdBalance: number;
  zigBalance: number;
  totalEarnedUsd: number;
  withdrawals: Array<{ id: string; amountUsd: number; method: LocalPaymentMethod; destination: string; date: string }>;
}

export function getPaymentReceipts(): LocalPaymentReceipt[] {
  const list = readJson<LocalPaymentReceipt[]>(PAYMENTS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function getCreatorWallet(): CreatorWallet {
  const raw = readJson<Partial<CreatorWallet>>(WALLET_KEY, {});
  return {
    usdBalance: Number(raw.usdBalance ?? 0),
    zigBalance: Number(raw.zigBalance ?? 0),
    totalEarnedUsd: Number(raw.totalEarnedUsd ?? 0),
    withdrawals: Array.isArray(raw.withdrawals) ? raw.withdrawals : [],
  };
}

export function creditCreatorWallet(amountUsd: number) {
  const w = getCreatorWallet();
  const next: CreatorWallet = {
    ...w,
    usdBalance: Number((w.usdBalance + amountUsd).toFixed(2)),
    zigBalance: Math.round((w.usdBalance + amountUsd) * APP_CONFIG.defaultZigRate),
    totalEarnedUsd: Number((w.totalEarnedUsd + amountUsd).toFixed(2)),
  };
  writeJson(WALLET_KEY, next);
  return next;
}

export function simulateLocalPayment(input: {
  title: string;
  amountUsd: number;
  method: LocalPaymentMethod;
  mobileOrAccount: string;
}): LocalPaymentReceipt {
  const randBuf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(randBuf);
  const code = String(100000 + (randBuf[0] % 900000));
  const receipt: LocalPaymentReceipt = {
    id: `pay-${Date.now()}`,
    receiptCode: `VUS-${code}`,
    title: input.title,
    amountUsd: Number(input.amountUsd.toFixed(2)),
    amountZig: Math.round(input.amountUsd * APP_CONFIG.defaultZigRate),
    method: input.method,
    mobileOrAccount: input.mobileOrAccount || '0770000000',
    status: 'paid',
    createdAt: new Date().toISOString(),
  };
  const next = [receipt, ...getPaymentReceipts()].slice(0, 50);
  writeJson(PAYMENTS_KEY, next);
  return receipt;
}

export function requestCreatorWithdrawal(
  amountUsd: number,
  method: LocalPaymentMethod,
  destination: string
): { ok: boolean; error?: string; wallet: CreatorWallet } {
  const w = getCreatorWallet();
  if (amountUsd <= 0 || amountUsd > w.usdBalance) {
    return { ok: false, error: 'Insufficient USD balance in Creator Wallet.', wallet: w };
  }
  const next: CreatorWallet = {
    ...w,
    usdBalance: Number((w.usdBalance - amountUsd).toFixed(2)),
    zigBalance: Math.round((w.usdBalance - amountUsd) * APP_CONFIG.defaultZigRate),
    withdrawals: [
      { id: `wd-${Date.now()}`, amountUsd, method, destination, date: new Date().toISOString() },
      ...w.withdrawals,
    ],
  };
  writeJson(WALLET_KEY, next);
  return { ok: true, wallet: next };
}
