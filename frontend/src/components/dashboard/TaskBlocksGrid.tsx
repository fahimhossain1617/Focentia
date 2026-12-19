"use client";

import { Check } from "lucide-react";
import { parseLocalDateKey, toBanglaDigits } from "../../lib/performance/dateRanges";
import type { DayTaskBreakdown, PerformanceMode } from "../../lib/performance/types";
import styles from "./home-dashboard.module.css";

interface TaskBlocksGridProps {
  mode: PerformanceMode;
  done: number;
  total: number;
  todayItems: Array<{ id: string; completed: boolean }>;
  dayBlocks: DayTaskBreakdown[];
  lang: "en" | "bn";
}

const MAX_TODAY_BLOCKS = 24;

export default function TaskBlocksGrid({
  mode,
  done,
  total,
  todayItems,
  dayBlocks,
  lang,
}: TaskBlocksGridProps) {
  const ratioText =
    lang === "bn"
      ? `${toBanglaDigits(done)} / ${toBanglaDigits(total)}`
      : `${done} / ${total}`;

  if (mode === "today") {
    const visibleCount = Math.min(todayItems.length, MAX_TODAY_BLOCKS);
    const overflowCount = Math.max(0, todayItems.length - MAX_TODAY_BLOCKS);
    const blocksToRender =
      todayItems.length === 0
        ? Array.from({ length: 4 }, (_, i) => ({ id: `empty-${i}`, completed: false }))
        : todayItems.slice(0, visibleCount);

    return (
      <div className={styles.taskBlocksWrap}>
        <div className={styles.taskBlocksHeader}>
          <span className="text-[13px] font-medium text-[var(--color-muted-foreground)]">
            {lang === "bn" ? "কাজ" : "Tasks"}
          </span>
          <span className={styles.taskBlocksRatio}>{ratioText}</span>
        </div>

        <div className={styles.taskBlocksGridToday}>
          {blocksToRender.map((item) => (
            <div
              key={item.id}
              className={`${styles.taskBlock} ${item.completed ? styles.taskBlockDone : ""}`}
              aria-hidden="true"
            >
              {item.completed && <Check size={14} strokeWidth={3} />}
            </div>
          ))}
          {overflowCount > 0 && (
            <div className={`${styles.taskBlock} ${styles.taskBlockMore}`}>
              +{lang === "bn" ? toBanglaDigits(overflowCount) : overflowCount}
            </div>
          )}
        </div>

        {todayItems.length === 0 && (
          <p className="text-[13px] text-[var(--color-muted-foreground)] m-0">
            {lang === "bn" ? "আজ কোনো কাজ নেই" : "No tasks today"}
          </p>
        )}
      </div>
    );
  }

  // Weekly (7 blocks Sun..Sat) or Monthly (7-column calendar-aligned grid)
  const leadingPad =
    mode === "monthly" && dayBlocks.length > 0
      ? parseLocalDateKey(dayBlocks[0].date).getDay()
      : 0;

  return (
    <div className={styles.taskBlocksWrap}>
      <div className={styles.taskBlocksHeader}>
        <span className="text-[13px] font-medium text-[var(--color-muted-foreground)]">
          {lang === "bn" ? "কাজ" : "Tasks"}
        </span>
        <span className={styles.taskBlocksRatio}>{ratioText}</span>
      </div>

      <div
        className={
          mode === "weekly" ? styles.taskBlocksGridWeek : styles.taskBlocksGridMonth
        }
      >
        {Array.from({ length: leadingPad }, (_, i) => (
          <div key={`pad-${i}`} aria-hidden="true" />
        ))}
        {dayBlocks.map((day) => {
          const hasCompletion = day.total > 0 && day.completionRate > 0;
          // Map completionRate (0..1) smoothly to accent alpha (0.28..1.0)
          const alpha = hasCompletion
            ? Math.round((0.28 + day.completionRate * 0.72) * 100) / 100
            : 0;

          return (
            <div
              key={day.date}
              title={`${day.date}: ${day.done}/${day.total}`}
              className={`${styles.taskBlock} ${day.isToday ? styles.taskBlockTodayRing : ""}`}
              style={
                hasCompletion
                  ? {
                      background: `color-mix(in srgb, var(--color-accent) ${Math.round(alpha * 100)}%, transparent)`,
                      color: alpha >= 0.65 ? "var(--color-surface)" : "var(--color-foreground)",
                    }
                  : undefined
              }
            >
              {day.completionRate >= 1 && day.total > 0 && (
                <Check size={mode === "weekly" ? 13 : 11} strokeWidth={3} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
