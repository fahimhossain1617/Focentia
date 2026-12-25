'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Tracks vertical scroll delta and returns a clamped offset (0..maxOffset)
 * used to smoothly hide the fixed navbar on scroll down and reveal it on scroll up.
 */
export function useHideOnScroll(maxOffset = 90): number {
  const [offset, setOffset] = useState(0);
  const lastYRef = useRef(0);
  const offsetRef = useRef(0);
  const rafRef = useRef(0);

  useEffect(() => {
    lastYRef.current = Math.max(0, window.scrollY);
    offsetRef.current = 0;

    const update = () => {
      rafRef.current = 0;
      const currentY = Math.max(0, window.scrollY);
      const delta = currentY - lastYRef.current;
      lastYRef.current = currentY;

      let next = offsetRef.current;
      if (currentY <= 8) {
        next = 0;
      } else {
        next = Math.max(0, Math.min(maxOffset, next + delta));
      }

      if (next !== offsetRef.current) {
        offsetRef.current = next;
        setOffset(next);
      }
    };

    const onScroll = () => {
      if (!rafRef.current) {
        rafRef.current = window.requestAnimationFrame(update);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, [maxOffset]);

  return offset;
}
