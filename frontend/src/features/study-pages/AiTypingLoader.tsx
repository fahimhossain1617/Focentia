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
const DOT_STEP = 16;
const BASE_DOT_RADIUS = 2.2;

const DARK_BG: Rgb = [17, 24, 39]; // #111827
const DARK_DIM: Rgb = [27, 42, 68]; // #1B2A44
const DARK_MID: Rgb = [58, 103, 176]; // #3A67B0
const DARK_BRIGHT: Rgb = [138, 174, 224]; // #8AAEE0

const LIGHT_BG: Rgb = [255, 255, 255]; // #FFFFFF
const LIGHT_DIM: Rgb = [210, 224, 242]; // #D2E0F2
const LIGHT_MID: Rgb = [74, 108, 155]; // #4A6C9B
const LIGHT_BRIGHT: Rgb = [34, 58, 94]; // #223A5E

/**
 * Smooth, seamless 16-second wandering light-spot path in normalized [0..1] full-tile coordinates.
 * Covers the entire tile width and height (top, middle, bottom, left, right) without clipping
 * to a small sub-box.
 */
function getSpotGridNormalized(tSec: number): [number, number] {
  const u =
    0.5 +
    0.46 * Math.sin(OMEGA * tSec + 4.158) +
    0.26 * Math.sin(2 * OMEGA * tSec + 0.463) +
    0.14 * Math.sin(3 * OMEGA * tSec + 2.523);
  const v =
    0.5 +
    0.46 * Math.sin(OMEGA * tSec + 1.33) +
    0.24 * Math.sin(2 * OMEGA * tSec + 5.551) +
    0.12 * Math.sin(3 * OMEGA * tSec + 0.259);
  return [u, v];
}

/**
 * Ordered full-tile dot-matrix AI typing animation using a single canvas per card.
 * Rows and columns scale dynamically from real container width/height via ResizeObserver
 * while keeping dot spacing and base size constant.
 * Stops animation automatically when hidden, off-screen, or inactive.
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
        isDark ? DARK_BG : LIGHT_BG
      );
      return {
        isDark,
        surface,
        dim: isDark ? DARK_DIM : LIGHT_DIM,
        mid: isDark ? DARK_MID : LIGHT_MID,
        bright: isDark ? DARK_BRIGHT : LIGHT_BRIGHT,
      };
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
      const { isDark, surface, dim, mid, bright } = palette;

      ctx.fillStyle = `rgb(${surface[0]}, ${surface[1]}, ${surface[2]})`;
      ctx.fillRect(0, 0, width, height);

      const cols = Math.max(4, Math.floor((width - 12) / DOT_STEP) + 1);
      const rows = Math.max(4, Math.floor((height - 12) / DOT_STEP) + 1);
      const originX = (width - (cols - 1) * DOT_STEP) * 0.5;
      const originY = (height - (rows - 1) * DOT_STEP) * 0.5;

      const r = Math.min(width, height) * 0.34;
      const twoR2 = 2 * r * r;

      const [uSpot, vSpot] = getSpotGridNormalized(tSec);
      const spotX = uSpot * width;
      const spotY = vSpot * height;

      for (let row = 0; row < rows; row++) {
        const py = originY + row * DOT_STEP;
        const dy = py - spotY;
        const dy2 = dy * dy;
        for (let col = 0; col < cols; col++) {
          const px = originX + col * DOT_STEP;
          const dx = px - spotX;
          const d2 = dx * dx + dy2;
          const intensity = Math.exp(-d2 / twoR2);

          const radius = BASE_DOT_RADIUS * (0.55 + 1.15 * intensity);
          const opacity = isDark
            ? 0.28 + 0.72 * intensity
            : 0.38 + 0.62 * intensity;

          const rgb: Rgb =
            intensity <= 0.55
              ? lerpRgb(dim, mid, intensity / 0.55)
              : lerpRgb(mid, bright, (intensity - 0.55) / 0.45);

          // Soft theme-matched halo near bright centre
          if (intensity > 0.32) {
            const haloRgb = isDark ? mid : dim;
            const haloAlpha = (intensity - 0.32) * (isDark ? 0.26 : 0.55);
            ctx.fillStyle = `rgba(${haloRgb[0]}, ${haloRgb[1]}, ${haloRgb[2]}, ${haloAlpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(px, py, radius * 2.1, 0, Math.PI * 2);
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
