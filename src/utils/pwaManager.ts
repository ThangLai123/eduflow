// ==============================================================================
// EduFlow V2 – PWA Lifecycle, Install Prompt & Safe Update Manager
// ==============================================================================

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

export interface PwaState {
  isOnline: boolean;
  isStandalone: boolean;
  canPromptInstall: boolean;
  isIosDevice: boolean;
  hasUpdateWaiting: boolean;
  installOutcome: 'accepted' | 'dismissed' | null;
}

type PwaListener = (state: PwaState) => void;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let waitingRegistration: ServiceWorkerRegistration | null = null;
let initialized = false;
const listeners = new Set<PwaListener>();

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mq = window.matchMedia?.('(display-mode: standalone)')?.matches;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const iosStandalone = Boolean((window.navigator as any)?.standalone);
  return Boolean(mq || iosStandalone);
}

function detectIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isClassicIos = /iPad|iPhone|iPod/i.test(ua);
  const isIpadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return isClassicIos || isIpadOs;
}

let currentState: PwaState = {
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  isStandalone: detectStandalone(),
  canPromptInstall: false,
  isIosDevice: detectIosDevice(),
  hasUpdateWaiting: false,
  installOutcome: null,
};

function notify(patch: Partial<PwaState>) {
  currentState = { ...currentState, ...patch };
  listeners.forEach((fn) => fn(currentState));
}

export function getPwaState(): PwaState {
  return currentState;
}

export function subscribePwaState(listener: PwaListener): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}

export function initPwaManager(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const handleOnline = () => notify({ isOnline: true });
  const handleOffline = () => notify({ isOnline: false });

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notify({ canPromptInstall: true });
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notify({ canPromptInstall: false, isStandalone: true, installOutcome: 'accepted' });
  });

  const standaloneMq = window.matchMedia?.('(display-mode: standalone)');
  standaloneMq?.addEventListener?.('change', () => {
    notify({ isStandalone: detectStandalone() });
  });

  // Register safe static-only service worker (only on http(s) non-test runtime)
  if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((registration) => {
          if (registration.waiting) {
            waitingRegistration = registration;
            notify({ hasUpdateWaiting: true });
          }

          registration.addEventListener('updatefound', () => {
            const installing = registration.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                waitingRegistration = registration;
                notify({ hasUpdateWaiting: true });
              }
            });
          });
        })
        .catch(() => {
          // Non-fatal: app works normally without SW
        });
    });

    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  }
}

export async function triggerPwaInstallPrompt(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  try {
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;
    notify({
      canPromptInstall: false,
      installOutcome: outcome,
      isStandalone: outcome === 'accepted' ? true : currentState.isStandalone,
    });
    return outcome;
  } catch {
    return 'unavailable';
  }
}

export function applyPwaUpdate(): void {
  if (waitingRegistration?.waiting) {
    waitingRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
    notify({ hasUpdateWaiting: false });
  } else if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

export function dismissPwaUpdateBanner(): void {
  notify({ hasUpdateWaiting: false });
}

export async function clearPwaCachesOnSignOut(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_USER_CACHES' });
    }
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(
        keys
          .filter((k) => !k.startsWith('eduflow-static-'))
          .map((k) => window.caches.delete(k))
      );
    }
  } catch {
    // Non-fatal
  }
}
