'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import styles from './glory-rendering.module.css';

/**
 * Splits text strictly on whitespace so Bangla conjuncts
 * (e.g., সৃজনশীল, যুক্তবর্ণ, উচ্চাকাঙ্ক্ষা) and vowel signs NEVER break.
 */
export function splitWordsPreserveWhitespace(text: string): string[] {
  if (!text) return [];
  return text.normalize('NFC').split(/(\s+)/);
}

/**
 * Reactive prefers-reduced-motion hook (SSR-safe).
 */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    sync();

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);

  return reduced;
}

export interface AdaptiveRevealOptions {
  enabled: boolean;
  isStreaming?: boolean;
  /** Maximum characters to advance per tick scales automatically for large backlogs. */
}

/**
 * Computes word-end character offsets for whitespace-separated words in text.
 * Keeps Bangla conjuncts intact because boundaries are strictly whitespace.
 */
export function computeWordEndOffsets(text: string): number[] {
  if (!text) return [];
  const offsets: number[] = [];
  const tokens = splitWordsPreserveWhitespace(text);
  let pos = 0;
  for (const tok of tokens) {
    pos += tok.length;
    if (tok && !/^\s+$/.test(tok)) {
      offsets.push(pos);
    }
  }
  return offsets;
}

/**
 * Adaptive word-by-word reveal cursor.
 * - Never replays when mounted with `enabled === false`.
 * - Honours `prefers-reduced-motion` (returns full length instantly).
 * - Scales step size with backlog so long answers and fast live streams never lag seconds behind.
 */
export function useAdaptiveWordCursor(
  wordEndOffsets: number[],
  options: AdaptiveRevealOptions
): {
  revealedWordIndex: number;
  revealedCharOffset: number;
  isRevealing: boolean;
} {
  const { enabled, isStreaming = false } = options;
  const reducedMotion = usePrefersReducedMotion();
  const totalWords = wordEndOffsets.length;

  // Lock permanently once disabled or already finished on non-streaming reply
  const initialEnabledRef = useRef(enabled);
  const completedRef = useRef(!enabled || reducedMotion);
  const [cursor, setCursor] = useState<number>(() =>
    enabled && !reducedMotion ? 0 : totalWords
  );

  // If mounted disabled, never retroactively animate on re-render
  const active =
    initialEnabledRef.current &&
    enabled &&
    !reducedMotion &&
    !(completedRef.current && !isStreaming);

  useEffect(() => {
    if (!active) {
      completedRef.current = true;
      setCursor((prev) => (prev === totalWords ? prev : totalWords));
      return;
    }

    if (cursor >= totalWords) {
      if (!isStreaming) {
        completedRef.current = true;
      }
      return;
    }

    let timerId: number | null = null;
    let rafId: number | null = null;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      setCursor((prev) => {
        const backlog = totalWords - prev;
        if (backlog <= 0) return prev;

        // Adaptive step sizing: smooth cadence on small deltas, swift catch-up on bursts
        let step = 1;
        if (backlog > 80) {
          step = Math.ceil(backlog / 12);
        } else if (backlog > 32) {
          step = Math.ceil(backlog / 10);
        } else if (backlog > 12) {
          step = 3;
        } else if (backlog > 4) {
          step = 2;
        }
        return Math.min(totalWords, prev + step);
      });
    };

    const backlog = totalWords - cursor;
    // Slight breathing room for small live deltas, tighter interval for large bursts
    const delayMs = backlog > 24 ? 22 : backlog > 8 ? 28 : 38;

    timerId = window.setTimeout(() => {
      rafId = window.requestAnimationFrame(tick);
    }, delayMs);

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [active, cursor, totalWords, isStreaming]);

  // Ensure cursor never overflows if text shrinks during normalization/cleanup
  const clampedCursor = !active ? totalWords : Math.min(cursor, totalWords);
  const revealedCharOffset =
    clampedCursor <= 0
      ? 0
      : clampedCursor >= totalWords
        ? Number.POSITIVE_INFINITY
        : wordEndOffsets[clampedCursor - 1] ?? Number.POSITIVE_INFINITY;

  const isRevealing = active && clampedCursor < totalWords;

  return {
    revealedWordIndex: clampedCursor,
    revealedCharOffset,
    isRevealing,
  };
}

export interface GloryWordRevealProps {
  text: string;
  active?: boolean;
  isStreaming?: boolean;
  showCaret?: boolean;
  className?: string;
}

/**
 * Standalone word-by-word reveal renderer for plain text blocks.
 * Strictly preserves whitespace and Bangla conjuncts.
 */
export function GloryWordReveal({
  text,
  active = false,
  isStreaming = false,
  showCaret = false,
  className,
}: GloryWordRevealProps) {
  const normalized = useMemo(() => (typeof text === 'string' ? text.normalize('NFC') : ''), [text]);
  const tokens = useMemo(() => splitWordsPreserveWhitespace(normalized), [normalized]);
  const wordEndOffsets = useMemo(() => computeWordEndOffsets(normalized), [normalized]);
  const reducedMotion = usePrefersReducedMotion();

  const { revealedWordIndex, isRevealing } = useAdaptiveWordCursor(wordEndOffsets, {
    enabled: active,
    isStreaming,
  });

  const shouldAnimate = active && !reducedMotion;

  let wordIdx = 0;

  return (
    <span className={className}>
      {tokens.map((token, idx) => {
        if (!token) return null;
        if (/^\s+$/.test(token)) {
          return <React.Fragment key={`s-${idx}`}>{token}</React.Fragment>;
        }
        const currentWord = wordIdx++;
        if (shouldAnimate && currentWord >= revealedWordIndex) {
          return null;
        }
        return (
          <span
            key={`w-${idx}`}
            className={shouldAnimate ? styles.wordTokenAnimated : styles.wordTokenStatic}
          >
            {token}
          </span>
        );
      })}
      {(showCaret && (isStreaming || isRevealing)) && (
        <span aria-hidden="true" className={styles.revealCaret} />
      )}
    </span>
  );
}

export interface GloryFadeInProps {
  children: React.ReactNode;
  delayMs?: number;
  disabled?: boolean;
  className?: string;
  as?: 'div' | 'span';
}

/**
 * Subtle 180-260ms ease fade-in helper for buttons, cards, source chips, and suggestion chips.
 */
export function GloryFadeIn({
  children,
  delayMs = 0,
  disabled = false,
  className,
  as = 'div',
}: GloryFadeInProps) {
  const reducedMotion = usePrefersReducedMotion();
  const skip = disabled || reducedMotion;
  const combinedClass = [skip ? '' : styles.fadeIn, className || '']
    .filter(Boolean)
    .join(' ');
  const style: React.CSSProperties | undefined =
    !skip && delayMs > 0 ? { animationDelay: `${delayMs}ms`, opacity: 0 } : undefined;

  if (as === 'span') {
    return (
      <span className={combinedClass} style={style}>
        {children}
      </span>
    );
  }
  return (
    <div className={combinedClass} style={style}>
      {children}
    </div>
  );
}

export default GloryWordReveal;
