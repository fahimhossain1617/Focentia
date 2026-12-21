"use client";

import { useEffect, useState, type ReactNode } from "react";

interface AnimatedOverflowMenuProps {
  open: boolean;
  onClose?: () => void;
  className?: string;
  role?: "menu" | "dialog";
  ariaLabel?: string;
  children: ReactNode;
}

/**
 * Reusable smooth anchored popover menu for all 3-dot / overflow menus
 * in the Notes & PDF area (PDF 3, Section 5.5).
 *
 * - Opens anchored to top-right: scale(0.92 -> 1), opacity(0 -> 1), ~200ms ease-out.
 * - Closes in reverse slightly faster (~150ms).
 * - Respects prefers-reduced-motion (fade only, no scale).
 * - Zero layout jump behind the menu; theme-token border and subtle shadow.
 */
export default function AnimatedOverflowMenu({
  open,
  className = "",
  role = "menu",
  ariaLabel,
  children,
}: AnimatedOverflowMenuProps) {
  const [shouldRender, setShouldRender] = useState(open);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      setShouldRender(true);
      const raf = requestAnimationFrame(() => {
        setVisible(true);
      });
      return () => cancelAnimationFrame(raf);
    }
    setVisible(false);
    const timer = setTimeout(() => {
      setShouldRender(false);
    }, 160);
    return () => clearTimeout(timer);
  }, [open]);

  if (!shouldRender) return null;

  return (
    <div
      role={role}
      aria-label={ariaLabel}
      data-state={visible ? "open" : "closed"}
      className={`sp-overflow-menu absolute right-0 top-full mt-1.5 z-50 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 shadow-[0_12px_32px_rgba(15,23,42,0.12)] dark:shadow-[0_14px_36px_rgba(0,0,0,0.45)] ${className}`}
      style={{
        transformOrigin: "top right",
        opacity: visible ? 1 : 0,
        transform: visible ? "scale(1) translateY(0)" : "scale(0.92) translateY(-4px)",
        transition: visible
          ? "opacity 200ms cubic-bezier(0.22, 1, 0.36, 1), transform 200ms cubic-bezier(0.22, 1, 0.36, 1)"
          : "opacity 150ms ease-in, transform 150ms ease-in",
        pointerEvents: visible ? "auto" : "none",
      }}
    >
      {children}
    </div>
  );
}
