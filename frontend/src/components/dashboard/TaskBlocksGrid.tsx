"use client";

import { Check, CheckSquare } from "lucide-react";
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

function computeDenseColumns(count: number): number {
  if (count <= 0) return 6;
  if (count <= 4) return 4;
  if (count <= 6) return 6;
  if (count <= 14) return 7;
  // Aim for <= 7 rows as specified; 15..28 -> 8..10 cols, 29..49 -> 10..12 cols, >49 -> up to 14 cols
  return Math.min(14, Math.max(8, Math.ceil(count / 7)));
}

export default function TaskBlocksGrid({
  mode,
  done,
  total,
  todayItems,
  dayBlocks,
  lang,
}: TaskBlocksGridProps) {
  const fmtNum = (n: number) => (lang === "bn" ? toBanglaDigits(n) : String(n));
  const pending = Math.max(0, total - done);

  if (mode === "today") {
    const items =
      todayItems.length === 0
        ? Array.from({ length: 6 }, (_, i) => ({ id: `empty-${i}`, completed: false }))
        : todayItems;
    const cols = computeDenseColumns(items.length);

    return (
      <div className={styles.denseTasksCard}>
        {/* Header row matching OWNER REFERENCE: icon tile + "Tasks" + rounded check/count tile */}
        <div className={styles.denseTasksHeader}>
          <div className={styles.denseTasksTitleGroup}>
            <span className={styles.denseTasksIconTile} aria-hidden="true">
              <CheckSquare size={12} strokeWidth={2.3} />
            </span>
            <span className={styles.denseTasksTitle}>
              {lang === "bn" ? "কাজ" : "Tasks"}
            </span>
          </div>
          <span
            className={`${styles.denseTasksCountTile} ${
              done > 0 ? styles.denseTasksCountTileActive : ""
            }`}
            aria-label={lang === "bn" ? `${fmtNum(done)}টি সম্পন্ন` : `${done} done`}
          >
            {done > 0 && <Check size={11} strokeWidth={3} />}
            <span>{fmtNum(done)}</span>
          </span>
        </div>

        {/* Dense grid of small rounded squares — no borders, no check icons inside */}
        <div
          className={styles.denseTasksGrid}
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          }}
          role="img"
          aria-label={
            lang === "bn"
              ? `${fmtNum(done)}টি সম্পন্ন, ${fmtNum(pending)}টি বাকি`
              : `${done} done, ${pending} pending`
          }
        >
          {items.map((item) => (
            <div
              key={item.id}
              className={`${styles.denseTaskSquare} ${
                item.completed ? styles.denseTaskSquareDone : styles.denseTaskSquarePending
              }`}
              aria-hidden="true"
            />
          ))}
        </div>

        {/* Footer numbers as words (never "1/6") */}
        <p className={styles.denseTasksSummary}>
          {todayItems.length === 0
            ? lang === "bn"
              ? "আজ কোনো কাজ নেই"
              : "No tasks today"
            : lang === "bn"
            ? `${fmtNum(done)} সম্পন্ন · ${fmtNum(pending)} বাকি`
            : `${done} done · ${pending} pending`}
        </p>
      </div>
    );
  }

  // Weekly (7 blocks Sun..Sat) or Monthly (7-column calendar-aligned grid) — untouched for PDF 2
  const ratioText =
    lang === "bn"
      ? `${toBanglaDigits(done)} / ${toBanglaDigits(total)}`
      : `${done} / ${total}`;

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
