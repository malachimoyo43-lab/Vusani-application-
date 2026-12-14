import React, { Component, ErrorInfo, ReactNode, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Briefcase,
  Home,
  MessageSquare,
  Moon,
  Search,
  ShoppingBag,
  Sun,
  TrendingUp,
  User,
  Zap,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { DashboardHome } from './components/DashboardHome.tsx';
import { AIAssistantView } from './components/AIAssistantView.tsx';
import { BusinessSubTool, BusinessToolsView } from './components/BusinessToolsView.tsx';
import { MarketHubView } from './components/MarketHubView.tsx';
import { MarketplaceHubView, MarketplaceSubTab } from './components/MarketplaceHubView.tsx';
import { ProfileAndAdminView } from './components/ProfileAndAdminView.tsx';
import { OfflineIndicator, PWAInstallButton } from './hooks/usePWA.tsx';
import {
  DynamicIslandPill,
  SpotlightCommandPalette,
  triggerHaptic,
} from './hooks/useIOSExperience.tsx';
import { AppIcon } from './components/AppIcon.tsx';
import { IOSBottomNav } from './components/IOSBottomNav.tsx';
import { IOSPanel, IOSPanelAction } from './components/IOSPanel.tsx';
import { useResponsive } from './hooks/useResponsive.ts';
import { getSafeArea, scale } from './lib/responsive.ts';

type MainTab = 'home' | 'assistant' | 'tools' | 'market' | 'marketplace' | 'profile';

const TAB_TO_PATH: Record<MainTab, string> = {
  home: '/',
  assistant: '/ai',
  tools: '/studios',
  market: '/markets',
  marketplace: '/market',
  profile: '/profile',
};

function pathnameToTab(pathname: string): MainTab {
  if (pathname.startsWith('/ai')) return 'assistant';
  if (pathname.startsWith('/studios')) return 'tools';
  if (pathname.startsWith('/markets')) return 'market';
  if (pathname.startsWith('/market')) return 'marketplace';
  if (pathname.startsWith('/profile')) return 'profile';
  return 'home';
}

const NAV_ITEMS: Array<{
  id: MainTab;
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', path: '/', label: 'Home', icon: Home },
  { id: 'assistant', path: '/ai', label: 'AI Partner', icon: MessageSquare },
  { id: 'tools', path: '/studios', label: 'Studios', icon: Briefcase },
  { id: 'market', path: '/markets', label: 'Markets', icon: TrendingUp },
  { id: 'marketplace', path: '/market', label: 'Market Hub', icon: ShoppingBag },
  { id: 'profile', path: '/profile', label: 'Profile', icon: User },
];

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
  } = useAuth();

  const location = useLocation();
  const navigate = useNavigate();
  const { size, isPhone } = useResponsive();
  const safe = getSafeArea();

  const activeTab = pathnameToTab(location.pathname || '/');
  const [subTool, setSubTool] = useState<BusinessSubTool>('planner');
  const [mktTab, setMktTab] = useState<MarketplaceSubTab>('listings');
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  const [quickPanelOpen, setQuickPanelOpen] = useState(false);

  const safeBusinesses = Array.isArray(businesses) ? businesses : [];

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

  const aiQuota =
    profile?.subscriptionTier === 'pro' || profile?.subscriptionTier === 'enterprise' ? 1000 : 150;
  const aiRemaining = Math.max(0, aiQuota - (profile?.aiQueriesUsed ?? 0));

  const quickActions: IOSPanelAction[] = [
    {
      id: 'trade-gold',
      label: 'Trade Gold (XAU/USD)',
      icon: 'gold',
      value: `$${Math.round(profile?.virtualBalance ?? 10000).toLocaleString()} Sim`,
      isActive: activeTab === 'market',
    },
    {
      id: 'buy-btc',
      label: 'Live Crypto & Forex Desk',
      icon: 'btc',
      value: 'Charts',
    },
    {
      id: 'new-invoice',
      label: 'New ZIMRA PDF Invoice',
      icon: 'invoice',
      value: 'PDF',
      isActive: activeTab === 'tools' && subTool === 'finance',
    },
    {
      id: 'price-calc',
      label: 'Smart Price Calculator (USD/ZiG)',
      icon: 'calculator',
      value: 'Margin',
    },
    {
      id: 'ask-ai',
      label: 'Ask AI Business Partner',
      icon: 'ai',
      value: `${aiRemaining} left`,
      isActive: activeTab === 'assistant',
    },
  ];

  const handleQuickAction = (actionId: string) => {
    setQuickPanelOpen(false);
    switch (actionId) {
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
      default:
        break;
    }
  };

  if (loading && !profile) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#092A1A] text-[#F7F7F0] p-6">
        <AppIcon size={64} variant="dark" />
        <div className="mt-5 flex items-center gap-2.5">
          <div className="w-4 h-4 rounded-full border-2 border-[#B7F36B] border-t-transparent animate-spin" />
          <p className="font-display text-2xl font-bold tracking-tight">Vusani</p>
        </div>
        <p className="text-xs text-[#B7F36B] mt-1">Rise. Work. Build.</p>
      </div>
    );
  }

  if (!profile) {
    return (
      <>
        <LandingPage />
        <OfflineIndicator />
        {toast && <ToastBanner toast={toast} />}
      </>
    );
  }

  return (
    <div
      className="min-h-screen flex flex-col bg-[#F7F7F0] dark:bg-[#0D1310] text-[#171C19] dark:text-[#F7F7F0]"
      style={{ paddingTop: safe.top ? `${Math.min(18, safe.top)}px` : undefined }}
    >
      {/* Top Bar Contract: 3 balanced zones with iOS Dynamic Island Center */}
      <header className="sticky top-0 z-40 h-14 border-b border-black/10 dark:border-white/10 bg-white/80 dark:bg-[#171C19]/80 backdrop-blur-xl">
        <div
          className="max-w-7xl mx-auto h-full flex items-center justify-between gap-2 sm:gap-3"
          style={{
            paddingLeft: isPhone ? `${scale(14, size)}px` : '24px',
            paddingRight: isPhone ? `${scale(14, size)}px` : '24px',
          }}
        >
          {/* Left Zone: Brand + Business Selector */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <Link
              to="/"
              onClick={() => triggerHaptic('light')}
              className="flex items-center gap-2 font-display text-lg font-bold text-[#092A1A] dark:text-[#B7F36B] whitespace-nowrap shrink-0"
            >
              <AppIcon size={32} variant={theme === 'dark' ? 'dark' : 'default'} />
              <span className={size === 'smallPhone' ? 'hidden xs:inline' : ''}>Vusani</span>
            </Link>

            {safeBusinesses.length > 0 && (
              <select
                aria-label="Active Business Workspace"
                value={activeBusiness?.id || ''}
                onChange={(e) => setActiveBusinessId(Number(e.target.value))}
                className="hidden lg:block max-w-[180px] truncate rounded-xl border border-black/15 dark:border-white/15 bg-[#F7F7F0] dark:bg-[#0D1310] px-2.5 py-1 text-xs font-medium"
              >
                {safeBusinesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.currency})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Center Zone: iOS Dynamic Island Live Activity */}
          <div className="flex items-center justify-center shrink-0">
            <DynamicIslandPill
              activeBusinessName={activeBusiness?.name}
              streakDays={profile.streakDays ?? 1}
              xp={profile.xp ?? 0}
              onOpenSpotlight={() => setSpotlightOpen(true)}
              onNavigate={handleNavigate}
            />
          </div>

          {/* Right Zone: Quick Panel + Spotlight + Install + Theme + XP */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setQuickPanelOpen(true);
              }}
              aria-label="Open Quick Actions"
              className="h-9 px-2.5 rounded-xl bg-[#0F5F2F]/10 dark:bg-[#B7F36B]/15 text-[#0F5F2F] dark:text-[#B7F36B] border border-[#0F5F2F]/20 dark:border-[#B7F36B]/25 flex items-center gap-1 text-xs font-semibold hover:bg-[#0F5F2F]/15 transition-colors"
            >
              <Zap className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Quick</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setSpotlightOpen(true);
              }}
              aria-label="Open Spotlight Search"
              className="h-9 px-2.5 rounded-xl border border-black/10 dark:border-white/15 flex items-center gap-1.5 text-xs hover:bg-black/5 dark:hover:bg-white/5"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline font-mono-num text-[11px] opacity-65">⌘K</span>
            </button>
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                toggleTheme();
              }}
              aria-label="Toggle theme"
              className="w-9 h-9 rounded-xl border border-black/10 dark:border-white/15 flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/5"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
            <Link
              to="/profile"
              onClick={() => triggerHaptic('light')}
              className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold whitespace-nowrap shrink-0"
            >
              {profile.xp ?? 0} XP
            </Link>
          </div>
        </div>
      </header>

      {/* Main Workspace Canvas */}
      <div
        className="flex-1 max-w-7xl w-full mx-auto py-5 sm:py-6 flex gap-6"
        style={{
          paddingLeft: isPhone ? `${scale(14, size)}px` : '24px',
          paddingRight: isPhone ? `${scale(14, size)}px` : '24px',
          paddingBottom: isPhone ? `${safe.bottom + 110}px` : '32px',
        }}
      >
        {/* Desktop Sidebar */}
        <aside className="hidden md:flex flex-col w-56 shrink-0 space-y-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <Link
                key={item.id}
                to={item.path}
                onClick={() => triggerHaptic('light')}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-semibold transition-colors active:scale-[0.98] whitespace-nowrap ${
                  active
                    ? 'bg-[#092A1A] text-[#B7F36B] shadow-sm'
                    : 'text-[#171C19]/75 dark:text-[#F7F7F0]/75 hover:bg-black/5 dark:hover:bg-white/5'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </aside>

        {/* Active Viewport routed via HashRouter */}
        <main className="flex-1 min-w-0">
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
            <Route path="/ai" element={<AIAssistantView />} />
            <Route path="/studios" element={<BusinessToolsView initialTool={subTool} />} />
            <Route path="/markets" element={<MarketHubView />} />
            <Route path="/market" element={<MarketplaceHubView initialTab={mktTab} />} />
            <Route
              path="/profile"
              element={
                <ProfileAndAdminView
                  onOpenPayments={() => handleNavigate('marketplace', 'payments')}
                />
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>

      {/* Floating Frosted iOS Bottom Navigation Bar */}
      <IOSBottomNav
        activeTab={activeTab}
        badges={{ assistant: aiRemaining > 0 }}
      />

      {/* Frosted iOS Quick Actions Sheet */}
      <IOSPanel
        isOpen={quickPanelOpen}
        type="quick-actions"
        title="Quick Actions"
        subtitle="Jump directly into trading, invoicing, pricing, or AI advisory"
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

      <OfflineIndicator />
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
    className={`fixed bottom-28 md:bottom-5 right-4 z-50 pointer-events-none max-w-sm rounded-2xl px-4 py-3 text-xs font-semibold shadow-xl border backdrop-blur-xl ${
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
      return (
        <div className="min-h-screen flex flex-col items-center justify-center bg-[#092A1A] text-[#F7F7F0] p-6 text-center">
          <AppIcon size={64} variant="dark" />
          <h1 className="font-display text-2xl font-bold mt-5">Something interrupted Vusani</h1>
          <p className="text-xs text-[#F7F7F0]/75 mt-2 max-w-sm">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 px-5 py-2.5 rounded-xl bg-[#B7F36B] text-[#092A1A] text-sm font-bold"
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
      <AuthProvider>
        <VusaniShell />
      </AuthProvider>
    </AppErrorBoundary>
  );
}
