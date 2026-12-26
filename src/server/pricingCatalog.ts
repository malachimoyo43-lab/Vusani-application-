/**
 * Authoritative server-side pricing catalogue for payable Vusani services (Problem 6).
 * Clients display prices for UX only; the backend always calculates and verifies charges.
 */

export type PayableServiceKey =
  | 'subscription_professional'
  | 'subscription_business'
  | 'mukando_topup'
  | 'marketplace_escrow'
  | 'video_boost';

export interface CatalogItem {
  key: PayableServiceKey;
  label: string;
  fixedPriceUsd?: number;
  minUsd?: number;
  maxUsd?: number;
  subscriptionTier?: 'professional' | 'business';
}

export const SERVICE_PRICING_CATALOG: Record<PayableServiceKey, CatalogItem> = {
  subscription_professional: {
    key: 'subscription_professional',
    label: 'Vusani Professional Plan',
    fixedPriceUsd: 3,
    subscriptionTier: 'professional',
  },
  subscription_business: {
    key: 'subscription_business',
    label: 'Vusani Business Plan',
    fixedPriceUsd: 15,
    subscriptionTier: 'business',
  },
  mukando_topup: {
    key: 'mukando_topup',
    label: 'Mukando Contribution Top-Up',
    minUsd: 1,
    maxUsd: 5000,
  },
  marketplace_escrow: {
    key: 'marketplace_escrow',
    label: 'Marketplace Order Escrow',
    minUsd: 1,
    maxUsd: 10000,
  },
  video_boost: {
    key: 'video_boost',
    label: 'Creator Reel Boost',
    fixedPriceUsd: 5,
  },
};

const SERVICE_ALIASES: Record<string, PayableServiceKey> = {
  subscription_professional: 'subscription_professional',
  professional: 'subscription_professional',
  subscription_business: 'subscription_business',
  business: 'subscription_business',
  mukando_topup: 'mukando_topup',
  marketplace_escrow: 'marketplace_escrow',
  video_boost: 'video_boost',
};

export function resolveCanonicalServiceKey(raw: unknown): PayableServiceKey | null {
  const norm = String(raw || '').trim().toLowerCase();
  return SERVICE_ALIASES[norm] ?? null;
}

export function resolveServerPaymentPrice(input: {
  serviceType: unknown;
  currency: unknown;
  clientAmountUsd: unknown;
  subscriptionSettings?: Record<string, { priceUsd?: number }>;
}):
  | { ok: true; serviceKey: PayableServiceKey; label: string; amountUsd: number; currency: 'USD'; subscriptionTier?: 'professional' | 'business' }
  | { ok: false; error: string } {
  const currency = String(input.currency || 'USD').trim().toUpperCase();
  if (currency !== 'USD') {
    return { ok: false, error: 'Only USD payments are supported right now.' };
  }

  const serviceKey = resolveCanonicalServiceKey(input.serviceType);
  if (!serviceKey) {
    return { ok: false, error: 'Unknown or unsupported payment service type.' };
  }

  const item = SERVICE_PRICING_CATALOG[serviceKey];
  if (item.subscriptionTier) {
    const dbPrice = Number(
      input.subscriptionSettings?.[item.subscriptionTier]?.priceUsd ?? item.fixedPriceUsd ?? 0
    );
    if (!Number.isFinite(dbPrice) || dbPrice <= 0) {
      return { ok: false, error: 'Subscription plan pricing is unavailable.' };
    }
    return {
      ok: true,
      serviceKey,
      label: item.label,
      amountUsd: Math.round(dbPrice * 100) / 100,
      currency: 'USD',
      subscriptionTier: item.subscriptionTier,
    };
  }

  if (typeof item.fixedPriceUsd === 'number') {
    return {
      ok: true,
      serviceKey,
      label: item.label,
      amountUsd: Math.round(item.fixedPriceUsd * 100) / 100,
      currency: 'USD',
    };
  }

  const num = Number(input.clientAmountUsd);
  const min = item.minUsd ?? 1;
  const max = item.maxUsd ?? 10000;
  if (!Number.isFinite(num) || num < min || num > max) {
    return { ok: false, error: `Amount must be between $${min.toFixed(2)} and $${max.toFixed(2)} USD.` };
  }
  return {
    ok: true,
    serviceKey,
    label: item.label,
    amountUsd: Math.round(num * 100) / 100,
    currency: 'USD',
  };
}
