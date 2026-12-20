import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { API_BASE, apiCall, apiFetch, buildAuthHeaders, isBackendUnavailableError } from '../lib/api.ts';
import { Btn, Row, Screen, Tabs } from '../components/CleanUI.tsx';

interface TutorialModule {
  title: string;
  lesson: string;
  checklist: string[];
}

interface TutorialItem {
  id: number;
  sellerUserId: number;
  title: string;
  instructor: string;
  type: 'free' | 'paid';
  priceUsd: number;
  duration: string;
  level: string;
  summary: string;
  moduleCount: number;
  modules: TutorialModule[];
  unlocked: boolean;
  sales: number;
}

export const TutorialsScreen: React.FC = () => {
  const { notify } = useAuth();
  const { theme: c } = useTheme();
  const [tab, setTab] = useState<'Free' | 'Paid'>('Free');
  const [tutorials, setTutorials] = useState<TutorialItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [paynowConfigured, setPaynowConfigured] = useState(false);

  const [activeTutorial, setActiveTutorial] = useState<TutorialItem | null>(null);

  const [checkoutTut, setCheckoutTut] = useState<TutorialItem | null>(null);
  const [payMethod, setPayMethod] = useState<'ecocash' | 'onemoney' | 'innbucks' | 'paynow'>('ecocash');
  const [payPhone, setPayPhone] = useState('');
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [pendingPay, setPendingPay] = useState<{
    reference: string;
    instructions: string;
    browserUrl?: string | null;
  } | null>(null);
  const [polling, setPolling] = useState(false);

  const loadTutorials = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{
        tutorials: TutorialItem[];
        paynowConfigured: boolean;
      }>('/api/tutorials');
      setTutorials(Array.isArray(data?.tutorials) ? data.tutorials : []);
      setPaynowConfigured(Boolean(data?.paynowConfigured));
    } catch (err: any) {
      if (!isBackendUnavailableError(err)) {
        notify(err?.message || 'Could not load lessons.', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadTutorials();
  }, [loadTutorials]);

  const handlePayTutorial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutTut) return;
    setPayError(null);
    setPaying(true);
    try {
      const res = await fetch(`${API_BASE}/api/tutorials/paynow`, {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          tutorialId: checkoutTut.id,
          phone: payPhone.trim(),
          method: payMethod,
        }),
      });
      const payment = await res.json().catch(() => ({}));
      if (!res.ok || !payment.success) {
        throw new Error(payment.error || 'Payment failed.');
      }
      setPendingPay({
        reference: payment.reference,
        instructions: payment.instructions,
        browserUrl: payment.browserUrl,
      });
    } catch (err: any) {
      setPayError(err?.message || 'Payment failed.');
    } finally {
      setPaying(false);
    }
  };

  const handleVerifyTutorialPayment = async () => {
    if (!pendingPay) return;
    setPolling(true);
    setPayError(null);
    try {
      const data = await apiCall<{
        paid: boolean;
        status: string;
        message?: string;
        error?: string;
      }>('/api/tutorials/paynow/poll', { reference: pendingPay.reference });

      if (data.paid) {
        notify(data.message || 'Lesson unlocked.', 'success');
        setPendingPay(null);
        setCheckoutTut(null);
        await loadTutorials();
      } else if (data.status === 'failed') {
        setPayError(data.error || 'Payment failed.');
        setPendingPay(null);
      } else {
        setPayError('Waiting for approval on your phone.');
      }
    } catch (err: any) {
      setPayError(err?.message || 'Could not verify payment.');
    } finally {
      setPolling(false);
    }
  };

  const shown = tutorials.filter((t) => t.type === (tab === 'Free' ? 'free' : 'paid'));

  return (
    <Screen title="Learn">
      <Tabs items={['Free', 'Paid'] as const} value={tab} setValue={setTab} />

      {loading ? (
        <div className="space-y-3 py-2">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-14 rounded-xl animate-pulse"
              style={{ backgroundColor: c.card }}
            />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <Row
          title={tab === 'Free' ? 'No free lessons yet' : 'No paid lessons yet'}
          sub="Check back soon"
        />
      ) : (
        <div className="flex flex-col">
          {shown.map((t) => (
            <Row
              key={t.id}
              title={t.title}
              sub={t.duration}
              right={
                t.type === 'free'
                  ? 'Free'
                  : t.unlocked
                    ? 'Open'
                    : `$${Number(t.priceUsd).toFixed(0)}`
              }
              onPress={() => {
                if (t.unlocked || t.type === 'free') {
                  setActiveTutorial(t);
                } else {
                  setCheckoutTut(t);
                  setPayError(null);
                  setPendingPay(null);
                }
              }}
            />
          ))}
        </div>
      )}

      {activeTutorial && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setActiveTutorial(null)}
        >
          <div
            style={{ backgroundColor: c.bg, borderColor: c.line }}
            className="w-full max-w-2xl max-h-[85dvh] overflow-y-auto rounded-[20px] border p-6 space-y-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-[22px] leading-[28px] font-bold" style={{ color: c.text }}>
                  {activeTutorial.title}
                </h2>
                <p className="text-[14px] mt-1" style={{ color: c.grey }}>
                  {activeTutorial.instructor} · {activeTutorial.duration}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTutorial(null)}
                aria-label="Close lesson"
                className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" style={{ color: c.text }} />
              </button>
            </div>

            <div className="divide-y" style={{ borderColor: c.line }}>
              {(activeTutorial.modules || []).map((mod, idx) => (
                <div
                  key={idx}
                  className="py-5 first:pt-0 space-y-2.5"
                  style={{ borderColor: c.line }}
                >
                  <h3 className="text-[17px] font-semibold" style={{ color: c.text }}>
                    {mod.title}
                  </h3>
                  <p className="text-[16px] leading-[24px]" style={{ color: c.text }}>
                    {mod.lesson}
                  </p>
                  {Array.isArray(mod.checklist) && mod.checklist.length > 0 && (
                    <ul className="space-y-2 pt-1">
                      {mod.checklist.map((item, cIdx) => (
                        <li
                          key={cIdx}
                          className="text-[14px] flex items-start gap-2.5"
                          style={{ color: c.text }}
                        >
                          <CheckCircle2
                            className="w-4 h-4 shrink-0 mt-0.5"
                            style={{ color: c.primary }}
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {checkoutTut && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => {
            if (!paying && !polling) setCheckoutTut(null);
          }}
        >
          <div
            style={{ backgroundColor: c.bg, borderColor: c.line }}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-[20px] border p-5 sm:p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-[20px] leading-[26px] font-bold" style={{ color: c.text }}>
                  {checkoutTut.title}
                </h3>
                <p className="text-[14px] mt-1" style={{ color: c.grey }}>
                  Unlock with Paynow or EcoCash
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutTut(null)}
                aria-label="Close checkout"
                className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" style={{ color: c.text }} />
              </button>
            </div>

            <div
              className="border-y py-3 space-y-2 text-[14px] tabular-nums"
              style={{ borderColor: c.line }}
            >
              <div className="flex justify-between">
                <span style={{ color: c.grey }}>Price</span>
                <span className="font-semibold" style={{ color: c.text }}>
                  ${checkoutTut.priceUsd.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: c.grey }}>Creator (90%)</span>
                <span style={{ color: c.text }}>
                  ${(checkoutTut.priceUsd * 0.9).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: c.grey }}>Orphans (10%)</span>
                <span style={{ color: c.text }}>
                  ${(checkoutTut.priceUsd * 0.1).toFixed(2)}
                </span>
              </div>
            </div>

            {!paynowConfigured && (
              <p className="text-[14px]" style={{ color: c.grey }}>
                Paynow keys are not configured on this server yet.
              </p>
            )}

            {payError && (
              <p className="text-[14px] text-red-600 dark:text-red-400">{payError}</p>
            )}

            {pendingPay ? (
              <div className="space-y-4">
                <p className="text-[16px]" style={{ color: c.text }}>
                  {pendingPay.instructions}
                </p>
                {pendingPay.browserUrl && (
                  <a
                    href={pendingPay.browserUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ borderColor: c.line, color: c.primary }}
                    className="w-full h-[48px] rounded-[24px] border text-[15px] font-semibold inline-flex items-center justify-center gap-2"
                  >
                    Open Paynow
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
                <Btn
                  label={polling ? 'Checking...' : 'Verify payment'}
                  disabled={polling}
                  onPress={handleVerifyTutorialPayment}
                />
              </div>
            ) : (
              <form onSubmit={handlePayTutorial} className="space-y-4">
                <div>
                  <label className="text-[14px] block mb-1.5" style={{ color: c.grey }}>
                    Method
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as any)}
                    style={{ backgroundColor: c.card, color: c.text, borderColor: c.line }}
                    className="w-full h-12 rounded-[16px] border px-4 text-[16px] focus:outline-none"
                  >
                    <option value="ecocash">EcoCash</option>
                    <option value="onemoney">OneMoney</option>
                    <option value="innbucks">InnBucks</option>
                    <option value="paynow">Paynow web</option>
                  </select>
                </div>

                {payMethod !== 'paynow' && (
                  <div>
                    <label className="text-[14px] block mb-1.5" style={{ color: c.grey }}>
                      Phone number
                    </label>
                    <input
                      value={payPhone}
                      onChange={(e) => setPayPhone(e.target.value)}
                      placeholder="0771234567"
                      style={{ backgroundColor: c.card, color: c.text, borderColor: c.line }}
                      className="w-full h-12 rounded-[16px] border px-4 text-[16px] tabular-nums focus:outline-none"
                    />
                  </div>
                )}

                <Btn
                  type="submit"
                  label={paying ? 'Starting...' : `Pay $${checkoutTut.priceUsd.toFixed(0)}`}
                  disabled={paying}
                />
              </form>
            )}
          </div>
        </div>
      )}
    </Screen>
  );
};

export default TutorialsScreen;
