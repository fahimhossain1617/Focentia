'use client';

import { useEffect, useState } from 'react';

export interface ViewportMetrics {
  width: number;
  height: number;
  visualHeight: number;
  keyboardOpen: boolean;
  isShortScreen: boolean;
  isTwoColumn: boolean;
  isDesktopWide: boolean;
}

const DEFAULT_METRICS: ViewportMetrics = {
  width: 390,
  height: 844,
  visualHeight: 844,
  keyboardOpen: false,
  isShortScreen: false,
  isTwoColumn: false,
  isDesktopWide: false,
};

export function useVisualViewport(): ViewportMetrics {
  const [metrics, setMetrics] = useState<ViewportMetrics>(DEFAULT_METRICS);

  useEffect(() => {
    let baselineHeight = window.innerHeight;
    let lastWidth = window.innerWidth;

    const update = () => {
      const width = window.innerWidth;
      const innerHeight = window.innerHeight;
      const vv = window.visualViewport;
      const visualHeight = vv ? Math.round(vv.height) : innerHeight;

      // Update baseline when viewport grows (e.g., orientation change or keyboard dismiss)
      if (innerHeight > baselineHeight || Math.abs(width - lastWidth) > 100) {
        baselineHeight = innerHeight;
      }
      lastWidth = width;

      // Detect software keyboard via visualViewport shrinkage
      const heightDiff = Math.max(innerHeight, baselineHeight) - visualHeight;
      const keyboardOpen =
        Boolean(vv) &&
        width < 1024 &&
        heightDiff > 130 &&
        visualHeight < innerHeight * 0.82;

      const isShortScreen = visualHeight < 700;
      const isLandscapePhone = width >= 568 && innerHeight < 520 && width > innerHeight;
      const isTwoColumn = width >= 768 || isLandscapePhone;
      const isDesktopWide = width >= 1024;

      setMetrics((prev) => {
        if (
          prev.width === width &&
          prev.height === innerHeight &&
          prev.visualHeight === visualHeight &&
          prev.keyboardOpen === keyboardOpen &&
          prev.isShortScreen === isShortScreen &&
          prev.isTwoColumn === isTwoColumn &&
          prev.isDesktopWide === isDesktopWide
        ) {
          return prev;
        }
        return {
          width,
          height: innerHeight,
          visualHeight,
          keyboardOpen,
          isShortScreen,
          isTwoColumn,
          isDesktopWide,
        };
      });
    };

    update();
    window.addEventListener('resize', update);
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', update);
      vv.addEventListener('scroll', update);
    }

    return () => {
      window.removeEventListener('resize', update);
      if (vv) {
        vv.removeEventListener('resize', update);
        vv.removeEventListener('scroll', update);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return metrics;
}
