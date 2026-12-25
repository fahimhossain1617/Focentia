'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import { resolveTheme, type Theme } from '@/lib/landing/landingLogic';
import WindowsInstallModal from '@/components/landing/WindowsInstallModal';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

interface WindowWithInstallPrompt extends Window {
  __ffDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  __ffPwaInstalled?: boolean;
  __ffReady?: () => void;
}

interface SiteContextValue {
  theme: Theme;
  setTheme: (next: Theme) => void;
  installModalOpen: boolean;
  openInstallModal: () => void;
  closeInstallModal: () => void;
  deferredInstallPrompt: BeforeInstallPromptEvent | null;
  isPwaInstalled: boolean;
  justInstalled: boolean;
  promptConsumed: boolean;
  triggerNativeInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

const SiteContext = createContext<SiteContextValue | null>(null);

function applyLandingThemeToDom(mode: Theme) {
  const root = document.documentElement;
  root.classList.toggle('dark', mode === 'dark');
  root.classList.toggle('light', mode === 'light');
  root.dataset.theme = mode;
  root.style.colorScheme = mode;
  const themeHex = mode === 'dark' ? '#0A0E1A' : '#F3F6FB';
  const ffTheme = document.getElementById('ff-theme-color');
  if (ffTheme) ffTheme.setAttribute('content', themeHex);
}

export function SiteProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('light');
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isPwaInstalled, setIsPwaInstalled] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);
  const [promptConsumed, setPromptConsumed] = useState(false);

  // Mark document as landing mode synchronously before paint and clear boot splash
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.ffLanding = 'true';
    root.classList.remove('ff-launch');
    (window as WindowWithInstallPrompt).__ffReady?.();
    return () => {
      delete root.dataset.ffLanding;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let savedTheme: Theme = 'light';
    try {
      const stored = localStorage.getItem('theme') ?? localStorage.getItem('focusforge_theme');
      savedTheme = resolveTheme(stored);
    } catch {
      savedTheme = 'light';
    }
    applyLandingThemeToDom(savedTheme);
    queueMicrotask(() => {
      if (cancelled) return;
      setThemeState(savedTheme);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Capture beforeinstallprompt and appinstalled events + detect already-installed state
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const win = window as WindowWithInstallPrompt;

    if (win.__ffDeferredInstallPrompt) {
      setDeferredInstallPrompt(win.__ffDeferredInstallPrompt);
    }
    if (win.__ffPwaInstalled) {
      setIsPwaInstalled(true);
    }

    const checkStandaloneOrRelated = async () => {
      const standalone =
        window.matchMedia?.('(display-mode: standalone)')?.matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (standalone) {
        setIsPwaInstalled(true);
        return;
      }
      const navWithRelated = navigator as Navigator & {
        getInstalledRelatedApps?: () => Promise<Array<{ platform?: string; url?: string }>>;
      };
      if (typeof navWithRelated.getInstalledRelatedApps === 'function') {
        try {
          const apps = await navWithRelated.getInstalledRelatedApps();
          if (Array.isArray(apps) && apps.length > 0) {
            setIsPwaInstalled(true);
          }
        } catch {
          // Ignore unsupported environments
        }
      }
    };

    void checkStandaloneOrRelated();

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const bip = e as BeforeInstallPromptEvent;
      win.__ffDeferredInstallPrompt = bip;
      setDeferredInstallPrompt(bip);
      setPromptConsumed(false);
    };

    const onEarlyCaptured = () => {
      if (win.__ffDeferredInstallPrompt) {
        setDeferredInstallPrompt(win.__ffDeferredInstallPrompt);
        setPromptConsumed(false);
      }
    };

    const onAppInstalled = () => {
      win.__ffDeferredInstallPrompt = null;
      win.__ffPwaInstalled = true;
      setDeferredInstallPrompt(null);
      setIsPwaInstalled(true);
      setJustInstalled(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('ff:beforeinstallprompt-captured', onEarlyCaptured);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('ff:beforeinstallprompt-captured', onEarlyCaptured);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    applyLandingThemeToDom(next);
    try {
      localStorage.setItem('theme', next);
      localStorage.setItem('focusforge_theme', next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const openInstallModal = useCallback(() => {
    setInstallModalOpen(true);
  }, []);

  const closeInstallModal = useCallback(() => {
    setInstallModalOpen(false);
  }, []);

  const triggerNativeInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const win = window as WindowWithInstallPrompt;
    const promptEvent = deferredInstallPrompt || win.__ffDeferredInstallPrompt || null;
    if (!promptEvent) {
      return 'unavailable';
    }
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      win.__ffDeferredInstallPrompt = null;
      setDeferredInstallPrompt(null);
      setPromptConsumed(true);
      return choice.outcome === 'accepted' ? 'accepted' : 'dismissed';
    } catch {
      win.__ffDeferredInstallPrompt = null;
      setDeferredInstallPrompt(null);
      setPromptConsumed(true);
      return 'unavailable';
    }
  }, [deferredInstallPrompt]);

  return (
    <SiteContext.Provider
      value={{
        theme,
        setTheme,
        installModalOpen,
        openInstallModal,
        closeInstallModal,
        deferredInstallPrompt,
        isPwaInstalled,
        justInstalled,
        promptConsumed,
        triggerNativeInstall,
      }}
    >
      <div className={`ff-landing-root${theme === 'dark' ? ' dark' : ''}`}>
        {children}
        <WindowsInstallModal />
      </div>
    </SiteContext.Provider>
  );
}

export function useSite() {
  const ctx = useContext(SiteContext);
  if (!ctx) {
    throw new Error('useSite must be used inside SiteProvider');
  }
  return ctx;
}
