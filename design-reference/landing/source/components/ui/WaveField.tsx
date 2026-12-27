'use client';

import { useEffect, useRef } from 'react';

/** Hero dot terrain (two wide 3D-looking dotted hills). Put it as a direct child of the hero <section>
 *  (position: relative) that contains the <h1>. It places itself from the headline:
 *  laptop -> one terrain on each side: BIG bright dots at the screen edge, shrinking to tiny dots toward the middle
 *  phone  -> one small patch in the top-right corner, above the headline
 *  The terrain swells toward the cursor and follows it smoothly. */
const PALETTE = {
  light: ['#1D4ED8', '#0284C7', '#4F46E5', '#0E7490'],
  dark: ['#60A5FA', '#22D3EE', '#818CF8', '#E0F2FE'],
};
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export default function WaveField({ theme = 'light' }: { theme?: 'light' | 'dark' }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    const hero = canvas?.parentElement;
    if (!canvas || !ctx || !hero) return;
    const colors = PALETTE[theme].map(rgb);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, titleTop = 200, raf = 0, visible = true;
    // s = strength of the cursor effect (0 = cursor away), eased so nothing jumps
    const mouse = { x: 0, y: 0, tx: 0, ty: 0, s: 0, ts: 0 };

    // colour that drifts through the palette
    const colorAt = (p: number) => {
      const n = colors.length;
      const i = Math.floor(p), f = p - i, k = f * f * (3 - 2 * f);
      const a = colors[((i % n) + n) % n], b = colors[(((i + 1) % n) + n) % n];
      return `rgb(${a.map((v, c) => Math.round(v + (b[c] - v) * k)).join(',')})`;
    };

    const draw = (ms: number) => {
      const t = reduce ? 2 : ms / 1000;
      mouse.x += (mouse.tx - mouse.x) * 0.09;
      mouse.y += (mouse.ty - mouse.y) * 0.09;
      mouse.s += (mouse.ts - mouse.s) * 0.05;
      ctx.clearRect(0, 0, w, h);

      const phone = w < 768;
      const span = phone ? w * 0.6 : w * 0.37;                    // how far a terrain reaches inward
      const top = phone ? Math.max(8, titleTop - 110) : titleTop - 5; // highest crest
      const bottom = phone ? titleTop - 4 : Math.min(h, titleTop + 540);
      const H = bottom - top;
      const cols = phone ? 26 : Math.round(span / 13);
      const rows = phone ? 13 : 36;
      // the cursor also shifts the whole wave a little (parallax)
      const drift = (mouse.x / Math.max(w, 1) - 0.5) * mouse.s * 1.4;

      const extraCols = 8;

      for (const side of phone ? [1] : [-1, 1]) {
        for (let i = -extraCols; i < cols; i++) {
          const u = i / (cols - 1); // 0 = screen edge, 1 = toward the middle (< 0 = off-screen bleed)
          // the crest line: high near the edge, rolling down toward the middle
          const roll = Math.sin(u * 5.6 - t * 0.6 + side * 0.9 + drift);
          const uPow = u >= 0 ? Math.pow(u, 1.25) : -Math.pow(-u, 1.25);
          const crest = 0.06 + 0.5 * uPow + 0.13 * roll * (1 - u * 0.5);
          ctx.fillStyle = colorAt(t / 3 + u * 0.9 + (side > 0 ? 0.7 : 0));
          for (let j = 0; j < rows; j++) {
            const v = j / (rows - 1); // 0 = back (crest), 1 = front (bottom)
            const fold = Math.sin(u * 8 + v * 4.2 - t * 0.85 + side);
            const inward = u * span + (0.5 - v) * span * 0.12 + fold * 5; // slanted flowing columns
            let x = side < 0 ? inward : w - inward;
            let y = top + H * (crest + (1 - crest) * Math.pow(v, 1.2)) + fold * H * 0.022;

            // cursor: dots rise, part slightly and light up around the pointer
            const dx = x - mouse.x, dy = y - mouse.y;
            const near = Math.exp(-(dx * dx + dy * dy) / 24000) * mouse.s;
            x += dx * near * 0.16;
            y += dy * near * 0.1 - near * 30;
            if (x < -10 || x > w + 10) continue;

            const edge = Math.min(1.22, Math.pow(1 - u, 1.15));   // big at the edge, tiny in the middle
            const light = 0.72 + 0.28 * Math.sin(u * 5.6 - t * 0.6 + v * 2.4 + side);
            const soft = Math.min(1, v * 4 + 0.22) * Math.min(1, (1 - v) * 3.2); // fade back and front
            const alpha = Math.min(1, edge * soft * light * 1.3 + near * 0.55 * (1 - Math.max(0, u) * 0.6));
            if (alpha < 0.035) continue;
            const r = (phone ? 0.5 : 0.6) + (phone ? 1.2 : 1.9) * edge * (0.65 + 0.35 * light) + near * 1.1;
            ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 6.2832);
            ctx.fill();
          }
        }
      }
      ctx.globalAlpha = 1;
    };

    const loop = (ms: number) => {
      draw(ms);
      raf = visible && !reduce ? requestAnimationFrame(loop) : 0;
    };
    const resize = () => {
      const d = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * d; canvas.height = h * d;
      ctx.setTransform(d, 0, 0, d, 0, 0);
      const title = hero.querySelector('h1');
      if (title) titleTop = title.getBoundingClientRect().top - canvas.getBoundingClientRect().top;
      draw(performance.now());
    };
    const move = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      mouse.tx = e.clientX - r.left; mouse.ty = e.clientY - r.top;
      if (mouse.s < 0.02) { mouse.x = mouse.tx; mouse.y = mouse.ty; }
      mouse.ts = 1;
    };
    const leave = (e: PointerEvent) => { if (!e.relatedTarget) mouse.ts = 0; };

    const ro = new ResizeObserver(resize);
    ro.observe(hero);
    document.fonts?.ready.then(resize);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !raf && !reduce) raf = requestAnimationFrame(loop);
    });
    io.observe(canvas);
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerout', leave);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerout', leave);
    };
  }, [theme]);

  return <canvas ref={ref} aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />;
}
