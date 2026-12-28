(function () {
  var lastError = '';

  function showRecovery(titleText, detailText) {
    if (window.__SACCO_BOOT_OK__) return;
    var root = document.getElementById('root');
    if (!root) return;
    while (root.firstChild) root.removeChild(root.firstChild);

    var wrap = document.createElement('div');
    wrap.className = 'min-h-screen bg-slate-50 flex items-center justify-center p-6';

    var card = document.createElement('div');
    card.className = 'max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4';

    var title = document.createElement('h1');
    title.className = 'text-lg font-semibold text-slate-900';
    title.textContent = titleText;

    var body = document.createElement('p');
    body.className = 'text-sm text-slate-600 break-words';
    body.textContent = detailText;

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'px-4 py-2 text-sm font-medium bg-emerald-800 text-white rounded-lg hover:bg-emerald-900';
    btn.textContent = 'Clear Cache & Reload';
    btn.addEventListener('click', function () {
      var done = function () {
        var sep = window.location.search ? '&' : '?';
        window.location.replace(window.location.pathname + window.location.search + sep + 'fresh=' + Date.now());
      };
      var jobs = [];
      try {
        if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
          jobs.push(
            navigator.serviceWorker.getRegistrations().then(function (regs) {
              return Promise.all(regs.map(function (r) { return r.unregister(); }));
            })
          );
        }
        if ('caches' in window && window.caches.keys) {
          jobs.push(
            window.caches.keys().then(function (keys) {
              return Promise.all(keys.map(function (k) { return window.caches.delete(k); }));
            })
          );
        }
      } catch (_e) {
        // Ignore storage errors
      }
      Promise.all(jobs).then(done, done);
    });

    card.appendChild(title);
    card.appendChild(body);
    card.appendChild(btn);
    wrap.appendChild(card);
    root.appendChild(wrap);
  }

  window.addEventListener(
    'error',
    function (event) {
      if (window.__SACCO_BOOT_OK__) return;
      var msg = event && event.message ? event.message : '';
      var src = event && event.target && (event.target.src || event.target.href) ? (event.target.src || event.target.href) : '';
      if (msg) {
        lastError = msg;
      } else if (src) {
        lastError = 'Failed to load resource: ' + src;
      }
      if (lastError) {
        showRecovery('Unable to Load SACCO Ledger Pro', lastError);
      }
    },
    true
  );

  window.addEventListener('unhandledrejection', function (event) {
    if (window.__SACCO_BOOT_OK__) return;
    var r = event && event.reason;
    lastError = r && r.message ? r.message : String(r || 'Unexpected startup error.');
    showRecovery('Unable to Load SACCO Ledger Pro', lastError);
  });

  window.setTimeout(function () {
    if (!window.__SACCO_BOOT_OK__) {
      showRecovery(
        'SACCO Ledger Pro Is Taking Too Long to Load',
        lastError || 'A script did not finish loading or your browser is showing an older cached version. Clear cache and reload to try again.'
      );
    }
  }, 8000);
})();
