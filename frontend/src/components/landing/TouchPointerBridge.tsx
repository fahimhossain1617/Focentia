'use client';

import { useEffect } from 'react';

/**
 * Bridges passive touch events on phones into window pointermove/pointerout events
 * so pointer-driven effects like WaveField follow a finger smoothly without blocking scroll.
 */
export default function TouchPointerBridge() {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof PointerEvent === 'undefined') {
      return;
    }

    const emitMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          clientX: t.clientX,
          clientY: t.clientY,
          pointerType: 'touch',
          isPrimary: true,
        }),
      );
    };

    const emitLeave = (e: TouchEvent) => {
      if (e.touches.length > 0) return;
      window.dispatchEvent(
        new PointerEvent('pointerout', {
          relatedTarget: null,
          pointerType: 'touch',
          isPrimary: true,
        }),
      );
    };

    window.addEventListener('touchstart', emitMove, { passive: true });
    window.addEventListener('touchmove', emitMove, { passive: true });
    window.addEventListener('touchend', emitLeave, { passive: true });
    window.addEventListener('touchcancel', emitLeave, { passive: true });

    return () => {
      window.removeEventListener('touchstart', emitMove);
      window.removeEventListener('touchmove', emitMove);
      window.removeEventListener('touchend', emitLeave);
      window.removeEventListener('touchcancel', emitLeave);
    };
  }, []);

  return null;
}
