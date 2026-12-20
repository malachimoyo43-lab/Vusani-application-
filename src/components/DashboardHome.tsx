import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Award,
  BarChart3,
  Briefcase,
  Calendar,
  CheckCircle2,
  Flame,
  HeartPulse,
  Lightbulb,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Share2,
  ShoppingBag,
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
import { getDailyFriendNudge, getFriendTimeGreeting } from '../lib/friend.ts';
import { getTalkMode, setTalkMode, TalkMode } from '../lib/talkMode.ts';
import { getStreakState } from '../lib/streaks.ts';
import { getAiCreditsState, subscribeAiCredits } from '../lib/aiCredits.ts';
import { getPlannerItems, togglePlannerItemDone } from '../lib/planner.ts';
import { getDataUsageStats, saveDataUsageStats } from '../lib/videoQuality.ts';
import { APP_FEATURES, AppFeatureId, getHomeLayout, getPickedFeatures, subscribeSettings } from '../lib/settings.ts';
import { FeatureIcon } from './featureIcons.tsx';
import { AppIcon } from './AppIcon.tsx';
import CleanHomeLayout, {
  AvatarLayout,
  cleanText,
  LogoLayout,
} from './CleanHomeLayout.tsx';
import { Card3DLayout, GridLayout } from './GraphicsLayout.tsx';
import { BANNER_3D_HERO, FEATURE_3D_IMAGES } from './feature3DAssets.ts';
import { ChipLayout, PillButtonLayout, SearchLayout } from './TemplateLayout.tsx';

type FeatureFilterChip = 'all' | 'business' | 'community' | 'earn';

const FEATURE_CATEGORY: Record<AppFeatureId, Exclude<FeatureFilterChip, 'all'>> = {
  'ai-partner': 'business',
  'call-vusani': 'business',
  marketplace: 'earn',
  reels: 'community',
  tutorials: 'business',
  wallet: 'earn',
  planner: 'business',
  studios: 'business',
  finance: 'business',
  jobs: 'earn',
  mukando: 'community',
  markets: 'earn',
};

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
  { id: 'todays_plan', label: "Today's Plan (My Day)" },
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
            <circle cx="42" cy="42" r={ring.r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="6" />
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
  const navigate = useNavigate();

  const [summary, setSummary] = useState<DashboardSummary>(() => buildLocalDashboardSummary());
  const [loading, setLoading] = useState(false);
  const [insights, setInsights] = useState<Array<{ title: string; actionStep: string; impactArea: string }>>([]);
  const [loadingInsights, setLoadingInsights] = useState(false);
  const [customizing, setCustomizing] = useState(false);

  const [talkMode, setTalkModeState] = useState<TalkMode>(() => getTalkMode());
  const [streak] = useState(() => getStreakState());
  const [credits, setCredits] = useState(() => getAiCreditsState());
  const [dataStats, setDataStats] = useState(() => getDataUsageStats());
  const [plannerItems, setPlannerItems] = useState(() => getPlannerItems());
  const [homeLayout, setHomeLayout] = useState(() => getHomeLayout());
  const [pickedFeatures, setPickedFeatures] = useState(() => getPickedFeatures());
  const [featureQuery, setFeatureQuery] = useState('');
  const [featureChip, setFeatureChip] = useState<FeatureFilterChip>('all');
  const [marketPreview] = useState(() => {
    const all = getLocalMarketplaceData().listings || [];
    const prioritized = [...all].sort((a, b) => (b.emoji ? 1 : 0) - (a.emoji ? 1 : 0));
    return prioritized.slice(0, 4);
  });

  useEffect(() => {
    const u1 = subscribeAiCredits(() => setCredits(getAiCreditsState()));
    const u2 = subscribeSettings(() => {
      setHomeLayout(getHomeLayout());
      setPickedFeatures(getPickedFeatures());
    });
    return () => {
      u1();
      u2();
    };
  }, []);

  const visibleWidgets = Array.isArray(profile?.dashboardLayout)
    ? profile.dashboardLayout
    : ALL_WIDGETS.map((w) => w.id);

  const hasFeature = (id: string) => pickedFeatures.includes(id as any);

  const isSectionVisible = (id: string) => {
    if ((id === 'overview' || id === 'cashflow' || id === 'transactions') && !hasFeature('finance')) {
      return false;
    }
    if (id === 'todays_plan' && !hasFeature('planner')) return false;
    if (id === 'ai_insights' && !hasFeature('ai-partner')) return false;
    if (id === 'quick_tools' && !hasFeature('studios')) return false;
    const cfg = homeLayout.find((h) => h.id === id);
    if (cfg) return cfg.visible && visibleWidgets.includes(id);
    return visibleWidgets.includes(id);
  };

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

  const cycleDataMode = () => {
    const order: Array<'low' | 'normal' | 'high'> = ['low', 'normal', 'high'];
    const idx = order.indexOf(dataStats.lowDataMode);
    const nextMode = order[(idx + 1) % order.length];
    const qMap = { low: '360p', normal: '480p', high: '720p' } as const;
    setDataStats(saveDataUsageStats({ lowDataMode: nextMode, watchQuality: qMap[nextMode] }));
    notify(
      nextMode === 'low'
        ? '🟢 Data Mode: Low Data (360p saves bundles)'
        : nextMode === 'normal'
          ? '🟡 Data Mode: Normal (480p balanced)'
          : '🔴 Data Mode: High Quality (720p HD)',
      'info'
    );
  };

  const m = summary?.metrics;
  const currency = activeBusiness?.currency || 'USD';
  const founderName = profile?.displayName || profile?.email?.split('@')[0] || 'Founder';
  const greetingText = getFriendTimeGreeting(founderName, talkMode);
  const dailyTip = getDailyFriendNudge(talkMode);

  const safeBusinesses = Array.isArray(businesses) ? businesses : [];
  const safeAchievements = Array.isArray(achievements) ? achievements : [];
  const safeInsights = Array.isArray(insights) ? insights : [];
  const safeRecentTx = Array.isArray(summary?.recentTransactions) ? summary.recentTransactions : [];

  const todayIso = new Date().toISOString().slice(0, 10);
  const todayTasks = plannerItems.filter((p) => p.date === todayIso);

  const cashflowSeries = safeRecentTx
    .filter((t) => t?.recordSource === 'actual')
    .slice(0, 6)
    .reverse();
  const maxBar = Math.max(100, ...cashflowSeries.map((t) => t.amount));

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

  const primaryFeature = APP_FEATURES.find((f) => pickedFeatures.includes(f.id));
  const scrollToFeatures = () => {
    const el = document.getElementById('vusani-picked-features');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-8">
      {/* CLEAN HOME LAYOUT — Exact minimalist editorial hero with floating 3D graphic */}
      <CleanHomeLayout
        logo={
          <LogoLayout>
            <AppIcon size={32} />
          </LogoLayout>
        }
        avatar={
          <AvatarLayout label="Open profile" onPress={() => navigate('/profile')}>
            <span className={cleanText.avatar}>
              {(founderName || 'V').slice(0, 1).toUpperCase()}
            </span>
          </AvatarLayout>
        }
        graphic={
          <>
            <img
              src={
                primaryFeature
                  ? FEATURE_3D_IMAGES[primaryFeature.id]
                  : FEATURE_3D_IMAGES['ai-partner']
              }
              alt="Floating 3D Vusani artwork"
              className="w-full h-full object-contain select-none mix-blend-multiply dark:hidden"
            />
            <img
              src={BANNER_3D_HERO}
              alt="Floating 3D Vusani growth artwork"
              className="hidden dark:block w-full h-full object-contain rounded-2xl select-none mix-blend-lighten"
            />
          </>
        }
        small={
          <p className={cleanText.small}>
            {new Date().getHours() < 12
              ? 'Good morning,'
              : new Date().getHours() < 18
                ? 'Good afternoon,'
                : 'Good evening,'}
          </p>
        }
        title={
          <h1 className={cleanText.title}>
            How
            <br />
            was your
            <br />
            day?
          </h1>
        }
        button={
          <span className={cleanText.button}>
            {primaryFeature ? `Open ${primaryFeature.title}  →` : 'Explore Tools  →'}
          </span>
        }
        onButtonPress={() => {
          triggerHaptic('light');
          if (primaryFeature) {
            if (primaryFeature.subTool) onNavigate('tools', primaryFeature.subTool);
            else navigate(primaryFeature.path);
          } else {
            scrollToFeatures();
          }
        }}
        secondaryAction={
          <button
            type="button"
            onClick={scrollToFeatures}
            className="px-5 py-3.5 sm:py-[18px] rounded-full border border-black/10 dark:border-white/15 text-sm font-semibold text-[#111111] dark:text-[#F7F7F0] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
          >
            All {pickedFeatures.length} Tools
          </button>
        }
      />

      {/* FLOATING 3D FEATURE CARDS (picked features only) */}
      <section id="vusani-picked-features" className="space-y-4 scroll-mt-20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'business', label: 'Business' },
                { id: 'earn', label: 'Earn' },
                { id: 'community', label: 'Community' },
              ] as const
            ).map((chip) => (
              <ChipLayout
                key={chip.id}
                active={featureChip === chip.id}
                onClick={() => setFeatureChip(chip.id)}
              >
                {chip.label}
              </ChipLayout>
            ))}
          </div>
          <PillButtonLayout dark={false} onClick={() => navigate('/settings')}>
            Edit features
          </PillButtonLayout>
        </div>

        <SearchLayout
          left={
            <input
              value={featureQuery}
              onChange={(e) => setFeatureQuery(e.target.value)}
              placeholder="Search your chosen tools..."
              className="w-full bg-transparent text-xs outline-none text-[#171C19] dark:text-[#F7F7F0] placeholder:text-[#171C19]/45 dark:placeholder:text-[#F7F7F0]/45"
            />
          }
          right={<Search className="w-4 h-4" />}
        />

        <GridLayout>
          {APP_FEATURES.filter((f) => pickedFeatures.includes(f.id))
            .filter((f) => (featureChip === 'all' ? true : FEATURE_CATEGORY[f.id] === featureChip))
            .filter((f) => {
              const q = featureQuery.trim().toLowerCase();
              if (!q) return true;
              return f.title.toLowerCase().includes(q) || f.subtitle.toLowerCase().includes(q);
            })
            .map((feature, idx) => (
              <Card3DLayout
                key={feature.id}
                delayMs={(idx % 4) * 260}
                imageSrc={FEATURE_3D_IMAGES[feature.id]}
                imageAlt={feature.title}
                onClick={() => {
                  triggerHaptic('light');
                  if (feature.subTool) {
                    onNavigate('tools', feature.subTool);
                  } else {
                    navigate(feature.path);
                  }
                }}
              >
                <p className="text-sm sm:text-base font-semibold text-[#111827] dark:text-[#F7F7F0] truncate">
                  {feature.title}
                </p>
                <p className="text-[11px] sm:text-xs text-[#8A8A8A] dark:text-[#F7F7F0]/60 truncate mt-0.5">
                  {feature.subtitle}
                </p>
              </Card3DLayout>
            ))}
        </GridLayout>

        {APP_FEATURES.filter((f) => pickedFeatures.includes(f.id))
          .filter((f) => (featureChip === 'all' ? true : FEATURE_CATEGORY[f.id] === featureChip))
          .filter((f) => {
            const q = featureQuery.trim().toLowerCase();
            if (!q) return true;
            return f.title.toLowerCase().includes(q) || f.subtitle.toLowerCase().includes(q);
          }).length === 0 && (
          <p className="text-xs text-center opacity-65 pt-2">
            No matching features in this filter. Try another category or edit your tools in Settings.
          </p>
        )}
      </section>

      {/* Compact Controls & Founder Snapshot (kept neatly below the clean 3D Home grid) */}
      <section className="rounded-3xl border border-[#EEEEEE] dark:border-white/10 bg-white dark:bg-[#171C19] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full bg-[#F7F7F0] dark:bg-[#0D1310] border border-black/10 dark:border-white/10 p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setTalkMode('friend');
                setTalkModeState('friend');
              }}
              className={`px-3 py-1 rounded-full font-bold transition-colors ${
                talkMode === 'friend' ? 'bg-[#092A1A] text-[#B7F36B]' : 'opacity-70'
              }`}
            >
              Friend
            </button>
            <button
              type="button"
              onClick={() => {
                setTalkMode('professional');
                setTalkModeState('professional');
              }}
              className={`px-3 py-1 rounded-full font-bold transition-colors ${
                talkMode === 'professional' ? 'bg-[#092A1A] text-[#B7F36B]' : 'opacity-70'
              }`}
            >
              Professional
            </button>
          </div>

          <button
            type="button"
            onClick={cycleDataMode}
            className="px-3.5 py-1.5 rounded-full bg-[#F7F7F0] dark:bg-[#0D1310] border border-black/10 dark:border-white/10 text-xs font-semibold"
          >
            {dataStats.lowDataMode === 'low'
              ? 'Low Data'
              : dataStats.lowDataMode === 'normal'
                ? 'Normal Data'
                : 'High Quality'}
          </button>

          <button
            type="button"
            onClick={() => setCustomizing(!customizing)}
            className="px-3.5 py-1.5 rounded-full border border-black/10 dark:border-white/10 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/5"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Sections
          </button>
        </div>

        <div className="flex items-center gap-4 rounded-2xl bg-[#092A1A] text-white px-4 py-3">
          <ActivityRings
            xpPct={((profile?.xp ?? 50) % 500) / 5}
            ledgerPct={Math.min(100, (m?.transactionCount ?? 0) * 20 + 15)}
            streakPct={Math.min(100, (streak.currentStreak || 1) * 14)}
          />
          <div className="text-xs space-y-1">
            <p className="font-semibold text-[#B7F36B]">Founder Rings</p>
            <p className="text-white/85 font-mono-num">{profile?.xp ?? 0} XP · {streak.currentStreak}d streak</p>
            <button
              type="button"
              onClick={() =>
                shareViaIOSSheet({
                  title: 'Vusani Founder Snapshot',
                  text: `${founderName}: ${profile?.xp ?? 0} XP · Net Profit $${(m?.netProfit ?? 0).toFixed(2)} (${currency}) · ${streak.currentStreak}-day streak on Vusani.`,
                  onCopied: () => notify('Founder snapshot copied.', 'success'),
                })
              }
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B7F36B] hover:underline"
            >
              <Share2 className="w-3 h-3" />
              Share Snapshot
            </button>
          </div>
        </div>
      </section>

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

      {/* VUSANI YOUTH MARKETPLACE SPOTLIGHT */}
      {hasFeature('marketplace') && (
      <section className="rounded-3xl border border-[#0F5F2F]/20 dark:border-[#B7F36B]/20 bg-[#FFF8E6] dark:bg-[#171C19] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#0F5F2F] dark:text-[#B7F36B]">
              Youth Store &amp; SME Listings
            </p>
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#092A1A] dark:text-[#F7F7F0] flex items-center gap-2 mt-0.5">
              <ShoppingBag className="w-5 h-5 text-[#0F5F2F] dark:text-[#B7F36B]" />
              Vusani Marketplace
            </h2>
            <p className="text-xs text-[#171C19]/70 dark:text-[#F7F7F0]/70 mt-0.5">
              Buy &amp; sell youth products, farm produce, and SME services · Paynow, EcoCash &amp; Cash on Delivery
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('marketplace', 'listings')}
              className="px-3.5 py-2 rounded-xl border border-[#092A1A]/20 dark:border-white/20 bg-white dark:bg-[#0D1310] text-xs font-bold text-[#092A1A] dark:text-[#F7F7F0] hover:border-[#0F5F2F]"
            >
              + Sell Something
            </button>
            <button
              type="button"
              onClick={() => onNavigate('marketplace')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#092A1A] text-[#B7F36B] text-xs font-bold hover:opacity-95"
            >
              Open Marketplace
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {marketPreview.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate('marketplace', 'listings')}
              className="group rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#0D1310] p-3.5 text-left hover:border-[#0F5F2F] transition-all flex flex-col justify-between gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                {item.emoji ? (
                  <div className="w-11 h-11 rounded-xl bg-[#FFF8E6] dark:bg-white/5 flex items-center justify-center text-2xl shrink-0">
                    {item.emoji}
                  </div>
                ) : item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-xl object-cover shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-xl bg-[#092A1A] text-[#B7F36B] flex items-center justify-center shrink-0">
                    <ShoppingBag className="w-5 h-5" />
                  </div>
                )}
                <span className="font-mono-num text-sm font-extrabold text-[#0F5F2F] dark:text-[#B7F36B]">
                  ${Number(item.priceUsd || 0).toFixed(0)}
                </span>
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#171C19] dark:text-[#F7F7F0] line-clamp-2 group-hover:text-[#0F5F2F] dark:group-hover:text-[#B7F36B]">
                  {item.title}
                </p>
                <p className="text-[11px] text-[#171C19]/60 dark:text-[#F7F7F0]/60 truncate mt-0.5">
                  {item.businessName}
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>
      )}

      {/* TODAY'S PLAN WIDGET */}
      {isSectionVisible('todays_plan') && (
        <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
              Today&apos;s Plan
            </h2>
            <button
              type="button"
              onClick={() => navigate('/planner')}
              className="text-xs font-bold text-[#0F5F2F] dark:text-[#B7F36B] hover:underline"
            >
              Open Full Planner →
            </button>
          </div>
          {todayTasks.length === 0 ? (
            <p className="text-xs opacity-70">
              No tasks scheduled for today yet. Add one in My Day so Vusani reminds you!
            </p>
          ) : (
            <div className="grid sm:grid-cols-2 gap-2.5">
              {todayTasks.slice(0, 4).map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => {
                    const res = togglePlannerItemDone(task.id);
                    setPlannerItems(res.items);
                    if (res.celebrationMessage) notify(res.celebrationMessage, 'success');
                  }}
                  className="flex items-center gap-2.5 p-3 rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310] text-left text-xs"
                >
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 ${
                      task.done ? 'text-[#0F5F2F] dark:text-[#B7F36B]' : 'opacity-30'
                    }`}
                  />
                  <span className={`truncate flex-1 font-semibold ${task.done ? 'line-through opacity-60' : ''}`}>
                    {task.time} · {task.title}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Business Overview KPI Strip */}
      {isSectionVisible('overview') && (
        <div className={`grid gap-4 ${size === 'smallPhone' ? 'grid-cols-1' : 'grid-cols-2 lg:grid-cols-4'}`}>
          {loading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-28 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] animate-pulse" />
            ))
          ) : (
            <>
              <motion.div whileHover={{ y: -2 }} className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5">
                <p className="text-xs opacity-65">Recorded Revenue ({currency})</p>
                <p className="font-mono-num text-2xl font-bold mt-2 text-[#092A1A] dark:text-[#B7F36B]">
                  ${(m?.revenue ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
                <p className="text-xs opacity-55 mt-1">Verified actual entries</p>
              </motion.div>
              <motion.div whileHover={{ y: -2 }} className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5">
                <p className="text-xs opacity-65">Recorded Expenses ({currency})</p>
                <p className="font-mono-num text-2xl font-bold mt-2">
                  ${(m?.expenses ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
                <p className="text-xs opacity-55 mt-1">{m?.transactionCount ?? 0} total ledger entries</p>
              </motion.div>
              <motion.div whileHover={{ y: -2 }} className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-5">
                <p className="text-xs opacity-65">Net Profit &amp; Loss</p>
                <p className={`font-mono-num text-2xl font-bold mt-2 ${(m?.netProfit ?? 0) >= 0 ? 'text-[#0F5F2F] dark:text-[#B7F36B]' : 'text-red-600 dark:text-red-400'}`}>
                  ${(m?.netProfit ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
                <p className="text-xs opacity-55 mt-1">Sales subtotal: ${(m?.salesTotal ?? 0).toFixed(2)}</p>
              </motion.div>
              <motion.div whileHover={{ y: -2 }} className="rounded-3xl border border-black/10 dark:border-white/10 bg-[#092A1A] text-white p-5">
                <p className="text-xs text-[#B7F36B]">Progress &amp; Momentum</p>
                <p className="font-mono-num text-2xl font-bold mt-2">{profile?.xp ?? 0} XP</p>
                <p className="text-xs text-white/70 mt-1 flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-[#B7F36B]" />
                  {streak.currentStreak}-day streak · {safeAchievements.length} badges
                </p>
              </motion.div>
            </>
          )}
        </div>
      )}

      {/* Business Health Score Card */}
      {hasFeature('finance') && (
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
            <p className="text-xs opacity-75 mt-1">{healthMessage}</p>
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
      )}

      {/* Middle Split: Cashflow Chart + AI Recommendations */}
      <div className="grid lg:grid-cols-12 gap-6">
        {isSectionVisible('cashflow') && (
          <div className="lg:col-span-7 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-bold">Actual Ledger Cashflow</h2>
                <p className="text-xs opacity-60">Real recorded inflows vs expenses</p>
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
                <p className="text-xs opacity-60 mt-1">Log your first sale or expense to view live cashflow.</p>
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
                      <span className="font-mono-num text-[11px] opacity-75">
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
                      <span className="text-[11px] opacity-60 truncate max-w-full">{tx.category}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {isSectionVisible('ai_insights') && (
          <div className="lg:col-span-5 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-lg font-bold">AI Growth Suggestions</h2>
                  <p className="text-xs opacity-60">Tailored to your real workspace metrics</p>
                </div>
                <button
                  onClick={handleGenerateInsights}
                  disabled={loadingInsights}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F5F2F]/10 dark:bg-[#B7F36B]/15 text-[#0F5F2F] dark:text-[#B7F36B] text-xs font-semibold disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingInsights ? 'animate-spin' : ''}`} />
                  {loadingInsights ? 'Analyzing' : 'Analyze'}
                </button>
              </div>

              {safeInsights.length === 0 ? (
                <div className="mt-6 rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310] p-5 text-sm opacity-75">
                  Click <strong>Analyze</strong> to let Vusani AI inspect your current business profile, plans ({m?.businessPlansCount ?? 0}), and recorded cashflow to suggest 3 immediate growth steps.
                </div>
              ) : (
                <div className="mt-5 space-y-3">
                  {safeInsights.map((ins, i) => (
                    <div key={i} className="rounded-2xl bg-[#F7F7F0] dark:bg-[#0D1310] p-4 border border-black/5 dark:border-white/10">
                      <p className="text-xs font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">{ins.impactArea}</p>
                      <p className="text-sm font-semibold mt-0.5">{ins.title}</p>
                      <p className="text-xs opacity-75 mt-1">{ins.actionStep}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              onClick={() => onNavigate('assistant')}
              className="mt-5 w-full py-2.5 rounded-2xl border border-black/15 dark:border-white/15 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/5 flex items-center justify-center gap-2"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Discuss Strategy with Vusani AI
            </button>
          </div>
        )}
      </div>

      {/* Bottom Split */}
      <div className="grid lg:grid-cols-12 gap-6">
        {isSectionVisible('transactions') && (
          <div className="lg:col-span-7 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
            <h2 className="font-display text-lg font-bold">Recent Activity &amp; Transactions</h2>
            {safeRecentTx.length === 0 ? (
              <p className="mt-4 text-sm opacity-60">
                Your transaction history is empty. Add income, sales, or expenses in Studios &gt; Finance.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-black/10 dark:divide-white/10">
                {safeRecentTx.map((tx) => (
                  <div key={tx.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{tx.description}</p>
                      <p className="text-xs opacity-60">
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
          {isSectionVisible('challenges') && (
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
                    className="w-full flex items-center justify-between gap-3 text-left p-2.5 rounded-2xl hover:bg-[#F7F7F0] dark:hover:bg-[#0D1310]"
                  >
                    <span className={c.done ? 'line-through opacity-50' : 'font-medium'}>{c.label}</span>
                    <CheckCircle2 className={`w-4 h-4 shrink-0 ${c.done ? 'text-[#0F5F2F] dark:text-[#B7F36B]' : 'opacity-20'}`} />
                  </button>
                ))}
              </div>
            </div>
          )}

          {isSectionVisible('quick_tools') && (
            <div className="rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6">
              <h2 className="font-display text-lg font-bold">Quick-Access Studios</h2>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <motion.button whileTap={{ scale: 0.96 }} onClick={() => onNavigate('tools', 'planner')} className="p-3.5 rounded-2xl border border-black/10 dark:border-white/10 text-left hover:border-[#0F5F2F]">
                  <Briefcase className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
                  <p className="text-xs font-semibold mt-2">Business Plan</p>
                </motion.button>
                <motion.button whileTap={{ scale: 0.96 }} onClick={() => onNavigate('tools', 'ideas')} className="p-3.5 rounded-2xl border border-black/10 dark:border-white/10 text-left hover:border-[#0F5F2F]">
                  <Lightbulb className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
                  <p className="text-xs font-semibold mt-2">Idea Lab</p>
                </motion.button>
                {hasFeature('markets') && (
                  <motion.button whileTap={{ scale: 0.96 }} onClick={() => onNavigate('market')} className="p-3.5 rounded-2xl border border-black/10 dark:border-white/10 text-left hover:border-[#0F5F2F]">
                    <TrendingUp className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
                    <p className="text-xs font-semibold mt-2">Live Markets</p>
                  </motion.button>
                )}
                {hasFeature('marketplace') && (
                  <motion.button whileTap={{ scale: 0.96 }} onClick={() => onNavigate('marketplace', 'payments')} className="p-3.5 rounded-2xl border border-black/10 dark:border-white/10 text-left hover:border-[#0F5F2F]">
                    <ArrowUpRight className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B]" />
                    <p className="text-xs font-semibold mt-2">Payments Hub</p>
                  </motion.button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
