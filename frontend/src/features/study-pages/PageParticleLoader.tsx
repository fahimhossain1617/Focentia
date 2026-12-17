"use client";

import { useEffect, useRef, useState } from "react";

interface PageParticleLoaderProps {
  active: boolean;
  /** Stable per-page seed so outlier dots stay fixed for a given page. */
  pageSeed?: string;
}

/** Simple deterministic PRNG (Mulberry32) so outliers & orbits are stable per page. */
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

/** Pre-render a tiny radial-gradient glow sprite once (max glow radius 7 CSS px). */
function createGlowSprite(rgb: string, alpha: number, sizePx = 32): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = sizePx;
  c.height = sizePx;
  const gctx = c.getContext("2d");
  if (gctx) {
    const half = sizePx / 2;
    const grad = gctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, `rgba(${rgb}, ${alpha})`);
    grad.addColorStop(0.45, `rgba(${rgb}, ${(alpha * 0.42).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, sizePx, sizePx);
  }
  return c;
}

/**
 * Crisp, tiny, glowing dot-grid loading overlay (Problem 1, Reference IMAGE 2).
 *
 * - Always dark navy (#02050F edges -> #030A1C center + faint #0B2A66 haze behind bright cluster)
 * - Regular 22-column rectangular grid, tiny crisp dots (1.0..1.8px ordinary, up to 2.6px at core)
 * - ZERO blur anywhere (no CSS blur, no backdrop-blur, no shadowBlur)
 * - Slow atom-like dot orbits (5..11s period), Lissajous wandering light center (~60s loop),
 *   subtle +/-12% twinkle, ~1/45 bright outliers, 48 drifting stardust specks
 * - Precomputed typed arrays, pre-rendered glow sprites, 30 fps cap, DPR capped at 2
 * - Pauses when document.hidden or off-screen (IntersectionObserver), static frame on reduced-motion
 * - NO visible text, NO pill, NO spinner — only aria-label + smooth 350ms cross-fade.
 */
export default function PageParticleLoader({
  active,
  pageSeed = "page",
}: PageParticleLoaderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  // Keep mounted briefly during fade-out so conversion finishes with a 350ms cross-fade
  const [mounted, setMounted] = useState(active);
  const [visibleOpacity, setVisibleOpacity] = useState(active ? 1 : 0);

  useEffect(() => {
    if (active) {
      setMounted(true);
      const raf = requestAnimationFrame(() => setVisibleOpacity(1));
      return () => cancelAnimationFrame(raf);
    } else {
      setVisibleOpacity(0);
      const timer = setTimeout(() => setMounted(false), 360);
      return () => clearTimeout(timer);
    }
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
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    const COLUMNS = 22;
    const STARDUST_COUNT = 48;
    const FRAME_INTERVAL_MS = 1000 / 30; // Strict 30 fps cap

    // Pre-rendered tiny glow sprites (zero per-frame gradient allocations)
    const glowSpriteWhite = createGlowSprite("186, 230, 253", 0.14);
    const glowSpriteSky = createGlowSprite("56, 189, 248", 0.13);
    const hazeSprite = createGlowSprite("11, 42, 102", 0.1, 128);

    let width = Math.max(80, container.clientWidth || 180);
    let height = Math.max(100, container.clientHeight || 254);

    // Precomputed typed arrays for grid dots
    let dotCount = 0;
    let baseX = new Float32Array(0);
    let baseY = new Float32Array(0);
    let orbitAmp = new Float32Array(0);
    let orbitWx = new Float32Array(0);
    let orbitWy = new Float32Array(0);
    let orbitPx = new Float32Array(0);
    let orbitPy = new Float32Array(0);
    let twinkleW = new Float32Array(0);
    let twinkleP = new Float32Array(0);
    let isOutlier = new Uint8Array(0);

    // Precomputed typed arrays for stardust specks
    const dustX = new Float32Array(STARDUST_COUNT);
    const dustY = new Float32Array(STARDUST_COUNT);
    const dustVx = new Float32Array(STARDUST_COUNT);
    const dustVy = new Float32Array(STARDUST_COUNT);
    const dustR = new Float32Array(STARDUST_COUNT);
    const dustA = new Float32Array(STARDUST_COUNT);

    const buildGrid = () => {
      const rand = createSeededRandom(pageSeed);
      const pitch = width / COLUMNS;
      const rows = Math.max(1, Math.ceil(height / pitch));
      const count = COLUMNS * rows;
      dotCount = count;

      baseX = new Float32Array(count);
      baseY = new Float32Array(count);
      orbitAmp = new Float32Array(count);
      orbitWx = new Float32Array(count);
      orbitWy = new Float32Array(count);
      orbitPx = new Float32Array(count);
      orbitPy = new Float32Array(count);
      twinkleW = new Float32Array(count);
      twinkleP = new Float32Array(count);
      isOutlier = new Uint8Array(count);

      const ampScale = Math.max(0.55, Math.min(1, width / 320));
      let idx = 0;
      for (let r = 0; r < rows; r++) {
        const y = (r + 0.5) * pitch;
        for (let c = 0; c < COLUMNS; c++) {
          baseX[idx] = (c + 0.5) * pitch;
          baseY[idx] = y;
          orbitAmp[idx] = (0.6 + rand() * 1.6) * ampScale;
          const periodX = 5 + rand() * 6; // 5..11s
          const periodY = 5 + rand() * 6;
          orbitWx[idx] = (Math.PI * 2) / periodX;
          orbitWy[idx] = (Math.PI * 2) / periodY;
          orbitPx[idx] = rand() * Math.PI * 2;
          orbitPy[idx] = rand() * Math.PI * 2;
          const twPeriod = 3 + rand() * 4; // 3..7s
          twinkleW[idx] = (Math.PI * 2) / twPeriod;
          twinkleP[idx] = rand() * Math.PI * 2;
          isOutlier[idx] = rand() < 1 / 45 ? 1 : 0;
          idx++;
        }
      }

      for (let i = 0; i < STARDUST_COUNT; i++) {
        dustX[i] = rand() * width;
        dustY[i] = rand() * height;
        const speed = 2 + rand() * 4; // 2..6 px/sec
        const angle = rand() * Math.PI * 2;
        dustVx[i] = Math.cos(angle) * speed;
        dustVy[i] = Math.sin(angle) * speed;
        dustR[i] = 0.5 + rand() * 0.3; // 0.5..0.8 px
        dustA[i] = 0.15 + rand() * 0.2; // 0.15..0.35
      }
    };

    let bgGradient: CanvasGradient | null = null;
    const resize = () => {
      width = Math.max(80, container.clientWidth || 180);
      height = Math.max(100, container.clientHeight || 254);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bgGradient = ctx.createRadialGradient(
        width * 0.52,
        height * 0.46,
        0,
        width * 0.52,
        height * 0.46,
        Math.max(width, height) * 0.72
      );
      bgGradient.addColorStop(0, "#030A1C");
      bgGradient.addColorStop(1, "#02050F");
      buildGrid();
    };
    resize();

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(container);

    const drawFrame = (tSec: number, dtSec: number) => {
      // 1. Almost-black navy background (#02050F edges -> #030A1C center)
      ctx.fillStyle = bgGradient || "#02050F";
      ctx.fillRect(0, 0, width, height);

      // 2. Lissajous wandering light centers (~60s full loop)
      const cx1 = 0.5 * width + 0.18 * width * Math.sin(0.11 * tSec + 0.28);
      const cy1 = 0.5 * height + 0.15 * height * Math.sin(0.083 * tSec + 1.3);
      const cx2 = 0.5 * width + 0.2 * width * Math.cos(0.071 * tSec + 2.1);
      const cy2 = 0.5 * height + 0.17 * height * Math.sin(0.064 * tSec + 0.5);

      // Very faint radial blue haze (#0B2A66 @ ~9% opacity) behind brightest area
      const hazeSize = width * 0.92;
      ctx.drawImage(hazeSprite, cx1 - hazeSize * 0.5, cy1 - hazeSize * 0.5, hazeSize, hazeSize);

      // 3. Stardust specks (drifting 2..6 px/sec, wrapping edges)
      for (let i = 0; i < STARDUST_COUNT; i++) {
        if (dtSec > 0) {
          let sx = dustX[i] + dustVx[i] * dtSec;
          let sy = dustY[i] + dustVy[i] * dtSec;
          if (sx < 0) sx += width;
          else if (sx > width) sx -= width;
          if (sy < 0) sy += height;
          else if (sy > height) sy -= height;
          dustX[i] = sx;
          dustY[i] = sy;
        }
        ctx.fillStyle = `rgba(148, 197, 253, ${dustA[i].toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(dustX[i], dustY[i], dustR[i], 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Crisp rectangular dot grid
      const sigma1 = 0.28 * width;
      const inv2Sigma1Sq = 1 / (sigma1 * sigma1);
      const sigma2 = 0.24 * width;
      const inv2Sigma2Sq = 1 / (sigma2 * sigma2);
      // Scale base dot radius cleanly for thumbnail vs full card (1.0..1.45px ordinary, <=2.6px core)
      const baseRadius = Math.max(0.95, Math.min(1.38, width * 0.0039));

      for (let i = 0; i < dotCount; i++) {
        const bx = baseX[i];
        const by = baseY[i];
        const amp = orbitAmp[i];
        const x = bx + amp * Math.sin(orbitWx[i] * tSec + orbitPx[i]);
        const y = by + amp * Math.cos(orbitWy[i] * tSec + orbitPy[i]);

        const dx1 = x - cx1;
        const dy1 = y - cy1;
        const i1 = Math.exp(-(dx1 * dx1 + dy1 * dy1) * inv2Sigma1Sq);

        const dx2 = x - cx2;
        const dy2 = y - cy2;
        const i2 = 0.35 * Math.exp(-(dx2 * dx2 + dy2 * dy2) * inv2Sigma2Sq);

        const rawIntensity = Math.min(1, i1 + i2);
        const twinkle = 1 + 0.12 * Math.sin(twinkleW[i] * tSec + twinkleP[i]);
        const outlier = isOutlier[i] === 1;

        let alpha = Math.min(1, (0.22 + 0.78 * rawIntensity) * twinkle);
        let radius = baseRadius * (1 + 0.9 * rawIntensity);
        let rCol: number;
        let gCol: number;
        let bCol: number;

        if (outlier && rawIntensity < 0.55) {
          // Scattered bright outlier (#38BDF8, 1.5x larger, tiny glow)
          rCol = 56;
          gCol = 189;
          bCol = 248;
          alpha = Math.min(0.95, 0.78 * twinkle);
          radius = Math.min(2.4, baseRadius * 1.5);
        } else if (rawIntensity > 0.65) {
          // Core: #BAE6FD -> #FFFFFF
          const t = (rawIntensity - 0.65) / 0.35;
          rCol = Math.round(186 + (255 - 186) * t);
          gCol = Math.round(230 + (255 - 230) * t);
          bCol = Math.round(253 + (255 - 253) * t);
        } else if (rawIntensity > 0.25) {
          // Mid: #2563EB -> #38BDF8 -> #BAE6FD
          const t = (rawIntensity - 0.25) / 0.4;
          rCol = Math.round(37 + (186 - 37) * t);
          gCol = Math.round(99 + (230 - 99) * t);
          bCol = Math.round(235 + (253 - 235) * t);
        } else {
          // Farther / edges: #1D4ED8 / #1E3A8A
          const t = rawIntensity / 0.25;
          rCol = Math.round(29 + (37 - 29) * t);
          gCol = Math.round(58 + (99 - 58) * t);
          bCol = Math.round(138 + (235 - 138) * t);
        }

        radius = Math.min(2.6, radius);

        // Pre-rendered glow sprite ONLY for brightest ~15% of dots & outliers (max glow radius 7 CSS px)
        if (rawIntensity > 0.52 || outlier) {
          const glowR = Math.min(7, radius * 3);
          const sprite = rawIntensity > 0.7 ? glowSpriteWhite : glowSpriteSky;
          ctx.drawImage(sprite, x - glowR, y - glowR, glowR * 2, glowR * 2);
        }

        ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    // If prefers-reduced-motion: draw one static crisp frame and do not animate
    if (reducedMotion) {
      drawFrame(0, 0);
      return () => {
        ro?.disconnect();
      };
    }

    let rafId: number | null = null;
    let isInView = true;
    let isPageVisible = typeof document === "undefined" ? true : !document.hidden;
    let startTime = performance.now();
    let lastDrawTime = 0;

    const tick = (now: number) => {
      if (!isInView || !isPageVisible) {
        rafId = null;
        return;
      }
      if (now - lastDrawTime >= FRAME_INTERVAL_MS) {
        const dtSec = lastDrawTime > 0 ? Math.min(0.1, (now - lastDrawTime) / 1000) : 0;
        const tSec = (now - startTime) / 1000;
        lastDrawTime = now;
        drawFrame(tSec, dtSec);
      }
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (rafId === null && isInView && isPageVisible) {
        lastDrawTime = 0;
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

    // Draw first frame immediately so there is zero blank flash
    drawFrame(0, 0);
    startLoop();

    return () => {
      stopLoop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      io?.disconnect();
      ro?.disconnect();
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
        transition: "opacity 350ms ease",
      }}
      className="absolute inset-0 z-20 pointer-events-none overflow-hidden rounded-[inherit] bg-[#02050F]"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
}
