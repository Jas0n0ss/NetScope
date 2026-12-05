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
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      toast(translate('A new version of NetScope is available.'), 'info', {
        sticky: true,
        action: { label: translate('Reload'), run: () => void updateSW(true) },
      });
    },
    onOfflineReady() {
      toast(translate('NetScope is ready to work offline.'), 'good');
    },
    onRegisteredSW(_url, registration) {
      // Look for a new deploy every hour while the app stays open.
      if (registration) window.setInterval(() => void registration.update(), 60 * 60 * 1000);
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
