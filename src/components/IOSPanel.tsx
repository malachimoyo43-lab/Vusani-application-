import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bitcoin,
  Calculator,
  Coins,
  FileText,
  Lightbulb,
  MessageSquare,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';

export type IOSActionIconKey =
  | 'gold'
  | 'btc'
  | 'invoice'
  | 'ai'
  | 'calculator'
  | 'ideas'
  | 'markets'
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
  calculator: Calculator,
  ideas: Lightbulb,
  markets: TrendingUp,
  spark: Sparkles,
};

export const IOSPanel: React.FC<IOSPanelProps> = ({
  isOpen,
  title,
  subtitle,
  onClose,
  onAction,
  actions = [],
}) => {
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
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-sm p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 36, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-[30px] sm:rounded-[30px] border border-black/10 dark:border-white/15 bg-white/95 dark:bg-[#171C19]/95 p-5 sm:p-6 shadow-2xl"
            style={{
              backdropFilter: 'blur(24px)',
              WebkitBackdropFilter: 'blur(24px)',
            }}
          >
            {/* iOS Sheet Grab Handle */}
            <div className="mx-auto mb-4 h-1.5 w-11 rounded-full bg-black/15 dark:bg-white/20 sm:hidden" />

            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#0F5F2F] dark:text-[#B7F36B]">
                  Vusani Quick Sheet
                </p>
                <h2 className="font-display text-lg font-bold mt-0.5 text-[#171C19] dark:text-[#F7F7F0]">
                  {title}
                </h2>
                {subtitle && (
                  <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65 mt-0.5">
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close panel"
                className="w-8 h-8 rounded-full bg-black/5 dark:bg-white/10 flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/15 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 max-h-[60vh] overflow-y-auto">
              {actions.map((action) => {
                const Icon = ACTION_ICONS[action.icon] || Sparkles;
                return (
                  <motion.button
                    key={action.id}
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      triggerHaptic('medium');
                      onAction(action.id);
                    }}
                    className={`w-full flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5 text-left transition-all ${
                      action.isActive
                        ? 'bg-[#0F5F2F] text-white shadow-md'
                        : 'bg-[#F7F7F0] dark:bg-[#0D1310] text-[#171C19] dark:text-[#F7F7F0] border border-black/8 dark:border-white/10 hover:border-[#0F5F2F]/40 dark:hover:border-[#B7F36B]/40'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          action.isActive
                            ? 'bg-white/15 text-[#B7F36B]'
                            : 'bg-[#092A1A] text-[#B7F36B]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className="font-semibold text-sm truncate">{action.label}</span>
                    </div>

                    {action.value && (
                      <span
                        className={`font-mono-num text-xs font-semibold shrink-0 px-2.5 py-1 rounded-xl ${
                          action.isActive
                            ? 'bg-white/15 text-[#B7F36B]'
                            : 'bg-[#0F5F2F]/10 dark:bg-[#B7F36B]/15 text-[#0F5F2F] dark:text-[#B7F36B]'
                        }`}
                      >
                        {action.value}
                      </span>
                    )}
                  </motion.button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="mt-4 w-full py-3 rounded-2xl border border-black/10 dark:border-white/15 text-xs font-bold text-[#171C19]/75 dark:text-[#F7F7F0]/75 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            >
              Done
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default IOSPanel;
