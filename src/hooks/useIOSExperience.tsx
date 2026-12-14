import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Briefcase,
  Command,
  Flame,
  Lightbulb,
  MessageSquare,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Search,
  ShoppingBag,
  Sparkles,
  Sun,
  Timer,
  TrendingUp,
  User,
  Wallet,
  X,
} from 'lucide-react';

export function triggerHaptic(style: 'light' | 'medium' | 'success' = 'light') {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(style === 'success' ? [12, 30, 16] : style === 'medium' ? 14 : 7);
    }
  } catch {
    // ignore unsupported browsers
  }
}

export async function shareViaIOSSheet(params: {
  title: string;
  text: string;
  onCopied?: () => void;
}) {
  triggerHaptic('medium');
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: params.title,
        text: params.text,
      });
      return;
    } catch {
      // user cancelled or desktop unsupported -> fall back cleanly
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    await navigator.clipboard.writeText(`${params.title}\n\n${params.text}`);
    params.onCopied?.();
  }
}

export interface DynamicIslandProps {
  activeBusinessName?: string;
  streakDays: number;
  xp: number;
  onOpenSpotlight: () => void;
  onNavigate: (tab: string, sub?: string) => void;
}

export const DynamicIslandPill: React.FC<DynamicIslandProps> = ({
  activeBusinessName,
  streakDays,
  xp,
  onOpenSpotlight,
  onNavigate,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      setTimerSeconds((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          triggerHaptic('success');
          return 25 * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  const mins = String(Math.floor(timerSeconds / 60)).padStart(2, '0');
  const secs = String(timerSeconds % 60).padStart(2, '0');

  return (
    <div className="relative flex items-center justify-center">
      <motion.button
        type="button"
        whileTap={{ scale: 0.96 }}
        onClick={() => {
          triggerHaptic('light');
          setExpanded((v) => !v);
        }}
        className="h-9 px-3.5 rounded-full bg-[#092A1A] text-[#F7F7F0] border border-[#B7F36B]/25 shadow-sm flex items-center gap-2.5 text-xs font-medium hover:border-[#B7F36B]/50 transition-colors"
      >
        <span className="w-2 h-2 rounded-full bg-[#B7F36B] shrink-0" />
        {timerRunning ? (
          <span className="font-mono-num text-[#B7F36B] font-semibold">
            Focus {mins}:{secs}
          </span>
        ) : (
          <span className="truncate max-w-[140px] sm:max-w-[200px]">
            {activeBusinessName || 'Vusani Live'}
          </span>
        )}
        <span className="text-white/40" aria-hidden="true">·</span>
        <span className="font-mono-num text-[#B7F36B] font-semibold hidden sm:inline">
          {streakDays}d streak
        </span>
      </motion.button>

      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            className="absolute top-12 left-1/2 -translate-x-1/2 w-[310px] rounded-3xl bg-[#092A1A]/95 backdrop-blur-2xl text-[#F7F7F0] border border-[#B7F36B]/25 p-4 shadow-2xl z-50"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-[#B7F36B]" />
                <span className="text-xs font-semibold">Founder Live Activity</span>
              </div>
              <span className="font-mono-num text-xs text-[#B7F36B] font-bold">{xp} XP</span>
            </div>

            {/* Focus Sprint Controls */}
            <div className="mt-3 rounded-2xl bg-white/5 border border-white/10 p-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs text-white/80">
                  <Timer className="w-3.5 h-3.5 text-[#B7F36B]" />
                  <span>Deep Work Sprint</span>
                </div>
                <span className="font-mono-num text-base font-bold text-[#B7F36B]">
                  {mins}:{secs}
                </span>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('medium');
                    setTimerRunning((r) => !r);
                  }}
                  className="flex-1 py-1.5 rounded-xl bg-[#B7F36B] text-[#092A1A] text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {timerRunning ? 'Pause' : 'Start 25m Sprint'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setTimerRunning(false);
                    setTimerSeconds(25 * 60);
                  }}
                  aria-label="Reset timer"
                  className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Quick iOS Control Actions */}
            <div className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setExpanded(false);
                  onNavigate('assistant');
                }}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 flex flex-col items-center gap-1"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#B7F36B]" />
                <span>Ask AI</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setExpanded(false);
                  onNavigate('market');
                }}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 flex flex-col items-center gap-1"
              >
                <TrendingUp className="w-3.5 h-3.5 text-[#B7F36B]" />
                <span>Markets</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setExpanded(false);
                  onOpenSpotlight();
                }}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 flex flex-col items-center gap-1"
              >
                <Command className="w-3.5 h-3.5 text-[#B7F36B]" />
                <span>Spotlight</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

interface SpotlightProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: string, sub?: string) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
}

export const SpotlightCommandPalette: React.FC<SpotlightProps> = ({
  open,
  onClose,
  onNavigate,
  theme,
  toggleTheme,
}) => {
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) onClose();
      }
      if (e.key === 'Escape' && open) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const actions = [
    { id: 'ai', label: 'Ask Vusani AI Assistant', hint: 'Instant streaming advisory & voice', icon: MessageSquare, run: () => onNavigate('assistant') },
    { id: 'market', label: 'Open Live Market Desk', hint: 'Real BTC, Gold, EUR/USD & ZAR simulator', icon: TrendingUp, run: () => onNavigate('market') },
    { id: 'plan', label: '13-Section Business Plan', hint: 'AI builder + PDF & DOCX export', icon: Briefcase, run: () => onNavigate('tools', 'planner') },
    { id: 'ideas', label: 'Explore Idea Lab', hint: 'Zero & low-capital venture blueprints', icon: Lightbulb, run: () => onNavigate('tools', 'ideas') },
    { id: 'finance', label: 'Log Sale or Expense', hint: 'Actuals ledger & PDF invoices', icon: Wallet, run: () => onNavigate('tools', 'finance') },
    { id: 'marketplace', label: 'Browse Vusani Marketplace', hint: 'SME products, consultants & B2B Connect', icon: ShoppingBag, run: () => onNavigate('marketplace', 'listings') },
    { id: 'profile', label: 'Account & Multi-Business Switcher', hint: 'Manage ventures, XP & billing', icon: User, run: () => onNavigate('profile') },
    { id: 'theme', label: `Switch to ${theme === 'light' ? 'Dark' : 'Light'} Appearance`, hint: 'iOS adaptive contrast theme', icon: theme === 'light' ? Moon : Sun, run: () => toggleTheme() },
  ];

  const filtered = actions.filter(
    (a) =>
      a.label.toLowerCase().includes(query.toLowerCase()) ||
      a.hint.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-md flex items-start justify-center pt-20 px-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -10 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl bg-white/95 dark:bg-[#171C19]/95 backdrop-blur-2xl border border-black/10 dark:border-white/15 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-3 px-5 py-4 border-b border-black/10 dark:border-white/10">
              <Search className="w-4 h-4 text-[#0F5F2F] dark:text-[#B7F36B] shrink-0" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Spotlight Search — tools, markets, actions..."
                className="flex-1 bg-transparent text-sm focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Spotlight"
                className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2 space-y-1">
              {filtered.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      item.run();
                      setQuery('');
                      onClose();
                    }}
                    className="w-full flex items-center gap-3.5 px-3.5 py-3 rounded-2xl text-left hover:bg-[#0F5F2F]/10 dark:hover:bg-[#B7F36B]/10 transition-colors"
                  >
                    <div className="w-9 h-9 rounded-xl bg-[#092A1A] text-[#B7F36B] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold truncate">{item.label}</p>
                      <p className="text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60 truncate">
                        {item.hint}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
