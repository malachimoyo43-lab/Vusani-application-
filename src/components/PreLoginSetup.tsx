import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import welcomeHeroImg from '../assets/images/welcome_3d_hero_1797782637636.jpg';
import {
  AppFeatureId,
  getSettings,
  markInitialSetupCompleted,
  VusaniThemeConfig,
} from '../lib/settings.ts';
import { AppIcon } from './AppIcon.tsx';
import { Welcome3DLayout } from './GraphicsLayout.tsx';
import { PickFeaturesScreen } from './PickFeaturesScreen.tsx';
import { ThemePickerStep } from './ThemePickerStep.tsx';

export interface PreLoginSetupProps {
  onComplete: () => void;
}

export const PreLoginSetup: React.FC<PreLoginSetupProps> = ({ onComplete }) => {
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

  if (step === 'welcome') {
    return (
      <Welcome3DLayout
        imageSrc={welcomeHeroImg}
        imageAlt="Vusani workspace floating 3D dashboard preview"
        ring={
          <div className="relative w-full h-full flex items-center justify-center">
            <div className="w-full h-full rounded-full border-2 border-dashed border-white/45" />
            <div className="absolute inset-6 rounded-full border border-white/25" />
            <span className="absolute -top-2 left-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-[#facc15] shadow-lg" />
            <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white shadow-lg" />
          </div>
        }
        top={
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <AppIcon size={36} variant="dark" />
              <span className="font-display text-xl font-bold text-white drop-shadow-sm">
                Vusani
              </span>
            </div>
            <div className="flex items-center gap-x-2 text-[11px] sm:text-xs text-white/90 font-medium whitespace-nowrap">
              <span className="font-bold text-white">1 Welcome</span>
              <span className="opacity-55">·</span>
              <span className="opacity-70">2 Features</span>
              <span className="opacity-55">·</span>
              <span className="opacity-70">3 Theme</span>
            </div>
          </div>
        }
        bottom={
          <div className="text-center space-y-4">
            <div className="space-y-2 max-w-md mx-auto">
              <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white drop-shadow-sm">
                Welcome
              </h1>
              <p className="text-sm sm:text-base text-white/90 leading-relaxed">
                Pick the tools you want from 12 features and choose 1 of 4 colour themes before signing in.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep('features')}
              className="w-full sm:w-auto min-w-[230px] min-h-[52px] px-8 rounded-full bg-[#111] hover:bg-black text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xl transition-transform active:scale-95"
            >
              Get Started
              <ArrowRight className="w-4 h-4" />
            </button>
            <p className="text-[11px] text-white/80">
              Only your chosen features will appear. You can edit them anytime in Settings.
            </p>
          </div>
        }
      />
    );
  }

  return (
    <div className="min-h-dvh overflow-x-clip bg-[#F7F7F0] dark:bg-[#0D1310] text-[#171C19] dark:text-[#F7F7F0] flex flex-col items-center justify-center p-3.5 sm:p-6">
      <div className="w-full max-w-2xl rounded-3xl bg-white dark:bg-[#171C19] border border-black/10 dark:border-white/10 p-4 sm:p-8 shadow-xl space-y-5 sm:space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-black/10 dark:border-white/10 pb-3.5 sm:pb-4">
          <div className="flex items-center gap-2.5">
            <AppIcon size={32} />
            <span className="font-display text-lg font-bold text-[#092A1A] dark:text-[#B7F36B]">
              Vusani
            </span>
          </div>
          <div className="flex items-center gap-x-2 text-[11px] sm:text-xs whitespace-nowrap">
            <span className="opacity-45">1 Welcome</span>
            <span className="opacity-30">·</span>
            <span className={step === 'features' ? 'font-bold text-[#0F5F2F] dark:text-[#B7F36B]' : 'opacity-45'}>
              2 Features
            </span>
            <span className="opacity-30">·</span>
            <span className={step === 'theme' ? 'font-bold text-[#0F5F2F] dark:text-[#B7F36B]' : 'opacity-45'}>
              3 Theme
            </span>
          </div>
        </div>

        {step === 'features' && (
          <PickFeaturesScreen
            initialPicked={pickedIds}
            onBack={() => setStep('welcome')}
            onNext={handleFeaturesNext}
            submitLabel="Continue to Theme"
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
            finishLabel="Continue to Sign In"
          />
        )}
      </div>
    </div>
  );
};
