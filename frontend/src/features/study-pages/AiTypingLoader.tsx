"use client";

import { useEffect, useRef, useState } from "react";

export interface AiTypingLoaderProps {
  active: boolean;
  /** Optional per-card seed (kept for drop-in compatibility; trajectory matches reference loop). */
  pageSeed?: string;
}

type Rgb = [number, number, number];

function parseCssColor(raw: string, fallback: Rgb): Rgb {
  const s = (raw || "").trim();
  if (!s) return fallback;
  if (s.startsWith("#")) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
      ];
    }
    if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return [r, g, b];
      }
    }
  }
  const match = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (match) {
    return [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  return fallback;
}

function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

const CYCLE_SEC = 16;
const OMEGA = (Math.PI * 2) / CYCLE_SEC;
const GRID_COLS = 10;
const GRID_ROWS = 10;

/**
 * Smooth, seamless 16-second wandering light-spot path in normalized [0..1] grid coordinates.
 * Matches the reference video sequence:
 * 0.2s bottom-right -> 3.2s lower-center -> 4.2s center -> 5.5s top-left ->
 * ~8.5s leaves grid (dots fade nearly invisible) -> 11.5s top-right -> 14.0s left/down -> 16.0s wrap.
 */
function getSpotGridNormalized(tSec: number): [number, number] {
  const u =
    0.771 +
    0.407 * Math.sin(OMEGA * tSec + 4.158) +
    0.479 * Math.sin(2 * OMEGA * tSec + 0.463) +
    0.229 * Math.sin(3 * OMEGA * tSec + 2.523);
  const v =
    0.507 +
    0.683 * Math.sin(OMEGA * tSec + 1.33) +
    0.121 * Math.sin(2 * OMEGA * tSec + 5.551) +
    0.126 * Math.sin(3 * OMEGA * tSec + 0.259);
  return [u, v];
}

/**
 * Ordered 10x10 dot-matrix AI typing animation using a single canvas per card.
 * Dots remain fixed in their grid; an invisible soft light spot wanders smoothly
 * across and slightly beyond the grid, modulating dot radius, opacity, and soft glow
 * in live theme tokens.
 */
export default function AiTypingLoader({ active }: AiTypingLoaderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [mounted, setMounted] = useState(active);
  const [visibleOpacity, setVisibleOpacity] = useState(active ? 1 : 0);

  useEffect(() => {
    if (active) {
      setMounted(true);
      const raf = requestAnimationFrame(() => setVisibleOpacity(1));
      return () => cancelAnimationFrame(raf);
    }
    setVisibleOpacity(0);
    const timer = setTimeout(() => setMounted(false), 240);
    return () => clearTimeout(timer);
  }, [active]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resolvePalette = () => {
      const root = document.documentElement;
      const isDark =
        root.classList.contains("dark") ||
        root.getAttribute("data-theme") === "dark";
      const styles = getComputedStyle(root);
      const surface = parseCssColor(
        styles.getPropertyValue("--surface"),
        isDark ? [17, 24, 39] : [255, 255, 255]
      );
      const primary = parseCssColor(
        styles.getPropertyValue("--primary"),
        isDark ? [58, 103, 176] : [34, 58, 94]
      );
      const secondary = parseCssColor(
        styles.getPropertyValue("--secondary"),
        isDark ? [138, 174, 224] : [74, 108, 155]
      );
      const primarySoft = parseCssColor(
        styles.getPropertyValue("--primary-soft"),
        isDark ? [27, 42, 68] : [210, 224, 242]
      );
      const text = parseCssColor(
        styles.getPropertyValue("--text"),
        isDark ? [245, 247, 250] : [17, 24, 39]
      );
      return { isDark, surface, primary, secondary, primarySoft, text };
    };

    let palette = resolvePalette();
    let width = Math.max(80, container.clientWidth || 180);
    let height = Math.max(100, container.clientHeight || 254);
    let dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);

    const resize = () => {
      width = Math.max(80, container.clientWidth || 180);
      height = Math.max(100, container.clientHeight || 254);
      dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      palette = resolvePalette();
    };
    resize();

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(container);

    const drawFrame = (tSec: number) => {
      const { isDark, surface, primary, secondary, primarySoft, text } = palette;

      ctx.fillStyle = `rgb(${surface[0]}, ${surface[1]}, ${surface[2]})`;
      ctx.fillRect(0, 0, width, height);

      const gridSize = Math.min(width * 0.45, height * 0.68);
      const step = gridSize / (GRID_COLS - 1);
      const originX = (width - gridSize) * 0.5;
      const originY = (height - gridSize) * 0.5;
      const baseRadius = Math.max(1.4, step * 0.21);
      const r = gridSize * 0.3;
      const twoR2 = 2 * r * r;

      const [uSpot, vSpot] = getSpotGridNormalized(tSec);
      const spotX = originX + uSpot * gridSize;
      const spotY = originY + vSpot * gridSize;

      for (let row = 0; row < GRID_ROWS; row++) {
        const py = originY + row * step;
        const rowFactor = row / (GRID_ROWS - 1);
        for (let col = 0; col < GRID_COLS; col++) {
          const px = originX + col * step;
          const colFactor = col / (GRID_COLS - 1);
          const dx = px - spotX;
          const dy = py - spotY;
          const d2 = dx * dx + dy * dy;
          const intensity = Math.exp(-d2 / twoR2);

          const radius = baseRadius * (0.35 + 1.25 * intensity);
          const opacity = 0.08 + 0.92 * intensity;

          // Position blend (diagonal across grid) + intensity highlight
          const posMix = (colFactor * 0.55 + rowFactor * 0.45);
          let rgb: Rgb;
          if (isDark) {
            const baseBlend = lerpRgb(primary, secondary, posMix);
            rgb = intensity > 0.55
              ? lerpRgb(baseBlend, text, (intensity - 0.55) / 0.45)
              : baseBlend;
          } else {
            const baseBlend = lerpRgb(secondary, primary, posMix);
            rgb = intensity > 0.6
              ? lerpRgb(baseBlend, primary, (intensity - 0.6) / 0.4)
              : baseBlend;
          }

          // Small soft glow around near dots
          if (intensity > 0.32) {
            const glowRgb = isDark ? secondary : primarySoft;
            const glowAlpha = (intensity - 0.32) * (isDark ? 0.28 : 0.65);
            ctx.fillStyle = `rgba(${glowRgb[0]}, ${glowRgb[1]}, ${glowRgb[2]}, ${glowAlpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(px, py, radius * 2.15, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${opacity.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    if (reducedMotion) {
      drawFrame(4.2);
      return () => {
        ro?.disconnect();
      };
    }

    let rafId: number | null = null;
    let isInView = true;
    let isPageVisible = typeof document === "undefined" ? true : !document.hidden;
    const startTime = performance.now();

    const tick = (now: number) => {
      if (!isInView || !isPageVisible) {
        rafId = null;
        return;
      }
      drawFrame(((now - startTime) * 0.001) % CYCLE_SEC);
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (rafId === null && isInView && isPageVisible) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const onVisibilityChange = () => {
      isPageVisible = !document.hidden;
      if (isPageVisible) startLoop();
      else stopLoop();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              isInView = entries.some((e) => e.isIntersecting);
              if (isInView) startLoop();
              else stopLoop();
            },
            { threshold: 0.05 }
          )
        : null;
    io?.observe(container);

    const themeObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            palette = resolvePalette();
            drawFrame(((performance.now() - startTime) * 0.001) % CYCLE_SEC);
          })
        : null;
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    drawFrame(0);
    startLoop();

    return () => {
      stopLoop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      io?.disconnect();
      ro?.disconnect();
      themeObserver?.disconnect();
    };
  }, [mounted, reducedMotion]);

  if (!mounted) return null;

  return (
    <div
      ref={containerRef}
      aria-busy="true"
      aria-label="Converting page"
      style={{
        opacity: visibleOpacity,
        transition: "opacity 220ms ease",
      }}
      className="absolute inset-0 z-20 pointer-events-none overflow-hidden rounded-[inherit] bg-[var(--surface)]"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
}
