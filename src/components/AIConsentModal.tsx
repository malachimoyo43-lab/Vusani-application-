import React from 'react';
import { ShieldCheck, Sparkles, X } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import { LAYERS } from '../lib/motion.ts';
import { GhostButton, PrimaryButton } from './DesignSystem.tsx';

export const AI_CONSENT_KEY = 'vusani_ai_consent_v1';

export function hasAiConsent(): boolean {
  try {
    return Boolean(window.localStorage.getItem(AI_CONSENT_KEY));
  } catch {
    return false;
  }
}

export function grantAiConsent(): void {
  try {
    window.localStorage.setItem(
      AI_CONSENT_KEY,
      JSON.stringify({ accepted: true, timestamp: new Date().toISOString() })
    );
  } catch {
    // ignore storage errors
  }
}

export function revokeAiConsent(): void {
  try {
    window.localStorage.removeItem(AI_CONSENT_KEY);
  } catch {
    // ignore
  }
}

interface AIConsentModalProps {
  open: boolean;
  onAccept: () => void;
  onDecline: () => void;
  featureLabel?: string;
}

/**
 * First-use AI data consent dialog required for Play Store / App Store transparency.
 * Explains what is sent to the AI processor before the first chat, voice, or photo call.
 */
export const AIConsentModal: React.FC<AIConsentModalProps> = ({
  open,
  onAccept,
  onDecline,
  featureLabel = 'AI Assistant & Voice Partner',
}) => {
  const { theme: c, isDark } = useTheme();
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      style={{ zIndex: LAYERS.modal }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-consent-title"
    >
      <div
        className="w-full max-w-md rounded-[24px] p-5 border space-y-4 shadow-xl"
        style={{
          backgroundColor: isDark ? c.card : '#FFFFFF',
          borderColor: isDark ? c.line : '#E8EDE9',
          color: c.text,
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0"
              style={{ backgroundColor: `${c.primary}1A`, color: c.primary }}
            >
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 id="ai-consent-title" className="text-[17px] font-bold leading-snug">
                AI Privacy Permission
              </h2>
              <p className="text-[12px]" style={{ color: c.grey }}>
                Before using {featureLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDecline}
            aria-label="Decline AI permission"
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-black/5 cursor-pointer"
            style={{ color: c.grey }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className="rounded-[16px] p-3.5 text-[13px] leading-relaxed space-y-2 border"
          style={{
            backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F7FAF8',
            borderColor: isDark ? c.line : '#E8EDE9',
            color: c.text,
          }}
        >
          <p className="flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" style={{ color: c.primary }} />
            <span>
              Your message, optional voice transcript, or attached photo is sent securely to our server and AI provider solely to generate your reply.
            </span>
          </p>
          <p className="text-[12px]" style={{ color: c.grey }}>
            Do not share PINs, passwords, or national ID numbers. You can revoke this consent anytime in Settings &gt; Legal &amp; Privacy.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <PrimaryButton
            fullWidth
            onClick={() => {
              grantAiConsent();
              onAccept();
            }}
          >
            Agree &amp; Continue
          </PrimaryButton>
          <GhostButton onClick={onDecline}>Not Now</GhostButton>
        </div>
      </div>
    </div>
  );
};
