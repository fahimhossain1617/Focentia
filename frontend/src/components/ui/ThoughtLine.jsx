'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowDown01Icon, SparklesIcon, Tick02Icon } from '@hugeicons/core-free-icons';
import './ThoughtLine.css';

const fmt = (ds) =>
  ds < 600
    ? `${(ds / 10).toFixed(1)}s`
    : `${Math.floor(ds / 600)}m ${((ds % 600) / 10).toFixed(1)}s`;

export default function ThoughtLine({
  label = 'Thinking…',
  doneLabel = 'Thought for',
  steps = /** @type {string[]} */ ([]),
  working = true,
  collapsible = true,
  collapseOnSettle = true,
  showTimer = true,
}) {
  const [open, setOpen] = useState(true);
  const timerRef = useRef(null);
  const hasTrace = steps.length > 0;

  useEffect(() => {
    if (working || !collapsible) setOpen(true);
    else if (collapseOnSettle) setOpen(false);
  }, [working, collapsible, collapseOnSettle]);

  useLayoutEffect(() => {
    if (!working) return undefined;
    const startedAt = performance.now();
    const id = setInterval(() => {
      if (document.hidden) return;
      if (timerRef.current) {
        timerRef.current.textContent = fmt(Math.floor((performance.now() - startedAt) / 100));
      }
    }, 100);
    return () => clearInterval(id);
  }, [working]);

  return (
    <div
      className="thought-line"
      data-working={working ? '' : undefined}
      data-open={open && hasTrace ? '' : undefined}
    >
      <button
        type="button"
        className="thought-line__head"
        onClick={() => hasTrace && collapsible && setOpen((v) => !v)}
      >
        <span className="thought-line__glyph">
          <HugeiconsIcon icon={SparklesIcon} size={14} strokeWidth={2} />
        </span>
        <span className={working ? 'thought-line__shimmer' : 'thought-line__done'}>
          {working ? label : doneLabel}
        </span>
        {showTimer ? (
          <span ref={timerRef} className="thought-line__timer">
            0.0s
          </span>
        ) : null}
        {hasTrace && collapsible ? (
          <span className="thought-line__chevron">
            <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={2.2} />
          </span>
        ) : null}
      </button>
      {hasTrace ? (
        <div className="thought-line__trace" data-open={open ? '' : undefined}>
          <div className="thought-line__fold">
            <div className="thought-line__steps">
              {steps.map((text, i) => {
                const done = !working || i < steps.length - 1;
                return (
                  <div
                    key={`${i}-${text}`}
                    className="thought-line__step"
                    data-done={done ? '' : undefined}
                  >
                    <span className="thought-line__mark">
                      {done ? (
                        <HugeiconsIcon icon={Tick02Icon} size={13} strokeWidth={2.5} />
                      ) : (
                        <i className="thought-line__pulse" />
                      )}
                    </span>
                    <span>{text}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
