import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useOnlineDiagnostics } from '../lib/online.ts';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches) ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return { isInstallable: !!deferredPrompt, isInstalled, isIOS, install };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        onClick={install}
        className={`inline-flex items-center gap-2 rounded-lg border border-[#0F5F2F]/25 dark:border-[#B7F36B]/30 bg-[#0F5F2F]/10 dark:bg-[#B7F36B]/15 text-[#0F5F2F] dark:text-[#B7F36B] font-medium whitespace-nowrap shrink-0 transition-colors hover:bg-[#0F5F2F]/15 ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'
        }`}
      >
        <Download className="w-4 h-4" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-2 rounded-lg border border-black/15 dark:border-white/20 px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 hover:bg-black/5 dark:hover:bg-white/5"
        >
          <Download className="w-3.5 h-3.5" />
          Install on iOS
        </button>
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#171C19] p-6 border border-black/10 dark:border-white/10">
              <h3 className="text-lg font-semibold font-display">Install Vusani on iOS</h3>
              <p className="mt-2 text-sm text-[#171C19]/75 dark:text-[#F7F7F0]/75 leading-relaxed">
                1. Tap the <strong>Share</strong> icon in Safari.<br />
                2. Scroll down and select <strong>Add to Home Screen</strong>.
              </p>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-lg bg-[#0F5F2F] py-2.5 text-sm font-medium text-white"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{ inline?: boolean }> = ({ inline = false }) => {
  const { diag, checking, recheck } = useOnlineDiagnostics();
  const [dismissed, setDismissed] = useState(false);

  if (diag.mode === 'online' || dismissed) return null;

  if (inline) {
    return (
      <button
        type="button"
        onClick={() => recheck()}
        title="Tap to check internet & sync"
        className="inline-flex items-center gap-1 rounded-full bg-[#0F5F2F]/10 dark:bg-[#B7F36B]/15 text-[#0F5F2F] dark:text-[#B7F36B] border border-[#0F5F2F]/20 px-2.5 py-1 text-[10px] font-semibold whitespace-nowrap shrink-0"
      >
        {checking ? (
          <RefreshCw className="w-3 h-3 animate-spin" />
        ) : diag.hasInternet ? (
          <Wifi className="w-3 h-3 text-amber-600" />
        ) : (
          <WifiOff className="w-3 h-3 opacity-75" />
        )}
        <span className="hidden xs:inline">{diag.hasInternet ? 'Local Sync' : 'Offline'}</span>
      </button>
    );
  }

  return (
    <div className="fixed bottom-24 md:bottom-4 left-4 z-30 flex items-center gap-1.5 rounded-full bg-white/95 dark:bg-[#171C19]/95 text-[#171C19] dark:text-[#F7F7F0] border border-black/10 dark:border-white/15 px-3 py-1 text-[11px] font-semibold shadow-md backdrop-blur-md">
      <button
        type="button"
        onClick={() => recheck()}
        className="inline-flex items-center gap-1.5 hover:opacity-80"
        title="Tap to recheck connection"
      >
        {checking ? (
          <RefreshCw className="w-3 h-3 animate-spin" />
        ) : diag.hasInternet ? (
          <Wifi className="w-3 h-3 text-amber-600" />
        ) : (
          <WifiOff className="w-3 h-3 opacity-75" />
        )}
        <span>{diag.label}</span>
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Hide status"
        className="ml-1 opacity-55 hover:opacity-100 px-1"
      >
        ×
      </button>
    </div>
  );
};
