/// <reference types="vite/client" />
import './standalone/install';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { AccountGate } from './components/AccountGate';
import { isStandalone } from './standalone/bridge';
import { bindAccountFetch, setProfile, type Profile } from './storage/profile';
import './index.css';

// Dev hygiene: unregister any stale PWA Service Workers so old cached layout/CSS bundles
// never shadow live development edits or re-introduce left-edge viewport clipping.
if (import.meta.env.DEV && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  void navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      for (const r of regs) {
        void r.unregister();
      }
    })
    .catch(() => {});
}

const root = ReactDOM.createRoot(document.getElementById('root')!);
async function start() {
  if (isStandalone()) {
    const { default: App } = await import('./App');
    root.render(<React.StrictMode><App /></React.StrictMode>);
    return;
  }
  try {
    const response = await fetch('/api/account/session', { cache: 'no-store' });
    if (!response.ok) throw new Error('Unable to read session');
    const state = await response.json() as { account: Profile | null; canAuthenticate: boolean };
    if (state.account && state.canAuthenticate) {
      setProfile(state.account);
      bindAccountFetch(state.account);
      const { default: App } = await import('./App');
      root.render(<React.StrictMode><App /></React.StrictMode>);
    } else {
      root.render(<AccountGate canAuthenticate={state.canAuthenticate} />);
    }
  } catch {
    root.render(<AccountGate canAuthenticate={false} unavailable />);
  }
}
void start();
