import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  Lock,
  Play,
  RefreshCw,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { API_BASE, apiCall, apiFetch, buildAuthHeaders, isBackendUnavailableError } from '../lib/api.ts';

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
  const [tab, setTab] = useState<'free' | 'paid'>('free');
  const [tutorials, setTutorials] = useState<TutorialItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [paynowConfigured, setPaynowConfigured] = useState(false);

  // Active reader modal
  const [activeTutorial, setActiveTutorial] = useState<TutorialItem | null>(null);

  // Paynow unlock modal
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
        notify(err?.message || 'Could not load tutorials.', 'error');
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
        throw new Error(payment.error || 'Payment failed - no money moved.');
      }
      setPendingPay({
        reference: payment.reference,
        instructions: payment.instructions,
        browserUrl: payment.browserUrl,
      });
    } catch (err: any) {
      setPayError(err?.message || 'Payment failed - no money moved.');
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
        notify(data.message || 'Full tutorial unlocked!', 'success');
        setPendingPay(null);
        setCheckoutTut(null);
        await loadTutorials();
      } else if (data.status === 'failed') {
        setPayError(data.error || 'Payment failed - no money moved.');
        setPendingPay(null);
      } else {
        setPayError('Waiting for Paynow / EcoCash approval on your phone. Try again once approved.');
      }
    } catch (err: any) {
      setPayError(err?.message || 'Could not verify payment status.');
    } finally {
      setPolling(false);
    }
  };

  const shown = tutorials.filter((t) => t.type === tab);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-3xl bg-[#092A1A] text-[#F7F7F0] p-6 border border-[#0F5F2F] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="max-w-2xl space-y-1">
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-[#B7F36B]" />
            Vusani Tutorials
          </h1>
          <p className="text-xs sm:text-sm text-white/80 leading-relaxed">
            Learn free first with beginner guides. Pay only if you want the full deep courses —
            90% goes to the coach, 10% supports Vusani Orphans.
          </p>
        </div>

        <button
          type="button"
          onClick={loadTutorials}
          className="min-h-[40px] self-start md:self-auto px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </section>

      {/* Free / Paid Switch */}
      <div className="grid grid-cols-2 max-w-md p-1 rounded-2xl bg-white dark:bg-[#171C19] border border-black/10 dark:border-white/10">
        <button
          type="button"
          onClick={() => setTab('free')}
          className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
            tab === 'free'
              ? 'bg-[#092A1A] text-[#B7F36B]'
              : 'text-[#1A1A1A]/75 dark:text-[#F7F7F0]/75 hover:bg-black/5 dark:hover:bg-white/5'
          }`}
        >
          FREE Tutorials ({tutorials.filter((t) => t.type === 'free').length})
        </button>
        <button
          type="button"
          onClick={() => setTab('paid')}
          className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
            tab === 'paid'
              ? 'bg-[#C5A880] text-[#092A1A]'
              : 'text-[#1A1A1A]/75 dark:text-[#F7F7F0]/75 hover:bg-black/5 dark:hover:bg-white/5'
          }`}
        >
          PAID Tutorials ({tutorials.filter((t) => t.type === 'paid').length})
        </button>
      </div>

      {/* Tutorial Grid */}
      {loading ? (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-56 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {shown.map((t) => (
            <article
              key={t.id}
              className={`rounded-2xl bg-white dark:bg-[#171C19] p-5 flex flex-col justify-between gap-4 ${
                t.type === 'paid'
                  ? 'border-2 border-[#C5A880]/70'
                  : 'border border-black/10 dark:border-white/10'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-display text-base font-bold leading-snug">{t.title}</h2>
                  {t.type === 'paid' ? (
                    <span className="font-mono-num text-base font-bold text-[#0F5F2F] dark:text-[#B7F36B] shrink-0">
                      ${Number(t.priceUsd).toFixed(0)}
                    </span>
                  ) : (
                    <span className="text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B] shrink-0">
                      Free
                    </span>
                  )}
                </div>

                <p className="text-xs text-[#1A1A1A]/60 dark:text-[#F7F7F0]/60 flex flex-wrap items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 inline" />
                  <span>{t.duration}</span>
                  <span aria-hidden="true">·</span>
                  <span>{t.level}</span>
                  <span aria-hidden="true">·</span>
                  <span>{t.moduleCount} modules</span>
                </p>

                <p className="text-xs text-[#1A1A1A]/80 dark:text-[#F7F7F0]/80 leading-relaxed">
                  {t.summary}
                </p>
              </div>

              <div className="pt-3 border-t border-black/8 dark:border-white/8">
                {t.unlocked ? (
                  <button
                    type="button"
                    onClick={() => setActiveTutorial(t)}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#092A1A] hover:bg-[#0F5F2F] text-[#B7F36B] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    {t.type === 'paid' ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                    <span>{t.type === 'paid' ? 'Open Unlocked Course' : 'Watch Free'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setCheckoutTut(t);
                      setPayError(null);
                      setPendingPay(null);
                    }}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#C5A880] hover:bg-[#b5976d] text-[#092A1A] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Lock className="w-4 h-4" />
                    <span>Pay ${Number(t.priceUsd).toFixed(0)} to Unlock — Paynow</span>
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Tutorial Lesson Reader Modal */}
      {activeTutorial && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          onClick={() => setActiveTutorial(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#171C19] border border-black/10 dark:border-white/10 p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">
                  {activeTutorial.instructor} · {activeTutorial.duration} · {activeTutorial.level}
                </p>
                <h2 className="font-display text-xl font-bold mt-1">{activeTutorial.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveTutorial(null)}
                aria-label="Close tutorial"
                className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              {(activeTutorial.modules || []).map((mod, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] space-y-2.5"
                >
                  <h3 className="text-sm font-bold">{mod.title}</h3>
                  <p className="text-xs text-[#1A1A1A]/85 dark:text-[#F7F7F0]/85 leading-relaxed">
                    {mod.lesson}
                  </p>
                  {Array.isArray(mod.checklist) && mod.checklist.length > 0 && (
                    <ul className="space-y-1 pt-1">
                      {mod.checklist.map((item, cIdx) => (
                        <li key={cIdx} className="text-xs flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#0F5F2F] dark:text-[#B7F36B] shrink-0 mt-0.5" />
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

      {/* Paynow Unlock Modal */}
      {checkoutTut && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => {
            if (!paying && !polling) setCheckoutTut(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#171C19] border border-black/10 dark:border-white/10 p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold">Unlock Course — Paynow / EcoCash</h3>
                <p className="text-xs opacity-75 mt-0.5">{checkoutTut.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutTut(null)}
                aria-label="Close checkout"
                className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F7F7F0] dark:bg-[#0D1310] text-xs font-mono-num space-y-1">
              <div className="flex justify-between">
                <span>Course Price:</span>
                <span className="font-bold">${checkoutTut.priceUsd.toFixed(2)} USD</span>
              </div>
              <div className="flex justify-between opacity-75">
                <span>Creator (90%):</span>
                <span>${(checkoutTut.priceUsd * 0.9).toFixed(2)} USD</span>
              </div>
              <div className="flex justify-between opacity-75">
                <span>Vusani Orphans (10%):</span>
                <span>${(checkoutTut.priceUsd * 0.1).toFixed(2)} USD</span>
              </div>
            </div>

            {!paynowConfigured && (
              <p className="text-xs text-amber-700 dark:text-amber-300 font-semibold">
                Paynow merchant keys are not configured on this server yet — payments require live PAYNOW_INTEGRATION_ID and PAYNOW_INTEGRATION_KEY.
              </p>
            )}

            {payError && (
              <div className="p-3 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs font-semibold text-red-700 dark:text-red-300">
                {payError}
              </div>
            )}

            {pendingPay ? (
              <div className="space-y-3">
                <p className="text-xs font-semibold leading-relaxed">{pendingPay.instructions}</p>
                {pendingPay.browserUrl && (
                  <a
                    href={pendingPay.browserUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-4 rounded-xl border border-[#0F5F2F] text-[#0F5F2F] dark:text-[#B7F36B] text-xs font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    Open Paynow Checkout
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  disabled={polling}
                  onClick={handleVerifyTutorialPayment}
                  className="w-full py-3 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold"
                >
                  {polling ? 'Checking Paynow Status...' : 'Verify Payment & Unlock Course'}
                </button>
              </div>
            ) : (
              <form onSubmit={handlePayTutorial} className="space-y-3">
                <div>
                  <label className="text-xs font-semibold opacity-80">Payment Method</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as any)}
                    className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-xs"
                  >
                    <option value="ecocash">EcoCash (Paynow Express)</option>
                    <option value="onemoney">OneMoney (Paynow Express)</option>
                    <option value="innbucks">InnBucks (Paynow Express)</option>
                    <option value="paynow">Paynow Web Checkout</option>
                  </select>
                </div>

                {payMethod !== 'paynow' && (
                  <div>
                    <label className="text-xs font-semibold opacity-80">Mobile Number</label>
                    <input
                      value={payPhone}
                      onChange={(e) => setPayPhone(e.target.value)}
                      placeholder="e.g. 0771234567"
                      className="mt-1 w-full rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-3 py-2 text-sm font-mono-num"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={paying}
                  className="w-full py-3 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold"
                >
                  {paying ? 'Contacting Paynow...' : `Pay $${checkoutTut.priceUsd.toFixed(2)} Now`}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default TutorialsScreen;
