import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App.tsx';
import { applyThemeToDocument, getSettings, getThemeConfig } from './lib/settings.ts';
import './index.css';

applyThemeToDocument(getThemeConfig());
if (getSettings().darkMode) {
  document.documentElement.classList.add('dark');
} else {
  document.documentElement.classList.remove('dark');
}

createRoot(document.getElementById('root')!).render(
  <HashRouter>
    <App />
  </HashRouter>
);
