"use client";

import React, { useEffect, useRef } from "react";

const SILK_AURORA_COLORS = [
  [34, 58, 94],
  [74, 108, 155],
  [147, 197, 253],
  [195, 218, 244],
] as const;

const SILK_AURORA_BLOBS = [
  { x: 0.14, y: 0.08, r: 0.92, a: 0.9, sx: 0.28, sy: 0.2, ph: 0.1 },
  { x: 0.56, y: 0.14, r: 0.86, a: 0.78, sx: 0.24, sy: 0.3, ph: 1.6 },
  { x: 0.9, y: 0.08, r: 0.82, a: 0.7, sx: 0.3, sy: 0.24, ph: 3.0 },
  { x: 0.36, y: 0.34, r: 0.76, a: 0.65, sx: 0.26, sy: 0.34, ph: 4.3 },
] as const;

export function SilkAuroraCanvas({ className = "ff-aurora-canvas" }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let rafId = 0;
    let disposed = false;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (ts: number) => {
      if (width && height) {
        const t = ts * 0.00042;
        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, width, height);
        const maxDim = Math.max(width, height);
        for (let i = 0; i < SILK_AURORA_BLOBS.length; i++) {
          const o = SILK_AURORA_BLOBS[i];
          const c = SILK_AURORA_COLORS[i % SILK_AURORA_COLORS.length];
          const cx = (o.x + Math.sin(t * o.sx + o.ph) * 0.06) * width;
          const cy = (o.y + Math.cos(t * o.sy + o.ph) * 0.04) * height;
          const rad = o.r * maxDim * 0.72;
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
          g.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${o.a})`);
          g.addColorStop(0.5, `rgba(${c[0]},${c[1]},${c[2]},${o.a * 0.42})`);
          g.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`);
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, width, height);
        }
      }
    };

    const tick = (ts: number) => {
      if (disposed) return;
      if (!document.hidden) {
        drawFrame(ts);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    resize();
    drawFrame(0);

    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);
    window.addEventListener("resize", resize);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      observer?.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
