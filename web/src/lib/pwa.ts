/**
 * PWA glue: service-worker registration with an update prompt, the install
 * prompt (`beforeinstallprompt`) and an online/offline signal.
 */

import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { toast } from '../components/toast';
import { translate } from './i18n';

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

let deferred: InstallPromptEvent | null = null;
let online = typeof navigator === 'undefined' ? true : navigator.onLine;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const isStandalone = (): boolean =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true);

export function initPwa(): void {
  if (typeof window === 'undefined') return;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    emit();
    toast(translate('NetScope installed'), 'good');
  });
  window.addEventListener('online', () => {
    online = true;
    emit();
  });
  window.addEventListener('offline', () => {
    online = false;
    emit();
  });

  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const loadedAt = Date.now();
  let pending = false;
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      // A new deploy is waiting. Apply it straight away when nobody can be
      // interrupted (just opened, or the tab is in the background); otherwise
      // offer a reload and apply it the next time the tab is hidden.
      if (Date.now() - loadedAt < 20000 || document.visibilityState === 'hidden') {
        void updateSW(true);
        return;
      }
      pending = true;
      toast(translate('A new version of NetScope is available.'), 'info', {
        sticky: true,
        action: { label: translate('Reload'), run: () => void updateSW(true) },
      });
    },
    onOfflineReady() {
      toast(translate('NetScope is ready to work offline.'), 'good');
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      // Check for a new deploy every 15 minutes and whenever the tab comes back.
      window.setInterval(() => void registration.update(), 15 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void registration.update();
        else if (pending) void updateSW(true);
      });
    },
  });
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const event = deferred;
  deferred = null;
  emit();
  await event.prompt();
  const choice = await event.userChoice;
  return choice.outcome === 'accepted';
}

export const useCanInstall = (): boolean => useSyncExternalStore(subscribe, () => deferred !== null, () => false);
export const useOnline = (): boolean => useSyncExternalStore(subscribe, () => online, () => true);
