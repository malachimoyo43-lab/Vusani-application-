import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { BriefcaseBusiness, Home, ShoppingBag, Store, User, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { useAppMode } from '../lib/appMode.ts';
import {
  LAYERS,
  MOTION,
  useHasOpenOverlay,
  useKeyboardState,
  usePrefersReducedMotion,
} from '../lib/motion.ts';

interface TabItem {
  id: string;
  path: string;
  label: string;
  icon?: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  isAIBall?: boolean;
}

const BUYER_TABS: TabItem[] = [
  { id: 'marketplace', path: '/', label: 'Marketplace', icon: ShoppingBag },
  { id: 'mukando', path: '/ecosystem', label: 'Mukando', icon: Users },
  { id: 'jobs', path: '/jobs', label: 'Jobs', icon: BriefcaseBusiness },
  { id: 'me', path: '/me', label: 'Me', icon: User },
];

const SELLER_TABS: TabItem[] = [
  { id: 'home', path: '/', label: 'Home', icon: Home },
  { id: 'my_shop', path: '/market', label: 'My Shop', icon: Store },
  { id: 'mukando', path: '/ecosystem', label: 'Mukando', icon: Users },
  { id: 'me', path: '/me', label: 'Me', icon: User },
];

const MiniAIBall: React.FC<{ active: boolean; compact: boolean }> = ({ active, compact }) => {
  const size = compact ? 22 : 20;
  return (
    <span
      aria-hidden="true"
      className="relative z-10 inline-block rounded-full shrink-0"
      style={{
        width: size,
        height: size,
        background:
          'radial-gradient(circle at 32% 28%, #D9FF9E 0%, #4ADE80 32%, #16A34A 68%, #093B1F 100%)',
        boxShadow: active
          ? '0 3px 10px rgba(22, 163, 74, 0.55), inset 0 -2px 4px rgba(0, 0, 0, 0.3)'
          : '0 2px 6px rgba(22, 163, 74, 0.38), inset 0 -1.5px 3px rgba(0, 0, 0, 0.25)',
      }}
    >
      <span
        className="absolute rounded-full"
        style={{
          top: '16%',
          left: '22%',
          width: '32%',
          height: '22%',
          background: 'rgba(255, 255, 255, 0.72)',
          transform: 'rotate(-20deg)',
          filter: 'blur(0.4px)',
        }}
      />
    </span>
  );
};

export const GhostTabBar: React.FC = () => {
  const { profile } = useAuth();
  const { theme: c, isDark } = useTheme();
  const [mode] = useAppMode();
  const location = useLocation();
  const navigate = useNavigate();
  const keyboard = useKeyboardState();
  const hasOpenOverlay = useHasOpenOverlay();
  const reduced = usePrefersReducedMotion();

  const [compact, setCompact] = useState(false);
  const [tapPulse, setTapPulse] = useState<Record<string, number>>({});
  const lastScrollY = useRef(0);
  const rafRef = useRef<number | null>(null);
  const prevKeyboardOpen = useRef(false);

  const pathname = location.pathname || '/';
  const isVoiceRoute = pathname.startsWith('/call');
  const isReelsRoute = pathname.startsWith('/reels');
  const hidden = keyboard.open || hasOpenOverlay || isVoiceRoute;
  const effectiveCompact = isReelsRoute ? false : compact;

  // Strictly 4 role-scoped bottom tabs per mode (guests stay Buyer-only)
  const effectiveMode = profile?.isGuest ? 'buying' : mode;
  const tabs = effectiveMode === 'selling' ? SELLER_TABS : BUYER_TABS;

  useEffect(() => {
    setCompact(false);
    lastScrollY.current = typeof window !== 'undefined' ? window.scrollY : 0;
  }, [pathname]);

  useEffect(() => {
    if (prevKeyboardOpen.current && !keyboard.open) {
      setCompact(true);
    }
    prevKeyboardOpen.current = keyboard.open;
  }, [keyboard.open]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    lastScrollY.current = window.scrollY || 0;
    const handleScroll = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const y = window.scrollY || document.documentElement.scrollTop || 0;
        const delta = y - lastScrollY.current;
        if (y <= 24) setCompact(false);
        else if (delta > 8 && y > 48) setCompact(true);
        else if (delta < -6) setCompact(false);
        lastScrollY.current = y;
      });
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleTabPress = (tab: TabItem) => {
    triggerHaptic('light');
    setTapPulse((prev) => ({ ...prev, [tab.id]: (prev[tab.id] || 0) + 1 }));
    const currentFull = `${pathname}${location.search || ''}`;
    if (tab.path !== currentFull) {
      navigate(tab.path);
    }
  };

  return (
    <AnimatePresence>
      {!hidden && (
        <motion.div
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24 }}
          animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: 24 }}
          transition={{ duration: reduced ? MOTION.reduced : MOTION.exit, ease: MOTION.easing }}
          className="md:hidden fixed pointer-events-none flex justify-center left-4 right-4"
          style={{
            zIndex: LAYERS.ghostTab,
            bottom: 'max(16px, env(safe-area-inset-bottom, 16px))',
          }}
        >
          <motion.nav
            aria-label={effectiveMode === 'selling' ? 'Seller navigation' : 'Buyer navigation'}
            initial={false}
            animate={{
              maxWidth: effectiveCompact ? 236 : 420,
              height: effectiveCompact ? 52 : 64,
              borderRadius: effectiveCompact ? 26 : 32,
              padding: effectiveCompact ? 5 : 6,
            }}
            transition={MOTION.spring}
            className="pointer-events-auto w-full flex flex-row items-stretch overflow-hidden"
            style={{
              borderWidth: 1,
              borderStyle: 'solid',
              borderColor: isReelsRoute
                ? 'rgba(255, 255, 255, 0.22)'
                : isDark
                  ? 'rgba(255, 255, 255, 0.2)'
                  : 'rgba(255, 255, 255, 0.65)',
              backgroundColor: isReelsRoute
                ? 'rgba(10, 15, 12, 0.56)'
                : isDark
                  ? 'rgba(18, 22, 20, 0.72)'
                  : 'rgba(255, 255, 255, 0.78)',
              backdropFilter: 'blur(26px) saturate(190%)',
              WebkitBackdropFilter: 'blur(26px) saturate(190%)',
              boxShadow: isReelsRoute
                ? '0 10px 30px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.14)'
                : isDark
                  ? '0 14px 36px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.14)'
                  : '0 10px 30px rgba(0, 0, 0, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.8)',
            }}
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const basePath = tab.path.split('?')[0];
              const active =
                basePath === '/'
                  ? pathname === '/' || (effectiveMode === 'buying' && pathname.startsWith('/market'))
                  : pathname.startsWith(basePath);
              const pulseKey = tapPulse[tab.id] || 0;

              return (
                <button
                  key={`${effectiveMode}-${tab.id}`}
                  type="button"
                  onClick={() => handleTabPress(tab)}
                  aria-current={active ? 'page' : undefined}
                  aria-label={tab.label}
                  className="relative flex-1 min-w-0 min-h-[42px] flex flex-col items-center justify-center touch-manipulation select-none cursor-pointer focus:outline-none"
                  style={{
                    borderRadius: effectiveCompact ? 21 : 26,
                    color: isReelsRoute
                      ? active
                        ? '#D9FF70'
                        : 'rgba(255,255,255,0.82)'
                      : active
                        ? c.primary
                        : c.grey,
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="ghost-tab-active-pill"
                      transition={MOTION.spring}
                      aria-hidden="true"
                      className="absolute inset-0"
                      style={{
                        borderRadius: effectiveCompact ? 21 : 26,
                        backgroundColor: isReelsRoute
                          ? 'rgba(168, 198, 26, 0.22)'
                          : `${c.primary}24`,
                        borderWidth: 1,
                        borderStyle: 'solid',
                        borderColor: isReelsRoute
                          ? 'rgba(168, 198, 26, 0.45)'
                          : `${c.primary}38`,
                      }}
                    />
                  )}

                  <motion.span
                    key={pulseKey}
                    initial={pulseKey > 0 ? { scale: 0.86 } : false}
                    animate={pulseKey > 0 ? { scale: [0.86, 1.2, 0.96, 1] } : { scale: 1 }}
                    transition={{ duration: 0.22, ease: MOTION.easing }}
                    className="relative z-10 flex items-center justify-center"
                  >
                    {tab.isAIBall ? (
                      <MiniAIBall active={active} compact={effectiveCompact} />
                    ) : Icon ? (
                      <Icon
                        className={effectiveCompact ? 'w-[20px] h-[20px] shrink-0' : 'w-[19px] h-[19px] shrink-0'}
                        strokeWidth={active ? 2.3 : 1.8}
                      />
                    ) : null}
                  </motion.span>

                  <AnimatePresence initial={false}>
                    {!effectiveCompact && (
                      <motion.span
                        key="label"
                        initial={{ opacity: 0, height: 0, marginTop: 0 }}
                        animate={{ opacity: 1, height: 14, marginTop: 2 }}
                        exit={{ opacity: 0, height: 0, marginTop: 0 }}
                        transition={{ duration: MOTION.exit, ease: MOTION.easing }}
                        className="relative z-10 leading-[14px] truncate max-w-full px-0.5 overflow-hidden"
                        style={{
                          fontSize: 10.5,
                          fontWeight: active ? 600 : 500,
                        }}
                      >
                        {tab.label}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
              );
            })}
          </motion.nav>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default GhostTabBar;
