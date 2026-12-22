"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface LightConfettiBurstProps {
  /** Monotonic positive number triggering a single short burst when incremented. 0 = inactive/removed. */
  burstKey: number;
  onComplete?: () => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vRot: number;
  color: string;
}

const PARTICLE_COUNT = 30;
const DURATION_MS = 1050; // Strictly under 1.2 s

/**
 * Short, lightweight canvas confetti burst (~30 small theme-colored pieces, <1.2s).
 * Cancels all animation frames and unmounts the canvas cleanly on completion,
 * visibility change, popup close, or unmount. Respects prefers-reduced-motion.
 */
export default function LightConfettiBurst({ burstKey, onComplete }: LightConfettiBurstProps) {
  const [activeKey, setActiveKey] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!burstKey || burstKey <= 0 || typeof window === "undefined") {
      setActiveKey(0);
      return;
    }
    const reduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setActiveKey(0);
      onCompleteRef.current?.();
      return;
    }
    setActiveKey(burstKey);
  }, [burstKey]);

  useEffect(() => {
    if (!activeKey || typeof window === "undefined") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setActiveKey(0);
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.scale(dpr, dpr);

    // Theme navy-blue tokens only
    const cs = getComputedStyle(document.documentElement);
    const palette = [
      cs.getPropertyValue("--primary").trim() || "#223A5E",
      cs.getPropertyValue("--secondary").trim() || "#8AAEE0",
      cs.getPropertyValue("--primary-soft").trim() || "#D2E0F2",
      cs.getPropertyValue("--secondary-ink").trim() || "#4A6C9B",
    ];

    const originX = width * 0.5;
    const originY = height * 0.44;
    const particles: Particle[] = Array.from({ length: PARTICLE_COUNT }, (_, i) => {
      const spread = ((i / Math.max(1, PARTICLE_COUNT - 1)) - 0.5) * Math.PI * 1.15;
      const angle = -Math.PI / 2 + spread + (Math.random() - 0.5) * 0.25;
      const speed = 2.6 + Math.random() * 4.4;
      return {
        x: originX + (Math.random() - 0.5) * 28,
        y: originY + (Math.random() - 0.5) * 14,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.2,
        w: 4 + Math.random() * 3.5,
        h: 2.5 + Math.random() * 2.5,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.24,
        color: palette[i % palette.length],
      };
    });

    const startTime = performance.now();
    let stopped = false;

    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      ctx.clearRect(0, 0, width, height);
    };

    const handleVisibility = () => {
      if (document.visibilityState !== "visible") {
        cleanup();
        setActiveKey(0);
        onCompleteRef.current?.();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    const frame = (now: number) => {
      if (stopped) return;
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / DURATION_MS);

      ctx.clearRect(0, 0, width, height);
      const fadeAlpha = t < 0.55 ? 1 : Math.max(0, 1 - (t - 0.55) / 0.45);

      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.16; // gentle gravity
        p.vx *= 0.985;
        p.rot += p.vRot;

        ctx.save();
        ctx.globalAlpha = fadeAlpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }

      if (t >= 1) {
        cleanup();
        setActiveKey(0);
        onCompleteRef.current?.();
        return;
      }

      rafRef.current = requestAnimationFrame(frame);
    };

    rafRef.current = requestAnimationFrame(frame);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      cleanup();
    };
  }, [activeKey]);

  if (!activeKey || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 z-[140] pointer-events-none"
    />,
    document.body
  );
}
