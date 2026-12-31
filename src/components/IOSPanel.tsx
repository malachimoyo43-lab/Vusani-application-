import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bitcoin,
  Briefcase,
  BriefcaseBusiness,
  Calculator,
  Calendar,
  Coins,
  FileText,
  Lightbulb,
  MessageSquare,
  Phone,
  Settings,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  User,
  Users,
  Video,
  X,
} from 'lucide-react';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { getLastTapOrigin, MOTION, usePrefersReducedMotion } from '../lib/motion.ts';

export type IOSActionIconKey =
  | 'gold'
  | 'btc'
  | 'invoice'
  | 'ai'
  | 'call'
  | 'planner'
  | 'calculator'
  | 'ideas'
  | 'markets'
  | 'shop'
  | 'spark';

export interface IOSPanelAction {
  id: string;
  label: string;
  icon: IOSActionIconKey;
  value?: string;
  isActive?: boolean;
}

export interface IOSPanelProps {
  isOpen: boolean;
  type?: 'quick-actions' | 'settings' | 'notifications' | 'filters' | 'menu';
  title: string;
  subtitle?: string;
  onClose: () => void;
  onAction: (actionId: string) => void;
  actions?: IOSPanelAction[];
}

const ACTION_ICONS: Record<IOSActionIconKey, React.ComponentType<{ className?: string }>> = {
  gold: Coins,
  btc: Bitcoin,
  invoice: FileText,
  ai: MessageSquare,
  call: Phone,
  planner: Calendar,
  calculator: Calculator,
  ideas: Lightbulb,
  markets: TrendingUp,
  shop: ShoppingBag,
  spark: Sparkles,
};

const ALL_SCREEN_SHORTCUTS = [
  { id: 'nav-marketplace', label: 'Marketplace', icon: ShoppingBag },
  { id: 'nav-planner', label: 'My Day', icon: Calendar },
  { id: 'nav-reels', label: 'Video Market', icon: Video },
  { id: 'nav-jobs', label: 'Zim Jobs', icon: BriefcaseBusiness },
  { id: 'nav-ecosystem', label: 'Safe Mukando', icon: Users },
  { id: 'nav-studios', label: 'Studios', icon: Briefcase },
  { id: 'nav-settings', label: 'Settings & Voice', icon: Settings },
  { id: 'nav-profile', label: 'Profile & Pro', icon: User },
];

export const IOSPanel: React.FC<IOSPanelProps> = ({
  isOpen,
  title,
  subtitle,
  onClose,
  onAction,
  actions = [],
}) => {
  const reduced = usePrefersReducedMotion();
  const tapOrigin = getLastTapOrigin();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? MOTION.reduced : MOTION.exit, ease: MOTION.exitEasing }}
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-sm p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 12 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8, transition: { duration: MOTION.exit, ease: MOTION.exitEasing } }}
            transition={{ duration: reduced ? MOTION.reduced : MOTION.menu, ease: MOTION.easing }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-[30px] sm:rounded-[30px] border p-5 sm:p-6 shadow-2xl max-h-[86dvh] flex flex-col"
            style={{
              backgroundColor: 'var(--card)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
              transformOrigin: tapOrigin,
              paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 1.25rem))',
            }}
          >
            {/* Drag Handle */}
            <div className="mx-auto mb-3 h-1.5 w-11 rounded-full sm:hidden shrink-0" style={{ backgroundColor: 'var(--border)' }} />

            <div className="flex items-start justify-between gap-3 shrink-0">
              <div>
                <p className="text-[12px] font-medium text-[#0F5F2F] dark:text-[#B7F36B]">
                  Quick Menu
                </p>
                <h2 className="font-display text-lg font-semibold mt-0.5" style={{ color: 'var(--text)' }}>
                  {title}
                </h2>
                {subtitle && (
                  <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close panel"
                className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full border flex items-center justify-center hover:opacity-80 transition-colors motion-press cursor-pointer"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 overflow-y-auto space-y-4 pr-0.5">
              {/* Primary Big Quick Tiles */}
              <div className="grid grid-cols-2 gap-2.5">
                {actions.map((action) => {
                  const Icon = ACTION_ICONS[action.icon] || Sparkles;
                  return (
                    <motion.button
                      key={action.id}
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      onClick={() => {
                        triggerHaptic('medium');
                        onAction(action.id);
                      }}
                      className="flex flex-col justify-between gap-2 rounded-2xl p-3.5 text-left transition-all border"
                      style={
                        action.isActive
                          ? { backgroundColor: 'var(--primary)', color: 'var(--on-primary)', borderColor: 'var(--primary)' }
                          : { backgroundColor: 'var(--bg)', color: 'var(--text)', borderColor: 'var(--border)' }
                      }
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div
                          className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: action.isActive ? 'rgba(255,255,255,0.16)' : 'var(--vusani-deep)',
                            color: 'var(--accent)',
                          }}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        {action.value && (
                          <span
                            className={`font-mono-num text-[10px] font-bold px-2 py-0.5 rounded-lg ${
                              action.isActive
                                ? 'bg-white/15 text-[var(--accent)]'
                                : 'bg-[#0F5F2F]/10 dark:bg-[#B7F36B]/15 text-[#0F5F2F] dark:text-[#B7F36B]'
                            }`}
                          >
                            {action.value}
                          </span>
                        )}
                      </div>
                      <span className="font-semibold text-xs leading-snug line-clamp-2">{action.label}</span>
                    </motion.button>
                  );
                })}
              </div>

              {/* All Features in 1 Tap */}
              <div>
                <p className="text-[12px] font-medium mb-2" style={{ color: 'var(--muted)' }}>
                  All Features
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {ALL_SCREEN_SHORTCUTS.map((sc) => {
                    const Icon = sc.icon;
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          onAction(sc.id);
                        }}
                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold text-left hover:opacity-90"
                        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text)' }}
                      >
                        <Icon className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B] shrink-0" />
                        <span className="truncate">{sc.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="mt-4 shrink-0 w-full py-3 rounded-2xl text-xs font-bold hover:opacity-95 transition-opacity"
              style={{ backgroundColor: 'var(--primary)', color: 'var(--on-primary)' }}
            >
              Close Menu
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default IOSPanel;
