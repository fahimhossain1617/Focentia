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
          "#3B82F6",
        [59, 130, 246]
      );
      const bgRgb = parseColorToRgb(
        styles.getPropertyValue("--color-surface") || (isDark ? "#0B1120" : "#F8FAFC"),
        isDark ? [11, 17, 32] : [248, 250, 252]
      );
      const softRgb: [number, number, number] = isDark ? [241, 245, 249] : [34, 58, 94];
      return { isDark, accentRgb, bgRgb, softRgb };
    };

    let palette = resolvePalette();
    let width = Math.max(80, container.clientWidth || 180);
    let height = Math.max(100, container.clientHeight || 254);

    // Determine fixed small particle count (80..160), lowered on low-end devices
    const cores =
      typeof navigator !== "undefined" && typeof navigator.hardwareConcurrency === "number"
        ? navigator.hardwareConcurrency
        : 6;
    const isLowEnd = cores <= 4;
    const computeCount = (w: number) => {
      if (isLowEnd) return w < 220 ? 80 : 100;
      return w < 220 ? 110 : 148;
    };

    let particleCount = computeCount(width);
    let baseRadius = new Float32Array(particleCount);
    let radialWobbleAmp = new Float32Array(particleCount);
    let radialWobbleFreq = new Float32Array(particleCount);
    let radialWobblePhase = new Float32Array(particleCount);
    let angle0 = new Float32Array(particleCount);
    let angularSpeed = new Float32Array(particleCount);
    let ellipticalRatio = new Float32Array(particleCount);
    let tilt = new Float32Array(particleCount);
    let dotSize = new Float32Array(particleCount);
    let baseAlpha = new Float32Array(particleCount);
    let twinkleFreq = new Float32Array(particleCount);
    let twinklePhase = new Float32Array(particleCount);
    let isAccent = new Uint8Array(particleCount);

    const buildParticles = () => {
      particleCount = computeCount(width);
      baseRadius = new Float32Array(particleCount);
      radialWobbleAmp = new Float32Array(particleCount);
      radialWobbleFreq = new Float32Array(particleCount);
      radialWobblePhase = new Float32Array(particleCount);
      angle0 = new Float32Array(particleCount);
      angularSpeed = new Float32Array(particleCount);
      ellipticalRatio = new Float32Array(particleCount);
      tilt = new Float32Array(particleCount);
      dotSize = new Float32Array(particleCount);
      baseAlpha = new Float32Array(particleCount);
      twinkleFreq = new Float32Array(particleCount);
      twinklePhase = new Float32Array(particleCount);
      isAccent = new Uint8Array(particleCount);

      const rand = createSeededRandom(pageSeed);
      const minDim = Math.min(width, height);
      const maxOrbit = minDim * 0.44;
      const minOrbit = minDim * 0.08;

      for (let i = 0; i < particleCount; i++) {
        // Spread particles smoothly across inner, middle, and outer shells
        const shell = Math.pow(rand(), 0.72);
        baseRadius[i] = minOrbit + shell * (maxOrbit - minOrbit);
        radialWobbleAmp[i] = minDim * (0.012 + rand() * 0.025);
        radialWobbleFreq[i] = 0.25 + rand() * 0.45;
        radialWobblePhase[i] = rand() * Math.PI * 2;
        angle0[i] = rand() * Math.PI * 2;
        const dir = rand() < 0.78 ? 1 : -1;
        angularSpeed[i] = dir * (0.14 + rand() * 0.22) * (1.15 - shell * 0.45);
        ellipticalRatio[i] = 0.78 + rand() * 0.36;
        tilt[i] = (rand() - 0.5) * 0.6;

        // Crisp dots ~1..2.5dp, with a few slightly larger for depth
        const big = rand() < 0.1;
        dotSize[i] = big ? 1.8 + rand() * 0.9 : 0.75 + rand() * 0.95;
        baseAlpha[i] = big ? 0.68 + rand() * 0.24 : 0.26 + rand() * 0.48;
        twinkleFreq[i] = 0.6 + rand() * 1.1;
        twinklePhase[i] = rand() * Math.PI * 2;
        isAccent[i] = rand() < 0.52 ? 1 : 0;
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
      const { isDark, accentRgb, bgRgb, softRgb } = palette;
      const cx = width * 0.5;
      const cy = height * 0.5;
      const minDim = Math.min(width, height);

      // Clean theme-aware background surface
      ctx.fillStyle = `rgb(${bgRgb[0]}, ${bgRgb[1]}, ${bgRgb[2]})`;
      ctx.fillRect(0, 0, width, height);

      // Single soft glowing light at the center (gentle, never harsh)
      const pulse = 1 + 0.08 * Math.sin(tSec * 1.15);
      const glowR = minDim * 0.42 * pulse;
      const centerGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowR);
      if (isDark) {
        centerGrad.addColorStop(0, `rgba(${softRgb[0]}, ${softRgb[1]}, ${softRgb[2]}, 0.16)`);
        centerGrad.addColorStop(0.26, `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.20)`);
        centerGrad.addColorStop(0.62, `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.06)`);
        centerGrad.addColorStop(1, `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0)`);
      } else {
        centerGrad.addColorStop(0, `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.22)`);
        centerGrad.addColorStop(0.32, `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.11)`);
        centerGrad.addColorStop(0.68, `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.03)`);
        centerGrad.addColorStop(1, `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0)`);
      }
      ctx.fillStyle = centerGrad;
      ctx.fillRect(0, 0, width, height);

      // Tiny crisp core dot at exact center
      const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(8, minDim * 0.055));
      coreGrad.addColorStop(
        0,
        isDark
          ? "rgba(255, 255, 255, 0.55)"
          : `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0.42)`
      );
      coreGrad.addColorStop(1, `rgba(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]}, 0)`);
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(8, minDim * 0.055), 0, Math.PI * 2);
      ctx.fill();

      // Tiny crisp orbiting particles
      for (let i = 0; i < particleCount; i++) {
        const theta = angle0[i] + angularSpeed[i] * tSec;
        const r =
          baseRadius[i] +
          radialWobbleAmp[i] * Math.sin(radialWobbleFreq[i] * tSec + radialWobblePhase[i]);
        const lx = Math.cos(theta) * r;
        const ly = Math.sin(theta) * r * ellipticalRatio[i];
        const cosT = Math.cos(tilt[i]);
        const sinT = Math.sin(tilt[i]);
        const px = cx + lx * cosT - ly * sinT;
        const py = cy + lx * sinT + ly * cosT;

        const twinkle = 0.8 + 0.2 * Math.sin(twinkleFreq[i] * tSec + twinklePhase[i]);
        const alpha = Math.min(1, baseAlpha[i] * twinkle);
        const rgb = isAccent[i] === 1 ? accentRgb : softRgb;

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
