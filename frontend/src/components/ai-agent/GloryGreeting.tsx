'use client';

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import styles from './ai-agent.module.css';

export interface GloryGreetingProps {
  text: string;
  fallbackText?: string;
  isBn: boolean;
  isLight: boolean;
}

const WORD_STAGGER_MS = 60;
const WORD_DURATION_MS = 420;

export const GloryGreeting = React.memo(function GloryGreeting({
  text,
  fallbackText,
  isBn,
  isLight,
}: GloryGreetingProps) {
  const prefersReducedMotion = useReducedMotion();
  const elRef = useRef<HTMLParagraphElement | null>(null);
  const primaryNormalized = useMemo(() => (text || '').normalize('NFC').trim(), [text]);
  const fallbackNormalized = useMemo(
    () => (fallbackText || primaryNormalized).normalize('NFC').trim(),
    [fallbackText, primaryNormalized]
  );

  const [useFallback, setUseFallback] = useState(false);
  const [fitScale, setFitScale] = useState<number>(1);

  useEffect(() => {
    setUseFallback(false);
    setFitScale(1);
  }, [primaryNormalized, fallbackNormalized]);

  const normalized = useFallback ? fallbackNormalized : primaryNormalized;
  const tokens = useMemo(() => normalized.split(/(\s+)/), [normalized]);

  const wordCount = useMemo(
    () => tokens.filter((t) => t && !/^\s+$/.test(t)).length,
    [tokens]
  );

  const [shineState, setShineState] = useState<'idle' | 'shine' | 'done'>(() =>
    prefersReducedMotion ? 'done' : 'idle'
  );

  useLayoutEffect(() => {
    const checkFit = () => {
      const el = elRef.current;
      const parent = el?.parentElement;
      if (!el || !parent) return;
      const avail = Math.max(240, parent.clientWidth - 16);
      const needed = el.scrollWidth;
      if (needed > avail + 1) {
        if (!useFallback && fallbackNormalized !== primaryNormalized) {
          setUseFallback(true);
          return;
        }
        const nextScale = Math.max(0.78, Math.min(1, avail / needed));
        setFitScale((prev) => (Math.abs(prev - nextScale) > 0.02 ? nextScale : prev));
      } else if (fitScale !== 1 && needed * (1 / fitScale) <= avail) {
        setFitScale(1);
      }
    };

    checkFit();
    const ro = typeof ResizeObserver !== 'undefined' && elRef.current?.parentElement
      ? new ResizeObserver(checkFit)
      : null;
    if (ro && elRef.current?.parentElement) {
      ro.observe(elRef.current.parentElement);
    }
    if (typeof document !== 'undefined' && (document as any).fonts?.ready) {
      void (document as any).fonts.ready.then(checkFit).catch(() => {});
    }
    return () => {
      ro?.disconnect();
    };
  }, [normalized, useFallback, primaryNormalized, fallbackNormalized, fitScale]);

  useEffect(() => {
    if (prefersReducedMotion) {
      setShineState('done');
      return;
    }
    setShineState('idle');
    const entranceMs = Math.max(0, wordCount - 1) * WORD_STAGGER_MS + WORD_DURATION_MS + 40;
    const startTimer = window.setTimeout(() => {
      setShineState('shine');
    }, entranceMs);
    const endTimer = window.setTimeout(() => {
      setShineState('done');
    }, entranceMs + 1450);

    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(endTimer);
    };
  }, [normalized, wordCount, prefersReducedMotion]);

  const containsBangla = isBn || /[\u0980-\u09FF]/.test(normalized);

  let wordIdx = 0;

  return (
    <p
      ref={elRef}
      className={`${styles.gloryGreeting} ${
        containsBangla ? styles.gloryGreetingBn : styles.gloryGreetingEn
      } ${shineState === 'shine' ? styles.gloryGreetingShine : ''}`}
      data-theme={isLight ? 'light' : 'dark'}
      lang={containsBangla ? 'bn' : 'en'}
      style={fitScale < 0.99 ? { fontSize: `calc(clamp(18px, 4.8vw, 24px) * ${fitScale.toFixed(3)})` } : undefined}
    >
      {prefersReducedMotion || shineState !== 'idle'
        ? normalized
        : tokens.map((tok, i) => {
            if (!tok) return null;
            if (/^\s+$/.test(tok)) {
              return <React.Fragment key={`sp-${i}`}>{tok}</React.Fragment>;
            }
            const delayMs = wordIdx * WORD_STAGGER_MS;
            wordIdx += 1;
            return (
              <span
                key={`wd-${i}-${tok}`}
                className={styles.gloryGreetingWord}
                style={{ animationDelay: `${delayMs}ms` }}
              >
                {tok}
              </span>
            );
          })}
    </p>
  );
});

export default GloryGreeting;
