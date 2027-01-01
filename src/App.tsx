import React, { Component, ErrorInfo, ReactNode, Suspense, lazy, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { MotionConfig, motion } from 'motion/react';
import {
  BookOpen,
  Briefcase,
  BriefcaseBusiness,
  Calculator,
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
import { setAppMode, useAppMode } from './lib/appMode.ts';
import { type RoomId, useRoleRooms } from './lib/rooms.ts';
import { FEATURE_FLAGS } from './lib/featureFlags.ts';
import {
  isRemoved,
  REMOVED_ROUTES,
  resolveRoom,
  type RoomId as V01RoomId,
} from './lib/v01-scope.ts';
import { RoomGate } from './components/RoomGate.tsx';
import { FirstTimeTour } from './components/FirstTimeTour.tsx';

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
import { SlideToNextFeature } from './components/SlideToNextFeature.tsx';
import { LAYERS, useHasOpenOverlay } from './lib/motion.ts';
import { useResponsive } from './hooks/useResponsive.ts';
import { getSafeArea } from './lib/responsive.ts';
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

const BUYER_SIDEBAR_ITEMS: Array<{
  id: MainTab;
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', path: '/', label: 'Marketplace', icon: ShoppingBag },
  { id: 'ecosystem', path: '/ecosystem', label: 'Mukando', icon: Users },
  { id: 'jobs', path: '/jobs', label: 'Jobs', icon: BriefcaseBusiness },
  { id: 'me', path: '/me', label: 'Me', icon: User },
];

const SELLER_SIDEBAR_ITEMS: Array<{
  id: MainTab;
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', path: '/', label: 'Home', icon: Home },
  { id: 'marketplace', path: '/market', label: 'My Shop', icon: ShoppingBag },
  { id: 'ecosystem', path: '/ecosystem', label: 'Mukando', icon: Users },
  { id: 'me', path: '/me', label: 'Me', icon: User },
];

const STUDIO_TOOL_ROOM: Record<string, RoomId> = {
  planner: 'business_plan',
  ideas: 'idea_lab',
  finance: 'finance',
  'reel-factory': 'reel_factory',
  documents: 'documents',
  academy: 'academy',
};

const V01_ROOM_PATHS: Record<V01RoomId, string> = {
  money: '/ecosystem',
  pricing: '/studios?tool=finance&sub=calculator',
  documents: '/studios?tool=documents',
  businessStudios: '/studios',
  ideaLab: '/studios?tool=ideas',
  businessPlan: '/studios?tool=planner',
  academy: '/studios?tool=academy',
  planner: '/planner',
  reels: '/reels',
  aiPartner: '/ai',
  callVusani: '/call',
};

const UnknownRoomRedirect: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const path = `/rooms/${id || ''}`;
  const target = REMOVED_ROUTES[path] ?? resolveRoom(id || '');
  return <Navigate to={V01_ROOM_PATHS[target]} replace />;
};

const StudiosRouteGate: React.FC<{ initialTool: BusinessSubTool }> = ({ initialTool }) => {
  const location = useLocation();
  const { isActive } = useRoleRooms();
  const params = new URLSearchParams(location.search);
  const toolParam = params.get('tool') || '';
  const subParam = params.get('sub') || '';

  if (toolParam === 'reel-factory' && isRemoved('reelFactoryAiGeneration')) {
    return <Navigate to="/reels" replace />;
  }

  // Keep Seller dashboard Price Calculator accessible even while Studio/Finance live in Rooms
  if (toolParam === 'finance' && subParam === 'calculator') {
    return (
      <BusinessToolsView
        initialTool="finance"
        priceCalculatorOnly={!isActive('business_studios') && !isActive('finance')}
      />
    );
  }

  const subRoom = toolParam ? STUDIO_TOOL_ROOM[toolParam] : undefined;
  if (subRoom) {
    if (isActive(subRoom) || isActive('business_studios')) {
      return <BusinessToolsView initialTool={initialTool} />;
    }
    return (
      <RoomGate room={subRoom}>
        <BusinessToolsView initialTool={initialTool} />
      </RoomGate>
    );
  }

  return (
    <RoomGate room="business_studios">
      <BusinessToolsView initialTool={initialTool} />
    </RoomGate>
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
  const { isPhone } = useResponsive();
  const safe = getSafeArea();

  const activeTab = pathnameToTab(location.pathname || '/');
  const isHome = activeTab === 'home';
  const isVoiceCall = activeTab === 'call';
  const hasOpenOverlay = useHasOpenOverlay();
  const [subTool, setSubTool] = useState<BusinessSubTool>('planner');
  const [mktTab, setMktTab] = useState<MarketplaceSubTab>('listings');
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  const [quickPanelOpen, setQuickPanelOpen] = useState(false);
  const [appMode] = useAppMode();
  const { isActive: isRoomActive } = useRoleRooms();
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const isGuest = Boolean(profile?.isGuest);
  const effectiveMode = isGuest ? 'buying' : appMode;

  useEffect(() => {
    if (isGuest && appMode === 'selling') {
      setAppMode('buying');
    }
  }, [isGuest, appMode]);

  const visibleNavItems = effectiveMode === 'selling' ? SELLER_SIDEBAR_ITEMS : BUYER_SIDEBAR_ITEMS;
  const isSellerAccount = effectiveMode === 'selling';
  const showSellerHomeBar = isSellerAccount && !isHome && !isVoiceCall && activeTab !== 'reels';

  const safeBusinesses = Array.isArray(businesses) ? businesses : [];

  useEffect(() => {
    if (!profile) return;
    touchStreak(false);
    const loginBonus = claimDailyLoginCredits();
    if (loginBonus.claimed) {
      notify('10 daily AI credits added to your account.', 'success');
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
  if (isRoomActive('ai_partner')) {
    quickActions.push({
      id: 'ask-ai',
      label: 'Ask AI Partner',
      icon: 'ai',
      value: `${aiCreditsRemaining} cr`,
      isActive: activeTab === 'assistant',
    });
  }
  quickActions.push(
    {
      id: 'nav-marketplace',
      label: isSellerAccount ? 'My Shop' : 'Marketplace',
      icon: 'shop',
      value: isSellerAccount ? 'Products' : 'Shop',
      isActive: activeTab === 'marketplace',
    },
    {
      id: 'nav-mukando',
      label: 'Mukando & Wallet',
      icon: 'gold',
      value: 'Save',
      isActive: activeTab === 'ecosystem',
    }
  );
  if (isSellerAccount) {
    if (isRoomActive('call_vusani')) {
      quickActions.push({
        id: 'call-vusani',
        label: 'Call Vusani',
        icon: 'call',
        value: 'Voice',
        isActive: activeTab === 'call',
      });
    }
    if (isRoomActive('finance')) {
      quickActions.push({
        id: 'new-invoice',
        label: 'Invoice Maker',
        icon: 'invoice',
        value: 'PDF',
        isActive: activeTab === 'tools' && subTool === 'finance',
      });
    }
    quickActions.push({
      id: 'price-calc',
      label: 'Price Calculator',
      icon: 'calculator',
      value: 'Margin',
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

  if (!profile) {
    if (location.pathname.startsWith('/legal')) {
      return (
        <div
          className="min-h-dvh"
          style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
        >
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
      className="min-h-dvh flex flex-col overflow-x-clip"
      style={{
        backgroundColor: 'var(--bg)',
        color: 'var(--text)',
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

      {/* Main Workspace Canvas — secondary Menu/XP/logo top toolbar removed so content starts cleanly at top */}
      <div
        className={
          isVoiceCall
            ? 'flex-1 w-full'
            : activeTab === 'reels'
              ? 'flex-1 w-full flex md:gap-5 lg:gap-7 md:px-6 md:py-0'
              : 'flex-1 max-w-[1400px] w-full mx-auto py-3 sm:py-5 flex gap-5 lg:gap-8'
        }
        style={
          isVoiceCall || activeTab === 'reels'
            ? undefined
            : {
                paddingLeft: isPhone ? '16px' : '24px',
                paddingRight: isPhone ? '16px' : '24px',
                paddingBottom: isPhone ? `calc(${Math.max(104, safe.bottom + 104)}px + env(safe-area-inset-bottom, 0px))` : '36px',
              }
        }
      >
        {!isVoiceCall && (
        <aside
          className="hidden md:flex flex-col w-52 lg:w-56 shrink-0 sticky top-5 self-start max-h-[calc(100dvh-2.5rem)] overflow-y-auto no-scrollbar pr-3 border-r"
          style={{ borderColor: 'var(--border)' }}
        >
          <Link
            to="/"
            onClick={() => triggerHaptic('light')}
            className="flex items-center gap-2.5 px-3 py-2 mb-4"
            style={{ color: c.text }}
          >
            <VusaniLogo size={26} />
            <div className="min-w-0">
              <p className="text-[15px] font-semibold tracking-[-0.02em] leading-none">Vusani</p>
              <p className="text-[11px] font-medium mt-1 leading-none" style={{ color: c.grey }}>
                Rise. Work. Build.
              </p>
            </div>
          </Link>

          <nav className="flex-1 space-y-0.5" aria-label="Primary navigation">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const basePath = item.path.split('?')[0];
              const active =
                basePath === '/'
                  ? activeTab === 'home'
                  : activeTab === item.id;
              return (
                <Link
                  key={`${effectiveMode}-${item.label}`}
                  to={item.path}
                  data-tour={
                    item.label === 'Marketplace'
                      ? 'marketplace'
                      : item.id === 'jobs'
                        ? 'jobs'
                        : item.id === 'me'
                          ? 'me'
                          : undefined
                  }
                  onClick={() => triggerHaptic('light')}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13.5px] transition-colors whitespace-nowrap ${
                    active
                      ? 'font-semibold'
                      : 'font-medium hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                  }`}
                  style={
                    active
                      ? { backgroundColor: 'var(--primary)', color: 'var(--on-primary)' }
                      : { color: 'var(--text)' }
                  }
                >
                  <Icon className="w-[17px] h-[17px] shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="pt-4 mt-4 border-t space-y-1.5" style={{ borderColor: 'var(--border)' }}>
            {safeBusinesses.length > 1 && (
              <select
                aria-label="Active Business Workspace"
                value={activeBusiness?.id || ''}
                onChange={(e) => setActiveBusinessId(Number(e.target.value))}
                className="w-full truncate rounded-lg border px-2.5 py-2 text-[12px] font-medium"
                style={{
                  backgroundColor: 'var(--card)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                }}
              >
                {safeBusinesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.currency})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setQuickPanelOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
              style={{ color: 'var(--muted)' }}
            >
              <LayoutGrid className="w-4 h-4 shrink-0" />
              <span>Quick Actions</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setSpotlightOpen(true);
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[13px] font-medium hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
              style={{ color: 'var(--muted)' }}
            >
              <span className="inline-flex items-center gap-2.5">
                <Search className="w-4 h-4 shrink-0" />
                <span>Search</span>
              </span>
              <span className="text-[11px] font-mono-num opacity-60">⌘K</span>
            </button>
          </div>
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
          <SlideToNextFeature
            featurePaths={visibleNavItems.map((i) => i.path)}
            currentPath={location.pathname || '/'}
            onNavigate={(nextPath) => {
              triggerHaptic('light');
              navigate(nextPath);
            }}
            enabled={isPhone && !hasOpenOverlay && !quickPanelOpen && !spotlightOpen && !isVoiceCall}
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
          {showSellerHomeBar && (
            <div className="mb-3 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  navigate('/');
                }}
                aria-label="Home"
                className="inline-flex items-center gap-2 h-10 px-3.5 rounded-full border text-[13.5px] font-semibold cursor-pointer transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                style={{
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                  backgroundColor: 'var(--card)',
                }}
              >
                <Home className="w-4 h-4 shrink-0" style={{ color: c.primary }} />
                <span>Home</span>
              </button>
            </div>
          )}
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
                <RoomGate room="ai_partner">
                  <AIAssistantView />
                </RoomGate>
              }
            />
            <Route
              path="/call"
              element={
                <RoomGate room="call_vusani">
                  <CallVusaniScreen />
                </RoomGate>
              }
            />
            <Route
              path="/planner"
              element={
                <RoomGate room="planner">
                  <PlannerScreen />
                </RoomGate>
              }
            />
            <Route path="/studios" element={<StudiosRouteGate initialTool={subTool} />} />
            <Route
              path="/reels"
              element={
                <RoomGate room="reels">
                  <ReelsScreen />
                </RoomGate>
              }
            />
            <Route
              path="/tutorials"
              element={
                isRemoved('tutorials') ? (
                  <Navigate to={V01_ROOM_PATHS.academy} replace />
                ) : (
                  <TutorialsScreen />
                )
              }
            />
            <Route path="/wallet" element={<WalletScreen />} />
            <Route path="/jobs" element={<JobsScreen />} />
            <Route path="/jobs/post" element={<PostJobScreen />} />
            <Route path="/jobs/applications" element={<MyApplicationsScreen />} />
            <Route path="/ecosystem" element={<EcosystemScreen />} />
            {Object.entries(REMOVED_ROUTES).map(([oldPath, targetRoom]) => (
              <Route
                key={oldPath}
                path={oldPath}
                element={<Navigate to={V01_ROOM_PATHS[targetRoom]} replace />}
              />
            ))}
            <Route path="/rooms/:id" element={<UnknownRoomRedirect />} />
            <Route
              path="/markets"
              element={
                FEATURE_FLAGS.MARKETS_ENABLED && !isRemoved('markets') ? (
                  <MarketHubView />
                ) : (
                  <Navigate to={V01_ROOM_PATHS.money} replace />
                )
              }
            />
            <Route
              path="/market"
              element={
                isGuest ? (
                  <Navigate to="/" replace />
                ) : (
                  <MarketplaceHubView initialTab={mktTab} />
                )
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
          </SlideToNextFeature>
          </SwipeBack>
        </main>
      </div>

      <GhostTabBar />

      <IOSPanel
        isOpen={quickPanelOpen}
        type="quick-actions"
        title="Quick Actions"
        subtitle="Navigate to tools, your shop, or account settings."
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

      <FirstTimeTour active={Boolean(profile) && isHome} />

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
    style={{
      zIndex: LAYERS.toast,
      ...(toast.type === 'error'
        ? undefined
        : {
            backgroundColor: 'var(--card)',
            color: 'var(--text)',
            borderColor: toast.type === 'success' ? 'var(--accent)' : 'var(--border)',
          }),
    }}
    className={`fixed bottom-28 md:bottom-5 left-4 right-4 sm:left-auto sm:right-4 pointer-events-none sm:max-w-sm rounded-2xl px-4 py-3 text-xs font-semibold shadow-xl border backdrop-blur-xl ${
      toast.type === 'error' ? 'bg-red-950/95 text-red-100 border-red-700' : ''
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
          className="min-h-dvh flex flex-col items-center justify-center p-6 text-center"
          style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}
        >
          <AppIcon size={64} variant={dark ? 'dark' : 'default'} forceBrand />
          <h1 className="font-display text-2xl font-semibold mt-5">Unable to load this screen</h1>
          <p className="text-sm mt-2 max-w-sm" style={{ color: 'var(--muted)' }}>
            {this.state.message || 'Please reload the application and try again.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--on-primary)' }}
          >
            Reload page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppErrorBoundary>
        <ThemeProvider>
          <AuthProvider>
            <VusaniShell />
          </AuthProvider>
        </ThemeProvider>
      </AppErrorBoundary>
    </MotionConfig>
  );
}
