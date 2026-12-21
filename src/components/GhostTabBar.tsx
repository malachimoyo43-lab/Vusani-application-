import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Home, ShoppingBag, Users } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { MOTION } from '../lib/motion.ts';

interface TabItem {
  id: 'home' | 'ai' | 'marketplace' | 'mukando';
  path: string;
  label: string;
  icon?: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  isAIBall?: boolean;
}

const TABS: TabItem[] = [
  { id: 'home', path: '/', label: 'Home', icon: Home },
  { id: 'ai', path: '/ai', label: 'AI', isAIBall: true },
  { id: 'marketplace', path: '/market', label: 'Marketplace', icon: ShoppingBag },
  { id: 'mukando', path: '/ecosystem', label: 'Mukando', icon: Users },
];

/** Small 3D green AI orb icon (no white box or frame). */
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
      {/* Specular highlight */}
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
  const { theme: c, isDark } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();

  const [compact, setCompact] = useState(false);
  const [tapPulse, setTapPulse] = useState<Record<string, number>>({});
  const lastScrollY = useRef(0);
  const rafRef = useRef<number | null>(null);

  const pathname = location.pathname || '/';

  // Always expand cleanly when navigating to a new screen
  useEffect(() => {
    setCompact(false);
    lastScrollY.current = typeof window !== 'undefined' ? window.scrollY : 0;
  }, [pathname]);

  // Smooth scroll-direction detection: shrink on scroll down, expand on scroll up
  useEffect(() => {
    if (typeof window === 'undefined') return;
    lastScrollY.current = window.scrollY || 0;

    const handleScroll = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const y = window.scrollY || document.documentElement.scrollTop || 0;
        const delta = y - lastScrollY.current;

        if (y <= 24) {
          setCompact(false);
        } else if (delta > 8 && y > 48) {
          setCompact(true);
        } else if (delta < -6) {
          setCompact(false);
        }

        lastScrollY.current = y;
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const handleTabPress = (tab: TabItem) => {
    triggerHaptic('light');
    setTapPulse((prev) => ({ ...prev, [tab.id]: (prev[tab.id] || 0) + 1 }));
    if (tab.path !== pathname) {
      navigate(tab.path);
    }
  };

  return (
    <div
      className="md:hidden fixed z-[60] pointer-events-none flex justify-center left-4 right-4"
      style={{
        bottom: 'max(20px, env(safe-area-inset-bottom, 20px))',
      }}
    >
      <motion.nav
        aria-label="Primary Navigation"
        initial={false}
        animate={{
          maxWidth: compact ? 228 : 420,
          height: compact ? 52 : 68,
          borderRadius: compact ? 26 : 34,
          padding: compact ? 5 : 6,
        }}
        transition={MOTION.spring}
        className="pointer-events-auto w-full flex flex-row items-stretch overflow-hidden"
        style={{
          border: isDark
            ? '1px solid rgba(255, 255, 255, 0.2)'
            : '1px solid rgba(255, 255, 255, 0.55)',
          backgroundColor: isDark
            ? 'rgba(18, 22, 20, 0.56)'
            : 'rgba(255, 255, 255, 0.62)',
          backdropFilter: 'blur(26px) saturate(190%)',
          WebkitBackdropFilter: 'blur(26px) saturate(190%)',
          boxShadow: isDark
            ? '0 14px 36px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.14)'
            : '0 10px 30px rgba(0, 0, 0, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.72)',
        }}
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active =
            tab.path === '/' ? pathname === '/' : pathname.startsWith(tab.path);
          const pulseKey = tapPulse[tab.id] || 0;

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabPress(tab)}
              aria-current={active ? 'page' : undefined}
              aria-label={tab.label}
              className="relative flex-1 min-w-0 min-h-[42px] flex flex-col items-center justify-center touch-manipulation select-none cursor-pointer focus:outline-none"
              style={{
                borderRadius: compact ? 21 : 28,
                color: active ? c.primary : c.grey,
              }}
            >
              {/* Liquid sliding active ghost pill */}
              {active && (
                <motion.span
                  layoutId="ghost-tab-active-pill"
                  transition={MOTION.spring}
                  aria-hidden="true"
                  className="absolute inset-0"
                  style={{
                    borderRadius: compact ? 21 : 28,
                    backgroundColor: `${c.primary}29`,
                    border: `1px solid ${c.primary}38`,
                  }}
                />
              )}

              {/* Single bounce/scale pulse on tap */}
              <motion.span
                key={pulseKey}
                initial={pulseKey > 0 ? { scale: 0.86 } : false}
                animate={pulseKey > 0 ? { scale: [0.86, 1.22, 0.95, 1] } : { scale: 1 }}
                transition={{ duration: 0.24, ease: MOTION.easing }}
                className="relative z-10 flex items-center justify-center"
              >
                {tab.isAIBall ? (
                  <MiniAIBall active={active} compact={compact} />
                ) : Icon ? (
                  <Icon
                    className={compact ? 'w-[20px] h-[20px] shrink-0' : 'w-[19px] h-[19px] shrink-0'}
                    strokeWidth={active ? 2.3 : 1.8}
                  />
                ) : null}
              </motion.span>

              {/* Labels smoothly hide when shrunk on scroll down */}
              <AnimatePresence initial={false}>
                {!compact && (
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
    </div>
  );
};

export default GhostTabBar;
