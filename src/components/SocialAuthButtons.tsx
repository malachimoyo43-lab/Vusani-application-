import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';

export interface SocialAuthButtonsProps {
  onSuccess?: () => void;
  showDivider?: boolean;
  dividerLabel?: string;
}

type ProviderKey = 'google' | 'apple';

function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

const GoogleIcon: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
    />
  </svg>
);

const AppleIcon: React.FC<{ color: string }> = ({ color }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill={color} aria-hidden="true">
    <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
  </svg>
);

export const SocialAuthButtons: React.FC<SocialAuthButtonsProps> = ({
  onSuccess,
  showDivider = false,
  dividerLabel = 'or',
}) => {
  const { completeSocialAuth } = useAuth();
  const { isDark } = useTheme();
  const [activeProvider, setActiveProvider] = useState<ProviderKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const providerRef = useRef<ProviderKey | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      const data = event.data as { type?: string; provider?: ProviderKey; error?: string } | null;
      if (data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        const resolvedProvider = data.provider || providerRef.current || 'google';
        try {
          await completeSocialAuth(resolvedProvider);
          setActiveProvider(null);
          setError(null);
          onSuccess?.();
        } catch (err: any) {
          setActiveProvider(null);
          setError(err?.message || 'Sign-in succeeded, but loading your account failed. Please try again.');
        }
      } else if (data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setActiveProvider(null);
        setError(data.error || 'Sign-in could not be completed.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [completeSocialAuth, onSuccess]);

  const startSocialFlow = async (provider: ProviderKey) => {
    setError(null);
    setActiveProvider(provider);
    providerRef.current = provider;

    try {
      const resp = await fetch(`/api/auth/social/${provider}/url`, {
        method: 'GET',
        credentials: 'include',
      });
      const data = (await resp.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!resp.ok || !data.url) {
        setActiveProvider(null);
        setError(data.error || `${provider === 'google' ? 'Google' : 'Apple'} sign-in is unavailable right now.`);
        return;
      }

      const popup = window.open(data.url, 'vusani_oauth_popup', 'width=560,height=700');
      if (!popup) {
        setActiveProvider(null);
        setError('Please allow popups for this site to continue with social sign-in.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setActiveProvider(null);
        // Re-check session in case the browser severed window.opener
        try {
          const check = await fetch('/api/me', { credentials: 'include' });
          if (check.ok) {
            await completeSocialAuth(provider);
            setError(null);
            onSuccess?.();
          }
        } catch {
          // Ignore manual close
        }
      }, 500);
    } catch (err: any) {
      setActiveProvider(null);
      setError(err?.message || 'Unable to start social sign-in.');
    }
  };

  const borderColor = isDark ? 'rgba(255,255,255,0.16)' : '#D9E2DC';
  const btnBg = isDark ? 'rgba(255,255,255,0.06)' : '#FFFFFF';
  const btnText = isDark ? '#F7F7F0' : '#111815';
  const mutedText = isDark ? 'rgba(247,247,240,0.58)' : '#5B6760';
  const appleBtnBg = isDark ? '#FFFFFF' : '#111815';
  const appleBtnText = isDark ? '#111815' : '#FFFFFF';

  return (
    <div className="space-y-2.5">
      {showDivider && (
        <div className="flex items-center gap-3 py-1">
          <div className="h-px flex-1" style={{ backgroundColor: borderColor }} />
          <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: mutedText }}>
            {dividerLabel}
          </span>
          <div className="h-px flex-1" style={{ backgroundColor: borderColor }} />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => startSocialFlow('google')}
          disabled={activeProvider !== null}
          className="w-full h-12 px-4 rounded-full border flex items-center justify-center gap-2.5 text-[14px] font-semibold cursor-pointer transition-opacity disabled:opacity-60 hover:opacity-90"
          style={{
            backgroundColor: btnBg,
            borderColor,
            color: btnText,
          }}
        >
          {activeProvider === 'google' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <GoogleIcon />
          )}
          <span>Continue with Google</span>
        </button>

        <button
          type="button"
          onClick={() => startSocialFlow('apple')}
          disabled={activeProvider !== null}
          className="w-full h-12 px-4 rounded-full flex items-center justify-center gap-2.5 text-[14px] font-semibold cursor-pointer transition-opacity disabled:opacity-60 hover:opacity-90"
          style={{
            backgroundColor: appleBtnBg,
            color: appleBtnText,
          }}
        >
          {activeProvider === 'apple' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <AppleIcon color={appleBtnText} />
          )}
          <span>Continue with Apple</span>
        </button>
      </div>

      {error && (
        <p role="alert" className="text-[12px] text-center leading-snug pt-0.5" style={{ color: '#DC2626' }}>
          {error}
        </p>
      )}
    </div>
  );
};
