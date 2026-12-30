import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { Btn, Row } from './CleanUI.tsx';
import { NumberCountUp } from './MotionPrimitives.tsx';

interface WithdrawalRecord {
  id: number;
  amountUsd: number;
  phone: string;
  method: string;
  status: string;
  reference: string;
  createdAt: string;
}

interface LedgerEntry {
  id: number;
  type: string;
  direction: string;
  amountUsd: number;
  reference: string;
  groupId: string | null;
  createdAt: string;
}

export const Withdraw: React.FC<{ onBalanceChange?: (nextBalance: number) => void }> = ({
  onBalanceChange,
}) => {
  const { theme: c } = useTheme();
  const [balance, setBalance] = useState(0);
  const [history, setHistory] = useState<WithdrawalRecord[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const [showForm, setShowForm] = useState(false);
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'EcoCash' | 'OneMoney' | 'InnBucks'>('EcoCash');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const withdrawalKeyRef = useRef<string | null>(null);

  const loadWallet = useCallback(async () => {
    setLoading(true);
    try {
      const [data, ledgerRes] = await Promise.all([
        apiFetch<{
          realBalanceUsd: number;
          withdrawals: WithdrawalRecord[];
          orphanFundUsd: number;
        }>('/api/wallet'),
        apiFetch<{
          readOnly: boolean;
          balanceUsd: number;
          entries: LedgerEntry[];
        }>('/api/wallet/ledger').catch(() => ({ readOnly: true, balanceUsd: 0, entries: [] })),
      ]);
      const nextBal = Number(data?.realBalanceUsd || 0);
      setBalance(nextBal);
      onBalanceChange?.(nextBal);
      setHistory(Array.isArray(data?.withdrawals) ? data.withdrawals : []);
      setLedger(Array.isArray(ledgerRes?.entries) ? ledgerRes.entries : []);
    } catch (err: any) {
      if (!isBackendUnavailableError(err)) {
        setErrorMsg(err?.message || 'Could not load balance.');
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
      setErrorMsg('Enter your mobile number (e.g. 0771234567).');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount < 1) {
      setErrorMsg('Minimum withdraw is $1.');
      return;
    }
    if (numericAmount > balance) {
      setErrorMsg(`You only have $${balance.toFixed(2)} available.`);
      return;
    }

    setSubmitting(true);
    try {
      if (!withdrawalKeyRef.current) {
        withdrawalKeyRef.current = crypto.randomUUID();
      }
      const res = await apiFetch<{
        withdrawal: WithdrawalRecord;
        realBalanceUsd: number;
        message: string;
      }>('/api/withdrawals', {
        method: 'POST',
        headers: {
          'Idempotency-Key': withdrawalKeyRef.current,
        },
        body: JSON.stringify({
          phone: cleanPhone,
          amount: numericAmount,
          method,
        }),
      });
      withdrawalKeyRef.current = null;

      const updatedBal = Number(res.realBalanceUsd ?? 0);
      setBalance(updatedBal);
      onBalanceChange?.(updatedBal);
      if (res.withdrawal) {
        setHistory((prev) => [res.withdrawal, ...prev]);
      }
      setAmount('');
      setShowForm(false);
      setSuccessMsg(
        res.message || `Withdrawal of $${numericAmount.toFixed(2)} sent to ${cleanPhone}.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Withdrawal failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const formattedBalance =
    balance === 0 ? '$0' : `$${balance % 1 === 0 ? balance.toFixed(0) : balance.toFixed(2)}`;

  return (
    <div className="flex flex-col gap-6">
      <div
        className="text-[40px] leading-[46px] font-semibold tracking-[-0.03em] tabular-nums"
        style={{ color: c.text }}
      >
        <NumberCountUp
          value={balance}
          prefix="$"
          decimals={balance === 0 || balance % 1 === 0 ? 0 : 2}
        />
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

      {errorMsg && !showForm && (
        <p className="text-[14px] text-red-600 dark:text-red-400">{errorMsg}</p>
      )}

      {!showForm ? (
        <Btn
          label="Withdraw"
          onPress={() => {
            setErrorMsg(null);
            setSuccessMsg(null);
            setShowForm(true);
          }}
        />
      ) : (
        <form
          onSubmit={handleWithdraw}
          className="flex flex-col gap-4 py-5 border-y"
          style={{ borderColor: c.line }}
        >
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
                style={{ backgroundColor: c.card, color: c.text, borderColor: c.line }}
                className="w-full h-12 rounded-[16px] border px-4 text-[16px] focus:outline-none"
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
                style={{ backgroundColor: c.card, color: c.text, borderColor: c.line }}
                className="w-full h-12 rounded-[16px] border px-4 text-[16px] tabular-nums focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[14px]" style={{ color: c.grey }}>
                Amount (USD)
              </label>
              {balance >= 1 && (
                <button
                  type="button"
                  onClick={() => {
                    withdrawalKeyRef.current = null;
                    setAmount(balance.toFixed(2));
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
              placeholder="Minimum $1"
              style={{ backgroundColor: c.card, color: c.text, borderColor: c.line }}
              className="w-full h-12 rounded-[16px] border px-4 text-[16px] font-semibold tabular-nums focus:outline-none"
            />
          </div>

          {errorMsg && (
            <p className="text-[14px] text-red-600 dark:text-red-400">{errorMsg}</p>
          )}

          {balance < 1 && (
            <p className="text-[14px]" style={{ color: c.grey }}>
              Minimum balance to withdraw is $1.
            </p>
          )}

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <Btn
              type="submit"
              label={submitting ? 'Sending...' : 'Confirm withdraw'}
              disabled={submitting || balance < 1}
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

      <div className="pt-2 space-y-3">
        {loading ? (
          <div className="space-y-3 py-2">
            <div
              className="h-20 rounded-2xl animate-pulse"
              style={{ backgroundColor: c.card }}
            />
          </div>
        ) : history.length === 0 ? (
          <Row title="Receipts" sub="No payouts or withdrawals yet" />
        ) : (
          <div className="space-y-2.5">
            <p className="text-[12px] font-semibold uppercase tracking-[0.08em]" style={{ color: c.grey }}>
              Withdrawal receipts
            </p>
            {history.map((w) => (
              <div
                key={w.id}
                className="p-4 rounded-2xl border space-y-2 text-[13.5px]"
                style={{ borderColor: c.line, backgroundColor: c.card }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold truncate" style={{ color: c.text }}>
                      {w.method} Payout
                    </p>
                    <p className="text-[12.5px] font-mono-num" style={{ color: c.grey }}>
                      {w.phone} · {new Date(w.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[16px] font-semibold font-mono-num" style={{ color: c.text }}>
                      -${Number(w.amountUsd).toFixed(2)}
                    </p>
                    <span
                      className="inline-block mt-0.5 text-[11px] font-medium px-2 py-0.5 rounded-full"
                      style={{ backgroundColor: `${c.primary}15`, color: c.primary }}
                    >
                      {w.status}
                    </span>
                  </div>
                </div>
                {w.reference && (
                  <div className="pt-2 border-t flex items-center justify-between text-[11.5px] font-mono-num" style={{ borderColor: c.line, color: c.grey }}>
                    <span>Reference</span>
                    <span>{w.reference}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {ledger.length > 0 && (
        <div className="pt-2 space-y-2.5">
          <p className="text-[12px] font-semibold uppercase tracking-[0.08em]" style={{ color: c.grey }}>
            Ledger receipts
          </p>
          {ledger.slice(0, 10).map((entry) => (
            <div
              key={entry.id}
              className="p-3.5 rounded-2xl border space-y-1.5 text-[13px]"
              style={{ borderColor: c.line, backgroundColor: c.card }}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium truncate" style={{ color: c.text }}>
                  {entry.type}
                </span>
                <span
                  className="font-semibold font-mono-num shrink-0"
                  style={{ color: entry.direction === 'CREDIT' ? c.primary : c.text }}
                >
                  {entry.direction === 'CREDIT' ? '+' : '-'}${Number(entry.amountUsd).toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11.5px] font-mono-num" style={{ color: c.grey }}>
                <span>{new Date(entry.createdAt).toLocaleDateString()}{entry.groupId ? ` · Group #${entry.groupId}` : ''}</span>
                <span className="truncate">{entry.reference}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default Withdraw;
