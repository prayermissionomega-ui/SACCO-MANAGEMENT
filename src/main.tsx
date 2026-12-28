import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {resetAppCacheAndReload} from './components/ErrorBoundary.tsx';
import './index.css';

function showBootFallback(message: string) {
  const root = document.getElementById('root');
  if (!root) return;
  root.replaceChildren();
  const wrap = document.createElement('div');
  wrap.className = 'min-h-screen bg-slate-50 flex items-center justify-center p-6';
  const card = document.createElement('div');
  card.className = 'max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4';
  const title = document.createElement('h1');
  title.className = 'text-lg font-semibold text-slate-900';
  title.textContent = 'Unable to Start SACCO Ledger Pro';
  const body = document.createElement('p');
  body.className = 'text-sm text-slate-600';
  body.textContent = message;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'px-4 py-2 text-sm font-medium bg-emerald-800 text-white rounded-lg hover:bg-emerald-900';
  btn.textContent = 'Clear Cache & Reload';
  btn.addEventListener('click', () => {
    void resetAppCacheAndReload();
  });
  card.append(title, body, btn);
  wrap.append(card);
  root.append(wrap);
}

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const key = 'sacco_preload_reload_once';
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1');
      void resetAppCacheAndReload();
      return;
    }
  } catch {
    // Storage unavailable; fall back to manual recovery UI
  }
  showBootFallback('A newer version of the app was loaded. Please clear cache and reload to continue.');
});

const rootEl = document.getElementById('root');
if (rootEl) {
  try {
    createRoot(rootEl).render(<App />);
  } catch (err) {
    showBootFallback(
      err instanceof Error
        ? err.message
        : 'An unexpected error prevented the app from loading.'
    );
  }
}
