import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import {
  AppFeatureId,
  getSettings,
  markInitialSetupCompleted,
  VusaniThemeConfig,
} from '../lib/settings.ts';
import { useTheme } from '../context/ThemeContext.tsx';
import { MOTION, useKeyboardState, usePrefersReducedMotion } from '../lib/motion.ts';
import { DuetWaveHeader } from './DuetWaveHeader.tsx';
import { PickFeaturesScreen } from './PickFeaturesScreen.tsx';
import { ThemePickerStep } from './ThemePickerStep.tsx';
import { PrimaryButton } from './DesignSystem.tsx';

export interface PreLoginSetupProps {
  onComplete: () => void;
}

export const PreLoginSetup: React.FC<PreLoginSetupProps> = ({ onComplete }) => {
  const { isDark } = useTheme();
  const keyboard = useKeyboardState();
  const reduced = usePrefersReducedMotion();

  const [step, setStep] = useState<'welcome' | 'features' | 'theme'>('welcome');
  const [pickedIds, setPickedIds] = useState<AppFeatureId[]>([]);
  const [draftTheme, setDraftTheme] = useState<VusaniThemeConfig | null>(null);
  const [draftDarkMode, setDraftDarkMode] = useState<boolean>(() => getSettings().darkMode);

  const handleFeaturesNext = (ids: AppFeatureId[]) => {
    setPickedIds(ids);
    setStep('theme');
  };

  const handleThemeFinish = (theme: VusaniThemeConfig, darkMode: boolean) => {
    markInitialSetupCompleted(pickedIds, theme, darkMode);
    onComplete();
  };

  const activeStep = step === 'welcome' ? 0 : step === 'features' ? 1 : 2;
  const sheetBg = isDark ? '#141916' : '#FFFFFF';
  const sheetText = isDark ? '#F7F7F0' : '#171C19';
  const mutedText = isDark ? 'rgba(247,247,240,0.68)' : '#64748B';

  return (
    <div
      className="min-h-dvh flex flex-col overflow-x-clip"
      style={{ backgroundColor: sheetBg, color: sheetText }}
    >
      <DuetWaveHeader
        totalSteps={3}
        activeStep={activeStep}
        compact={step !== 'welcome' || keyboard.open}
        title={
          step === 'welcome'
            ? 'Welcome to Vusani'
            : step === 'features'
              ? 'Pick your tools'
              : 'Choose your look'
        }
        subtitle={
          step === 'welcome'
            ? 'Your business friend for selling, saving and growing in Zimbabwe.'
            : step === 'features'
              ? 'Only the tools you pick appear on your home screen.'
              : 'Preview a colour theme live across your workspace.'
        }
      />

      <motion.div
        key={step}
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24 }}
        animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
        transition={{
          duration: reduced ? MOTION.reduced : MOTION.sheetEnter,
          ease: MOTION.easing,
        }}
        className="relative z-20 flex-1 -mt-6 rounded-t-[32px] px-6 pt-6 pb-8 overflow-y-auto"
        style={{ backgroundColor: sheetBg }}
      >
        <div className="max-w-lg mx-auto">
          {step === 'welcome' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <p className="text-[15px] font-semibold" style={{ color: sheetText }}>
                  Set up in two quick steps
                </p>
                <p className="text-[13px] leading-relaxed" style={{ color: mutedText }}>
                  Choose the tools you need and pick a theme. You can change everything later in Settings.
                </p>
              </div>

              <PrimaryButton
                fullWidth
                height={56}
                onClick={() => setStep('features')}
                className="rounded-full"
              >
                Get Started
                <ArrowRight className="w-4 h-4" />
              </PrimaryButton>
            </div>
          )}

          {step === 'features' && (
            <PickFeaturesScreen
              initialPicked={pickedIds}
              onBack={() => setStep('welcome')}
              onNext={handleFeaturesNext}
              submitLabel="Continue"
            />
          )}

          {step === 'theme' && (
            <ThemePickerStep
              pickedFeatureIds={pickedIds}
              initialTheme={draftTheme}
              initialDarkMode={draftDarkMode}
              requireSelection
              onDraftChange={(t, d) => {
                setDraftTheme(t);
                setDraftDarkMode(d);
              }}
              onBack={() => setStep('features')}
              onFinish={handleThemeFinish}
              finishLabel="Continue"
            />
          )}
        </div>
      </motion.div>
    </div>
  );
};
