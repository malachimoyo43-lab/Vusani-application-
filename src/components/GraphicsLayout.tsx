import React, { ReactNode } from 'react';
import { motion } from 'motion/react';
import { MOTION } from '../lib/motion.ts';

// ---------- 1. 3D FLOATING CARD LAYOUT ----------

export interface Card3DLayoutProps {
  imageSrc?: string;
  imageAlt?: string;
  visual?: ReactNode;
  children?: ReactNode;
  delayMs?: number;
  onClick?: () => void;
  className?: string;
}

export function Card3DLayout({
  imageSrc,
  imageAlt = '',
  visual,
  children,
  delayMs = 0,
  onClick,
  className = '',
}: Card3DLayoutProps) {
  const duration = 3.2 + delayMs / 1000;

  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileHover={{ scale: 1.03, y: -4 }}
      whileTap={{ scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 320, damping: 22 }}
      className={`group w-full rounded-[24px] p-4 sm:p-5 border shadow-[0_6px_20px_rgba(0,0,0,0.04)] hover:shadow-[0_14px_30px_rgba(0,0,0,0.09)] hover:border-[#0F5F2F]/45 dark:hover:border-[#B7F36B]/50 text-left flex flex-col justify-between gap-4 transition-shadow ${className}`}
      style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
    >
      <div
        className="w-full aspect-square max-h-[120px] sm:max-h-[136px] rounded-2xl flex items-center justify-center overflow-hidden p-1.5"
        style={{ backgroundColor: 'var(--bg)' }}
      >
        <motion.div
          animate={{ y: [0, -6, 0], rotate: [0, 1.5, 0] }}
          transition={{
            duration,
            repeat: Infinity,
            ease: 'easeInOut',
            delay: delayMs / 1000,
          }}
          className="w-full h-full flex items-center justify-center"
        >
          {imageSrc ? (
            <img
              src={imageSrc}
              alt={imageAlt}
              className="w-full h-full object-contain select-none"
            />
          ) : (
            visual
          )}
        </motion.div>
      </div>
      <div className="w-full min-w-0">{children}</div>
    </motion.button>
  );
}

// ---------- 2. GRID LAYOUT ----------

export function GridLayout({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4 ${className}`}>
      {children}
    </div>
  );
}

// ---------- 3. WELCOME 3D LAYOUT ----------

export interface Welcome3DLayoutProps {
  imageSrc: string;
  imageAlt?: string;
  ring?: ReactNode;
  top?: ReactNode;
  bottom?: ReactNode;
  gradientClass?: string;
}

export function Welcome3DLayout({
  imageSrc,
  imageAlt = 'Vusani floating 3D showcase',
  ring,
  top,
  bottom,
  gradientClass = 'from-[#2563eb] via-[#ec4899] to-[#facc15]',
}: Welcome3DLayoutProps) {
  return (
    <div
      className={`min-h-dvh w-full bg-gradient-to-br ${gradientClass} flex flex-col justify-between p-4 sm:p-8 text-white overflow-x-clip overflow-y-auto`}
      style={{
        paddingTop: 'max(1.25rem, env(safe-area-inset-top, 1.25rem))',
        paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 1.25rem))',
      }}
    >
      <div className="w-full max-w-3xl mx-auto z-10">{top}</div>

      <div className="relative flex-1 min-h-[210px] sm:min-h-[300px] lg:min-h-[360px] flex items-center justify-center my-4 sm:my-6">
        <motion.div
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: MOTION.enter, ease: MOTION.easing }}
          className="absolute w-[210px] h-[210px] sm:w-[300px] sm:h-[300px] lg:w-[340px] lg:h-[340px] flex items-center justify-center pointer-events-none"
        >
          {ring ?? (
            <div className="w-full h-full rounded-full border-2 border-dashed border-white/40 ring-8 ring-white/10" />
          )}
        </motion.div>

        <motion.img
          src={imageSrc}
          alt={imageAlt}
          initial={{ opacity: 0, y: 12, rotate: -5 }}
          animate={{ opacity: 1, y: 0, rotate: -5 }}
          transition={{ duration: MOTION.enter, ease: MOTION.easing }}
          className="relative z-10 w-[160px] h-[210px] sm:w-[225px] sm:h-[295px] lg:w-[250px] lg:h-[330px] object-cover rounded-[28px] sm:rounded-[32px] shadow-[0_28px_60px_rgba(0,0,0,0.35)] border border-white/25 select-none"
        />
      </div>

      <div className="w-full max-w-3xl mx-auto z-10">{bottom}</div>
    </div>
  );
}
