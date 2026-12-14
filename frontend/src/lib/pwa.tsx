import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest } from './api';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaContextValue {
  canInstall: boolean;
  isInstalled: boolean;
  isIosSafari: boolean;
  pushSupported: boolean;
  pushSubscribed: boolean;
  promptInstall: () => Promise<boolean>;
  enableWebPush: () => Promise<{ ok: boolean; message: string }>;
  disableWebPush: () => Promise<{ ok: boolean; message: string }>;
}

const PwaContext = createContext<PwaContextValue | null>(null);

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  });
  const [pushSubscribed, setPushSubscribed] = useState(false);

  const pushSupported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  const isIosSafari =
    typeof navigator !== 'undefined' &&
    /iphone|ipad|ipod/i.test(navigator.userAgent) &&
    !/crios|fxios|edgios/i.test(navigator.userAgent);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    if (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      !/jsdom/i.test(navigator.userAgent)
    ) {
      const isViteDev =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
        window.location.port === '5175';

      if (isViteDev) {
        // Avoid stale Service Worker caching while running Vite dev server
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.unregister())))
          .catch(() => undefined);
      } else {
        navigator.serviceWorker
          .register('/sw.js')
          .then(async (reg) => {
            if ('pushManager' in reg) {
              const sub = await reg.pushManager.getSubscription();
              setPushSubscribed(Boolean(sub));
            }
          })
          .catch(() => undefined);
      }
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
      setIsInstalled(true);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  const enableWebPush = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    if (!pushSupported) {
      return { ok: false, message: 'Este navegador não suporta notificações Web Push.' };
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        return {
          ok: false,
          message: 'Permissão de notificação negada nas configurações do navegador.',
        };
      }

      const keyData = await apiRequest<{ configured: boolean; publicKey: string | null }>(
        '/api/reminders/push/vapid-key'
      );
      if (!keyData.configured || !keyData.publicKey) {
        return {
          ok: false,
          message:
            'Chaves VAPID não configuradas no servidor (.env: VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY).',
        };
      }

      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
      });
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        return { ok: false, message: 'Não foi possível ler as chaves da inscrição Push.' };
      }

      await apiRequest('/api/reminders/push/subscribe', {
        method: 'POST',
        body: {
          endpoint: json.endpoint,
          keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        },
      });
      setPushSubscribed(true);
      return { ok: true, message: 'Notificações Web Push ativadas neste dispositivo!' };
    } catch {
      return { ok: false, message: 'Falha ao ativar notificações Web Push neste dispositivo.' };
    }
  }, [pushSupported]);

  const disableWebPush = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    if (!pushSupported) return { ok: true, message: 'Web Push desativado.' };
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await apiRequest('/api/reminders/push/unsubscribe', {
          method: 'POST',
          body: { endpoint: sub.endpoint },
        }).catch(() => undefined);
        await sub.unsubscribe();
      }
      setPushSubscribed(false);
      return { ok: true, message: 'Notificações Web Push desativadas neste dispositivo.' };
    } catch {
      return { ok: false, message: 'Não foi possível desativar o Web Push.' };
    }
  }, [pushSupported]);

  return (
    <PwaContext.Provider
      value={{
        canInstall: Boolean(deferredPrompt) && !isInstalled,
        isInstalled,
        isIosSafari: isIosSafari && !isInstalled,
        pushSupported,
        pushSubscribed,
        promptInstall,
        enableWebPush,
        disableWebPush,
      }}
    >
      {children}
    </PwaContext.Provider>
  );
}

export function usePwa() {
  const ctx = useContext(PwaContext);
  if (!ctx) throw new Error('usePwa must be used within PwaProvider');
  return ctx;
}
