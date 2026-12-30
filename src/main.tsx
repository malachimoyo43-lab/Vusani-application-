import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App.tsx';
import {
  applyThemeToDocument,
  getSettings,
  getThemeConfig,
  resolveEffectiveDarkMode,
  syncStatusBarMeta,
} from './lib/settings.ts';
import './index.css';

// Google Maps Platform runtime quota & auth-failure listener
(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};
const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

const bootTheme = getThemeConfig();
const bootDark = resolveEffectiveDarkMode(getSettings());
applyThemeToDocument(bootTheme);
if (bootDark) {
  document.documentElement.classList.add('dark');
} else {
  document.documentElement.classList.remove('dark');
}
syncStatusBarMeta(bootDark ? bootTheme.darkBgColor || '#0D1310' : '#FFFFFF', bootDark);

createRoot(document.getElementById('root')!).render(
  <HashRouter>
    <App />
  </HashRouter>
);

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          void reg.update();
        })
        .catch(() => {});
    });
  } else {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        regs.forEach((reg) => void reg.unregister());
      })
      .catch(() => {});
  }
}
