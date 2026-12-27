'use client';

import { useEffect, useRef } from 'react';

type Dot = { hx: number; hy: number; x: number; y: number; vx: number; vy: number; ink: boolean; heat: number };

/** Footer signature: a dot grid where the word is drawn by brighter dots and about
 *  two thirds of the letters are visible. The cursor pushes and swirls the dots like smoke. */
export default function FooterWordmark({ word = 'FOCENTIA', theme = 'light' }: { word?: string; theme?: 'light' | 'dark' }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const ink = theme === 'light' ? '#223A5E' : '#D2E0F2';
    const faint = theme === 'light' ? '#C4D2E6' : '#1F2937';
    const hot = theme === 'light' ? '#3A67B0' : '#8AAEE0';
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let dots: Dot[] = [], w = 0, h = 0, raf = 0;
    const m = { x: -999, y: -999, vx: 0, vy: 0 };

    const build = () => {
      const d = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth; h = canvas.clientHeight;
      if (w < 1 || h < 1) return;
      canvas.width = w * d; canvas.height = h * d;
      ctx.setTransform(d, 0, 0, d, 0, 0);
      // draw the word off-screen, twice as tall as the footer, so its lower half is cut away
      const off = document.createElement('canvas');
      off.width = w; off.height = h;
      const o = off.getContext('2d', { willReadFrequently: true });
      if (!o) return;
      let size = h * 2;
      o.font = `800 ${size}px system-ui, sans-serif`;
      const measured = o.measureText(word).width;
      if (measured > 0) size *= Math.min(1, (w * 0.96) / measured);
      o.font = `800 ${size}px system-ui, sans-serif`;
      o.textAlign = 'center';
      o.textBaseline = 'alphabetic';
      // cap height is about 0.72em. Show the top 68% of the letters, using 82% of the footer height
      const visible = 0.68;
      const rawStretch = (0.82 * h) / (visible * 0.72 * size);
      const stretch = w < 1024 ? Math.min(rawStretch, 1.22) : Math.min(rawStretch, 1.45);
      o.translate(w / 2, h);
      o.scale(1, stretch);
      o.fillText(word, 0, (1 - visible) * 0.72 * size);
      const data = o.getImageData(0, 0, w, h).data;
      const gap = w < 640 ? 4 : w < 1024 ? 6 : 9;
      dots = [];
      for (let y = gap / 2; y < h; y += gap)
        for (let x = gap / 2; x < w; x += gap) {
          const on = data[(Math.floor(y) * w + Math.floor(x)) * 4 + 3] > 128;
          dots.push({ hx: x, hy: y, x, y, vx: 0, vy: 0, ink: on, heat: 0 });
        }
      paint();
    };

    const paint = () => {
      ctx.clearRect(0, 0, w, h);
      const r = w < 640 ? 1.1 : w < 1024 ? 1.6 : 2.4;
      for (const p of dots) {
        ctx.fillStyle = p.heat > 0.15 ? hot : p.ink ? ink : faint;
        const s = (p.ink ? r : r * 0.6) * (1 + p.heat * 0.3);
        ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, 6.283); ctx.fill();
      }
    };

    const loop = () => {
      let moving = false;
      const radius = w < 640 ? 60 : 75;
      for (const p of dots) {
        const dx = p.x - m.x, dy = p.y - m.y, dist = Math.hypot(dx, dy);
        if (dist < radius) {
          const f = (1 - dist / radius) ** 2;
          p.vx += (dx / (dist || 1)) * f * 0.72 - (dy / (dist || 1)) * f * 0.46 + m.vx * f * 0.024;
          p.vy += (dy / (dist || 1)) * f * 0.72 + (dx / (dist || 1)) * f * 0.46 + m.vy * f * 0.024;
        }
        p.vx = (p.vx + (p.hx - p.x) * 0.018) * 0.9;
        p.vy = (p.vy + (p.hy - p.y) * 0.018) * 0.9;
        p.x += p.vx; p.y += p.vy;
        p.heat = Math.min(1, Math.hypot(p.x - p.hx, p.y - p.hy) / 30);
        if (Math.abs(p.vx) + Math.abs(p.vy) > 0.03 || p.heat > 0.02) moving = true;
      }
      m.vx *= 0.85; m.vy *= 0.85;
      paint();
      raf = moving ? requestAnimationFrame(loop) : 0;
    };

    const updatePoint = (clientX: number, clientY: number, resetVelocity = false) => {
      if (reduce) return;
      const b = canvas.getBoundingClientRect();
      const x = clientX - b.left, y = clientY - b.top;
      if (y < -90 || y > h + 90) {
        m.x = m.y = -999;
        return;
      }
      m.vx = resetVelocity || m.x < -900 ? 0 : Math.max(-42, Math.min(42, x - m.x));
      m.vy = resetVelocity || m.y < -900 ? 0 : Math.max(-42, Math.min(42, y - m.y));
      m.x = x; m.y = y;
      if (!raf) raf = requestAnimationFrame(loop);
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      updatePoint(e.clientX, e.clientY);
    };

    let lastTouchX = -999;
    let lastTouchY = -999;

    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      lastTouchX = t.clientX;
      lastTouchY = t.clientY;
      updatePoint(t.clientX, t.clientY, true);
    };

    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      const sdx = lastTouchX < -900 ? 0 : Math.max(-42, Math.min(42, t.clientX - lastTouchX));
      const sdy = lastTouchY < -900 ? 0 : Math.max(-42, Math.min(42, t.clientY - lastTouchY));
      lastTouchX = t.clientX;
      lastTouchY = t.clientY;
      updatePoint(t.clientX, t.clientY, false);
      if (m.x > -900) {
        if (Math.abs(sdx) > Math.abs(m.vx)) m.vx = sdx;
        if (Math.abs(sdy) > Math.abs(m.vy)) m.vy = sdy;
      }
    };

    const leave = () => {
      m.x = m.y = -999;
      lastTouchX = lastTouchY = -999;
    };

    const ro = new ResizeObserver(build);
    ro.observe(canvas);
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', leave, { passive: true });
    window.addEventListener('touchcancel', leave, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', leave);
      window.removeEventListener('touchcancel', leave);
      document.documentElement.removeEventListener('pointerleave', leave);
    };
  }, [word, theme]);

  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={word}
      className="block w-full h-[clamp(64px,16.5vw,168px)] lg:h-[clamp(120px,min(26vh,16.5vw),270px)]"
    />
  );
}
