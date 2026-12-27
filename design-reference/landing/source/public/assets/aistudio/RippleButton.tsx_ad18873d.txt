'use client';

import { ButtonHTMLAttributes, MouseEvent, useState } from 'react';
import './effects.css';

export default function RippleButton({ children, className = '', rippleColor = '#D2E0F2', onClick, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { rippleColor?: string }) {
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number; s: number }[]>([]);
  const press = (e: MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const s = Math.max(r.width, r.height) * 2;
    // keyboard clicks have no pointer position: start from the centre
    const x = e.detail ? e.clientX - r.left : r.width / 2;
    const y = e.detail ? e.clientY - r.top : r.height / 2;
    setRipples((list) => [...list, { id: e.timeStamp, x: x - s / 2, y: y - s / 2, s }]);
    onClick?.(e);
  };
  return (
    <button {...rest} className={`ripple-btn ${className}`} onClick={press}>
      <span className="ripple-content">{children}</span>
      {ripples.map((p) => (
        <span key={p.id} className="ripple" style={{ left: p.x, top: p.y, width: p.s, height: p.s, background: rippleColor }}
          onAnimationEnd={() => setRipples((list) => list.filter((q) => q.id !== p.id))} />
      ))}
    </button>
  );
}
