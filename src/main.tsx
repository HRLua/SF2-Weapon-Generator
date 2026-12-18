import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { LanguageProvider } from './lib/i18n';
import './index.css';

declare global {
  interface Window {
    __SHADOW_FORGE_CLEAN_TEMPLATE__?: string;
  }
}

if (typeof document !== 'undefined' && !window.__SHADOW_FORGE_CLEAN_TEMPLATE__) {
  window.__SHADOW_FORGE_CLEAN_TEMPLATE__ = `<!doctype html>\n${document.documentElement.outerHTML}`;
}

createRoot(document.getElementById('root')!).render(
  <LanguageProvider>
    <App />
  </LanguageProvider>
);
