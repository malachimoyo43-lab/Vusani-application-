import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, CheckCircle2, Clock, RefreshCw, ShieldCheck, Wallet } from 'lucide-react';
import { apiCall, apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { APP_CONFIG } from '../lib/config.ts';

interface WithdrawalRecord {
  id: number;
  amountUsd: number;
  phone: string;
  method: string;
  status: string;
  reference: string;
  createdAt: string;
}

export const Withdraw: React.FC<{ onBalanceChange?: (nextBalance: number) => void }> = ({
  onBalanceChange,
}) => {
  const [balance, setBalance] = useState(0);
  const [orphanFundUsd, setOrphanFundUsd] = useState(0);
  const [history, setHistory] = useState<WithdrawalRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'EcoCash' | 'OneMoney' | 'InnBucks'>('EcoCash');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadWallet = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{
        realBalanceUsd: number;
        withdrawals: WithdrawalRecord[];
        orphanFundUsd: number;
      }>('/api/wallet');
      const nextBal = Number(data?.realBalanceUsd || 0);
      setBalance(nextBal);
      onBalanceChange?.(nextBal);
      setHistory(Array.isArray(data?.withdrawals) ? data.withdrawals : []);
      setOrphanFundUsd(Number(data?.orphanFundUsd || 0));
    } catch (err: any) {
      if (!isBackendUnavailableError(err)) {
        setErrorMsg(err?.message || 'Could not load wallet balance.');
      }
    } finally {
      setLoading(false);
    }
  }, [onBalanceChange]);

  useEffect(() => {
    loadWallet();
  }, [loadWallet]);

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanPhone = phone.replace(/[^\d+]/g, '');
    const numericAmount = Number(amount);

    if (cleanPhone.length < 9) {
      setErrorMsg('Enter your EcoCash mobile number (e.g. 0771234567).');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount < 1) {
      setErrorMsg('Minimum withdraw is $1.00 USD.');
      return;
    }
    if (numericAmount > balance) {
      setErrorMsg(
        `You only have $${balance.toFixed(2)}. You cannot withdraw more than you earned.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiCall<{
        withdrawal: WithdrawalRecord;
        realBalanceUsd: number;
        message: string;
      }>('/api/withdrawals', {
        phone: cleanPhone,
        amount: numericAmount,
        method,
      });

      const updatedBal = Number(res.realBalanceUsd ?? 0);
      setBalance(updatedBal);
      onBalanceChange?.(updatedBal);
      if (res.withdrawal) {
        setHistory((prev) => [res.withdrawal, ...prev]);
      }
      setAmount('');
      setSuccessMsg(
        res.message ||
          `Withdraw request for $${numericAmount.toFixed(2)} to ${cleanPhone} sent! You will receive ${method} soon.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Withdrawal request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-12 gap-6">
      {/* Left: Real Balance + Withdraw Request Form */}
      <div className="lg:col-span-6 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <Wallet className="w-5 h-5 text-[#0F5F2F] dark:text-[#B7F36B]" />
            Withdraw Real Money
          </h2>
          <button
            type="button"
            onClick={loadWallet}
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-black/10 dark:border-white/10 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Real Balance Card */}
        <div className="rounded-2xl bg-[#092A1A] text-[#F7F7F0] p-5 text-center space-y-1">
          <p className="text-xs text-[#B7F36B] font-semibold">Your Real Balance</p>
          <p className="font-mono-num text-3xl sm:text-4xl font-bold tracking-tight">
            ${balance.toFixed(2)} USD
          </p>
          <p className="text-xs text-white/70 font-mono-num">
            Est. {Math.round(balance * APP_CONFIG.defaultZigRate)} ZiG · 10% Orphan Fund: $
            {orphanFundUsd.toFixed(2)}
          </p>
        </div>

        <p className="text-xs text-[#1A1A1A]/70 dark:text-[#F7F7F0]/70 leading-relaxed">
          Only real Paynow / EcoCash sales from your videos and paid tutorials add to this wallet.
          When you withdraw, Vusani sends your payout directly to your mobile wallet.
        </p>

        {errorMsg && (
          <div className="p-3.5 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs font-semibold text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleWithdraw} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold opacity-80">Payout Method</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as any)}
                className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2.5 text-sm"
              >
                <option value="EcoCash">EcoCash</option>
                <option value="OneMoney">OneMoney</option>
                <option value="InnBucks">InnBucks</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold opacity-80">{method} Number</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 0771234567"
                className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2.5 text-sm font-mono-num"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold opacity-80">Withdraw Amount ($ USD)</label>
              {balance >= 1 && (
                <button
                  type="button"
                  onClick={() => setAmount(balance.toFixed(2))}
                  className="text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B] hover:underline"
                >
                  Use Max (${balance.toFixed(2)})
                </button>
              )}
            </div>
            <input
              type="number"
              min={1}
              step="0.5"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Minimum $1.00"
              className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2.5 text-base font-mono-num font-bold"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || balance < 1}
            className="w-full min-h-[44px] py-3 px-5 rounded-xl bg-[#092A1A] hover:bg-[#0F5F2F] text-[#B7F36B] text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-45 transition-colors"
          >
            <ArrowUpRight className="w-4 h-4" />
            {submitting
              ? 'Sending Request...'
              : balance < 1
                ? 'Need at least $1.00 earned to withdraw'
                : `Request ${method} Withdrawal`}
          </button>
        </form>
      </div>

      {/* Right: Real Withdrawal History */}
      <div className="lg:col-span-6 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold">Withdrawal Requests</h2>
          <span className="inline-flex items-center gap-1 text-xs text-[#0F5F2F] dark:text-[#B7F36B] font-semibold">
            <ShieldCheck className="w-4 h-4" /> Verified Ledger
          </span>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2].map((n) => (
              <div key={n} className="h-16 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] animate-pulse" />
            ))}
          </div>
        ) : history.length === 0 ? (
          <div className="rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] p-6 text-center space-y-1.5">
            <p className="text-sm font-semibold">No withdrawal requests yet</p>
            <p className="text-xs text-[#1A1A1A]/65 dark:text-[#F7F7F0]/65">
              Sell a paid Reel or paid Tutorial to earn real USD, then cash out to EcoCash anytime
              from $1.00.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-black/8 dark:divide-white/8">
            {history.map((w) => (
              <div key={w.id} className="py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold font-mono-num truncate">
                    {w.method} · {w.phone}
                  </p>
                  <p className="text-[11px] text-[#1A1A1A]/60 dark:text-[#F7F7F0]/60 font-mono-num">
                    {w.reference} · {new Date(w.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-bold font-mono-num">
                    -${Number(w.amountUsd).toFixed(2)}
                  </p>
                  <p className="text-[11px] font-semibold inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 capitalize">
                    <Clock className="w-3 h-3" />
                    {w.status}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default Withdraw;
