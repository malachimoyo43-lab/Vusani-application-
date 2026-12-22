import React, { Component, ErrorInfo, ReactNode, Suspense, lazy, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  BookOpen,
  Briefcase,
  BriefcaseBusiness,
  Calendar,
  Home,
  LayoutGrid,
  MessageSquare,
  Moon,
  Phone,
  Search,
  Settings,
  ShoppingBag,
  Sun,
  TrendingUp,
  User,
  Users,
  Video,
  Wallet,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ThemeProvider, useTheme } from './context/ThemeContext.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { DashboardHome } from './components/DashboardHome.tsx';
import type { BusinessSubTool } from './components/BusinessToolsView.tsx';
import type { MarketplaceSubTab } from './components/MarketplaceHubView.tsx';
import { OnboardingModal } from './components/OnboardingModal.tsx';
import { PreLoginSetup } from './components/PreLoginSetup.tsx';
import {
  AppFeatureId,
  DEFAULT_BOTTOM_TAB_FEATURES,
  getPickedFeatures,
  hasCompletedInitialSetup,
  subscribeSettings,
} from './lib/settings.ts';

// Lazy-load secondary modules so cold start to Home stays fast on 2-3GB RAM phones
const AIAssistantView = lazy(() =>
  import('./components/AIAssistantView.tsx').then((m) => ({ default: m.AIAssistantView }))
);
const BusinessToolsView = lazy(() =>
  import('./components/BusinessToolsView.tsx').then((m) => ({ default: m.BusinessToolsView }))
);
const MarketHubView = lazy(() =>
  import('./components/MarketHubView.tsx').then((m) => ({ default: m.MarketHubView }))
);
const MarketplaceHubView = lazy(() =>
  import('./components/MarketplaceHubView.tsx').then((m) => ({ default: m.MarketplaceHubView }))
);
const ProfileAndAdminView = lazy(() =>
  import('./components/ProfileAndAdminView.tsx').then((m) => ({ default: m.ProfileAndAdminView }))
);
const PlannerScreen = lazy(() =>
  import('./screens/Planner.tsx').then((m) => ({ default: m.PlannerScreen }))
);
const CallVusaniScreen = lazy(() =>
  import('./screens/CallVusani.tsx').then((m) => ({ default: m.CallVusaniScreen }))
);
const ReelsScreen = lazy(() =>
  import('./screens/Reels.tsx').then((m) => ({ default: m.ReelsScreen }))
);
const TutorialsScreen = lazy(() =>
  import('./screens/Tutorials.tsx').then((m) => ({ default: m.TutorialsScreen }))
);
const WalletScreen = lazy(() =>
  import('./screens/Wallet.tsx').then((m) => ({ default: m.WalletScreen }))
);
const JobsScreen = lazy(() =>
  import('./screens/Jobs.tsx').then((m) => ({ default: m.JobsScreen }))
);
const PostJobScreen = lazy(() =>
  import('./screens/PostJob.tsx').then((m) => ({ default: m.PostJobScreen }))
);
const MyApplicationsScreen = lazy(() =>
  import('./screens/MyApplications.tsx').then((m) => ({ default: m.MyApplicationsScreen }))
);
const EcosystemScreen = lazy(() =>
  import('./screens/Ecosystem.tsx').then((m) => ({ default: m.EcosystemScreen }))
);
const SettingsScreen = lazy(() =>
  import('./screens/Settings.tsx').then((m) => ({ default: m.SettingsScreen }))
);
const MeScreen = lazy(() =>
  import('./screens/Me.tsx').then((m) => ({ default: m.MeScreen }))
);
import { PWAInstallButton } from './hooks/usePWA.tsx';
import {
  DynamicIslandPill,
  SpotlightCommandPalette,
  triggerHaptic,
} from './hooks/useIOSExperience.tsx';
import { AppIcon } from './components/AppIcon.tsx';
import { VusaniLogo } from './components/VusaniLogo.tsx';
import { GhostTabBar } from './components/GhostTabBar.tsx';
import { IOSPanel, IOSPanelAction } from './components/IOSPanel.tsx';
import { LegalView } from './components/LegalView.tsx';
import { OfflineBanner } from './components/DesignSystem.tsx';
import { SwipeBack } from './components/SwipeBack.tsx';
import { TopBarOnScroll, useTopBar } from './components/TopBarOnScroll.tsx';
import { LAYERS, useHasOpenOverlay } from './lib/motion.ts';
import { useResponsive } from './hooks/useResponsive.ts';
import { getSafeArea, scale } from './lib/responsive.ts';
import { getUserMemory } from './lib/assistantMemory.ts';
import { claimDailyLoginCredits, getAiCreditsState } from './lib/aiCredits.ts';
import { touchStreak } from './lib/streaks.ts';

type MainTab =
  | 'home'
  | 'assistant'
  | 'call'
  | 'planner'
  | 'tools'
  | 'reels'
  | 'tutorials'
  | 'wallet'
  | 'jobs'
  | 'ecosystem'
  | 'market'
  | 'marketplace'
  | 'profile'
  | 'me'
  | 'settings';

const TAB_TO_PATH: Record<MainTab, string> = {
  home: '/',
  assistant: '/ai',
  call: '/call',
  planner: '/planner',
  tools: '/studios',
  reels: '/reels',
  tutorials: '/tutorials',
  wallet: '/wallet',
  jobs: '/jobs',
  ecosystem: '/ecosystem',
  market: '/markets',
  marketplace: '/market',
  profile: '/profile',
  me: '/me',
  settings: '/settings',
};

function pathnameToTab(pathname: string): MainTab {
  if (pathname.startsWith('/ai')) return 'assistant';
  if (pathname.startsWith('/call')) return 'call';
  if (pathname.startsWith('/planner')) return 'planner';
  if (pathname.startsWith('/studios')) return 'tools';
  if (pathname.startsWith('/reels')) return 'reels';
  if (pathname.startsWith('/tutorials')) return 'tutorials';
  if (pathname.startsWith('/wallet')) return 'wallet';
  if (pathname.startsWith('/jobs')) return 'jobs';
  if (pathname.startsWith('/ecosystem')) return 'ecosystem';
  if (pathname.startsWith('/markets')) return 'market';
  if (pathname.startsWith('/market')) return 'marketplace';
  if (pathname.startsWith('/me')) return 'me';
  if (pathname.startsWith('/profile')) return 'profile';
  if (pathname.startsWith('/settings')) return 'settings';
  return 'home';
}

const NAV_ITEMS: Array<{
  id: MainTab;
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  featureId?: AppFeatureId;
}> = [
  { id: 'home', path: '/', label: 'Home', icon: Home },
  { id: 'assistant', path: '/ai', label: 'AI Partner', icon: MessageSquare, featureId: 'ai-partner' },
  { id: 'call', path: '/call', label: 'Call Vusani', icon: Phone, featureId: 'call-vusani' },
  { id: 'marketplace', path: '/market', label: 'Marketplace', icon: ShoppingBag, featureId: 'marketplace' },
  { id: 'reels', path: '/reels', label: 'Reels', icon: Video, featureId: 'reels' },
  { id: 'tutorials', path: '/tutorials', label: 'Tutorials', icon: BookOpen, featureId: 'tutorials' },
  { id: 'wallet', path: '/wallet', label: 'Wallet', icon: Wallet, featureId: 'wallet' },
  { id: 'planner', path: '/planner', label: 'My Day', icon: Calendar, featureId: 'planner' },
  { id: 'tools', path: '/studios', label: 'Studios', icon: Briefcase, featureId: 'studios' },
  { id: 'jobs', path: '/jobs', label: 'Jobs Board', icon: BriefcaseBusiness, featureId: 'jobs' },
  { id: 'ecosystem', path: '/ecosystem', label: 'Safe Mukando', icon: Users, featureId: 'mukando' },
  { id: 'market', path: '/markets', label: 'Markets', icon: TrendingUp, featureId: 'markets' },
  { id: 'profile', path: '/profile', label: 'Profile', icon: User },
  { id: 'settings', path: '/settings', label: 'Settings', icon: Settings },
];

const FeatureGate: React.FC<{
  enabled: boolean;
  label: string;
  children: React.ReactNode;
}> = ({ enabled, label, children }) => {
  const navigate = useNavigate();
  if (enabled) return <>{children}</>;
  return (
    <div className="max-w-md mx-auto my-12 rounded-3xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 sm:p-8 text-center space-y-4">
      <h2 className="font-display text-xl font-bold text-[#171C19] dark:text-[#F7F7F0]">
        {label} is turned off
      </h2>
      <p className="text-xs text-[#171C19]/70 dark:text-[#F7F7F0]/70 leading-relaxed">
        You did not select this feature during setup. You can turn it on anytime in Settings.
      </p>
      <div className="flex items-center justify-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => navigate('/settings')}
          className="px-4 py-2.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-bold"
        >
          Open Settings
        </button>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="px-4 py-2.5 rounded-xl border border-black/15 dark:border-white/15 text-xs font-semibold"
        >
          Back to Home
        </button>
      </div>
    </div>
  );
};

const VusaniShell: React.FC = () => {
  const {
    profile,
    businesses,
    activeBusiness,
    setActiveBusinessId,
    loading,
    theme,
    toggleTheme,
    toast,
    notify,
  } = useAuth();
  const { logoTokens, isDark, theme: c } = useTheme();

  const location = useLocation();
  const navigate = useNavigate();
  const { size, isPhone } = useResponsive();
  const safe = getSafeArea();

  const activeTab = pathnameToTab(location.pathname || '/');
  const isHome = activeTab === 'home';
  const isVoiceCall = activeTab === 'call';
  const hasOpenOverlay = useHasOpenOverlay();
  const topBar = useTopBar(isHome);
  const [subTool, setSubTool] = useState<BusinessSubTool>('planner');
  const [mktTab, setMktTab] = useState<MarketplaceSubTab>('listings');
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  const [quickPanelOpen, setQuickPanelOpen] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [setupDone, setSetupDone] = useState(() => hasCompletedInitialSetup());
  const [pickedFeatures, setPickedFeatures] = useState<AppFeatureId[]>(() => getPickedFeatures());
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  useEffect(() => {
    return subscribeSettings(() => {
      setSetupDone(hasCompletedInitialSetup());
      setPickedFeatures(getPickedFeatures());
    });
  }, []);

  const hasFeature = (id: AppFeatureId) =>
    pickedFeatures.includes(id) ||
    (pickedFeatures.length <= 1 && DEFAULT_BOTTOM_TAB_FEATURES.includes(id));
  const visibleNavItems = NAV_ITEMS.filter((item) => {
    if (!item.featureId) return true;
    if (item.id === 'tools') return hasFeature('studios') || hasFeature('finance');
    return hasFeature(item.featureId);
  });

  const safeBusinesses = Array.isArray(businesses) ? businesses : [];

  useEffect(() => {
    if (!profile) {
      setNeedsOnboarding(false);
      return;
    }
    const mem = getUserMemory(profile.uid);
    setNeedsOnboarding(!mem.onboardingCompleted);
    touchStreak(false);
    const loginBonus = claimDailyLoginCredits();
    if (loginBonus.claimed) {
      notify('☀️ +10 Daily AI Credits added!', 'success');
    }
  }, [profile, notify]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSpotlightOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleNavigate = (tab: string, sub?: string) => {
    triggerHaptic('light');
    const resolvedTab = (tab in TAB_TO_PATH ? tab : 'home') as MainTab;
    if (resolvedTab === 'tools' && sub) setSubTool(sub as BusinessSubTool);
    if (resolvedTab === 'marketplace' && sub) setMktTab(sub as MarketplaceSubTab);
    navigate(TAB_TO_PATH[resolvedTab]);
  };

  const aiCreditsRemaining = getAiCreditsState().balance;

  const quickActions: IOSPanelAction[] = [];
  if (hasFeature('call-vusani')) {
    quickActions.push({
      id: 'call-vusani',
      label: 'Call Vusani',
      icon: 'call',
      value: 'Voice',
      isActive: activeTab === 'call',
    });
  }
  if (hasFeature('ai-partner')) {
    quickActions.push({
      id: 'ask-ai',
      label: 'Ask AI Partner',
      icon: 'ai',
      value: `${aiCreditsRemaining} cr`,
      isActive: activeTab === 'assistant',
    });
  }
  if (hasFeature('finance')) {
    quickActions.push({
      id: 'new-invoice',
      label: 'New PDF Invoice',
      icon: 'invoice',
      value: 'ZIMRA',
      isActive: activeTab === 'tools' && subTool === 'finance',
    });
  }
  if (hasFeature('finance') || hasFeature('studios')) {
    quickActions.push({
      id: 'price-calc',
      label: 'USD / ZiG Pricing',
      icon: 'calculator',
      value: 'Margin',
    });
  }
  const isSellerAccount =
    profile?.role === 'seller' ||
    profile?.role === 'business_owner' ||
    profile?.role === 'service_provider';
  if (hasFeature('marketplace')) {
    quickActions.push({
      id: 'nav-marketplace',
      label: isSellerAccount ? 'Seller Dashboard' : 'Vusani Marketplace',
      icon: 'shop',
      value: isSellerAccount ? 'Products' : 'Shop',
      isActive: activeTab === 'marketplace',
    });
  }
  if (hasFeature('markets')) {
    quickActions.push({
      id: 'trade-gold',
      label: 'Paper Trading',
      icon: 'gold',
      value: `$${Math.round(profile?.virtualBalance ?? 10000).toLocaleString()}`,
      isActive: activeTab === 'market',
    });
  }

  const handleQuickAction = (actionId: string) => {
    setQuickPanelOpen(false);
    switch (actionId) {
      case 'call-vusani':
        handleNavigate('call');
        break;
      case 'trade-gold':
      case 'buy-btc':
        handleNavigate('market');
        break;
      case 'new-invoice':
        handleNavigate('tools', 'finance');
        break;
      case 'price-calc':
        handleNavigate('tools', 'calculator');
        break;
      case 'ask-ai':
        handleNavigate('assistant');
        break;
      case 'open-spotlight':
        setSpotlightOpen(true);
        break;
      case 'nav-planner':
        handleNavigate('planner');
        break;
      case 'nav-reels':
        handleNavigate('reels');
        break;
      case 'nav-jobs':
        handleNavigate('jobs');
        break;
      case 'nav-ecosystem':
        handleNavigate('ecosystem');
        break;
      case 'nav-studios':
        handleNavigate('tools');
        break;
      case 'nav-marketplace':
        handleNavigate('marketplace');
        break;
      case 'nav-settings':
        handleNavigate('settings');
        break;
      case 'nav-profile':
        handleNavigate('profile');
        break;
      default:
        break;
    }
  };

  if (loading && !profile) {
    return (
      <div
        className="min-h-dvh flex flex-col items-center justify-center p-6 transition-colors duration-200"
        style={{ backgroundColor: logoTokens.surface, color: c.text }}
      >
        <VusaniLogo size={64} />
        <div className="mt-5 flex items-center gap-2.5">
          <div
            className="w-4 h-4 rounded-full border-2 border-t-transparent animate-spin"
            style={{
              borderTopColor: 'transparent',
              borderRightColor: c.primary,
              borderBottomColor: c.primary,
              borderLeftColor: c.primary,
            }}
          />
          <p className="font-display text-2xl font-bold tracking-tight" style={{ color: logoTokens.wordmark }}>
            Vusani
          </p>
        </div>
        <p className="text-xs mt-1 font-medium" style={{ color: c.grey }}>
          Rise. Work. Build.
        </p>
      </div>
    );
  }

  if (!setupDone) {
    return (
      <>
        <PreLoginSetup
          onComplete={() => {
            setSetupDone(true);
            setPickedFeatures(getPickedFeatures());
          }}
        />
        {toast && <ToastBanner toast={toast} />}
      </>
    );
  }

  if (!profile) {
    if (location.pathname.startsWith('/legal')) {
      return (
        <div className="min-h-dvh bg-[#F7F7F0] dark:bg-[#0D1310] text-[#171C19] dark:text-[#F7F7F0]">
          <LegalView />
          {toast && <ToastBanner toast={toast} />}
        </div>
      );
    }
    return (
      <>
        <LandingPage />
        {toast && <ToastBanner toast={toast} />}
      </>
    );
  }

  return (
    <div
      className="min-h-dvh flex flex-col overflow-x-clip bg-[#F7F7F0] dark:bg-[#0D1310] text-[#171C19] dark:text-[#F7F7F0]"
      style={{
        paddingTop: safe.top ? `${Math.min(18, safe.top)}px` : 'env(safe-area-inset-top, 0px)',
      }}
    >
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-[80] shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <OfflineBanner />
      {/* Top Bar — hidden during full-screen Voice call, Reels feed, or when any sheet/modal/checkout is open */}
      {!isVoiceCall && activeTab !== 'reels' && !hasOpenOverlay && (
      <TopBarOnScroll
        active={isHome}
        style={topBar.style}
        topInset={safe.top ? `${Math.min(18, safe.top)}px` : 'env(safe-area-inset-top, 0px)'}
      >
      <header
        className="sticky top-0 z-40 h-14 border-b backdrop-blur-xl transition-colors duration-200"
        style={{
          backgroundColor: isDark ? `${logoTokens.statusBarBg}EB` : `${logoTokens.statusBarBg}EB`,
          borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)',
        }}
      >
        <div
          className="max-w-[1440px] mx-auto h-full flex items-center justify-between gap-1.5 sm:gap-3"
          style={{
            paddingLeft: isPhone ? `${scale(10, size)}px` : '24px',
            paddingRight: isPhone ? `${scale(10, size)}px` : '24px',
          }}
        >
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
            <Link
              to="/"
              onClick={() => triggerHaptic('light')}
              className="flex items-center gap-2 font-display text-lg font-bold whitespace-nowrap shrink-0"
              style={{ color: logoTokens.wordmark }}
            >
              <VusaniLogo size={32} />
              <span className="hidden min-[400px]:inline">Vusani</span>
            </Link>

            {safeBusinesses.length > 0 && (
              <select
                aria-label="Active Business Workspace"
                value={activeBusiness?.id || ''}
                onChange={(e) => setActiveBusinessId(Number(e.target.value))}
                className="hidden xl:block max-w-[180px] truncate rounded-xl border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#0D1310] px-2.5 py-1 text-xs font-medium"
              >
                {safeBusinesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.currency})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="hidden md:flex items-center justify-center min-w-0 shrink">
            <DynamicIslandPill
              activeBusinessName={activeBusiness?.name}
              streakDays={profile.streakDays ?? 1}
              xp={profile.xp ?? 0}
              onOpenSpotlight={() => setSpotlightOpen(true)}
              onNavigate={handleNavigate}
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setQuickPanelOpen(true);
              }}
              aria-label="Open Menu"
              className="h-9 px-3 rounded-xl border border-[#DDE5DF] dark:border-white/15 bg-white dark:bg-[#171C19] text-[#171C19] dark:text-[#F7F7F0] flex items-center gap-1.5 text-[13px] font-semibold shrink-0 cursor-pointer"
            >
              <LayoutGrid className="w-4 h-4 shrink-0" />
              <span>Menu</span>
            </button>
            <Link
              to="/profile"
              onClick={() => triggerHaptic('light')}
              className="h-9 px-3 rounded-xl inline-flex items-center justify-center text-[13px] font-semibold whitespace-nowrap shrink-0"
              style={{
                backgroundColor: 'var(--vusani-forest, #0F5F2F)',
                color: '#FFFFFF',
              }}
            >
              {profile.xp ?? 0} XP
            </Link>
          </div>
        </div>
      </header>
      </TopBarOnScroll>
      )}

      {/* Main Workspace Canvas */}
      <div
        className={
          isVoiceCall
            ? 'flex-1 w-full'
            : activeTab === 'reels'
              ? 'flex-1 w-full flex md:gap-4 lg:gap-6 md:px-6 md:py-0'
              : 'flex-1 max-w-[1440px] w-full mx-auto py-4 sm:py-6 flex gap-4 lg:gap-6'
        }
        style={
          isVoiceCall || activeTab === 'reels'
            ? undefined
            : {
                paddingLeft: isPhone ? '16px' : '24px',
                paddingRight: isPhone ? '16px' : '24px',
                paddingBottom: isPhone ? `calc(${Math.max(116, safe.bottom + 116)}px + env(safe-area-inset-bottom, 0px))` : '32px',
              }
        }
      >
        {!isVoiceCall && (
        <aside className="hidden md:flex flex-col w-48 lg:w-56 shrink-0 space-y-1 sticky top-[4.5rem] self-start max-h-[calc(100dvh-5.5rem)] overflow-y-auto no-scrollbar">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <Link
                key={item.id}
                to={item.path}
                onClick={() => triggerHaptic('light')}
                className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-2xl text-xs font-semibold transition-colors active:scale-[0.98] whitespace-nowrap ${
                  active
                    ? 'bg-[#092A1A] text-[#B7F36B] shadow-sm'
                    : 'text-[#171C19]/75 dark:text-[#F7F7F0]/75 hover:bg-black/5 dark:hover:bg-white/5'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.id === 'marketplace' && isSellerAccount ? 'Seller Dashboard' : item.label}</span>
              </Link>
            );
          })}
        </aside>
        )}

        <main className="flex-1 min-w-0 w-full max-w-full overflow-x-clip">
          <SwipeBack
            onGoBack={() => navigate(-1)}
            enabled={
              !['/', '/ai', '/market', '/ecosystem'].includes(location.pathname) &&
              !location.pathname.startsWith('/reels')
            }
          >
          <Suspense
            fallback={
              activeTab === 'reels' ? (
                <div className="h-[100dvh] w-full bg-[#050806] flex items-center justify-center">
                  <div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-[#D9FF70] animate-spin" />
                </div>
              ) : (
                <div
                  className="min-h-[40vh] w-full rounded-[20px] p-4 space-y-3"
                  style={{ backgroundColor: isDark ? '#121614' : '#F4F7F4' }}
                >
                  <div className="h-6 w-40 rounded-lg opacity-25 animate-pulse bg-current" />
                  <div className="h-28 w-full rounded-[16px] opacity-15 animate-pulse bg-current" />
                  <div className="h-28 w-full rounded-[16px] opacity-15 animate-pulse bg-current" />
                </div>
              )
            }
          >
          <Routes>
            <Route
              path="/"
              element={
                <DashboardHome
                  onNavigate={handleNavigate}
                  onOpenQuickActions={() => setQuickPanelOpen(true)}
                />
              }
            />
            <Route
              path="/ai"
              element={
                <FeatureGate enabled={hasFeature('ai-partner')} label="AI Partner">
                  <AIAssistantView />
                </FeatureGate>
              }
            />
            <Route
              path="/call"
              element={
                <FeatureGate enabled={hasFeature('call-vusani')} label="Call Vusani">
                  <CallVusaniScreen />
                </FeatureGate>
              }
            />
            <Route
              path="/planner"
              element={
                <FeatureGate enabled={hasFeature('planner')} label="My Day">
                  <PlannerScreen />
                </FeatureGate>
              }
            />
            <Route
              path="/studios"
              element={
                <FeatureGate enabled={hasFeature('studios') || hasFeature('finance')} label="Business Studios">
                  <BusinessToolsView initialTool={hasFeature('studios') ? subTool : 'finance'} />
                </FeatureGate>
              }
            />
            <Route
              path="/reels"
              element={
                <FeatureGate enabled={hasFeature('reels')} label="Reels">
                  <ReelsScreen />
                </FeatureGate>
              }
            />
            <Route
              path="/tutorials"
              element={
                <FeatureGate enabled={hasFeature('tutorials')} label="Tutorials">
                  <TutorialsScreen />
                </FeatureGate>
              }
            />
            <Route
              path="/wallet"
              element={
                <FeatureGate enabled={hasFeature('wallet')} label="Wallet">
                  <WalletScreen />
                </FeatureGate>
              }
            />
            <Route
              path="/jobs"
              element={
                <FeatureGate enabled={hasFeature('jobs')} label="Jobs Board">
                  <JobsScreen />
                </FeatureGate>
              }
            />
            <Route
              path="/jobs/post"
              element={
                <FeatureGate enabled={hasFeature('jobs')} label="Jobs Board">
                  <PostJobScreen />
                </FeatureGate>
              }
            />
            <Route
              path="/jobs/applications"
              element={
                <FeatureGate enabled={hasFeature('jobs')} label="Jobs Board">
                  <MyApplicationsScreen />
                </FeatureGate>
              }
            />
            <Route
              path="/ecosystem"
              element={
                <FeatureGate enabled={hasFeature('mukando')} label="Safe Mukando">
                  <EcosystemScreen />
                </FeatureGate>
              }
            />
            <Route
              path="/markets"
              element={
                <FeatureGate enabled={hasFeature('markets')} label="Markets">
                  <MarketHubView />
                </FeatureGate>
              }
            />
            <Route
              path="/market"
              element={
                <FeatureGate enabled={hasFeature('marketplace')} label="Marketplace">
                  <MarketplaceHubView initialTab={mktTab} />
                </FeatureGate>
              }
            />
            <Route
              path="/profile"
              element={
                <ProfileAndAdminView
                  onOpenPayments={() => handleNavigate('marketplace', 'payments')}
                />
              }
            />
            <Route path="/me" element={<MeScreen />} />
            <Route path="/settings" element={<SettingsScreen />} />
            <Route path="/legal" element={<LegalView />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
          </SwipeBack>
        </main>
      </div>

      <GhostTabBar />

      <IOSPanel
        isOpen={quickPanelOpen}
        type="quick-actions"
        title="Quick Actions"
        subtitle="Call Vusani, log invoices, check USD/ZiG prices, or open AI"
        onClose={() => setQuickPanelOpen(false)}
        onAction={handleQuickAction}
        actions={quickActions}
      />

      <SpotlightCommandPalette
        open={spotlightOpen}
        onClose={() => setSpotlightOpen(false)}
        onNavigate={handleNavigate}
        theme={theme}
        toggleTheme={toggleTheme}
      />

      {needsOnboarding && (
        <OnboardingModal
          userName={profile.displayName || 'Founder'}
          onComplete={() => {
            setNeedsOnboarding(false);
            notify('🎉 Memory saved! Vusani is personalized for your business.', 'success');
          }}
        />
      )}

      {toast && <ToastBanner toast={toast} />}
    </div>
  );
};

const ToastBanner: React.FC<{ toast: { message: string; type: 'success' | 'error' | 'info' } }> = ({
  toast,
}) => (
  <motion.div
    initial={{ opacity: 0, y: 12, scale: 0.96 }}
    animate={{ opacity: 1, y: 0, scale: 1 }}
    role="status"
    style={{ zIndex: LAYERS.toast }}
    className={`fixed bottom-28 md:bottom-5 left-4 right-4 sm:left-auto sm:right-4 pointer-events-none sm:max-w-sm rounded-2xl px-4 py-3 text-xs font-semibold shadow-xl border backdrop-blur-xl ${
      toast.type === 'error'
        ? 'bg-red-950/95 text-red-100 border-red-700'
        : toast.type === 'success'
          ? 'bg-[#092A1A]/95 text-[#B7F36B] border-[#0F5F2F]'
          : 'bg-[#171C19]/95 text-white border-white/15'
    }`}
  >
    {toast.message}
  </motion.div>
);

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected application error' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Vusani UI error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      const dark =
        typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
      return (
        <div
          className={`min-h-dvh flex flex-col items-center justify-center p-6 text-center ${
            dark ? 'bg-[#0D1310] text-[#F7F7F0]' : 'bg-[#F7F9F7] text-[#171C19]'
          }`}
        >
          <AppIcon size={64} variant={dark ? 'dark' : 'default'} forceBrand />
          <h1 className="font-display text-2xl font-bold mt-5">Something interrupted Vusani</h1>
          <p className={`text-xs mt-2 max-w-sm ${dark ? 'text-white/70' : 'text-[#526058]'}`}>
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 px-5 py-2.5 rounded-xl bg-[#0A3D2C] text-white text-sm font-bold cursor-pointer"
          >
            Reload Vusani
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <VusaniShell />
        </AuthProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}
