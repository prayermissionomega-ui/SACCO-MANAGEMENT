import React, { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        aria-label="Install SACCO Ledger Pro"
        title="Install SACCO Ledger Pro"
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Install App</span>
        <span className="sm:hidden">Install</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        aria-label="View app installation instructions"
        title="Install SACCO Ledger Pro"
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-emerald-200 text-emerald-800 bg-emerald-50/70 rounded-xl hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
      >
        <Smartphone className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Install App</span>
        <span className="sm:hidden">App</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              Install SACCO Ledger Pro on Mobile or Desktop
            </h3>
            {isIOS ? (
              <div className="text-sm text-slate-600 space-y-2">
                <p>
                  On <strong>iPhone or iPad (Safari)</strong>, tap the <strong>Share</strong> button at the bottom of the screen, then choose <strong>Add to Home Screen</strong>.
                </p>
                <p>
                  It will open full-screen like a native mobile app with offline savings support.
                </p>
              </div>
            ) : (
              <div className="text-sm text-slate-600 space-y-3">
                <p>
                  <strong>Android (Chrome / Edge):</strong> Tap the browser menu (three dots) and choose <strong>Add to Home screen</strong> or <strong>Install app</strong>.
                </p>
                <p>
                  <strong>iPhone / iPad (Safari):</strong> Tap <strong>Share</strong> and choose <strong>Add to Home Screen</strong>.
                </p>
                <p>
                  <strong>Windows Desktop (Edge / Chrome):</strong> Click the install icon in the address bar and select <strong>Install SACCO Ledger Pro</strong>.
                </p>
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 transition-colors min-h-[40px]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
