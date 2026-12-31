'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MONTHS_SHORT,
  clampDob,
  getDaysInMonth,
  getMaxSelectableDob,
  getSelectableYears,
  type DateOfBirth,
} from '@/lib/auth-flow/dob';

const VISIBLE_RADIUS = 2;

interface DrumColumnProps {
  label: string;
  items: Array<{ value: number; display: string }>;
  selectedValue: number;
  onSelect: (value: number) => void;
  columnX: number;
  onInteraction: (lookAt: { x: number; y: number }) => void;
  rowHeight: number;
  wheelHeight: number;
  compact: boolean;
}

function DrumColumn({
  label,
  items,
  selectedValue,
  onSelect,
  columnX,
  onInteraction,
  rowHeight,
  wheelHeight,
  compact,
}: DrumColumnProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const selectedIndex = Math.max(
    0,
    items.findIndex((item) => item.value === selectedValue)
  );

  const [offset, setOffset] = useState(selectedIndex);
  const offsetRef = useRef(selectedIndex);
  const draggingRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const lastYRef = useRef(0);
  const lastTimeRef = useRef(0);
  const velocityRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const itemsRef = useRef(items);
  const onSelectRef = useRef(onSelect);
  const onInteractionRef = useRef(onInteraction);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    onInteractionRef.current = onInteraction;
  }, [onInteraction]);

  const stopAnim = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const animateToIndex = useCallback(
    (targetIdx: number, emitChange: boolean) => {
      stopAnim();
      const maxIdx = Math.max(0, itemsRef.current.length - 1);
      const clampedTarget = Math.max(0, Math.min(maxIdx, Math.round(targetIdx)));

      const step = () => {
        const current = offsetRef.current;
        const diff = clampedTarget - current;
        if (Math.abs(diff) < 0.008) {
          offsetRef.current = clampedTarget;
          setOffset(clampedTarget);
          rafRef.current = null;
          if (emitChange && itemsRef.current[clampedTarget]) {
            onSelectRef.current(itemsRef.current[clampedTarget].value);
          }
          return;
        }
        offsetRef.current = current + diff * 0.24;
        setOffset(offsetRef.current);
        rafRef.current = requestAnimationFrame(step);
      };

      if (emitChange && itemsRef.current[clampedTarget]) {
        onSelectRef.current(itemsRef.current[clampedTarget].value);
      }
      rafRef.current = requestAnimationFrame(step);
    },
    [stopAnim]
  );

  useEffect(() => {
    if (draggingRef.current) return;
    if (Math.abs(offsetRef.current - selectedIndex) > 0.01) {
      animateToIndex(selectedIndex, false);
    }
  }, [selectedIndex, animateToIndex]);

  useEffect(() => {
    return () => stopAnim();
  }, [stopAnim]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let wheelAccumulator = 0;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      wheelAccumulator += e.deltaY;
      if (Math.abs(wheelAccumulator) >= 24) {
        const dir = wheelAccumulator > 0 ? 1 : -1;
        wheelAccumulator = 0;
        const nextIdx = Math.max(
          0,
          Math.min(itemsRef.current.length - 1, Math.round(offsetRef.current) + dir)
        );
        onInteractionRef.current({ x: columnX, y: 0.65 + dir * 0.18 });
        animateToIndex(nextIdx, true);
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [animateToIndex, columnX]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    stopAnim();
    draggingRef.current = true;
    pointerIdRef.current = e.pointerId;
    lastYRef.current = e.clientY;
    lastTimeRef.current = performance.now();
    velocityRef.current = 0;
    onInteraction({ x: columnX, y: 0.72 });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture issues
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    const now = performance.now();
    const dy = e.clientY - lastYRef.current;
    const dt = Math.max(8, now - lastTimeRef.current);
    lastYRef.current = e.clientY;
    lastTimeRef.current = now;

    const deltaItems = -dy / rowHeight;
    const maxIdx = Math.max(0, itemsRef.current.length - 1);
    const rawNext = offsetRef.current + deltaItems;

    const clampedNext =
      rawNext < 0
        ? rawNext * 0.3
        : rawNext > maxIdx
          ? maxIdx + (rawNext - maxIdx) * 0.3
          : rawNext;

    offsetRef.current = clampedNext;
    setOffset(clampedNext);

    const instVel = (deltaItems / dt) * 16;
    velocityRef.current = velocityRef.current * 0.55 + instVel * 0.45;
    onInteraction({
      x: columnX,
      y: Math.max(0.35, Math.min(1, 0.7 + Math.sign(deltaItems) * 0.16)),
    });
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || pointerIdRef.current !== e.pointerId) return;
    draggingRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic pointer release issues
    }
    pointerIdRef.current = null;

    let vel = velocityRef.current;
    const maxIdx = Math.max(0, itemsRef.current.length - 1);

    const coast = () => {
      if (Math.abs(vel) < 0.04) {
        const target = Math.max(0, Math.min(maxIdx, Math.round(offsetRef.current)));
        animateToIndex(target, true);
        return;
      }

      const next = offsetRef.current + vel;
      if (next < 0 || next > maxIdx) {
        offsetRef.current = Math.max(0, Math.min(maxIdx, next));
        setOffset(offsetRef.current);
        animateToIndex(Math.round(offsetRef.current), true);
        return;
      }

      offsetRef.current = next;
      setOffset(next);
      vel *= 0.91;
      rafRef.current = requestAnimationFrame(coast);
    };

    rafRef.current = requestAnimationFrame(coast);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const maxIdx = Math.max(0, items.length - 1);
    const curr = Math.round(offsetRef.current);
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const next = Math.max(0, curr - 1);
      onInteraction({ x: columnX, y: 0.55 });
      animateToIndex(next, true);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = Math.min(maxIdx, curr + 1);
      onInteraction({ x: columnX, y: 0.85 });
      animateToIndex(next, true);
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      animateToIndex(Math.max(0, curr - 5), true);
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      animateToIndex(Math.min(maxIdx, curr + 5), true);
    }
  };

  const centerIdx = Math.round(offset);
  const startIdx = Math.max(0, centerIdx - (VISIBLE_RADIUS + 2));
  const endIdx = Math.min(items.length - 1, centerIdx + (VISIBLE_RADIUS + 2));
  const visibleItems = items.slice(startIdx, endIdx + 1);
  const activeItem = items[selectedIndex] ?? items[0];

  return (
    <div
      ref={containerRef}
      role="spinbutton"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={items[0]?.value ?? 0}
      aria-valuemax={items[items.length - 1]?.value ?? 0}
      aria-valuenow={activeItem?.value ?? 0}
      aria-valuetext={activeItem?.display ?? ''}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onKeyDown={handleKeyDown}
      onFocus={() => onInteraction({ x: columnX, y: 0.72 })}
      data-testid={`dob-wheel-${label.toLowerCase()}`}
      className="focentia-focus relative flex-1 select-none overflow-hidden cursor-grab active:cursor-grabbing touch-none overscroll-contain rounded-[14px]"
      style={{
        height: wheelHeight,
        perspective: '720px',
      }}
    >
      <div
        className="relative w-full h-full"
        style={{ transformStyle: 'preserve-3d' }}
      >
        {visibleItems.map((item, localIdx) => {
          const idx = startIdx + localIdx;
          const delta = idx - offset;
          const absDelta = Math.abs(delta);
          const rotateX = Math.max(-68, Math.min(68, -delta * 23));
          const translateY = delta * rowHeight * (1 - absDelta * 0.045);
          const scale = Math.max(0.74, 1 - absDelta * 0.105);
          const opacity = Math.max(0, 1 - absDelta * 0.34);
          const isSelected = absDelta < 0.45;

          return (
            <button
              key={item.value}
              type="button"
              tabIndex={-1}
              onClick={() => {
                onInteraction({ x: columnX, y: 0.72 });
                animateToIndex(idx, true);
              }}
              style={{
                position: 'absolute',
                top: '50%',
                left: 0,
                right: 0,
                height: rowHeight,
                marginTop: -rowHeight / 2,
                transform: `translate3d(0, ${translateY}px, 0) rotateX(${rotateX}deg) scale(${scale})`,
                opacity,
                backfaceVisibility: 'hidden',
              }}
              className={`w-full flex items-center justify-center bg-transparent border-0 p-0 tabular-nums transition-colors duration-100 cursor-pointer ${
                isSelected
                  ? compact
                    ? 'text-[16px] font-medium text-[#111827]'
                    : 'text-[18px] font-medium text-[#111827]'
                  : compact
                    ? 'text-[14px] font-normal text-[#52627A]'
                    : 'text-[15px] font-normal text-[#52627A]'
              }`}
            >
              {item.display}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface DateOfBirthWheelProps {
  value: DateOfBirth;
  onChange: (next: DateOfBirth) => void;
  onWheelLook: (lookAt: { x: number; y: number }) => void;
  compact?: boolean;
}

export default function DateOfBirthWheel({
  value,
  onChange,
  onWheelLook,
  compact = false,
}: DateOfBirthWheelProps) {
  const maxDob = useMemo(() => getMaxSelectableDob(), []);
  const years = useMemo(() => getSelectableYears(), []);

  const rowHeight = compact ? 32 : 38;
  const wheelHeight = rowHeight * (VISIBLE_RADIUS * 2 + 1);

  const maxMonthForYear = value.year === maxDob.year ? maxDob.month : 12;
  const maxDayForMonth = useMemo(() => {
    return getDaysInMonth(value.year, value.month);
  }, [value.month, value.year]);

  const dayItems = useMemo(
    () =>
      Array.from({ length: maxDayForMonth }, (_, idx) => ({
        value: idx + 1,
        display: String(idx + 1).padStart(2, '0'),
      })),
    [maxDayForMonth]
  );

  const monthItems = useMemo(
    () =>
      MONTHS_SHORT.slice(0, maxMonthForYear).map((name, idx) => ({
        value: idx + 1,
        display: name,
      })),
    [maxMonthForYear]
  );

  const yearItems = useMemo(
    () =>
      years.map((y) => ({
        value: y,
        display: String(y),
      })),
    [years]
  );

  const updateField = useCallback(
    (patch: Partial<DateOfBirth>) => {
      const clamped = clampDob({ ...value, ...patch });
      onChange(clamped);
    },
    [onChange, value]
  );

  return (
    <div
      className="relative w-full py-0.5 select-none touch-none overscroll-contain"
      data-testid="dob-drum-picker"
      role="group"
      aria-label="Date of birth"
    >
      <div className="grid grid-cols-3 text-center text-[12px] font-medium text-[#4A6C9B] pb-1">
        <span>Day</span>
        <span>Month</span>
        <span>Year</span>
      </div>

      <div className="relative w-full" style={{ height: wheelHeight }}>
        <div
          aria-hidden="true"
          style={{ height: rowHeight + 2 }}
          className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 rounded-[14px] bg-gradient-to-b from-[#DCE9FA]/72 to-[#EBF3FD]/55 border border-white/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_4px_14px_-6px_rgba(34,58,94,0.14)]"
        />

        <div
          className="relative z-10 flex items-center w-full h-full px-1"
          style={{
            WebkitMaskImage:
              'linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.65) 18%, #000 32%, #000 68%, rgba(0,0,0,0.65) 82%, transparent 100%)',
            maskImage:
              'linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.65) 18%, #000 32%, #000 68%, rgba(0,0,0,0.65) 82%, transparent 100%)',
          }}
        >
          <DrumColumn
            label="Day"
            items={dayItems}
            selectedValue={value.day}
            onSelect={(day) => updateField({ day })}
            columnX={-0.65}
            onInteraction={onWheelLook}
            rowHeight={rowHeight}
            wheelHeight={wheelHeight}
            compact={compact}
          />
          <DrumColumn
            label="Month"
            items={monthItems}
            selectedValue={value.month}
            onSelect={(month) => updateField({ month })}
            columnX={0}
            onInteraction={onWheelLook}
            rowHeight={rowHeight}
            wheelHeight={wheelHeight}
            compact={compact}
          />
          <DrumColumn
            label="Year"
            items={yearItems}
            selectedValue={value.year}
            onSelect={(year) => updateField({ year })}
            columnX={0.65}
            onInteraction={onWheelLook}
            rowHeight={rowHeight}
            wheelHeight={wheelHeight}
            compact={compact}
          />
        </div>
      </div>
    </div>
  );
}
