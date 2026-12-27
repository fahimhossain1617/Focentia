'use client';

import React, { useEffect, useRef } from 'react';
import styles from './GloryDotWave.module.css';

export interface GloryDotWaveProps {
  analyser: AnalyserNode | null;
  active: boolean;
  className?: string;
  height?: number;
}

const DEFAULT_HEIGHT = 64;
const FADE_OUT_SETTLE_MS = 310;
const COL_STEP_PX = 4;
const ROW_STEP_PX = 4;
const DOT_RADIUS_PX = 1;
const ODD_ROW_OFFSET_PX = 2;
const MIN_LEVEL = 0;
const STATIC_REDUCED_MOTION_LEVEL = 0.52;
const STATIC_REDUCED_MOTION_TIME = 1.2;

function gaussian(x: number, mu: number, sigma: number): number {
  const diff = x - mu;
  return Math.exp(-(diff * diff) / (2 * sigma * sigma));
}

function detectIsDarkTheme(): boolean {
  if (typeof document === 'undefined') return true;
  const html = document.documentElement;
  const body = document.body;

  const htmlAttr = html.getAttribute('data-theme');
  if (htmlAttr === 'dark') return true;
  if (htmlAttr === 'light') return false;

  const bodyAttr = body?.getAttribute('data-theme');
  if (bodyAttr === 'dark') return true;
  if (bodyAttr === 'light') return false;

  if (html.classList.contains('dark') || body?.classList.contains('dark')) return true;
  if (html.classList.contains('light') || body?.classList.contains('light')) return false;

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return true;
}

export function GloryDotWave({
  analyser,
  active,
  className,
  height = DEFAULT_HEIGHT,
}: GloryDotWaveProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const analyserRef = useRef<AnalyserNode | null>(analyser);
  const timeDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const activeRef = useRef<boolean>(active);
  const wasActiveRef = useRef<boolean>(false);
  const darkRef = useRef<boolean>(true);
  const reducedMotionRef = useRef<boolean>(false);

  const sizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 0,
    height,
    dpr: 1,
  });

  const smoothedLevelRef = useRef<number>(MIN_LEVEL);
  const fadeOutUntilRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    analyserRef.current = analyser;
    if (analyser) {
      try {
        if (analyser.fftSize !== 512) {
          analyser.fftSize = 512;
        }
      } catch {
        // Ignore if analyser does not allow resizing fftSize.
      }
      timeDataRef.current = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    } else {
      timeDataRef.current = null;
    }
  }, [analyser]);

  useEffect(() => {
    const clearCanvas = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const { width, height: hPx } = sizeRef.current;
      if (width > 0 && hPx > 0) {
        ctx.clearRect(0, 0, width, hPx);
      }
    };

    const renderDots = (t: number, level: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const { width, height: hPx } = sizeRef.current;
      if (width <= 0 || hPx <= 0) return;

      ctx.clearRect(0, 0, width, hPx);

      const isDark = darkRef.current;
      const baseHue = isDark ? 195 : 205;
      const spanHue = isDark ? 70 : 55;
      const saturation = isDark ? 85 : 75;
      const lightness = isDark ? 70 : 55;
      const hueDrift = 8 * Math.sin(0.6 * t);

      const idleLevel = 0.46 + 0.12 * Math.sin(0.95 * t);
      const effective = Math.max(idleLevel, level);
      const leftBal = 1 + 0.25 * Math.sin(1.2 * t);
      const rightBal = 1 - 0.25 * Math.sin(1.2 * t);

      const p1 = 0.40 + 0.18 * Math.sin(0.9 * t);
      const p2 = 0.68 + 0.20 * Math.sin(1.4 * t + 2);
      const p3 = 0.22 + 0.12 * Math.sin(1.9 * t + 4);
      const safeWidth = Math.max(1, width);

      for (let colX = 2; colX < width; colX += COL_STEP_PX) {
        const x = colX / safeWidth;
        const rawH =
          2 +
          effective *
            (38 * leftBal * gaussian(x, p1, 0.12) +
              26 * rightBal * gaussian(x, p2, 0.09) +
              16 * leftBal * gaussian(x, p3, 0.07));
        const h = Math.min(56, rawH);
        const hue = baseHue + spanHue * x + hueDrift;
        const hueFixed = hue.toFixed(1);

        for (let rowIdx = 0; ; rowIdx++) {
          const y = 2 + rowIdx * ROW_STEP_PX;
          if (y > h) break;

          const cy = hPx - y;
          if (cy < 0) break;

          const cx = colX + (rowIdx % 2 === 1 ? ODD_ROW_OFFSET_PX : 0);
          const alpha = Math.max(0.15, 1 - y / (h + 4));

          ctx.fillStyle = `hsla(${hueFixed}, ${saturation}%, ${lightness}%, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(cx, cy, DOT_RADIUS_PX, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const drawStatic = () => {
      if (!activeRef.current) {
        clearCanvas();
        return;
      }
      renderDots(STATIC_REDUCED_MOTION_TIME, STATIC_REDUCED_MOTION_LEVEL);
    };

    const stopLoop = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const drawFrame = (now: number) => {
      rafRef.current = null;
      if (reducedMotionRef.current) {
        drawStatic();
        return;
      }

      const isActive = activeRef.current;
      const isFadingOut = !isActive && now < fadeOutUntilRef.current;
      if (!isActive && !isFadingOut) {
        smoothedLevelRef.current = MIN_LEVEL;
        clearCanvas();
        return;
      }

      let targetLevel = MIN_LEVEL;
      const node = analyserRef.current;
      let timeData = timeDataRef.current;

      if (isActive && node) {
        if (!timeData || timeData.length !== node.fftSize) {
          timeData = new Uint8Array(new ArrayBuffer(node.fftSize));
          timeDataRef.current = timeData;
        }
        node.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const sample = (timeData[i] - 128) / 128;
          sumSq += sample * sample;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        targetLevel = Math.min(1, Math.sqrt(rms * 8));
      }

      const smoothed = smoothedLevelRef.current;
      const k = targetLevel > smoothed ? 0.4 : 0.1;
      const nextLevel = smoothed + (targetLevel - smoothed) * k;
      smoothedLevelRef.current = nextLevel;

      renderDots(now * 0.001, nextLevel);
      rafRef.current = window.requestAnimationFrame(drawFrame);
    };

    const startLoop = () => {
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(drawFrame);
      }
    };

    const updateCanvasSize = () => {
      const wrap = wrapRef.current;
      const canvas = canvasRef.current;
      if (!wrap || !canvas) return;

      const rect = wrap.getBoundingClientRect();
      const width = Math.max(0, Math.floor(rect.width));
      const hPx = Math.max(12, Math.floor(height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      sizeRef.current = { width, height: hPx, dpr };
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(hPx * dpr));

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      if (reducedMotionRef.current) {
        drawStatic();
      } else if (activeRef.current || performance.now() < fadeOutUntilRef.current) {
        renderDots(performance.now() * 0.001, smoothedLevelRef.current);
      }
    };

    darkRef.current = detectIsDarkTheme();

    const motionMq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    reducedMotionRef.current = Boolean(motionMq?.matches);

    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
      if (e.matches) {
        stopLoop();
        drawStatic();
      } else if (activeRef.current || performance.now() < fadeOutUntilRef.current) {
        startLoop();
      }
    };
    motionMq?.addEventListener?.('change', onMotionChange);

    const onThemeChange = () => {
      darkRef.current = detectIsDarkTheme();
      if (reducedMotionRef.current) {
        drawStatic();
      } else if (activeRef.current || performance.now() < fadeOutUntilRef.current) {
        renderDots(performance.now() * 0.001, smoothedLevelRef.current);
      }
    };

    const themeObserver =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(onThemeChange)
        : null;
    if (themeObserver && typeof document !== 'undefined') {
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'class'],
      });
      if (document.body) {
        themeObserver.observe(document.body, {
          attributes: true,
          attributeFilter: ['data-theme', 'class'],
        });
      }
    }

    const colorMq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    colorMq?.addEventListener?.('change', onThemeChange);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && wrapRef.current
        ? new ResizeObserver(updateCanvasSize)
        : null;
    if (resizeObserver && wrapRef.current) {
      resizeObserver.observe(wrapRef.current);
    }

    updateCanvasSize();

    const wasActive = wasActiveRef.current;
    wasActiveRef.current = active;
    activeRef.current = active;

    if (active) {
      fadeOutUntilRef.current = 0;
      if (reducedMotionRef.current) {
        drawStatic();
      } else {
        startLoop();
      }
    } else if (wasActive) {
      fadeOutUntilRef.current = performance.now() + FADE_OUT_SETTLE_MS;
      if (reducedMotionRef.current) {
        drawStatic();
      } else {
        startLoop();
      }
    } else {
      fadeOutUntilRef.current = 0;
      clearCanvas();
    }

    return () => {
      stopLoop();
      motionMq?.removeEventListener?.('change', onMotionChange);
      colorMq?.removeEventListener?.('change', onThemeChange);
      themeObserver?.disconnect();
      resizeObserver?.disconnect();
    };
  }, [active, height]);

  return (
    <div
      ref={wrapRef}
      className={`${styles.waveWrap} ${active ? styles.waveActive : ''}${className ? ` ${className}` : ''}`}
      style={{ height }}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className={styles.canvas} />
    </div>
  );
}

export default GloryDotWave;
