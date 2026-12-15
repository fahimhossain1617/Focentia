import { useEffect, useRef, useCallback } from "react";
import { backNavigationStack } from "../lib/backNavigationStack";

interface UseSubViewBackOptions {
  active: boolean;
  subViewName: string;
  onBack: () => void;
  page?: string;
  hash?: string;
}

/**
 * useSubViewBack
 * Registers a modal, sheet, fullscreen reader, or sub-view onto the centralized LIFO
 * `backNavigationStack` so Android hardware back, edge swipe gesture, browser Back,
 * and on-screen Back arrows all close ONLY the top-most layer, one step at a time.
 */
export function useSubViewBack({
  active,
  subViewName,
  onBack,
  page,
  hash,
}: UseSubViewBackOptions) {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const tokenRef = useRef<string | null>(null);

  // Keep the registered handler fresh without re-pushing history entries on re-renders
  useEffect(() => {
    if (tokenRef.current) {
      backNavigationStack.updateHandler(tokenRef.current, () => onBackRef.current());
    }
  }, [onBack]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if (!active) {
      if (tokenRef.current) {
        const token = tokenRef.current;
        tokenRef.current = null;
        backNavigationStack.remove(token);
      }
      return;
    }

    const token = backNavigationStack.push({
      subViewName,
      page,
      hash,
      onBack: () => {
        tokenRef.current = null;
        onBackRef.current();
      },
    });
    tokenRef.current = token;

    return () => {
      if (tokenRef.current === token) {
        tokenRef.current = null;
        backNavigationStack.remove(token);
      }
    };
  }, [active, subViewName, page, hash]);

  const triggerBack = useCallback(() => {
    const token = tokenRef.current;
    if (token) {
      const handled = backNavigationStack.handleBack(token);
      if (handled) return;
    }
    onBackRef.current();
  }, []);

  return { triggerBack };
}
