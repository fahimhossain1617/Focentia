'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { drawFromAnimationBag } from './animationBag';
import './LatticeLoader.css';

const PATTERNS = {
  orbit: { 3: { cells: [0, 1, 2, 7, null, 3, 6, 5, 4], loop: 8, scale: 1.0, unitMs: 230 } },
  ripple: { 3: { cells: [2, 1, 2, 1, 0, 1, 2, 1, 2], loop: 5, scale: 1.4, unitMs: 245 } },
  spiral: { 3: { cells: [0, 1, 2, 7, 8, 3, 6, 5, 4], loop: 9, scale: 1.0, lit: 0.35, unitMs: 225 } },
  snake: { 3: { cells: [0, 1, 2, 5, 4, 3, 6, 7, 8], loop: 9, scale: 1.0, lit: 0.35, unitMs: 225 } },
  arrow: { 3: { cells: [1, 2, 3, 0, 1, 2, 1, 2, 3], loop: 7, scale: 1.0, unitMs: 245 } },
};

const SHUFFLE_POOL = ['orbit', 'ripple', 'spiral', 'snake', 'arrow'];
const MARKS = { 3: { done: [2, 3, 5, 7], error: [0, 2, 4, 6, 8] } };
const fmt = (ds) =>
  ds < 600
    ? `${(ds / 10).toFixed(1)}s`
    : `${Math.floor(ds / 600)}m ${((ds % 600) / 10).toFixed(1)}s`;

export default function LatticeLoader({
  label = 'Checking your planner',
  doneLabel = 'Done in',
  errorLabel = 'Failed after',
  status = 'working',
  autoShuffle = false,
  shuffleIntervalMs = 4000,
  pattern = /** @type {string | undefined} */ (undefined),
  iconOnly = false,
  color = 'var(--secondary)',
  doneColor = 'var(--primary)',
  errorColor = '#ef4444',
  cellSize = 5,
  gap = 2,
  fontSize = 13.5,
  showTimer = true,
  className = '',
}) {
  const [patName, setPatName] = useState(() =>
    pattern && PATTERNS[pattern] ? pattern : drawFromAnimationBag('glory-lattice', SHUFFLE_POOL)
  );
  const [fading, setFading] = useState(false);
  const [paused, setPaused] = useState(
    () => typeof document !== 'undefined' && document.hidden
  );

  useEffect(() => {
    if (pattern && PATTERNS[pattern]) {
      setPatName(pattern);
    }
  }, [pattern]);
  const timerRef = useRef(null);

  useEffect(() => {
    const onVis = () => setPaused(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (!autoShuffle || status !== 'working') return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const effectiveInterval = Math.max(3600, shuffleIntervalMs);
    let fadeTimer;
    const id = setInterval(() => {
      if (document.hidden) return;
      setFading(true);
      fadeTimer = setTimeout(() => {
        setPatName(drawFromAnimationBag('glory-lattice', SHUFFLE_POOL));
        setFading(false);
      }, 280);
    }, effectiveInterval);
    return () => {
      clearInterval(id);
      if (fadeTimer) clearTimeout(fadeTimer);
    };
  }, [autoShuffle, status, shuffleIntervalMs]);

  useLayoutEffect(() => {
    if (status !== 'working') return undefined;
    const startedAt = performance.now();
    const id = setInterval(() => {
      if (document.hidden) return;
      if (timerRef.current) {
        timerRef.current.textContent = fmt(Math.floor((performance.now() - startedAt) / 100));
      }
    }, 100);
    return () => clearInterval(id);
  }, [status]);

  const pat = PATTERNS[patName][3];
  const d = (pat.unitMs || 225) * pat.scale;
  const cycle = Math.round(pat.loop * d);
  const markCells = status === 'error' ? MARKS[3].error : MARKS[3].done;

  return (
    <span
      role={iconOnly ? undefined : 'status'}
      aria-hidden={iconOnly ? 'true' : undefined}
      className={`lattice-loader${className ? ` ${className}` : ''}`}
      data-status={status}
      data-paused={paused ? '' : undefined}
      data-fading={fading ? '' : undefined}
      style={{
        '--ll-n': 3,
        '--ll-cell': `${cellSize}px`,
        '--ll-gap': `${gap}px`,
        '--ll-font': `${fontSize}px`,
        '--ll-color': color,
        '--ll-mark': status === 'error' ? errorColor : doneColor,
        '--ll-cycle': `${cycle}ms`,
      }}
    >
      <span className="lattice-loader__grid" aria-hidden="true">
        <span className="lattice-loader__layer lattice-loader__run">
          {pat.cells.map((unit, i) => (
            <span
              key={`${patName}-${i}`}
              className="lattice-loader__cell"
              data-hole={unit == null ? '' : undefined}
              style={
                unit == null
                  ? undefined
                  : { animationDelay: `${Math.round(unit * d) - cycle * 2}ms` }
              }
            />
          ))}
        </span>
        <span className="lattice-loader__layer lattice-loader__mark">
          {pat.cells.map((_, i) => (
            <span
              key={i}
              className="lattice-loader__cell"
              data-on={markCells.includes(i) ? '' : undefined}
            />
          ))}
        </span>
      </span>
      {!iconOnly ? (
        <span className="lattice-loader__label">
          {status === 'working' ? label : status === 'done' ? doneLabel : errorLabel}
        </span>
      ) : null}
      {!iconOnly && showTimer ? (
        <span ref={timerRef} className="lattice-loader__timer">
          0.0s
        </span>
      ) : null}
    </span>
  );
}
