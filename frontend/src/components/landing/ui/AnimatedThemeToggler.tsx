'use client';

import { useRef } from 'react';
import { flushSync } from 'react-dom';
import { Moon, Sun } from 'lucide-react';
import './effects.css';

/** Controlled toggle with a circular reveal that grows from the button. */
export default function AnimatedThemeToggler({ theme, onChange, label }:
  { theme: 'light' | 'dark'; onChange: (t: 'light' | 'dark') => void; label: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const toggle = async () => {
    const next = theme === 'light' ? 'dark' : 'light';
    const apply = () => {
      const root = document.documentElement;
      root.classList.toggle('dark', next === 'dark');
      root.classList.toggle('light', next === 'light');
      root.dataset.theme = next;
      root.style.colorScheme = next;
      const themeHex = next === 'dark' ? '#0A0E1A' : '#F3F6FB';
      const meta = document.getElementById('ff-theme-color');
      if (meta) meta.setAttribute('content', themeHex);
      try {
        localStorage.setItem('theme', next);
        localStorage.setItem('focusforge_theme', next);
      } catch {}
      onChange(next);
    };
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
    if (!doc.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();
    const r = ref.current!.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    await doc.startViewTransition(() => flushSync(apply)).ready;
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
      { duration: 600, easing: 'cubic-bezier(.22,1,.36,1)', pseudoElement: '::view-transition-new(root)' },
    );
  };
  return (
    <button ref={ref} type="button" onClick={toggle} aria-label={label} className="theme-toggle">
      {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );
}
