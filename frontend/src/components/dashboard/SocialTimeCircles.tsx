"use client";

import { useEffect, useState } from "react";
import type { SocialHabitScoreResult } from "../../features/social-time/socialHabitScore";
import { formatDurationMinutes } from "../../lib/performance/calculations";
import { toBanglaDigits } from "../../lib/performance/dateRanges";
import type { SocialPlatformCircleData } from "../../lib/performance/types";
import styles from "./home-dashboard.module.css";

interface SocialTimeCirclesProps {
  platforms: SocialPlatformCircleData[];
  habitScore: SocialHabitScoreResult;
  lang: "en" | "bn";
  animationKey: string;
}

function habitLevelLabel(level: SocialHabitScoreResult["level"], lang: "en" | "bn"): string {
  if (lang === "bn") {
    if (level === "low") return "কম";
    if (level === "moderate") return "মাঝারি";
    if (level === "high") return "বেশি";
    return "অত্যধিক";
  }
  if (level === "low") return "Low";
  if (level === "moderate") return "Moderate";
  if (level === "high") return "High";
  return "Extreme";
}

function habitColorToken(level: SocialHabitScoreResult["level"]): string {
  if (level === "low") return "var(--color-success)";
  if (level === "moderate") return "var(--color-warning)";
  if (level === "high") return "#F97316";
  return "var(--color-danger)";
}

export default function SocialTimeCircles({
  platforms,
  habitScore,
  lang,
  animationKey,
}: SocialTimeCirclesProps) {
  // Smooth one-time rise from bottom on mount / mode change
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    setRevealed(false);
    const id = requestAnimationFrame(() => {
      setRevealed(true);
    });
    return () => cancelAnimationFrame(id);
  }, [animationKey]);

  const roundedHabit = Math.round(habitScore.score);
  const habitColor = habitColorToken(habitScore.level);

  return (
    <div className="flex flex-col gap-4">
      {/* Row of 5 platform circles (FB, Instagram, YouTube, TikTok, Messenger) */}
      <div className={styles.socialCirclesRow5}>
        {platforms.map((p) => {
          const timeText = formatDurationMinutes(p.totalMinutes, lang);
          const ratio = revealed ? Math.max(0, Math.min(1, p.fillRatio)) : 0;
          const translatePct = (1 - ratio) * 100;
          const isFull = p.fillRatio >= 0.999 && p.totalTimeMs > 0;
          const useLightText = p.fillRatio >= 0.52;

          return (
            <div key={p.key} className={styles.socialCircleCol5}>
              <span className={styles.socialPlatformLabel5}>
                {lang === "bn" ? p.labelBn : p.labelEn}
              </span>
              <div
                className={`${styles.socialCircle5} ${isFull ? styles.socialCircleFull : ""}`}
                role="img"
                aria-label={`${lang === "bn" ? p.labelBn : p.labelEn}: ${timeText}`}
              >
                {p.totalTimeMs > 0 && Math.round(p.totalMinutes) > 0 && (
                  <div
                    aria-hidden="true"
                    className={styles.socialCircleFill}
                    style={{
                      transform: `translateY(${translatePct.toFixed(1)}%)`,
                    }}
                  />
                )}
                <span
                  className={`${styles.socialCircleValue5} ${
                    useLightText && Math.round(p.totalMinutes) > 0
                      ? styles.socialCircleValueOnFill
                      : styles.socialCircleValueOnEmpty
                  }`}
                >
                  {timeText}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Compact Social Habit row */}
      <div className="flex flex-col gap-2 pt-1">
        <div className="flex items-center justify-between gap-2 text-[13px]">
          <span className="font-medium text-[var(--color-muted-foreground)]">
            {lang === "bn" ? "সোশ্যাল অভ্যাস" : "Social habit"}
          </span>
          <span className="font-semibold tabular-nums" style={{ color: habitColor }}>
            {habitLevelLabel(habitScore.level, lang)} ·{" "}
            {lang === "bn"
              ? `${toBanglaDigits(roundedHabit)}/১০০`
              : `${roundedHabit}/100`}
          </span>
        </div>
        <div
          className="w-full h-1.5 rounded-full overflow-hidden"
          style={{ background: "var(--color-border-subtle)" }}
        >
          <div
            className="h-full rounded-full transition-[width] duration-500 ease-out"
            style={{
              width: `${Math.max(0, Math.min(100, roundedHabit))}%`,
              background: habitColor,
            }}
          />
        </div>
      </div>
    </div>
  );
}
