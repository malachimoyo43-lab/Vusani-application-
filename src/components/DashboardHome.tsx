import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowUpRight,
  Award,
  BarChart3,
  Briefcase,
  CheckCircle2,
  Flame,
  HeartPulse,
  Lightbulb,
  MessageSquare,
  Plus,
  RefreshCw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import {
  enqueueSync,
  getLocalAcademyData,
  getLocalFinanceData,
  getLocalMarketplaceData,
  getLocalWorkspace,
  readJson,
  saveLocalWorkspace,
  STORAGE_KEYS,
} from '../lib/offlineStore.ts';
import { shareViaIOSSheet, triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { useResponsive } from '../hooks/useResponsive.ts';

interface DashboardSummary {
  metrics: {
    revenue: number;
    salesTotal: number;
    expenses: number;
    netProfit: number;
    estimatedRevenue: number;
    transactionCount: number;
    businessPlansCount: number;
    ideasCount: number;
    coursesActive: number;
    ordersCount: number;
  };
  recentTransactions: Array<{
    id: number;
    type: string;
    category: string;
    amount: number;
    currency: string;
    description: string;
    recordSource: string;
    txDate: string;
  }>;
}

interface DashboardHomeProps {
  onNavigate: (tab: string, subTool?: string) => void;
  onOpenQuickActions?: () => void;
}

const ALL_WIDGETS = [
  { id: 'overview', label: 'Financial Overview' },
  { id: 'cashflow', label: 'Cashflow Chart' },
  { id: 'transactions', label: 'Recent Ledger' },
  { id: 'ai_insights', label: 'AI Growth Suggestions' },
  { id: 'challenges', label: 'XP & Daily Challenges' },
  { id: 'quick_tools', label: 'Quick Access Tools' },
];

const ActivityRings: React.FC<{ xpPct: number; ledgerPct: number; streakPct: number }> = ({
  xpPct,
  ledgerPct,
  streakPct,
}) => {
  const rings = [
    { r: 34, color: '#B7F36B', pct: xpPct },
    { r: 25, color: '#34D399', pct: ledgerPct },
    { r: 16, color: '#F7F7F0', pct: streakPct },
  ];
  return (
    <svg width="84" height="84" viewBox="0 0 84 84" className="shrink-0">
      {rings.map((ring, idx) => {
        const c = 2 * Math.PI * ring.r;
        const clamped = Math.max(8, Math.min(100, ring.pct));
        const offset = c - (clamped / 100) * c;
        return (
          <g key={idx} transform="rotate(-90 42 42)">
            <circle
              cx="42"
              cy="42"
              r={ring.r}
              fill="none"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="6"
            />
            <motion.circle
              cx="42"
              cy="42"
              r={ring.r}
              fill="none"
              stroke={ring.color}
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={c}
              initial={{ strokeDashoffset: c }}
              animate={{ strokeDashoffset: offset }}
              transition={{ duration: 0.9, ease: 'easeOut' }}
            />
          </g>
        );
      })}
    </svg>
  );
};

function buildLocalDashboardSummary(): DashboardSummary {
  const fin = getLocalFinanceData();
  const plans = readJson<any[]>(STORAGE_KEYS.PLANS, []);
  const ideas = readJson<any[]>(STORAGE_KEYS.IDEAS, []);
  const academy = getLocalAcademyData();
  const mkt = getLocalMarketplaceData();

  const txs = Array.isArray(fin.transactions) ? fin.transactions : [];
  const actuals = txs.filter((t) => t?.recordSource === 'actual');
  const estimates = txs.filter((t) => t?.recordSource === 'ai_estimate');

  const revenue = actuals
    .filter((t) => t?.type === 'income' || t?.type === 'sale')
    .reduce((s, t) => s + Number(t.amount || 0), 0);
  const salesTotal = actuals
    .filter((t) => t?.type === 'sale')
    .reduce((s, t) => s + Number(t.amount || 0), 0);
  const expenses = actuals
    .filter((t) => t?.type === 'expense')
    .reduce((s, t) => s + Number(t.amount || 0), 0);
  const estimatedRevenue = estimates
    .filter((t) => t?.type === 'income' || t?.type === 'sale')
    .reduce((s, t) => s + Number(t.amount || 0), 0);

  return {
    metrics: {
      revenue,
      salesTotal,
      expenses,
      netProfit: revenue - expenses,
      estimatedRevenue,
      transactionCount: txs.length,
      businessPlansCount: Array.isArray(plans) ? plans.length : 0,
      ideasCount: Array.isArray(ideas) ? ideas.length : 0,
      coursesActive: Array.isArray(academy.enrollments) ? academy.enrollments.length : 0,
      ordersCount: Array.isArray(mkt.orders) ? mkt.orders.length : 0,
    },
    recentTransactions: txs.slice(0, 8),
  };
}

export const DashboardHome: React.FC<DashboardHomeProps> = ({
  onNavigate,
  onOpenQuickActions,
}) => {
  const { profile, activeBusiness, businesses, achievements, refreshWorkspace, notify } = useAuth();
  const { size } = useResponsive();
  const [summary, setSummary] = useState<DashboardSummary>(() => buildLocalDashboardSummary());
  const [loading, setLoading] = useState(false);
  const [insights, setInsights] = useState<Array<{ title: string; actionStep: string; impactArea: string }>>([]);
  const [loadingInsights, setLoadingInsights] = useState(false);
  const [customizing, setCustomizing] = useState(false);

  const visibleWidgets = Array.isArray(profile?.dashboardLayout)
    ? profile.dashboardLayout
    : ALL_WIDGETS.map((w) => w.id);

  const loadSummary = useCallback(async () => {
    setSummary(buildLocalDashboardSummary());
    try {
      const qs = activeBusiness ? `?businessId=${activeBusiness.id}` : '';
      const data = await apiFetch<DashboardSummary>(`/api/dashboard/summary${qs}`);
      if (data?.metrics) setSummary(data);
    } catch (err: any) {
      if (!isBackendUnavailableError(err)) {
        notify(err.message || 'Could not load dashboard summary.', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [activeBusiness, notify]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const handleGenerateInsights = async () => {
    triggerHaptic('medium');
    setLoadingInsights(true);
    try {
      const res = await apiFetch<{ insights: Array<{ title: string; actionStep: string; impactArea: string }> }>(
        '/api/ai/dashboard-insights',
        {
          method: 'POST',
          body: JSON.stringify({
            businessName: activeBusiness?.name || profile?.displayName || 'My Business',
            industry: activeBusiness?.industry || 'SME Enterprise',
            revenueUsd: summary.metrics.revenue,
            expensesUsd: summary.metrics.expenses,
            txCount: summary.metrics.transactionCount,
            plansCount: summary.metrics.businessPlansCount,
          }),
        }
      );
      setInsights(res.insights || []);
      triggerHaptic('success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const rev = summary.metrics.revenue;
        const exp = summary.metrics.expenses;
        setInsights([
          {
            impactArea: 'Cashflow & Pricing',
            title: rev > 0 ? 'Protect Margins Across USD & ZiG' : 'Log Your First 5 Sales Offline',
            actionStep:
              exp > rev * 0.7
                ? 'Your costs exceed 70% of revenue — open Finance > Smart Price Calculator to factor transport and 2% EcoCash fees.'
                : 'Use Studios > Finance to record daily cash and EcoCash sales so your Profit & Loss stays accurate.',
          },
          {
            impactArea: 'Formalization & Trust',
            title: 'Complete Zimbabwe Registration Steps',
            actionStep:
              'Check off DCIP Name Search, PBC, and ZIMRA BPN inside Studios > Zim Registration to unlock corporate tenders.',
          },
          {
            impactArea: 'Customer Acquisition',
            title: 'Launch WhatsApp + Marketplace Orders',
            actionStep:
              'List your top product in Market Hub with your WhatsApp and EcoCash number so buyers order in one tap.',
          },
        ]);
        triggerHaptic('success');
      } else {
        notify(err.message || 'Could not generate AI insights.', 'error');
      }
    } finally {
      setLoadingInsights(false);
    }
  };

  const toggleWidget = async (widgetId: string) => {
    triggerHaptic('light');
    const next = visibleWidgets.includes(widgetId)
      ? visibleWidgets.filter((id) => id !== widgetId)
      : [...visibleWidgets, widgetId];
    const ws = getLocalWorkspace();
    if (ws.user) {
      saveLocalWorkspace({ ...ws, user: { ...ws.user, dashboardLayout: next } });
    }
    try {
      await apiFetch('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({ dashboardLayout: next }),
      });
      await refreshWorkspace();
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        enqueueSync('PATCH', '/api/me', { dashboardLayout: next });
        await refreshWorkspace();
      } else {
        notify(err.message || 'Could not save layout.', 'error');
      }
    }
  };

  const m = summary?.metrics;
  const currency = activeBusiness?.currency || 'USD';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const founderName = profile?.displayName || profile?.email?.split('@')[0] || 'Founder';

  const safeBusinesses = Array.isArray(businesses) ? businesses : [];
  const safeAchievements = Array.isArray(achievements) ? achievements : [];
  const safeInsights = Array.isArray(insights) ? insights : [];
  const safeRecentTx = Array.isArray(summary?.recentTransactions)
    ? summary.recentTransactions
    : [];

  const cashflowSeries = safeRecentTx
    .filter((t) => t?.recordSource === 'actual')
    .slice(0, 6)
    .reverse();

  const maxBar = Math.max(100, ...cashflowSeries.map((t) => t.amount));

  // Business Health Score (0-100) from real actuals + planning + registration
  const regCount = Object.values(profile?.registrationSteps || {}).filter(Boolean).length;
  const revVal = m?.revenue ?? 0;
  const expVal = m?.expenses ?? 0;
  const profitMarginPct = revVal > 0 ? ((revVal - expVal) / revVal) * 100 : 0;
  const baseHealth =
    (m?.transactionCount ?? 0) === 0 && (m?.businessPlansCount ?? 0) === 0
      ? 42
      : Math.round(
          Math.min(
            100,
            Math.max(
              25,
              45 +
                (revVal > expVal ? Math.min(25, Math.max(8, profitMarginPct * 0.35)) : revVal > 0 ? 5 : 0) +
                ((m?.businessPlansCount ?? 0) > 0 ? 15 : 0) +
                ((m?.transactionCount ?? 0) >= 2 ? 8 : (m?.transactionCount ?? 0) > 0 ? 4 : 0) +
                regCount * 2
            )
          )
        );
  const healthMessage =
    revVal === 0 && expVal === 0
      ? 'Start logging daily sales and expenses in Finance to track real cashflow health.'
      : expVal > revVal * 0.7
        ? 'Your costs are too high relative to revenue this week — review your Smart Price Calculator.'
        : (m?.businessPlansCount ?? 0) === 0
          ? 'Margins look healthy! Generate a 13-section Business Plan using a Zim template to lock in growth.'
          : 'Strong cashflow discipline and planning! Keep logging sales and tracking orders.';

  return (
    <div className="space-y-7">
      {/* iOS-Inspired Editorial Founder Briefing Card with Activity Rings */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-3xl bg-[#092A1A] text-[#F7F7F0] p-6 sm:p-8 border border-[#0F5F2F]"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#B7F36B]/15 blur-3xl"
        />
        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-medium text-[#B7F36B]">
              {profile?.role?.replace('_', ' ')} · {activeBusiness ? `${activeBusiness.name} (${activeBusiness.currency})` : `${safeBusinesses.length} ventures`}
            </p>
            <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight">
              {greeting}, {founderName}.
            </h1>
            <p className="text-sm text-white/75 leading-relaxed">
              Rise. Work. Build. Keep your cashflow separated from estimates, launch fast with AI, and practice real-market execution.
            </p>

            <div className="pt-3 flex flex-wrap items-center gap-2.5">
              <motion.button
                whileTap={{ scale: 0.96 }}
                onClick={() => onNavigate('assistant')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Ask AI Partner
              </motion.button>
              <motion.button
                whileTap={{ scale: 0.96 }}
                onClick={() => onNavigate('tools', 'finance')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Log Sale / Expense
              </motion.button>
              <motion.button
                whileTap={{ scale: 0.96 }}
                onClick={() => onNavigate('market')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold"
              >
                <TrendingUp className="w-3.5 h-3.5 text-[#B7F36B]" />
                Live Markets
              </motion.button>
              {onOpenQuickActions && (
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={() => {
                    triggerHaptic('light');
                    onOpenQuickActions();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-2xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-[#B7F36B]"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Quick Sheet
                </motion.button>
              )}
              <button
                onClick={() => setCustomizing(!customizing)}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-2xl border border-white/15 text-xs text-white/80 hover:bg-white/10"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Customize
              </button>
            </div>
          </div>

          {/* Apple Fitness Style Activity Rings + Share Snapshot */}
          <div className="flex items-center gap-5 rounded-2xl bg-white/5 border border-white/10 p-4 backdrop-blur-md shrink-0">
            <ActivityRings
              xpPct={((profile?.xp ?? 50) % 500) / 5}
              ledgerPct={Math.min(100, (m?.transactionCount ?? 0) * 20 + 15)}
              streakPct={Math.min(100, (profile?.streakDays ?? 1) * 14)}
            />
            <div className="text-xs space-y-1.5">
              <p className="font-semibold text-[#B7F36B]">Founder Rings</p>
              <p className="text-white/85 font-mono-num">XP Level: {profile?.xp ?? 0} XP</p>
              <p className="text-white/75 font-mono-num">Streak: {profile?.streakDays ?? 1} days</p>
              <button
                type="button"
                onClick={() =>
                  shareViaIOSSheet({
                    title: 'Vusani Founder Snapshot',
                    text: `${founderName}: ${profile?.xp ?? 0} XP · Net Profit $${(m?.netProfit ?? 0).toFixed(2)} (${currency}) · ${profile?.streakDays ?? 1}-day streak on Vusani.`,
                    onCopied: () => notify('Founder snapshot copied to clipboard.', 'success'),
                  })
                }
                className="pt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#B7F36B] hover:underline"
              >
                <Share2 className="w-3 h-3" />
                Share Snapshot
              </button>
            </div>
          </div>
        </div>
      </motion.section>

      {/* Customize Drawer */}
      {customizing && (
        <div className="rounded-3xl border border-black/10 dark:border-white/15 bg-white dark:bg-[#171C19] p-5">
          <p className="text-sm font-semibold">Toggle Dashboard Sections</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {ALL_WIDGETS.map((w) => {
              const active = visibleWidgets.includes(w.id);
              return (
                <button
                  key={w.id}
                  onClick={() => toggleWidget(w.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-[#0F5F2F] text-white border-[#0F5F2F]'
                      : 'border-black/15 dark:border-white/15 text-[#171C19]/70 dark:text-[#F7F7F0]/70'
                  }`}
                >
                  {w.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Business Overview KPI Strip */}
      {visibleWidgets.includes('overview') && (
        <div
          className={`grid gap-4 ${
            size === 'smallPhone' ? 'grid-cols-1' : 'grid-cols-2 lg:grid-cols-4'
          }`}
        >
          {loading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-28 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] animate-pulse" />
            ))
          ) : (
            <>
              <motion.div whileHover={{ y: -2 }} className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5">
                <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65">Recorded Revenue ({currency})</p>
                <p className="font-mono-num text-2xl font-bold mt-2 text-[#092A1A] dark:text-[#B7F36B]">
                  ${(m?.revenue ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
                <p className="text-xs text-[#171C19]/55 dark:text-[#F7F7F0]/55 mt-1">Verified actual entries</p>
              </motion.div>
              <motion.div whileHover={{ y: -2 }} className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5">
                <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65">Recorded Expenses ({currency})</p>
                <p className="font-mono-num text-2xl font-bold mt-2">
                  ${(m?.expenses ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
                <p className="text-xs text-[#171C19]/55 dark:text-[#F7F7F0]/55 mt-1">{m?.transactionCount ?? 0} total ledger entries</p>
              </motion.div>
              <motion.div whileHover={{ y: -2 }} className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5">
                <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65">Net Profit & Loss</p>
                <p className={`font-mono-num text-2xl font-bold mt-2 ${(m?.netProfit ?? 0) >= 0 ? 'text-[#0F5F2F] dark:text-[#B7F36B]' : 'text-red-600 dark:text-red-400'}`}>
                  ${(m?.netProfit ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
                <p className="text-xs text-[#171C19]/55 dark:text-[#F7F7F0]/55 mt-1">
                  Sales subtotal: ${(m?.salesTotal ?? 0).toFixed(2)}
                </p>
              </motion.div>
              <motion.div whileHover={{ y: -2 }} className="rounded-3xl border border-black/10 dark:border-white/10 bg-[#092A1A] text-white p-5">
                <p className="text-xs text-[#B7F36B]">Progress & Momentum</p>
                <p className="font-mono-num text-2xl font-bold mt-2">{profile?.xp ?? 0} XP</p>
                <p className="text-xs text-white/70 mt-1 flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-[#B7F36B]" />
                  {profile?.streakDays ?? 1}-day streak · {safeAchievements.length} badges
                </p>
              </motion.div>
            </>
          )}
        </div>
      )}

      {/* Business Health Score Card */}
      <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-[#092A1A] text-[#B7F36B] flex items-center justify-center shrink-0">
            <HeartPulse className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B]">AI Business Health Score</p>
            <h2 className="font-display text-lg sm:text-xl font-bold mt-0.5">
              Your business health is <span className="font-mono-num text-[#0F5F2F] dark:text-[#B7F36B]">{baseHealth}/100</span>
            </h2>
            <p className="text-xs text-[#171C19]/75 dark:text-[#F7F7F0]/75 mt-1">{healthMessage}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="w-28 h-2.5 rounded-full bg-[#F7F7F0] dark:bg-[#0D1310] overflow-hidden border border-black/10 dark:border-white/10">
            <div
              style={{ width: `${baseHealth}%` }}
              className={`h-full rounded-full ${baseHealth >= 70 ? 'bg-[#0F5F2F] dark:bg-[#B7F36B]' : 'bg-amber-500'}`}
            />
          </div>
          <button
            type="button"
            onClick={() => onNavigate('tools', expVal > revVal * 0.7 ? 'finance' : 'registration')}
            className="px-4 py-2 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold whitespace-nowrap"
          >
            {expVal > revVal * 0.7 ? 'Fix Costs' : 'Boost Score'}
          </button>
        </div>
      </div>

      {/* Middle Split: Cashflow Chart + AI Recommendations */}
      <div className="grid lg:grid-cols-12 gap-6">
        {visibleWidgets.includes('cashflow') && (
          <div className="lg:col-span-7 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-bold">Actual Ledger Cashflow</h2>
                <p className="text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60">
                  Real recorded inflows vs expenses (AI forecasts excluded)
                </p>
              </div>
              <button
                onClick={() => onNavigate('tools', 'finance')}
                className="text-xs font-semibold text-[#0F5F2F] dark:text-[#B7F36B] hover:underline inline-flex items-center gap-1"
              >
                Open Ledger <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {cashflowSeries.length === 0 ? (
              <div className="mt-8 py-10 text-center rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310] border border-dashed border-black/15 dark:border-white/15">
                <BarChart3 className="w-8 h-8 mx-auto text-[#0F5F2F]/60 dark:text-[#B7F36B]/60" />
                <p className="mt-3 text-sm font-medium">No verified financial entries recorded yet</p>
                <p className="text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60 mt-1">
                  Log your first sale, revenue, or expense to view live cashflow analytics.
                </p>
                <button
                  onClick={() => onNavigate('tools', 'finance')}
                  className="mt-4 px-4 py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold"
                >
                  Log First Entry
                </button>
              </div>
            ) : (
              <div className="mt-6 h-52 flex items-end gap-4 pt-6 border-b border-black/10 dark:border-white/10 pb-2">
                {cashflowSeries.map((tx) => {
                  const pct = Math.max(12, Math.round((tx.amount / maxBar) * 100));
                  const isExpense = tx.type === 'expense';
                  return (
                    <div key={tx.id} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                      <span className="font-mono-num text-[11px] text-[#171C19]/75 dark:text-[#F7F7F0]/75">
                        {isExpense ? '-' : '+'}${tx.amount}
                      </span>
                      <motion.div
                        initial={{ height: 0 }}
                        animate={{ height: `${pct}%` }}
                        transition={{ duration: 0.5, ease: 'easeOut' }}
                        className={`w-full max-w-[44px] rounded-t-xl ${
                          isExpense ? 'bg-amber-600/80 dark:bg-amber-500/80' : 'bg-[#0F5F2F] dark:bg-[#B7F36B]'
                        }`}
                      />
                      <span className="text-[11px] text-[#171C19]/60 dark:text-[#F7F7F0]/60 truncate max-w-full">
                        {tx.category}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {visibleWidgets.includes('ai_insights') && (
          <div className="lg:col-span-5 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold">AI Growth Suggestions</h2>
                  <p className="text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60">Tailored to your real workspace metrics</p>
                </div>
                <button
                  onClick={handleGenerateInsights}
                  disabled={loadingInsights}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F5F2F]/10 dark:bg-[#B7F36B]/15 text-[#0F5F2F] dark:text-[#B7F36B] text-xs font-semibold hover:bg-[#0F5F2F]/15 transition-colors disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingInsights ? 'animate-spin' : ''}`} />
                  {loadingInsights ? 'Analyzing' : 'Analyze'}
                </button>
              </div>

              {safeInsights.length === 0 ? (
                <div className="mt-6 rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310] p-5 text-sm text-[#171C19]/75 dark:text-[#F7F7F0]/75">
                  Click <strong>Analyze</strong> to let Vusani AI inspect your current business profile, plans ({m?.businessPlansCount ?? 0}), and recorded cashflow to suggest 3 immediate growth steps.
                </div>
              ) : (
                <div className="mt-5 space-y-3">
                  {safeInsights.map((ins, i) => (
                    <div key={i} className="rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310] p-4 border border-black/5 dark:border-white/10">
                      <p className="text-xs font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">{ins.impactArea}</p>
                      <p className="text-sm font-semibold mt-0.5">{ins.title}</p>
                      <p className="text-xs text-[#171C19]/75 dark:text-[#F7F7F0]/75 mt-1">{ins.actionStep}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              onClick={() => onNavigate('assistant')}
              className="mt-5 w-full py-2.5 rounded-2xl border border-black/15 dark:border-white/15 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/5 transition-colors flex items-center justify-center gap-2"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Discuss Strategy with Vusani AI
            </button>
          </div>
        )}
      </div>

      {/* Bottom Split: Recent Transactions + Challenges & Quick Tools */}
      <div className="grid lg:grid-cols-12 gap-6">
        {visibleWidgets.includes('transactions') && (
          <div className="lg:col-span-7 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
            <h2 className="font-display text-lg font-bold">Recent Activity & Transactions</h2>
            {safeRecentTx.length === 0 ? (
              <p className="mt-4 text-sm text-[#171C19]/60 dark:text-[#F7F7F0]/60">
                Your transaction history is empty. Add income, sales, or expenses in Studios &gt; Finance.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-black/10 dark:divide-white/10">
                {safeRecentTx.map((tx) => (
                  <div key={tx.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{tx.description}</p>
                      <p className="text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60">
                        {tx.category} · {tx.txDate} · {tx.recordSource === 'ai_estimate' ? 'AI Estimate' : 'Actual Record'}
                      </p>
                    </div>
                    <span className={`font-mono-num font-semibold shrink-0 ${tx.type === 'expense' ? 'text-amber-700 dark:text-amber-400' : 'text-[#0F5F2F] dark:text-[#B7F36B]'}`}>
                      {tx.type === 'expense' ? '-' : '+'}{tx.currency} {Number(tx.amount || 0).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="lg:col-span-5 space-y-6">
          {visibleWidgets.includes('challenges') && (
            <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold">Founder Challenges</h2>
                <Award className="w-5 h-5 text-[#0F5F2F] dark:text-[#B7F36B]" />
              </div>
              <div className="mt-4 space-y-3 text-sm">
                {[
                  { label: 'Generate your first business idea (+100 XP)', done: (m?.ideasCount ?? 0) > 0, target: () => onNavigate('tools', 'ideas') },
                  { label: 'Draft a 13-section business plan (+150 XP)', done: (m?.businessPlansCount ?? 0) > 0, target: () => onNavigate('tools', 'planner') },
                  { label: 'Record a verified financial transaction (+40 XP)', done: (m?.transactionCount ?? 0) > 0, target: () => onNavigate('tools', 'finance') },
                  { label: 'Enroll in an Academy course (+45 XP)', done: (m?.coursesActive ?? 0) > 0, target: () => onNavigate('tools', 'academy') },
                ].map((c) => (
                  <button
                    key={c.label}
                    onClick={c.target}
                    className="w-full flex items-center justify-between gap-3 text-left p-2.5 rounded-2xl hover:bg-[#F7F7F0] dark:hover:bg-[#0D1310] transition-colors"
                  >
                    <span className={c.done ? 'line-through text-[#171C19]/50 dark:text-[#F7F7F0]/50' : 'font-medium'}>
                      {c.label}
                    </span>
                    <CheckCircle2 className={`w-4 h-4 shrink-0 ${c.done ? 'text-[#0F5F2F] dark:text-[#B7F36B]' : 'text-black/20 dark:text-white/20'}`} />
                  </button>
                ))}
              </div>
            </div>
          )}

          {visibleWidgets.includes('quick_tools') && (
            <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
              <h2 className="font-display text-lg font-bold">Quick-Access Studios</h2>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={() => onNavigate('tools', 'planner')}
                  className="p-3.5 rounded-2xl border border-black/10 dark:border-white/10 text-left hover:border-[#0F5F2F] transition-colors"
                >
                  <Briefcase className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
                  <p className="text-xs font-semibold mt-2">Business Plan</p>
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={() => onNavigate('tools', 'ideas')}
                  className="p-3.5 rounded-2xl border border-black/10 dark:border-white/10 text-left hover:border-[#0F5F2F] transition-colors"
                >
                  <Lightbulb className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
                  <p className="text-xs font-semibold mt-2">Idea Lab</p>
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={() => onNavigate('market')}
                  className="p-3.5 rounded-2xl border border-black/10 dark:border-white/10 text-left hover:border-[#0F5F2F] transition-colors"
                >
                  <TrendingUp className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
                  <p className="text-xs font-semibold mt-2">Live Markets</p>
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={() => onNavigate('marketplace', 'payments')}
                  className="p-3.5 rounded-2xl border border-black/10 dark:border-white/10 text-left hover:border-[#0F5F2F] transition-colors"
                >
                  <ArrowUpRight className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
                  <p className="text-xs font-semibold mt-2">Payments Hub</p>
                </motion.button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
