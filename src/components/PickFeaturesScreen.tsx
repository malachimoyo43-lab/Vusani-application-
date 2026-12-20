import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { APP_FEATURES, AppFeatureId } from '../lib/settings.ts';
import { FEATURE_3D_IMAGES } from './feature3DAssets.ts';

export interface PickFeaturesScreenProps {
  initialPicked?: AppFeatureId[];
  onNext?: (pickedIds: AppFeatureId[]) => void;
  onChange?: (pickedIds: AppFeatureId[]) => void;
  onBack?: () => void;
  submitLabel?: string;
  embedded?: boolean;
}

export const PickFeaturesScreen: React.FC<PickFeaturesScreenProps> = ({
  initialPicked = [],
  onNext,
  onChange,
  onBack,
  submitLabel = 'Continue',
  embedded = false,
}) => {
  const [picked, setPicked] = useState<AppFeatureId[]>(initialPicked);
  const [validationMsg, setValidationMsg] = useState('');

  useEffect(() => {
    setPicked(initialPicked);
  }, [initialPicked]);

  const commit = (next: AppFeatureId[]) => {
    setPicked(next);
    if (next.length >= 1) setValidationMsg('');
    if (embedded && onChange) {
      if (next.length >= 1) {
        onChange(next);
      } else {
        setValidationMsg('Keep at least 1 feature selected for your Home screen.');
      }
    }
  };

  const toggle = (id: AppFeatureId) => {
    const next = picked.includes(id)
      ? picked.filter((item) => item !== id)
      : [...picked, id]; // No limit
    commit(next);
  };

  const selectAll = () => {
    commit(APP_FEATURES.map((f) => f.id));
  };

  const clearAll = () => {
    if (embedded) {
      setValidationMsg('Keep at least 1 feature selected for your Home screen.');
      return;
    }
    setPicked([]);
    setValidationMsg('');
  };

  const canContinue = picked.length >= 1;

  const handleContinue = () => {
    if (!canContinue) {
      setValidationMsg('Pick at least 1 feature to continue.');
      return;
    }
    onNext?.(picked);
  };

  return (
    <div className={embedded ? 'space-y-3' : 'space-y-4'}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3
            className={
              embedded
                ? 'text-sm font-bold text-[#171C19] dark:text-[#F7F7F0]'
                : 'font-display text-xl sm:text-2xl font-bold text-[#171C19] dark:text-[#F7F7F0]'
            }
          >
            Choose your Home screen features
          </h3>
          <p className="text-xs text-[#171C19]/65 dark:text-[#F7F7F0]/65 mt-0.5">
            Only the features you pick will appear in the app. Pick at least 1 — you can edit this anytime in Settings.
          </p>
        </div>
        <span className="shrink-0 text-xs font-bold tabular-nums text-[#0F5F2F] dark:text-[#B7F36B] pt-0.5">
          {picked.length} of {APP_FEATURES.length}
        </span>
      </div>

      <div className="flex items-center justify-end gap-3 text-xs">
        <button
          type="button"
          onClick={selectAll}
          className="font-semibold text-[#0F5F2F] dark:text-[#B7F36B] hover:underline"
        >
          Select all 12
        </button>
        {!embedded && (
          <button
            type="button"
            onClick={clearAll}
            disabled={picked.length === 0}
            className="font-semibold text-[#171C19]/60 dark:text-[#F7F7F0]/60 hover:text-[#171C19] dark:hover:text-white disabled:opacity-40"
          >
            Clear
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 sm:gap-3">
        {APP_FEATURES.map((feature) => {
          const isPicked = picked.includes(feature.id);
          return (
            <button
              key={feature.id}
              type="button"
              onClick={() => toggle(feature.id)}
              aria-pressed={isPicked}
              className={`relative min-h-[92px] sm:min-h-[100px] rounded-2xl border-2 p-2.5 sm:p-3 flex flex-col items-center justify-center gap-1.5 text-center transition-all active:scale-[0.97] ${
                isPicked
                  ? 'border-[#0F5F2F] dark:border-[#B7F36B] bg-[#0F5F2F]/10 dark:bg-[#B7F36B]/15 text-[#092A1A] dark:text-[#F7F7F0]'
                  : 'border-black/10 dark:border-white/10 bg-[#F7F7F0] dark:bg-[#0D1310] text-[#171C19] dark:text-[#F7F7F0]/85 hover:border-black/25 dark:hover:border-white/25'
              }`}
            >
              {isPicked && (
                <span
                  aria-hidden="true"
                  className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[#0F5F2F] dark:bg-[#B7F36B] text-white dark:text-[#092A1A] flex items-center justify-center shadow-sm"
                >
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
              )}
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-white flex items-center justify-center overflow-hidden p-1 shadow-sm border border-black/5">
                <img
                  src={FEATURE_3D_IMAGES[feature.id]}
                  alt={feature.title}
                  className="w-full h-full object-contain select-none"
                />
              </div>
              <span className="text-xs font-bold leading-tight truncate max-w-full">
                {feature.title}
              </span>
              <span className="text-[10px] leading-tight opacity-65 truncate max-w-full">
                {feature.subtitle}
              </span>
            </button>
          );
        })}
      </div>

      {validationMsg && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {validationMsg}
        </p>
      )}

      {!embedded && (
        <div className="flex items-center gap-2 pt-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="min-h-[46px] px-4 rounded-2xl border border-black/15 dark:border-white/15 text-xs font-semibold text-[#171C19] dark:text-[#F7F7F0] hover:bg-black/5 dark:hover:bg-white/5"
            >
              Back
            </button>
          )}
          <button
            type="button"
            onClick={handleContinue}
            disabled={!canContinue}
            className="flex-1 min-h-[46px] rounded-2xl bg-[#0F5F2F] hover:bg-[#092A1A] text-white text-sm font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {submitLabel}
          </button>
        </div>
      )}
    </div>
  );
};
