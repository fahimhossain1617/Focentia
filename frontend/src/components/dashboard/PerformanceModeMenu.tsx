"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MoreVertical } from "lucide-react";
import type { PerformanceMode } from "../../lib/performance/types";
import styles from "./home-dashboard.module.css";

interface PerformanceModeMenuProps {
  mode: PerformanceMode;
  onChangeMode: (mode: PerformanceMode) => void;
  lang: "en" | "bn";
}

const MODES: readonly PerformanceMode[] = ["today", "weekly", "monthly"];

function modeLabel(mode: PerformanceMode, lang: "en" | "bn"): string {
  if (lang === "bn") {
    if (mode === "today") return "আজ";
    if (mode === "weekly") return "সাপ্তাহিক";
    return "মাসিক";
  }
  if (mode === "today") return "Today";
  if (mode === "weekly") return "Weekly";
  return "Monthly";
}

/**
 * Calm morphing ⋮ mode menu (Section 4):
 * Tapping ⋮ fades/scales out the icon and smoothly reveals the segmented glass pill
 * (Today | Weekly | Monthly) growing left from the right edge with zero layout shift.
 */
export default function PerformanceModeMenu({
  mode,
  onChangeMode,
  lang,
}: PerformanceModeMenuProps) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Record<PerformanceMode, HTMLButtonElement | null>>({
    today: null,
    weekly: null,
    monthly: null,
  });
  const closeTimerRef = useRef<number | null>(null);
  const [highlightStyle, setHighlightStyle] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

  const measureHighlight = () => {
    const activeEl = optionRefs.current[mode];
    if (!activeEl) return;
    setHighlightStyle({
      left: activeEl.offsetLeft,
      width: activeEl.offsetWidth,
    });
  };

  useLayoutEffect(() => {
    measureHighlight();
  }, [mode, open, lang]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (anchorRef.current && !anchorRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const handleSelect = (nextMode: PerformanceMode) => {
    onChangeMode(nextMode);
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setOpen(false);
    } else {
      closeTimerRef.current = window.setTimeout(() => {
        setOpen(false);
      }, 170);
    }
  };

  const handleGroupKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = MODES.indexOf(mode);
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      const next = MODES[(idx + 1) % MODES.length];
      onChangeMode(next);
      optionRefs.current[next]?.focus();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      const prev = MODES[(idx - 1 + MODES.length) % MODES.length];
      onChangeMode(prev);
      optionRefs.current[prev]?.focus();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div ref={anchorRef} className={styles.modeMenuAnchor}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={lang === "bn" ? "পারফরম্যান্স সময়সীমা পরিবর্তন করুন" : "Change performance range"}
        className={`ff-glass-icon-btn w-10 h-10 transition-opacity duration-150 ${open ? "opacity-0 pointer-events-none" : ""}`}
      >
        <MoreVertical size={18} strokeWidth={2} />
      </button>

      <div
        ref={pillRef}
        role="radiogroup"
        aria-label={lang === "bn" ? "পারফরম্যান্স সময়সীমা" : "Performance range"}
        aria-hidden={!open}
        onKeyDown={handleGroupKeyDown}
        className={`${styles.modePill} ${open ? styles.modePillOpen : ""}`}
      >
        {highlightStyle.width > 0 && (
          <span
            aria-hidden="true"
            className={styles.modeHighlight}
            style={{
              width: `${highlightStyle.width}px`,
              transform: `translateX(${highlightStyle.left - 4}px)`,
            }}
          />
        )}
        {MODES.map((m) => {
          const isActive = mode === m;
          return (
            <button
              key={m}
              ref={(node) => {
                optionRefs.current[m] = node;
              }}
              type="button"
              role="radio"
              aria-checked={isActive}
              tabIndex={open ? (isActive ? 0 : -1) : -1}
              onClick={() => handleSelect(m)}
              className={`${styles.modeOption} ${isActive ? styles.modeOptionActive : ""}`}
            >
              {modeLabel(m, lang)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
