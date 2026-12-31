import React, { useCallback, useEffect, useRef, useState } from 'react';
import { triggerHaptic } from '../hooks/useIOSExperience.tsx';
import { usePrefersReducedMotion } from '../lib/motion.ts';

interface HoldToConfirmButtonProps {
  label: string;
  holdingLabel?: string;
  hintLabel?: string;
  onConfirm: () => void | Promise<void>;
  holdDurationMs?: number;
  disabled?: boolean;
  icon?: React.ReactNode;
  variant?: 'danger' | 'primary' | 'subtle';
  fullWidth?: boolean;
  className?: string;
  ariaLabel?: string;
}

/**
 * Press-and-hold confirmation button.
 * A normal quick tap never triggers `onConfirm`; the user must hold until
 * the progress bar completes, and releasing/leaving cancels cleanly.
 */
export const HoldToConfirmButton: React.FC<HoldToConfirmButtonProps> = ({
  label,
  holdingLabel = 'Keep holding...',
  hintLabel = 'Hold to confirm',
  onConfirm,
  holdDurationMs = 1200,
  disabled = false,
  icon,
  variant = 'danger',
  fullWidth = false,
  className = '',
  ariaLabel,
}) => {
  const reduced = usePrefersReducedMotion();
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [hint, setHint] = useState(false);
  const [confirmedFlash, setConfirmedFlash] = useState(false);

  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);
  const hintTimerRef = useRef<number | null>(null);
  const firedRef = useRef(false);

  const clearAnim = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearAnim();
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    };
  }, [clearAnim]);

  const cancelHold = useCallback(
    (showTapHint = false) => {
      const wasShortTap = holding && !firedRef.current && progress < 0.98;
      clearAnim();
      setHolding(false);
      setProgress(0);
      if (showTapHint && wasShortTap) {
        setHint(true);
        if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
        hintTimerRef.current = window.setTimeout(() => setHint(false), 1800);
      }
    },
    [clearAnim, holding, progress]
  );

  const startHold = useCallback(() => {
    if (disabled || holding) return;
    firedRef.current = false;
    setHint(false);
    setHolding(true);
    setProgress(0);
    startRef.current = performance.now();
    triggerHaptic('light');

    const step = (now: number) => {
      const elapsed = now - startRef.current;
      const pct = Math.min(1, elapsed / holdDurationMs);
      setProgress(pct);
      if (pct >= 1) {
        clearAnim();
        firedRef.current = true;
        setHolding(false);
        setProgress(1);
        setConfirmedFlash(true);
        triggerHaptic('medium');
        Promise.resolve(onConfirm()).finally(() => {
          window.setTimeout(() => {
            setConfirmedFlash(false);
            setProgress(0);
            firedRef.current = false;
          }, 260);
        });
        return;
      }
      rafRef.current = window.requestAnimationFrame(step);
    };

    rafRef.current = window.requestAnimationFrame(step);
  }, [clearAnim, disabled, holdDurationMs, holding, onConfirm]);

  const palette =
    variant === 'danger'
      ? {
          bg: 'rgba(185, 28, 28, 0.08)',
          fill: '#B91C1C',
          text: '#B91C1C',
          activeText: '#FFFFFF',
          border: 'rgba(185, 28, 28, 0.28)',
        }
      : variant === 'primary'
        ? {
            bg: 'color-mix(in srgb, var(--primary) 10%, transparent)',
            fill: 'var(--primary)',
            text: 'var(--primary)',
            activeText: 'var(--on-primary)',
            border: 'color-mix(in srgb, var(--primary) 30%, transparent)',
          }
        : {
            bg: 'var(--card)',
            fill: 'var(--text)',
            text: 'var(--text)',
            activeText: 'var(--bg)',
            border: 'var(--border)',
          };

  const displayLabel = confirmedFlash
    ? 'Confirmed'
    : holding
      ? holdingLabel
      : hint
        ? hintLabel
        : label;

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel || `${label}. Press and hold to confirm.`}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        startHold();
      }}
      onPointerUp={() => cancelHold(true)}
      onPointerCancel={() => cancelHold(false)}
      onPointerLeave={() => cancelHold(false)}
      onBlur={() => cancelHold(false)}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault();
          startHold();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          cancelHold(true);
        }
      }}
      className={`relative overflow-hidden select-none touch-none min-h-[48px] px-4 rounded-xl border font-medium text-[14px] inline-flex items-center justify-center gap-2 transition-transform cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
        holding && !reduced ? 'scale-[0.985]' : 'scale-100'
      } ${fullWidth ? 'w-full' : ''} ${className}`}
      style={{
        backgroundColor: palette.bg,
        borderColor: holding || confirmedFlash ? palette.fill : palette.border,
        color: progress > 0.52 || confirmedFlash ? palette.activeText : palette.text,
        WebkitUserSelect: 'none',
        userSelect: 'none',
      }}
    >
      <span
        aria-hidden="true"
        className="absolute inset-0 origin-left pointer-events-none"
        style={{
          backgroundColor: palette.fill,
          transform: `scaleX(${progress})`,
          transition: holding ? 'none' : 'transform 180ms cubic-bezier(0.22,1,0.36,1)',
        }}
      />
      <span className="relative z-10 inline-flex items-center gap-2">
        {icon}
        <span>{displayLabel}</span>
      </span>
    </button>
  );
};

export default HoldToConfirmButton;
