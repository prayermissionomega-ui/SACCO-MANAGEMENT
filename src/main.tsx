import './index.css';

async function resetCacheAndReload(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // Ignore cleanup errors and still reload
  }
  window.location.reload();
}

let appMounted = false;

function showBootFallback(titleText: string, message: string) {
  const root = document.getElementById('root');
  if (!root) return;
  root.replaceChildren();
  const wrap = document.createElement('div');
  wrap.className = 'min-h-screen bg-slate-50 flex items-center justify-center p-6';
  const card = document.createElement('div');
  card.className = 'max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4';
  const title = document.createElement('h1');
  title.className = 'text-lg font-semibold text-slate-900';
  title.textContent = titleText;
  const body = document.createElement('p');
  body.className = 'text-sm text-slate-600 break-words';
  body.textContent = message;
  const actions = document.createElement('div');
  actions.className = 'flex flex-wrap gap-3';
  const reloadBtn = document.createElement('button');
  reloadBtn.type = 'button';
  reloadBtn.className = 'px-4 py-2 text-sm font-medium bg-emerald-800 text-white rounded-lg hover:bg-emerald-900';
  reloadBtn.textContent = 'Clear Cache & Reload';
  reloadBtn.addEventListener('click', () => {
    void resetCacheAndReload();
  });
  actions.append(reloadBtn);
  card.append(title, body, actions);
  wrap.append(card);
  root.append(wrap);
}

window.addEventListener('error', (event) => {
  if (!appMounted) {
    showBootFallback(
      'Unable to Start SACCO Ledger Pro',
      event.message || 'A script error stopped the app from loading.'
    );
  }
});

window.addEventListener('unhandledrejection', (event) => {
  if (!appMounted) {
    const reason = event.reason instanceof Error ? event.reason.message : String(event.reason || 'Unexpected startup error.');
    showBootFallback('Unable to Start SACCO Ledger Pro', reason);
  }
});

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const key = 'sacco_preload_reload_once';
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1');
      void resetCacheAndReload();
      return;
    }
  } catch {
    // Storage unavailable; fall back to manual recovery UI
  }
  showBootFallback(
    'Update Available',
    'A newer version of the app is ready. Clear cache and reload to continue.'
  );
});

declare global {
  interface Window {
    __SACCO_BOOT_OK__?: boolean;
  }
}

async function boot() {
  const rootEl = document.getElementById('root');
  if (!rootEl) return;
  try {
    const [{ createRoot }, { default: App }] = await Promise.all([
      import('react-dom/client'),
      import('./App.tsx'),
    ]);
    try {
      sessionStorage.removeItem('sacco_preload_reload_once');
    } catch {
      // Ignore storage errors
    }
    createRoot(rootEl).render(<App />);
    appMounted = true;
    window.__SACCO_BOOT_OK__ = true;
  } catch (err) {
    showBootFallback(
      'Unable to Start SACCO Ledger Pro',
      err instanceof Error
        ? err.message
        : 'An unexpected error prevented the app from loading.'
    );
  }
}

void boot();
