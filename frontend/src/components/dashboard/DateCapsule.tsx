"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  addLocalDays,
  formatChipDateLabel,
  formatFullDateAriaLabel,
} from "../../lib/performance/dateRanges";
import styles from "./home-dashboard.module.css";

interface DateCapsuleProps {
  todayDate: string;
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
  lang: "en" | "bn";
}

const INITIAL_RADIUS = 60;
const EXTEND_CHUNK = 30;
const EDGE_THRESHOLD_PX = 240;

/**
 * Compact, horizontally scrollable date capsule (Section 3):
 * Yesterday | Today | Tomorrow (and lazily extended ±60 days in local timezone).
 * Supports touch swipe, mouse wheel horizontal scroll, click-drag, and arrow keys.
 */
export default function DateCapsule({
  todayDate,
  selectedDate,
  onSelectDate,
  lang,
}: DateCapsuleProps) {
  const [pastDays, setPastDays] = useState<number>(INITIAL_RADIUS);
  const [futureDays, setFutureDays] = useState<number>(INITIAL_RADIUS);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const chipRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const dragStateRef = useRef<{ active: boolean; startX: number; scrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });
  const hasCenteredInitiallyRef = useRef(false);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dates = useMemo(() => {
    const arr: string[] = [];
    for (let offset = -pastDays; offset <= futureDays; offset++) {
      arr.push(addLocalDays(todayDate, offset));
    }
    return arr;
  }, [todayDate, pastDays, futureDays]);

  const scrollDateToCenter = useCallback((dateKey: string, smooth: boolean) => {
    const scroller = scrollerRef.current;
    const chip = chipRefs.current.get(dateKey);
    if (!scroller || !chip) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const targetLeft =
      chip.offsetLeft - scroller.clientWidth / 2 + chip.clientWidth / 2;

    scroller.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: smooth && !prefersReduced ? "smooth" : "auto",
    });
  }, []);

  // Center Today synchronously on first mount with NO animation (Part 3)
  useLayoutEffect(() => {
    if (!hasCenteredInitiallyRef.current) {
      hasCenteredInitiallyRef.current = true;
      const scroller = scrollerRef.current;
      const chip = chipRefs.current.get(selectedDate);
      if (scroller && chip) {
        const targetLeft =
          chip.offsetLeft - scroller.clientWidth / 2 + chip.clientWidth / 2;
        scroller.scrollLeft = Math.max(0, targetLeft);
      }
    }
  }, [selectedDate]);

  const handleChipClick = (dateKey: string) => {
    if (dragStateRef.current.moved) {
      dragStateRef.current.moved = false;
      return;
    }
    onSelectDate(dateKey);
    scrollDateToCenter(dateKey, true);
  };

  const selectCenteredDate = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const center = scroller.scrollLeft + scroller.clientWidth / 2;
    let closestDate: string | null = null;
    let closestDistance = Number.POSITIVE_INFINITY;
    chipRefs.current.forEach((chip, dateKey) => {
      const distance = Math.abs(chip.offsetLeft + chip.clientWidth / 2 - center);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestDate = dateKey;
      }
    });
    if (closestDate && closestDate !== selectedDate) onSelectDate(closestDate);
  }, [onSelectDate, selectedDate]);

  // Lazy edge extension
  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el) return;
    if (el.scrollLeft < EDGE_THRESHOLD_PX) {
      const prevWidth = el.scrollWidth;
      setPastDays((prev) => prev + EXTEND_CHUNK);
      requestAnimationFrame(() => {
        if (scrollerRef.current) {
          const delta = scrollerRef.current.scrollWidth - prevWidth;
          scrollerRef.current.scrollLeft += delta;
        }
      });
    } else if (el.scrollWidth - (el.scrollLeft + el.clientWidth) < EDGE_THRESHOLD_PX) {
      setFutureDays((prev) => prev + EXTEND_CHUNK);
    }
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(selectCenteredDate, 110);
  };

  // Mouse wheel horizontal scroll on PC
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  };

  // Click-drag on PC
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const el = scrollerRef.current;
    if (!el) return;
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      scrollLeft: el.scrollLeft,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const el = scrollerRef.current;
    if (!el) return;
    const dx = e.clientX - dragStateRef.current.startX;
    if (Math.abs(dx) > 5) {
      dragStateRef.current.moved = true;
    }
    el.scrollLeft = dragStateRef.current.scrollLeft - dx;
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
  };

  // Keyboard arrow navigation
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const delta = e.key === "ArrowRight" ? 1 : -1;
    const nextDate = addLocalDays(selectedDate, delta);
    onSelectDate(nextDate);
    requestAnimationFrame(() => {
      scrollDateToCenter(nextDate, true);
      chipRefs.current.get(nextDate)?.focus();
    });
  };

  return (
    <div className={styles.dateCapsuleWrap}>
      <div
        ref={scrollerRef}
        role="tablist"
        aria-label={lang === "bn" ? "তারিখ নির্বাচন করুন" : "Select task date"}
        className={styles.dateCapsuleScroller}
        onScroll={handleScroll}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onKeyDown={handleKeyDown}
        onScrollEnd={selectCenteredDate}
      >
        {dates.map((dateKey) => {
          const isSelected = dateKey === selectedDate;
          const label = formatChipDateLabel(dateKey, todayDate, lang);
          const fullAria = formatFullDateAriaLabel(dateKey, lang);
          return (
            <button
              key={dateKey}
              ref={(node) => {
                if (node) chipRefs.current.set(dateKey, node);
                else chipRefs.current.delete(dateKey);
              }}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-label={fullAria}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => handleChipClick(dateKey)}
              className={`${styles.dateChip} ${isSelected ? styles.dateChipActive : ""}`}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
