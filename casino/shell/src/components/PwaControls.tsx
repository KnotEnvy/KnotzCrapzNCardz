'use client';

/**
 * Progressive Web App registration and non-intrusive install controls.
 *
 * Uses `useSyncExternalStore` for browser events and display-mode queries so
 * React's compiler stays happy with zero `setState`-in-effect mirroring.
 */

import * as React from 'react';
import { Button, Dialog } from '@/components/ui/primitives';
import { BASE_PATH } from '@/lib/api';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const BANNER_DISMISSED_KEY = 'knotz-pwa-banner-dismissed';

/* ------------------------------------------------------------------ *
 * Shared browser subscriptions
 * ------------------------------------------------------------------ */

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let promptListenersBound = false;
const promptListeners = new Set<() => void>();

function notifyPromptListeners() {
  for (const listener of promptListeners) listener();
}

function bindPromptListeners() {
  if (promptListenersBound || typeof window === 'undefined') return;
  promptListenersBound = true;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notifyPromptListeners();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notifyPromptListeners();
  });
}

function subscribePrompt(callback: () => void): () => void {
  bindPromptListeners();
  promptListeners.add(callback);
  return () => {
    promptListeners.delete(callback);
  };
}

function getPromptSnapshot(): BeforeInstallPromptEvent | null {
  return deferredPrompt;
}

function subscribeStandalone(callback: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mqStandalone = window.matchMedia('(display-mode: standalone)');
  const mqFullscreen = window.matchMedia('(display-mode: fullscreen)');
  mqStandalone.addEventListener('change', callback);
  mqFullscreen.addEventListener('change', callback);
  return () => {
    mqStandalone.removeEventListener('change', callback);
    mqFullscreen.removeEventListener('change', callback);
  };
}

function getStandaloneSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  if (typeof window.matchMedia !== 'function') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches
  );
}

function getIosSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1)
  );
}

const bannerListeners = new Set<() => void>();

function subscribeBannerDismissed(callback: () => void): () => void {
  bannerListeners.add(callback);
  return () => {
    bannerListeners.delete(callback);
  };
}

function getBannerDismissedSnapshot(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.sessionStorage.getItem(BANNER_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function dismissBanner(): void {
  try {
    window.sessionStorage.setItem(BANNER_DISMISSED_KEY, '1');
  } catch {
    /* ignore storage errors in restricted contexts */
  }
  for (const listener of bannerListeners) listener();
}

function useInstallState() {
  const prompt = React.useSyncExternalStore(subscribePrompt, getPromptSnapshot, () => null);
  const standalone = React.useSyncExternalStore(
    subscribeStandalone,
    getStandaloneSnapshot,
    () => false,
  );
  const ios = React.useSyncExternalStore(() => () => {}, getIosSnapshot, () => false);

  const triggerInstall = React.useCallback(async () => {
    if (!deferredPrompt) return false;
    const current = deferredPrompt;
    deferredPrompt = null;
    notifyPromptListeners();
    try {
      await current.prompt();
      await current.userChoice;
      return true;
    } catch {
      return false;
    }
  }, []);

  return { prompt, standalone, ios, triggerInstall };
}

/* ------------------------------------------------------------------ *
 * Service worker registration
 * ------------------------------------------------------------------ */

export function PwaRegistrar(): null {
  React.useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    const swUrl = `${BASE_PATH}/sw.js`;
    const scope = `${BASE_PATH}/`;
    void navigator.serviceWorker.register(swUrl, { scope }).catch(() => {
      /* offline/dev/private context — install still degrades cleanly */
    });
  }, []);

  return null;
}

/* ------------------------------------------------------------------ *
 * Header button + iOS instruction modal
 * ------------------------------------------------------------------ */

function IosInstallDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <Dialog open={open} onClose={onClose} title="Install Knotz Casino">
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-void-200">
          Add Knotz Casino to your Home Screen to launch full screen with no browser address bar.
        </p>
        <ol className="space-y-2.5 text-sm text-void-100">
          <li className="flex items-start gap-3 rounded-lg bg-white/[0.03] px-3.5 py-2.5 ring-1 ring-white/8">
            <span className="display mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-neon-gold/20 text-[0.65rem] text-neon-gold">
              1
            </span>
            <span>
              Tap the <strong className="text-white">Share</strong> button in Safari&rsquo;s bar.
            </span>
          </li>
          <li className="flex items-start gap-3 rounded-lg bg-white/[0.03] px-3.5 py-2.5 ring-1 ring-white/8">
            <span className="display mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-neon-gold/20 text-[0.65rem] text-neon-gold">
              2
            </span>
            <span>
              Scroll and tap <strong className="text-white">Add to Home Screen</strong>.
            </span>
          </li>
        </ol>
        <Button tone="primary" size="md" className="w-full" onClick={onClose}>
          Got it
        </Button>
      </div>
    </Dialog>
  );
}

export function InstallAppButton(): React.JSX.Element | null {
  const { prompt, standalone, ios, triggerInstall } = useInstallState();
  const [iosOpen, setIosOpen] = React.useState(false);

  if (standalone || (!prompt && !ios)) return null;

  const onClick = () => {
    if (prompt) void triggerInstall();
    else setIosOpen(true);
  };

  return (
    <>
      <Button
        size="sm"
        tone="ghost"
        onClick={onClick}
        className="shrink-0 whitespace-nowrap ring-neon-gold/30 hover:ring-neon-gold/55"
        aria-label="Install Knotz Casino"
        title="Install as a full-screen app"
      >
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-neon-gold" fill="none" aria-hidden>
          <path
            d="M8 2.5v7.2m0 0-2.8-2.8M8 9.7l2.8-2.8M3 12.5h10"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="hidden sm:inline">Install</span>
      </Button>
      <IosInstallDialog open={iosOpen} onClose={() => setIosOpen(false)} />
    </>
  );
}

/* ------------------------------------------------------------------ *
 * Subtle mobile-only install tip banner
 * ------------------------------------------------------------------ */

export function InstallBanner(): React.JSX.Element | null {
  const { prompt, standalone, ios, triggerInstall } = useInstallState();
  const dismissed = React.useSyncExternalStore(
    subscribeBannerDismissed,
    getBannerDismissedSnapshot,
    () => true,
  );
  const [iosOpen, setIosOpen] = React.useState(false);

  if (standalone || dismissed || (!prompt && !ios)) return null;

  return (
    <>
      <div className="mx-auto mt-3 w-full max-w-[86rem] px-4 sm:hidden">
        <div className="flex items-center gap-2.5 rounded-lg bg-neon-gold/8 px-3 py-2 ring-1 ring-neon-gold/25">
          <span className="flex-1 text-[0.72rem] leading-snug text-void-200">
            Play full screen with no browser bar.
          </span>
          <Button
            size="sm"
            tone="primary"
            className="shrink-0 px-2.5 py-1 text-[0.7rem]"
            onClick={() => {
              if (prompt) void triggerInstall();
              else setIosOpen(true);
            }}
          >
            Install
          </Button>
          <button
            type="button"
            onClick={dismissBanner}
            aria-label="Dismiss install tip"
            className="px-1 text-xs text-void-400 hover:text-void-100"
          >
            ✕
          </button>
        </div>
      </div>
      <IosInstallDialog open={iosOpen} onClose={() => setIosOpen(false)} />
    </>
  );
}
