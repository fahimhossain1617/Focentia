"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";

const PROBE_LINE_COUNT = 20;
const PROBE_TEXT = Array.from({ length: PROBE_LINE_COUNT }, (_, i) =>
  i % 2 === 0 ? "Ag" : "ক্ষক্ত"
).join("\n");

/**
 * Measures the TRUE rendered line pitch in CSS pixels using a hidden 20-line calibration probe
 * rendered with the exact same font class, line-height, and script mix (English + Bangla conjuncts).
 *
 * Why this fixes the recurring Android ruled-line drift (e.g. 86px rules vs 73px text):
 * Android WebView `textZoom` scales text line layout metrics differently from CSS gradient stops.
 * Measuring `probe.scrollHeight / 20` after fonts load, on resize, and on font change reads the
 * actual rendered pitch and binds `--diary-line-pitch` directly to the repeating-linear-gradient.
 */
export function useDiaryLineMetrics(
  probeRef: React.RefObject<HTMLElement | null>,
  targetRef: React.RefObject<HTMLElement | null>,
  depsKey: string,
  fallbackLinePx: number
): { linePitchPx: number; probeText: string } {
  const [linePitchPx, setLinePitchPx] = useState<number>(fallbackLinePx);

  const measure = useCallback(() => {
    const probe = probeRef.current;
    const target = targetRef.current;
    let nextPitch = fallbackLinePx;

    if (probe) {
      const h = probe.getBoundingClientRect().height;
      if (Number.isFinite(h) && h > 100) {
        nextPitch = Number((h / PROBE_LINE_COUNT).toFixed(2));
      }
    } else if (target) {
      const lh = parseFloat(getComputedStyle(target).lineHeight);
      if (Number.isFinite(lh) && lh > 12) {
        nextPitch = Number(lh.toFixed(2));
      }
    }

    if (nextPitch >= 18 && nextPitch <= 120) {
      setLinePitchPx((prev) => (Math.abs(prev - nextPitch) >= 0.05 ? nextPitch : prev));
    }
  }, [probeRef, targetRef, fallbackLinePx]);

  useLayoutEffect(() => {
    measure();
  }, [measure, depsKey]);

  useEffect(() => {
    measure();

    let cancelled = false;
    const runIfAlive = () => {
      if (!cancelled) {
        requestAnimationFrame(() => {
          if (!cancelled) measure();
        });
      }
    };

    if (typeof document !== "undefined" && document.fonts) {
      void document.fonts.ready.then(runIfAlive).catch(() => {});
      document.fonts.addEventListener?.("loadingdone", runIfAlive);
    }

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(runIfAlive)
        : null;
    if (ro && targetRef.current) ro.observe(targetRef.current);
    if (ro && probeRef.current) ro.observe(probeRef.current);

    window.addEventListener("resize", runIfAlive);
    window.visualViewport?.addEventListener("resize", runIfAlive);

    return () => {
      cancelled = true;
      document.fonts?.removeEventListener?.("loadingdone", runIfAlive);
      ro?.disconnect();
      window.removeEventListener("resize", runIfAlive);
      window.visualViewport?.removeEventListener("resize", runIfAlive);
    };
  }, [measure, targetRef, probeRef, depsKey]);

  return { linePitchPx, probeText: PROBE_TEXT };
}
