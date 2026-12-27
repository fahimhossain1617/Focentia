'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { resolveTheme, type Theme } from '@/lib/landingLogic';

interface SiteContextValue {
  theme: Theme;
  setTheme: (next: Theme) => void;
}

const SiteContext = createContext<SiteContextValue | null>(null);

export function SiteProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('light');

  useEffect(() => {
    let cancelled = false;
    let savedTheme: Theme = 'light';
    try {
      savedTheme = resolveTheme(localStorage.getItem('theme'));
    } catch {
      savedTheme = 'light';
    }
    document.documentElement.classList.toggle('dark', savedTheme === 'dark');
    queueMicrotask(() => {
      if (cancelled) return;
      setThemeState(savedTheme);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      localStorage.setItem('theme', next);
    } catch {
      // ignore storage errors
    }
  }, []);

  return (
    <SiteContext.Provider
      value={{
        theme,
        setTheme,
      }}
    >
      {children}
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
