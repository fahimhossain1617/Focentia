"use client";

import { useEffect, useRef, useState } from "react";

interface GridDot {
  homeX: number;
  homeY: number;
  phaseX: number;
  phaseY: number;
  speedX: number;
  speedY: number;
  ampX: number;
  ampY: number;
  twinklePhase: number;
  twinkleRate: number;
  twinkleThreshold: number;
}

export interface ParticleLoadingFieldProps {
  active: boolean;
  /** Optional minimal status label shown cleanly over the dark field (e.g., "Converting…"). */
  label?: string;
  /** Optional rounded corner class to match host card (defaults to rounded-[16px]). */
  roundedClassName?: string;
}

const MAX_DOTS = 680;
const TARGET_FPS = 30;
const FRAME_INTERVAL_MS = 1000 / TARGET_FPS;

/**
 * Pre-renders a soft radial-gradient glowing dot sprite onto an offscreen canvas.
 * Drawing scaled sprites via drawImage + globalAlpha avoids expensive per-dot shadowBlur.
 */
function createGlowSprite(
  size: number,
  coreColor: string,
  midColor: string,
  outerColor: string
): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d");
  if (!g) return c;
  const half = size / 2;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, coreColor);
  grad.addColorStop(0.28, midColor);
  grad.addColorStop(0.62, outerColor);
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/**
 * Builds an evenly spaced, edge-to-edge dot-matrix grid for a card of (width x height),
 * keeping ~14-18 columns on a phone-width card and capping total dots at MAX_DOTS.
 */
function buildDotGrid(width: number, height: number): { dots: GridDot[]; spacing: number } {
  const safeW = Math.max(80, width);
  const safeH = Math.max(100, height);

  // Aim for ~14-18 columns on phone cards (~160px-380px wide), scaling smoothly with size
  let cols = Math.max(12, Math.min(22, Math.round(safeW / 18)));
  let spacing = safeW / cols;
  let rows = Math.max(12, Math.ceil(safeH / spacing));

  // Enforce total dot budget for low CPU/battery usage
  if (cols * rows > MAX_DOTS) {
    const scaleDown = Math.sqrt((cols * rows) / MAX_DOTS);
    cols = Math.max(10, Math.floor(cols / scaleDown));
    spacing = safeW / cols;
    rows = Math.max(10, Math.floor(safeH / spacing));
  }

  const offsetX = (safeW - (cols - 1) * spacing) * 0.5;
  const offsetY = (safeH - (rows - 1) * spacing) * 0.5;
  const dots: GridDot[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // Deterministic-feeling organic per-dot variation
      const seed = r * 73.13 + c * 37.71;
      const rand = (k: number) => {
        const s = Math.sin(seed + k * 19.37) * 43758.5453;
        return s - Math.floor(s);
      };
      dots.push({
        homeX: offsetX + c * spacing,
        homeY: offsetY + r * spacing,
        phaseX: rand(1) * Math.PI * 2,
        phaseY: rand(2) * Math.PI * 2,
        speedX: 0.35 + rand(3) * 0.45,
        speedY: 0.32 + rand(4) * 0.42,
        ampX: 1.0 + rand(5) * 1.8,
        ampY: 1.0 + rand(6) * 1.8,
        twinklePhase: rand(7) * Math.PI * 2,
        twinkleRate: 0.45 + rand(8) * 0.9,
        twinkleThreshold: 0.88 + rand(9) * 0.09,
      });
    }
  }

  return { dots, spacing };
}

/**
 * Reusable full-card glowing dot-matrix loading overlay ("AI is thinking").
 * - Dark navy/near-black translucent base so the blurred page remains faintly (~10-15%) visible.
 * - Evenly spaced edge-to-edge glowing blue/white dot matrix with drifting radial light & subtle twinkle.
 * - Single <canvas> capped at DPR <= 2, ~30 fps, <= 680 dots, pre-rendered glow sprites (no shadowBlur).
 * - Automatically pauses on document.visibilityState === "hidden" or off-screen (IntersectionObserver).
 * - Respects prefers-reduced-motion with a calm static lit dot-matrix grid.
 */
export default function ParticleLoadingField({
  active,
  label,
  roundedClassName = "rounded-[16px]",
}: ParticleLoadingFieldProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId: number | null = null;
    let isIntersecting = true;
    let isPageVisible =
      typeof document === "undefined" ? true : document.visibilityState === "visible";
    let width = container.clientWidth || 180;
    let height = container.clientHeight || 250;
    const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);

    // Pre-rendered glow sprites (created once per mount)
    const dimBlueSprite = createGlowSprite(
      32,
      "rgba(96, 165, 250, 0.95)",
      "rgba(59, 130, 246, 0.55)",
      "rgba(37, 99, 235, 0.14)"
    );
    const brightWhiteBlueSprite = createGlowSprite(
      40,
      "rgba(255, 255, 255, 1)",
      "rgba(147, 197, 253, 0.85)",
      "rgba(56, 189, 248, 0.24)"
    );

    let grid = buildDotGrid(width, height);

    const renderFrame = (timeSec: number) => {
      ctx.clearRect(0, 0, width, height);

      // Slow, gentle breathing & wandering radial glow center
      const centerX = width * (0.5 + 0.14 * Math.sin(timeSec * 0.37) + 0.06 * Math.cos(timeSec * 0.21));
      const centerY = height * (0.48 + 0.14 * Math.cos(timeSec * 0.29) + 0.05 * Math.sin(timeSec * 0.19));
      const breath = 0.92 + 0.12 * Math.sin(timeSec * 0.65);
      const glowRadius = Math.max(width, height) * 0.44 * breath;
      const invGlowRadius = 1 / Math.max(1, glowRadius);

      // Subtle ambient radial halo behind the dot matrix
      const halo = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, glowRadius * 1.15);
      halo.addColorStop(0, "rgba(56, 189, 248, 0.14)");
      halo.addColorStop(0.5, "rgba(37, 99, 235, 0.06)");
      halo.addColorStop(1, "rgba(4, 7, 18, 0)");
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, width, height);

      const baseDotDiameter = Math.max(3.6, Math.min(6.4, grid.spacing * 0.34));
      const dots = grid.dots;

      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        const dx = reducedMotion
          ? 0
          : Math.sin(timeSec * d.speedX + d.phaseX) * d.ampX +
            Math.cos(timeSec * d.speedX * 0.53 + d.phaseY) * (d.ampX * 0.35);
        const dy = reducedMotion
          ? 0
          : Math.cos(timeSec * d.speedY + d.phaseY) * d.ampY +
            Math.sin(timeSec * d.speedY * 0.47 + d.phaseX) * (d.ampY * 0.35);

        const x = d.homeX + dx;
        const y = d.homeY + dy;

        const dist = Math.hypot(x - centerX, y - centerY);
        const normDist = Math.min(1.35, dist * invGlowRadius);
        // Smooth Gaussian-like falloff from glow center
        const proximity = Math.exp(-normDist * normDist * 2.15);

        // Occasional soft twinkle pulse
        let twinkle = 0;
        if (!reducedMotion) {
          const wave = 0.5 + 0.5 * Math.sin(timeSec * d.twinkleRate + d.twinklePhase);
          if (wave > d.twinkleThreshold) {
            const t = (wave - d.twinkleThreshold) / (1 - d.twinkleThreshold);
            twinkle = t * t * (3 - 2 * t); // smoothstep
          }
        }

        const intensity = Math.min(1, proximity + twinkle * 0.65);
        const sizeBoost = 1 + proximity * 0.72 + twinkle * 0.55;
        const drawSize = baseDotDiameter * sizeBoost * 2.15;
        const half = drawSize * 0.5;

        // Dim blue base dot (always visible so the matrix spans edge-to-edge)
        ctx.globalAlpha = Math.min(1, 0.2 + proximity * 0.55);
        ctx.drawImage(dimBlueSprite, x - half, y - half, drawSize, drawSize);

        // Bright light-blue-to-white core for dots near the glow center or twinkling
        if (intensity > 0.24) {
          ctx.globalAlpha = Math.min(1, (intensity - 0.18) * 1.12);
          const brightSize = drawSize * (1.05 + twinkle * 0.25);
          const bHalf = brightSize * 0.5;
          ctx.drawImage(brightWhiteBlueSprite, x - bHalf, y - bHalf, brightSize, brightSize);
        }
      }

      ctx.globalAlpha = 1;
    };

    const resize = () => {
      width = Math.max(80, container.clientWidth || 180);
      height = Math.max(100, container.clientHeight || 250);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      grid = buildDotGrid(width, height);
      if (reducedMotion) {
        renderFrame(0);
      }
    };
    resize();

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(container);

    if (reducedMotion) {
      renderFrame(0);
      return () => {
        ro?.disconnect();
      };
    }

    let lastDrawMs = 0;
    const startTimeMs = performance.now();

    const loop = (nowMs: number) => {
      if (!isIntersecting || !isPageVisible) {
        rafId = null;
        return;
      }
      if (nowMs - lastDrawMs >= FRAME_INTERVAL_MS) {
        lastDrawMs = nowMs;
        renderFrame((nowMs - startTimeMs) * 0.001);
      }
      rafId = requestAnimationFrame(loop);
    };

    const syncLoopState = () => {
      if (isIntersecting && isPageVisible) {
        if (rafId === null) {
          lastDrawMs = 0;
          rafId = requestAnimationFrame(loop);
        }
      } else if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const onVisibilityChange = () => {
      isPageVisible = document.visibilityState === "visible";
      syncLoopState();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              isIntersecting = entries.some((e) => e.isIntersecting);
              syncLoopState();
            },
            { threshold: 0.05 }
          )
        : null;
    io?.observe(container);

    syncLoopState();

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      io?.disconnect();
      ro?.disconnect();
    };
  }, [active, reducedMotion]);

  if (!active) return null;

  return (
    <div
      ref={containerRef}
      role="status"
      aria-busy="true"
      aria-label={label || "Processing page"}
      className={`absolute inset-0 z-20 pointer-events-none overflow-hidden ${roundedClassName} bg-[#040712]/[0.87] backdrop-blur-[6px]`}
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
      {label && (
        <div className="absolute inset-x-0 bottom-3 flex justify-center px-2">
          <span className="px-2.5 py-1 rounded-full bg-[#070d1f]/80 border border-blue-400/25 text-[11px] font-medium text-blue-100/95 tracking-wide shadow-sm">
            {label}
          </span>
        </div>
      )}
    </div>
  );
}
