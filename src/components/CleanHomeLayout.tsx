import React, { ReactNode } from 'react';
import { motion } from 'motion/react';
import { useTheme } from '../context/ThemeContext.tsx';
import { MOTION } from '../lib/motion.ts';

export interface CleanHomeLayoutProps {
  logo?: ReactNode;
  avatar?: ReactNode;
  graphic?: ReactNode;
  graphicSrc?: string;
  graphicAlt?: string;
  small?: ReactNode;
  title?: ReactNode;
  button?: ReactNode;
  onButtonPress?: () => void;
  bottomBar?: ReactNode;
  secondaryAction?: ReactNode;
  className?: string;
}

export const cleanText = {
  small: 'text-base sm:text-[20px] leading-snug mb-2 sm:mb-2.5',
  title:
    'font-display text-[40px] leading-[44px] sm:text-[56px] sm:leading-[60px] lg:text-[64px] lg:leading-[68px] font-bold tracking-[-0.03em]',
  button: 'text-[16px] font-semibold',
  avatar: 'text-base font-semibold',
};

export default function CleanHomeLayout({
  logo,
  avatar,
  graphic,
  graphicSrc,
  graphicAlt = 'Floating 3D artwork',
  small,
  title,
  button,
  onButtonPress,
  bottomBar,
  secondaryAction,
  className = '',
}: CleanHomeLayoutProps) {
  const { theme: c } = useTheme();

  return (
    <section
      className={`relative w-full min-h-[calc(100dvh-11rem)] sm:min-h-[500px] lg:min-h-[560px] flex flex-col justify-between px-1 sm:px-3 lg:px-4 pt-2 sm:pt-4 pb-6 sm:pb-8 overflow-x-clip ${className}`}
    >
      {(logo || avatar) && (
        <div className="flex items-center justify-between gap-3">
          <div className="shrink-0">{logo}</div>
          <div className="shrink-0">{avatar}</div>
        </div>
      )}

      <div className="flex-1 flex flex-col justify-center py-8 sm:py-10 lg:py-12">
        {(graphic || graphicSrc) && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: MOTION.enter, ease: MOTION.easing }}
            className="self-end mr-1 sm:mr-4 lg:mr-8 -mb-2 sm:-mb-4 w-[112px] h-[112px] sm:w-[144px] sm:h-[144px] lg:w-[170px] lg:h-[170px] flex items-center justify-center shrink-0"
          >
            {graphic ? (
              graphic
            ) : (
              <img
                src={graphicSrc}
                alt={graphicAlt}
                className="w-full h-full object-contain select-none mix-blend-multiply dark:mix-blend-normal dark:rounded-3xl"
              />
            )}
          </motion.div>
        )}

        <div className="max-w-3xl">
          {small && <div style={{ color: c.grey }}>{small}</div>}
          {title && <div style={{ color: c.text }}>{title}</div>}

          {(button || secondaryAction) && (
            <div className="mt-7 sm:mt-8 flex flex-wrap items-center gap-3">
              {button && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  whileHover={{ y: -2 }}
                  onClick={onButtonPress}
                  style={{ backgroundColor: c.primary, color: c.onPrimary }}
                  className="inline-flex items-center justify-center gap-2 h-[54px] px-7 rounded-[27px] shadow-[0_6px_18px_rgba(0,0,0,0.14)] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  {button}
                </motion.button>
              )}
              {secondaryAction}
            </div>
          )}
        </div>
      </div>

      {bottomBar && <div className="pt-2">{bottomBar}</div>}
    </section>
  );
}

export function LogoLayout({
  imageSrc,
  imageAlt = 'Vusani logo',
  children,
}: {
  imageSrc?: string;
  imageAlt?: string;
  children?: ReactNode;
}) {
  const { theme: c } = useTheme();
  return (
    <div
      style={{ backgroundColor: c.card, borderColor: c.line }}
      className="w-12 h-12 rounded-[14px] overflow-hidden flex items-center justify-center border"
    >
      {imageSrc ? (
        <img src={imageSrc} alt={imageAlt} className="w-full h-full object-contain" />
      ) : (
        children
      )}
    </div>
  );
}

export function AvatarLayout({
  children,
  onPress,
  label = 'Open profile',
}: {
  children?: ReactNode;
  onPress?: () => void;
  label?: string;
}) {
  const { theme: c } = useTheme();
  return (
    <button
      type="button"
      onClick={onPress}
      aria-label={label}
      style={{ backgroundColor: c.card, borderColor: c.line, color: c.grey }}
      className="w-12 h-12 rounded-full border flex items-center justify-center transition-transform active:scale-95 hover:opacity-85 cursor-pointer"
    >
      {children}
    </button>
  );
}

export function BottomBarLayout({ children }: { children?: ReactNode }) {
  return (
    <div className="w-full flex justify-center">
      <nav
        className="inline-flex max-w-full items-center justify-around gap-3 sm:gap-6 px-5 sm:px-7 py-3 sm:py-3.5 rounded-full backdrop-blur-2xl border shadow-[0_6px_20px_rgba(0,0,0,0.08)] overflow-x-auto no-scrollbar"
        style={{ backgroundColor: 'color-mix(in srgb, var(--card) 82%, transparent)', borderColor: 'var(--border)' }}
      >
        {children}
      </nav>
    </div>
  );
}

export function BarItemLayout({
  children,
  active,
  onPress,
  label,
}: {
  children?: ReactNode;
  active?: boolean;
  onPress?: () => void;
  label?: string;
}) {
  const { theme: c } = useTheme();
  return (
    <button
      type="button"
      onClick={onPress}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      style={{ color: active ? c.primary : c.grey }}
      className="p-1.5 flex flex-col items-center gap-1 transition-opacity hover:opacity-80 shrink-0 cursor-pointer"
    >
      {children}
      {active && (
        <span
          className="w-1 h-1 rounded-full"
          style={{ backgroundColor: c.primary }}
        />
      )}
    </button>
  );
}
