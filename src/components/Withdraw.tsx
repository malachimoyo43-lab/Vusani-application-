import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { Btn } from './CleanUI.tsx';
import { NumberCountUp } from './MotionPrimitives.tsx';

interface WithdrawalRecord {
  id: number;
  amountUsd: number;
  grossAmountUsd?: number;
  feeUsd?: number;
  netAmountUsd?: number;
  currency?: string;
  phone: string;
  method: string;
  status: string;
  reference: string;
  providerReference?: string;
  rejectionReason?: string;
  createdAt: string;
}

interface WalletHistoryLine {
  id: string;
  date: string;
  type: string;
  currency: 'USD';
  amountUsd: number;
  grossAmountUsd: number;
  feeAmountUsd: number;
  netAmountUsd: number;
  direction: 'CREDIT' | 'DEBIT' | 'INFO';
  status: string;
  reference: string;
  source: string;
  deductions: string;
  isLegacy: boolean;
  reason?: string;
  originalEntryId?: number | null;
}

interface PayoutAccountSummary {
  id: number;
  method: string;
  phoneMasked: string;
  status: string;
  pendingMethod?: string | null;
  pendingPhoneMasked?: string | null;
  reviewNote?: string;
}

interface PendingLateBatch {
  id: number;
  groupId: string;
  originalCycleNumber: number;
  grossAmountUsd: number;
  feeUsd: number;
  netAmountUsd: number;
  dueWindowAt: string;
  status: string;
}

interface WalletSnapshot {
  currency: 'USD';
  availableUsd: number;
  pendingUsd: number;
  paidOutUsd: number;
  debtUsd: number;
  balanceUsd: number;
  realBalanceUsd: number;
  breakdown?: {
    mukandoInUsd?: number;
    mukandoOutUsd?: number;
    fivePctFeesUsd?: number;
    legacyOpeningNetUsd?: number;
  };
  payoutAccount?: PayoutAccountSummary | null;
  pendingLateMukandoBatches?: PendingLateBatch[];
  withdrawals: WithdrawalRecord[];
  history?: WalletHistoryLine[];
}

type HistoryFilter = 'all' | 'sales' | 'mukando' | 'video' | 'withdrawals' | 'legacy';

const TYPE_LABELS: Record<string, string> = {
  sale_net: 'Sale net',
  sale_pending: 'Sale pending',
  video_unlock_net: 'Video unlock',
  video_refund_debit: 'Video refund',
  legacy_opening_balance: 'Legacy opening',
  legacy_video_sale: 'Legacy video',
  legacy_tutorial_sale: 'Legacy tutorial',
  mukando_in: 'Mukando in',
  mukando_out: 'Mukando payout',
  withdrawal: 'Withdrawal',
  linked_payout: 'Staff payout',
  refund_received: 'Refund received',
  refund_debit: 'Refund debit',
  purchase: 'Purchase',
  employer_job_fee: 'Job listing fee',
  correction_offset: 'Adjustment',
};

function fmtUsd(val: number | undefined | null): string {
  const n = Number(val || 0);
  return `$${n.toFixed(2)}`;
}

export const Withdraw: React.FC<{ onBalanceChange?: (nextBalance: number) => void }> = ({
  onBalanceChange,
}) => {
  const { theme: c } = useTheme();
  const [snap, setSnap] = useState<WalletSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<HistoryFilter>('all');

  // Withdrawal request form
  const [showForm, setShowForm] = useState(false);
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'EcoCash' | 'OneMoney' | 'InnBucks'>('EcoCash');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const withdrawalKeyRef = useRef<string | null>(null);

  // Payout number setup / change request form (no PIN ever)
  const [showNumberForm, setShowNumberForm] = useState(false);
  const [numMethod, setNumMethod] = useState<'ecocash' | 'onemoney' | 'innbucks'>('ecocash');
  const [numPhone, setNumPhone] = useState('');
  const [numNote, setNumNote] = useState('');
  const [numBusy, setNumBusy] = useState(false);
  const [numMsg, setNumMsg] = useState<string | null>(null);

  const loadWallet = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<WalletSnapshot>('/api/wallet');
      setSnap(data);
      const nextBal = Number(data?.availableUsd ?? data?.realBalanceUsd ?? 0);
      onBalanceChange?.(nextBal);
    } catch (err: any) {
      if (!isBackendUnavailableError(err)) {
        setErrorMsg(err?.message || 'Could not load wallet.');
      }
    } finally {
      setLoading(false);
    }
  }, [onBalanceChange]);

  useEffect(() => {
    void loadWallet();
  }, [loadWallet]);

  const availableUsd = Number(snap?.availableUsd ?? snap?.realBalanceUsd ?? 0);
  const pendingUsd = Number(snap?.pendingUsd ?? 0);
  const paidOutUsd = Number(snap?.paidOutUsd ?? 0);
  const debtUsd = Number(snap?.debtUsd ?? 0);
  const payoutAccount = snap?.payoutAccount ?? null;
  const lateBatches = Array.isArray(snap?.pendingLateMukandoBatches) ? snap!.pendingLateMukandoBatches! : [];
  const allHistory = Array.isArray(snap?.history) ? snap!.history! : [];

  const filteredHistory = useMemo(() => {
    if (filter === 'all') return allHistory;
    if (filter === 'sales') return allHistory.filter((h) => ['sale_net', 'sale_pending', 'refund_debit', 'refund_received', 'purchase'].includes(h.type));
    if (filter === 'mukando') return allHistory.filter((h) => h.type === 'mukando_in' || h.type === 'mukando_out');
    if (filter === 'video') return allHistory.filter((h) => h.type === 'video_unlock_net' || h.type === 'video_refund_debit' || h.type === 'legacy_video_sale');
    if (filter === 'withdrawals') return allHistory.filter((h) => h.type === 'withdrawal' || h.type === 'linked_payout');
    if (filter === 'legacy') return allHistory.filter((h) => h.isLegacy);
    return allHistory;
  }, [allHistory, filter]);

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanPhone = phone.replace(/[^\d+]/g, '');
    const numericAmount = Number(amount);

    if (cleanPhone.length < 9) {
      setErrorMsg('Enter your mobile number (e.g. 0771234567).');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount < 1) {
      setErrorMsg('Minimum withdrawal is $1.00 USD.');
      return;
    }
    if (numericAmount > availableUsd) {
      setErrorMsg(
        debtUsd > 0
          ? `Available balance is $0.00 USD (Debt ${fmtUsd(debtUsd)} must clear first).`
          : `You only have ${fmtUsd(availableUsd)} USD available.`
      );
      return;
    }

    setSubmitting(true);
    try {
      if (!withdrawalKeyRef.current) {
        withdrawalKeyRef.current = crypto.randomUUID();
      }
      const res = await apiFetch<{
        withdrawal: WithdrawalRecord;
        availableUsd?: number;
        realBalanceUsd: number;
        message: string;
      }>('/api/withdrawals', {
        method: 'POST',
        headers: {
          'Idempotency-Key': withdrawalKeyRef.current,
        },
        body: JSON.stringify({
          currency: 'USD',
          phone: cleanPhone,
          amount: numericAmount,
          method,
        }),
      });
      withdrawalKeyRef.current = null;

      setAmount('');
      setShowForm(false);
      setSuccessMsg(
        res.message || `Withdrawal request for ${fmtUsd(numericAmount)} USD submitted.`
      );
      await loadWallet();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Withdrawal failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePayoutNumber = async (e: React.FormEvent) => {
    e.preventDefault();
    setNumMsg(null);
    setErrorMsg(null);
    setNumBusy(true);
    try {
      const res = await apiFetch<{ message?: string }>('/api/payout-account', {
        method: 'POST',
        body: JSON.stringify({
          currency: 'USD',
          method: numMethod,
          phone: numPhone,
          note: numNote,
        }),
      });
      setNumPhone('');
      setNumNote('');
      setShowNumberForm(false);
      setNumMsg(res?.message || 'Payout number submitted for verification.');
      await loadWallet();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not save payout number.');
    } finally {
      setNumBusy(false);
    }
  };

  const filters: Array<{ id: HistoryFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'sales', label: 'Sales' },
    { id: 'mukando', label: 'Mukando' },
    { id: 'video', label: 'Video' },
    { id: 'withdrawals', label: 'Withdrawals' },
    { id: 'legacy', label: 'Legacy' },
  ];

  return (
    <div className="flex flex-col gap-7">
      {/* Primary Available Balance (USD only) */}
      <div className="space-y-4">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
            Available (USD)
          </p>
          <div
            className="text-[40px] leading-[46px] font-semibold tracking-[-0.03em] tabular-nums"
            style={{ color: c.text }}
          >
            <NumberCountUp
              value={availableUsd}
              prefix="$"
              decimals={availableUsd === 0 || availableUsd % 1 === 0 ? 0 : 2}
            />
          </div>
        </div>

        <div
          className="grid grid-cols-3 gap-4 py-3"
          style={{ borderTop: `1px solid ${c.line}`, borderBottom: `1px solid ${c.line}` }}
        >
          <div>
            <p className="text-[12px]" style={{ color: c.grey }}>Pending</p>
            <p className="text-[18px] font-semibold tabular-nums" style={{ color: c.text }}>
              {fmtUsd(pendingUsd)}
            </p>
          </div>
          <div>
            <p className="text-[12px]" style={{ color: c.grey }}>Paid out</p>
            <p className="text-[18px] font-semibold tabular-nums" style={{ color: c.text }}>
              {fmtUsd(paidOutUsd)}
            </p>
          </div>
          <div>
            <p className="text-[12px]" style={{ color: c.grey }}>Debt</p>
            <p
              className="text-[18px] font-semibold tabular-nums"
              style={{ color: debtUsd > 0 ? '#DC2626' : c.text }}
            >
              {fmtUsd(debtUsd)}
            </p>
          </div>
        </div>

        {debtUsd > 0 && (
          <p className="text-[14px]" style={{ color: c.grey }}>
            Debt of {fmtUsd(debtUsd)} USD is cleared first by future earnings before Available rises.
          </p>
        )}
      </div>

      {successMsg && (
        <div
          className="flex items-start gap-2.5 text-[14px] py-3 border-b"
          style={{ color: c.text, borderBottomColor: c.line }}
        >
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" style={{ color: c.primary }} />
          <span>{successMsg}</span>
        </div>
      )}

      {numMsg && (
        <p className="text-[14px]" style={{ color: c.primary }}>
          {numMsg}
        </p>
      )}

      {errorMsg && !showForm && (
        <p className="text-[14px] text-red-600 dark:text-red-400">{errorMsg}</p>
      )}

      {/* Withdrawal Action */}
      {!showForm ? (
        <div className="flex flex-wrap gap-3">
          <Btn
            label="Request withdrawal"
            onPress={() => {
              setErrorMsg(null);
              setSuccessMsg(null);
              setShowForm(true);
            }}
          />
          <Btn
            variant="subtle"
            label={payoutAccount ? 'Change payout number' : 'Add payout number'}
            onPress={() => {
              setErrorMsg(null);
              setNumMsg(null);
              setShowNumberForm((v) => !v);
            }}
          />
        </div>
      ) : (
        <form onSubmit={handleWithdraw} className="flex flex-col gap-4 py-2">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="text-[14px] block mb-1.5" style={{ color: c.grey }}>
                Method
              </label>
              <select
                value={method}
                onChange={(e) => {
                  withdrawalKeyRef.current = null;
                  setMethod(e.target.value as 'EcoCash' | 'OneMoney' | 'InnBucks');
                }}
                style={{ backgroundColor: 'var(--vusani-stone)', color: c.text, borderWidth: 0 }}
                className="w-full h-[46px] rounded-[10px] px-3.5 text-[16px] focus:outline-none"
              >
                <option value="EcoCash">EcoCash</option>
                <option value="OneMoney">OneMoney</option>
                <option value="InnBucks">InnBucks</option>
              </select>
            </div>
            <div>
              <label className="text-[14px] block mb-1.5" style={{ color: c.grey }}>
                {method} number
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => {
                  withdrawalKeyRef.current = null;
                  setPhone(e.target.value);
                }}
                placeholder="0771234567"
                style={{ backgroundColor: 'var(--vusani-stone)', color: c.text, borderWidth: 0 }}
                className="w-full h-[46px] rounded-[10px] px-3.5 text-[16px] tabular-nums focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[14px]" style={{ color: c.grey }}>
                Amount (USD)
              </label>
              {availableUsd >= 1 && (
                <button
                  type="button"
                  onClick={() => {
                    withdrawalKeyRef.current = null;
                    setAmount(availableUsd.toFixed(2));
                  }}
                  style={{ color: c.primary }}
                  className="text-[14px] font-semibold hover:underline cursor-pointer"
                >
                  Use max
                </button>
              )}
            </div>
            <input
              type="number"
              min={1}
              step="0.5"
              value={amount}
              onChange={(e) => {
                withdrawalKeyRef.current = null;
                setAmount(e.target.value);
              }}
              placeholder="Minimum $1.00 USD"
              style={{ backgroundColor: 'var(--vusani-stone)', color: c.text, borderWidth: 0 }}
              className="w-full h-[46px] rounded-[10px] px-3.5 text-[16px] font-semibold tabular-nums focus:outline-none"
            />
          </div>

          <p className="text-[13px]" style={{ color: c.grey }}>
            USD only. Withdrawals are processed manually by staff after review. Network transfer fees are borne by the recipient and shown before confirmation. Never enter your PIN.
          </p>

          {errorMsg && (
            <p className="text-[14px] text-red-600 dark:text-red-400">{errorMsg}</p>
          )}

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <Btn
              type="submit"
              label={submitting ? 'Submitting...' : 'Submit request'}
              disabled={submitting || availableUsd < 1}
            />
            <Btn
              variant="subtle"
              label="Cancel"
              onPress={() => {
                withdrawalKeyRef.current = null;
                setShowForm(false);
                setErrorMsg(null);
              }}
            />
          </div>
        </form>
      )}

      {/* Verified Payout Number Status / Change Form */}
      <div className="space-y-3 pt-2" style={{ borderTop: `1px solid ${c.line}` }}>
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
          Verified payout number
        </p>
        {!payoutAccount ? (
          <p className="text-[14px]" style={{ color: c.grey }}>
            No payout number saved yet. Add your EcoCash, OneMoney, or InnBucks number for staff verification before receiving Mukando payouts.
          </p>
        ) : (
          <div className="space-y-1 text-[14px]">
            <div className="flex items-center justify-between gap-2">
              <span style={{ color: c.text }} className="font-medium capitalize">
                {payoutAccount.method} · {payoutAccount.phoneMasked}
              </span>
              <span style={{ color: payoutAccount.status === 'verified' ? c.primary : c.grey }}>
                {payoutAccount.status.replace(/_/g, ' ')}
              </span>
            </div>
            {payoutAccount.pendingPhoneMasked && (
              <p className="text-[13px]" style={{ color: c.grey }}>
                Change pending review: {payoutAccount.pendingMethod} · {payoutAccount.pendingPhoneMasked} (old verified number stays active until approved)
              </p>
            )}
            {payoutAccount.reviewNote && (
              <p className="text-[13px]" style={{ color: c.grey }}>
                Note: {payoutAccount.reviewNote}
              </p>
            )}
          </div>
        )}

        {showNumberForm && (
          <form onSubmit={handleSavePayoutNumber} className="flex flex-col gap-3 pt-2">
            <div className="grid sm:grid-cols-2 gap-3">
              <select
                value={numMethod}
                onChange={(e) => setNumMethod(e.target.value as 'ecocash' | 'onemoney' | 'innbucks')}
                style={{ backgroundColor: 'var(--vusani-stone)', color: c.text, borderWidth: 0 }}
                className="w-full h-[44px] rounded-[10px] px-3 text-[15px] focus:outline-none"
              >
                <option value="ecocash">EcoCash</option>
                <option value="onemoney">OneMoney</option>
                <option value="innbucks">InnBucks</option>
              </select>
              <input
                type="tel"
                value={numPhone}
                onChange={(e) => setNumPhone(e.target.value)}
                placeholder="0771234567"
                style={{ backgroundColor: 'var(--vusani-stone)', color: c.text, borderWidth: 0 }}
                className="w-full h-[44px] rounded-[10px] px-3 text-[15px] tabular-nums focus:outline-none"
              />
            </div>
            <input
              type="text"
              value={numNote}
              onChange={(e) => setNumNote(e.target.value)}
              placeholder="Optional note (e.g. reason for number change)"
              style={{ backgroundColor: 'var(--vusani-stone)', color: c.text, borderWidth: 0 }}
              className="w-full h-[44px] rounded-[10px] px-3 text-[14px] focus:outline-none"
            />
            <div className="flex gap-3">
              <Btn type="submit" label={numBusy ? 'Saving...' : 'Submit for approval'} disabled={numBusy} />
              <Btn variant="subtle" label="Cancel" onPress={() => setShowNumberForm(false)} />
            </div>
          </form>
        )}
      </div>

      {/* Pending Late Mukando Batches (shown to original recipient) */}
      {lateBatches.length > 0 && (
        <div className="space-y-3 pt-2" style={{ borderTop: `1px solid ${c.line}` }}>
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
            Pending late Mukando payouts
          </p>
          <div className="space-y-3">
            {lateBatches.map((b) => (
              <div key={b.id} className="flex items-start justify-between gap-3 text-[14px]">
                <div>
                  <p style={{ color: c.text }} className="font-medium">
                    Group #{b.groupId} · Round {b.originalCycleNumber}
                  </p>
                  <p className="text-[13px]" style={{ color: c.grey }}>
                    Due window: {b.dueWindowAt ? new Date(b.dueWindowAt).toLocaleDateString() : 'Next window'} · {b.status.replace(/_/g, ' ')}
                  </p>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <p style={{ color: c.text }} className="font-semibold">{fmtUsd(b.grossAmountUsd)} USD</p>
                  {b.feeUsd > 0 && (
                    <p className="text-[12px]" style={{ color: c.grey }}>
                      Fee {fmtUsd(b.feeUsd)} · Net {fmtUsd(b.netAmountUsd)}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Activity History */}
      <div className="space-y-4 pt-2" style={{ borderTop: `1px solid ${c.line}` }}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
            Wallet activity (USD)
          </p>
          <div className="flex items-center gap-4 overflow-x-auto">
            {filters.map((f) => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  className="text-[13px] pb-1 whitespace-nowrap cursor-pointer"
                  style={{
                    color: active ? c.primary : c.grey,
                    fontWeight: active ? 600 : 400,
                    borderBottomWidth: 2,
                    borderBottomStyle: 'solid',
                    borderBottomColor: active ? c.primary : 'transparent',
                  }}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <p className="text-[14px]" style={{ color: c.grey }}>Loading wallet activity...</p>
        ) : filteredHistory.length === 0 ? (
          <p className="text-[14px]" style={{ color: c.grey }}>No entries yet.</p>
        ) : (
          <div className="divide-y" style={{ borderColor: c.line }}>
            {filteredHistory.map((item) => (
              <div key={item.id} className="py-3 space-y-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium truncate" style={{ color: c.text }}>
                      {TYPE_LABELS[item.type] || item.type.replace(/_/g, ' ')}
                      {item.isLegacy ? ' · Legacy' : ''}
                    </p>
                    <p className="text-[13px]" style={{ color: c.grey }}>
                      {new Date(item.date).toLocaleDateString()} · {item.source} · {item.status}
                    </p>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <p
                      className="text-[15px] font-semibold"
                      style={{
                        color:
                          item.direction === 'CREDIT'
                            ? c.primary
                            : item.direction === 'DEBIT'
                              ? c.text
                              : c.grey,
                      }}
                    >
                      {item.direction === 'CREDIT' ? '+' : item.direction === 'DEBIT' ? '-' : ''}
                      {fmtUsd(item.amountUsd)}
                    </p>
                    <p className="text-[12px]" style={{ color: c.grey }}>{item.currency}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 text-[12px]" style={{ color: c.grey }}>
                  <span className="truncate font-mono-num">Ref: {item.reference}</span>
                  <span>{item.deductions}</span>
                </div>
                {item.reason && (
                  <p className="text-[12px]" style={{ color: c.grey }}>
                    Reason: {item.reason}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default Withdraw;
