"use client";

import { useEffect, useRef, useState } from "react";

interface PageParticleLoaderProps {
  active: boolean;
  /** Stable per-page seed so particle orbits remain consistent for a given page. */
  pageSeed?: string;
}

/** Deterministic PRNG (Mulberry32) so particle orbits look organic and stable per page. */
function createSeededRandom(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h || 1337;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseColorToRgb(colorStr: string, fallback: [number, number, number]): [number, number, number] {
  const s = (colorStr || "").trim();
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
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
    }
  }
  const m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return fallback;
}

/**
 * AI conversion particle loading overlay (PDF 3, Section 5.4).
 *
 * - Shown ONLY during AI conversion (nowhere else in the app). No text label.
 * - Field of 80..160 tiny crisp particles (1..2.5dp, a few slightly larger)
 *   automatically reduced on low-end devices (<= 4 CPU cores).
 * - Uses theme tokens (works cleanly in both light and dark themes).
 * - Single soft glowing light at the center; particles orbit and drift gently around it.
 * - Pauses when document is hidden or off-screen; respects prefers-reduced-motion.
 * - Fades out softly (~250ms) when conversion ends.
 */
export default function PageParticleLoader({
  active,
  pageSeed = "page",
}: PageParticleLoaderProps) {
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
    const timer = setTimeout(() => setMounted(false), 260);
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

    const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);

    const resolvePalette = () => {
      const root = document.documentElement;
      const isDark =
        root.classList.contains("dark") ||
        root.getAttribute("data-theme") === "dark";
      const styles = getComputedStyle(root);
      const accentRgb = parseColorToRgb(
        styles.getPropertyValue("--color-accent") ||
          styles.getPropertyValue("--color-primary") ||
          (isDark ? "#3B82F6" : "#223A5E"),
        isDark ? [59, 130, 246] : [34, 58, 94]
      );
      const bgRgb = parseColorToRgb(
        styles.getPropertyValue("--color-surface") || (isDark ? "#0B1120" : "#F8FAFC"),
        isDark ? [11, 17, 32] : [248, 250, 252]
      );
      const primaryRgb: [number, number, number] = isDark ? [241, 245, 249] : [34, 58, 94];
      const secondaryRgb: [number, number, number] = isDark ? [96, 165, 250] : [59, 130, 246];
      return { isDark, accentRgb, bgRgb, primaryRgb, secondaryRgb };
    };

    let palette = resolvePalette();
    let width = Math.max(80, container.clientWidth || 180);
    let height = Math.max(100, container.clientHeight || 254);

    // Responsive lightweight particle count covering full card smoothly with zero lag
    const cores =
      typeof navigator !== "undefined" && typeof navigator.hardwareConcurrency === "number"
        ? navigator.hardwareConcurrency
        : 6;
    const isLowEnd = cores <= 4;
    const computeCount = (w: number, h: number) => {
      const areaFactor = Math.min(2.2, Math.max(0.9, (w * h) / (180 * 254)));
      const base = isLowEnd ? 95 : 155;
      return Math.round(base * areaFactor);
    };

    let particleCount = computeCount(width, height);
    let posX = new Float32Array(particleCount);
    let posY = new Float32Array(particleCount);
    let velX = new Float32Array(particleCount);
    let velY = new Float32Array(particleCount);
    let waveAmp = new Float32Array(particleCount);
    let waveFreq = new Float32Array(particleCount);
    let wavePhase = new Float32Array(particleCount);
    let dotSize = new Float32Array(particleCount);
    let baseAlpha = new Float32Array(particleCount);
    let twinkleFreq = new Float32Array(particleCount);
    let twinklePhase = new Float32Array(particleCount);
    let colorBand = new Uint8Array(particleCount);

    const buildParticles = () => {
      particleCount = computeCount(width, height);
      posX = new Float32Array(particleCount);
      posY = new Float32Array(particleCount);
      velX = new Float32Array(particleCount);
      velY = new Float32Array(particleCount);
      waveAmp = new Float32Array(particleCount);
      waveFreq = new Float32Array(particleCount);
      wavePhase = new Float32Array(particleCount);
      dotSize = new Float32Array(particleCount);
      baseAlpha = new Float32Array(particleCount);
      twinkleFreq = new Float32Array(particleCount);
      twinklePhase = new Float32Array(particleCount);
      colorBand = new Uint8Array(particleCount);

      const rand = createSeededRandom(pageSeed);
      const minDim = Math.min(width, height);

      for (let i = 0; i < particleCount; i++) {
        // Uniform full-card galaxy distribution with multi-directional flow streams
        posX[i] = rand() * width;
        posY[i] = rand() * height;
        const streamAngle = rand() * Math.PI * 2;
        const speed = minDim * (0.04 + rand() * 0.08);
        velX[i] = Math.cos(streamAngle) * speed;
        velY[i] = Math.sin(streamAngle) * speed;

        waveAmp[i] = minDim * (0.025 + rand() * 0.055);
        waveFreq[i] = 0.35 + rand() * 0.75;
        wavePhase[i] = rand() * Math.PI * 2;

        const isStar = rand() < 0.14;
        dotSize[i] = isStar ? 1.85 + rand() * 0.85 : 0.75 + rand() * 1.0;
        baseAlpha[i] = isStar ? 0.65 + rand() * 0.25 : 0.24 + rand() * 0.48;
        twinkleFreq[i] = 0.7 + rand() * 1.4;
        twinklePhase[i] = rand() * Math.PI * 2;
        const pick = rand();
        colorBand[i] = pick < 0.45 ? 0 : pick < 0.8 ? 1 : 2;
      }
    };

    const resize = () => {
      width = Math.max(80, container.clientWidth || 180);
      height = Math.max(100, container.clientHeight || 254);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      palette = resolvePalette();
      buildParticles();
    };
    resize();

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(container);

    const drawFrame = (tSec: number) => {
      const { isDark, accentRgb, bgRgb, primaryRgb, secondaryRgb } = palette;

      // Full-card theme-aware surface base
      ctx.fillStyle = `rgb(${bgRgb[0]}, ${bgRgb[1]}, ${bgRgb[2]})`;
      ctx.fillRect(0, 0, width, height);

      // Soft drifting galaxy nebula waves sweeping smoothly across the full card
      const w1x = width * (0.5 + 0.28 * Math.sin(tSec * 0.42));
      const w1y = height * (0.38 + 0.24 * Math.cos(tSec * 0.36));
      const r1 = Math.max(width, height) * 0.72;
      const neb1 = ctx.createRadialGradient(w1x, w1y, 0, w1x, w1y, r1);
      neb1.addColorStop(
        0,
        isDark
          ? `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.16)`
          : `rgba(${secondaryRgb[0]}, ${secondaryRgb[1]}, ${secondaryRgb[2]}, 0.14)`
      );
      neb1.addColorStop(
        0.5,
        isDark
          ? `rgba(${secondaryRgb[0]}, ${secondaryRgb[1]}, ${secondaryRgb[2]}, 0.06)`
          : `rgba(${primaryRgb[0]}, ${primaryRgb[1]}, ${primaryRgb[2]}, 0.06)`
      );
      neb1.addColorStop(1, `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0)`);
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, width, height);

      const w2x = width * (0.5 - 0.26 * Math.cos(tSec * 0.33));
      const w2y = height * (0.64 + 0.22 * Math.sin(tSec * 0.48));
      const r2 = Math.max(width, height) * 0.65;
      const neb2 = ctx.createRadialGradient(w2x, w2y, 0, w2x, w2y, r2);
      neb2.addColorStop(
        0,
        isDark
          ? `rgba(${primaryRgb[0]}, ${primaryRgb[1]}, ${primaryRgb[2]}, 0.09)`
          : `rgba(${primaryRgb[0]}, ${primaryRgb[1]}, ${primaryRgb[2]}, 0.09)`
      );
      neb2.addColorStop(1, `rgba(${primaryRgb[0]}, ${primaryRgb[1]}, ${primaryRgb[2]}, 0)`);
      ctx.fillStyle = neb2;
      ctx.fillRect(0, 0, width, height);

      // Edge-to-edge multi-directional galaxy particle wave (wrap seamlessly across edges)
      const margin = 12;
      const spanW = width + margin * 2;
      const spanH = height + margin * 2;

      for (let i = 0; i < particleCount; i++) {
        const waveOffset = Math.sin(tSec * waveFreq[i] + wavePhase[i]) * waveAmp[i];
        const waveOrth = Math.cos(tSec * waveFreq[i] * 0.8 + wavePhase[i]) * (waveAmp[i] * 0.65);

        let px = ((posX[i] + velX[i] * tSec + waveOffset + margin) % spanW);
        if (px < 0) px += spanW;
        px -= margin;

        let py = ((posY[i] + velY[i] * tSec + waveOrth + margin) % spanH);
        if (py < 0) py += spanH;
        py -= margin;

        const twinkle = 0.72 + 0.28 * Math.sin(twinkleFreq[i] * tSec + twinklePhase[i]);
        const alpha = Math.min(1, baseAlpha[i] * twinkle);
        const band = colorBand[i];
        const rgb = band === 0 ? accentRgb : band === 1 ? primaryRgb : secondaryRgb;

        ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, dotSize[i], 0, Math.PI * 2);
        ctx.fill();
      }
    };

    // Static gentle frame when prefers-reduced-motion is enabled
    if (reducedMotion) {
      drawFrame(0);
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
      drawFrame((now - startTime) * 0.001);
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

    // Watch theme toggle changes cleanly
    const themeObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            palette = resolvePalette();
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
  }, [mounted, reducedMotion, pageSeed]);

  if (!mounted) return null;

  return (
    <div
      ref={containerRef}
      aria-busy="true"
      aria-label="Converting page"
      style={{
        opacity: visibleOpacity,
        transition: "opacity 250ms ease",
      }}
      className="absolute inset-0 z-20 pointer-events-none overflow-hidden rounded-[inherit] bg-[var(--color-surface)]"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
}
