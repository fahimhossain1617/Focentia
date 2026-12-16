"use client";

import { useEffect, useRef, useState } from "react";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  phase: number;
  driftAmp: number;
  driftSpeed: number;
  colorIdx: number;
}

interface PageParticleLoaderProps {
  active: boolean;
}

/**
 * Lightweight Canvas + requestAnimationFrame particle overlay rendered directly
 * over a page card while AI Typed conversion is running for that page.
 * - 42..64 particles (vertical + diagonal smooth drift)
 * - Soft theme-aware ambient glow (dark & light themes)
 * - Pauses automatically when off-screen (IntersectionObserver)
 * - Respects prefers-reduced-motion
 */
export default function PageParticleLoader({ active }: PageParticleLoaderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    if (!active || reducedMotion) return;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId: number | null = null;
    let isVisible = true;
    let width = container.clientWidth || 180;
    let height = container.clientHeight || 250;
    const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);

    const resize = () => {
      width = Math.max(80, container.clientWidth || 180);
      height = Math.max(100, container.clientHeight || 250);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(container);

    // 44..64 particles scaled gently by card area
    const particleCount = Math.max(42, Math.min(64, Math.round((width * height) / 1100)));
    const particles: Particle[] = Array.from({ length: particleCount }, (_, i) => {
      const diagonal = i % 3 === 0;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: diagonal ? (Math.random() * 0.35 + 0.14) * (i % 2 === 0 ? 1 : -1) : (Math.random() - 0.5) * 0.12,
        vy: Math.random() * 0.55 + 0.22,
        radius: Math.random() * 1.6 + 0.9,
        alpha: Math.random() * 0.45 + 0.3,
        phase: Math.random() * Math.PI * 2,
        driftAmp: Math.random() * 0.38 + 0.12,
        driftSpeed: Math.random() * 0.025 + 0.012,
        colorIdx: i % 3,
      };
    });

    const isDark = () =>
      typeof document !== "undefined" && document.documentElement.classList.contains("dark");

    let shimmerT = 0;

    const frame = () => {
      if (!isVisible) {
        rafId = null;
        return;
      }

      ctx.clearRect(0, 0, width, height);
      shimmerT += 0.018;

      const dark = isDark();
      // Subtle moving vertical glow band
      const glowY = ((Math.sin(shimmerT) + 1) * 0.5) * height;
      const grad = ctx.createLinearGradient(0, glowY - height * 0.35, 0, glowY + height * 0.35);
      if (dark) {
        grad.addColorStop(0, "rgba(59, 130, 246, 0)");
        grad.addColorStop(0.5, "rgba(96, 165, 250, 0.14)");
        grad.addColorStop(1, "rgba(59, 130, 246, 0)");
      } else {
        grad.addColorStop(0, "rgba(37, 99, 235, 0)");
        grad.addColorStop(0.5, "rgba(59, 130, 246, 0.11)");
        grad.addColorStop(1, "rgba(37, 99, 235, 0)");
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      const palette = dark
        ? ["147, 197, 253", "165, 180, 252", "125, 211, 252"]
        : ["37, 99, 235", "79, 70, 229", "14, 165, 233"];

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.phase += p.driftSpeed;
        p.x += p.vx + Math.sin(p.phase) * p.driftAmp;
        p.y += p.vy;

        if (p.y > height + 6) {
          p.y = -6;
          p.x = Math.random() * width;
        }
        if (p.x < -6) p.x = width + 6;
        else if (p.x > width + 6) p.x = -6;

        const pulseAlpha = p.alpha * (0.7 + 0.3 * Math.sin(p.phase * 1.4));
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${palette[p.colorIdx]}, ${pulseAlpha.toFixed(3)})`;
        ctx.fill();
      }

      rafId = requestAnimationFrame(frame);
    };

    const startLoop = () => {
      if (rafId === null && isVisible) {
        rafId = requestAnimationFrame(frame);
      }
    };

    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              const visible = entries.some((e) => e.isIntersecting);
              isVisible = visible;
              if (visible) {
                startLoop();
              } else if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
              }
            },
            { threshold: 0.05 }
          )
        : null;
    io?.observe(container);

    startLoop();

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      io?.disconnect();
      ro?.disconnect();
    };
  }, [active, reducedMotion]);

  if (!active) return null;

  return (
    <div
      ref={containerRef}
      aria-busy="true"
      className="absolute inset-0 z-20 pointer-events-none overflow-hidden rounded-[16px] bg-slate-900/18 dark:bg-slate-950/42 backdrop-blur-[1.5px]"
    >
      {reducedMotion ? (
        <div className="w-full h-full animate-pulse bg-gradient-to-b from-blue-500/10 via-indigo-500/15 to-blue-500/10" />
      ) : (
        <canvas ref={canvasRef} className="w-full h-full block" />
      )}
    </div>
  );
}
