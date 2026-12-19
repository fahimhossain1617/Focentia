"use client";

import { useState } from "react";
import { Smartphone } from "lucide-react";
import {
  formatDurationMinutes,
  toBanglaDigits,
  usePerformanceStats,
  type PerformanceMode,
} from "../../lib/performance";
import FocusScallopedBadge from "./FocusScallopedBadge";
import PerformanceLineGraph from "./PerformanceLineGraph";
import PerformanceModeMenu from "./PerformanceModeMenu";
import SocialTimeCircles from "./SocialTimeCircles";
import TaskBlocksGrid from "./TaskBlocksGrid";
import styles from "./home-dashboard.module.css";

interface PerformanceCardProps {
  lang: "en" | "bn";
}

const DEFAULT_DISTRACTION_LIMIT = 5;
const DEFAULT_OTHER_APPS_LIMIT = 5;

/**
 * Merged Home Performance card (Sections 4–12).
 * Dumb presentation layer: every number comes from `usePerformanceStats(mode)`.
 * Default mode is always "today" on fresh mount.
 */
export default function PerformanceCard({ lang }: PerformanceCardProps) {
  const [mode, setMode] = useState<PerformanceMode>("today");
  const [showAllDistractions, setShowAllDistractions] = useState(false);
  const [showAllOtherApps, setShowAllOtherApps] = useState(false);

  const stats = usePerformanceStats(mode);
  const { flags } = stats;

  const visibleDistractions = showAllDistractions
    ? stats.distractions.items
    : stats.distractions.items.slice(0, DEFAULT_DISTRACTION_LIMIT);
  const hiddenDistractionsCount = Math.max(
    0,
    stats.distractions.items.length - DEFAULT_DISTRACTION_LIMIT
  );

  const visibleOtherApps = showAllOtherApps
    ? stats.phoneTime.otherApps
    : stats.phoneTime.otherApps.slice(0, DEFAULT_OTHER_APPS_LIMIT);
  const hiddenOtherAppsCount = Math.max(
    0,
    stats.phoneTime.otherApps.length - DEFAULT_OTHER_APPS_LIMIT
  );

  const handleModeChange = (next: PerformanceMode) => {
    setMode(next);
    setShowAllDistractions(false);
    setShowAllOtherApps(false);
  };

  return (
    <section className={styles.card} aria-label={lang === "bn" ? "পারফরম্যান্স" : "Performance"}>
      {/* Header: Title on left (no subtitle), calm ⋮ morphing menu on right */}
      <div className={styles.perfHeader}>
        <h2 className={styles.perfTitle}>
          {lang === "bn" ? "পারফরম্যান্স" : "Performance"}
        </h2>
        <PerformanceModeMenu mode={mode} onChangeMode={handleModeChange} lang={lang} />
      </div>

      <div className={styles.perfBody}>
        {/* A + B + C + D: Focus scalloped badge, Task blocks, Missed & Distractions */}
        <div className={styles.heroRow}>
          <div className={`${styles.innerSurface} ${styles.focusAndTasksBox}`}>
            <FocusScallopedBadge
              focusMinutes={stats.focusMinutes}
              breakMinutes={stats.breakMinutes}
              lang={lang}
            />
            <TaskBlocksGrid
              mode={mode}
              done={stats.tasks.done}
              total={stats.tasks.total}
              todayItems={stats.tasks.todayItems}
              dayBlocks={stats.tasks.dayBlocks}
              lang={lang}
            />
          </div>

          <div className={styles.statTilesGrid}>
            <div className={styles.statTile}>
              <span className={styles.statTileLabel}>
                {lang === "bn" ? "মিস হওয়া কাজ" : "Missed"}
              </span>
              <span
                className={`${styles.statTileNumber} ${
                  stats.tasks.missed > 0 ? styles.statTileDangerNumber : ""
                }`}
              >
                {lang === "bn" ? toBanglaDigits(stats.tasks.missed) : stats.tasks.missed}
              </span>
            </div>

            <div className={styles.statTile}>
              <span className={styles.statTileLabel}>
                {lang === "bn" ? "বিক্ষেপ" : "Distractions"}
              </span>
              <span className={styles.statTileNumber}>
                {lang === "bn"
                  ? toBanglaDigits(stats.distractions.count)
                  : stats.distractions.count}
              </span>
            </div>
          </div>
        </div>

        {/* Distraction logged text list */}
        {stats.distractions.items.length > 0 && (
          <div className={styles.plainList}>
            {visibleDistractions.map((item) => (
              <div key={item.id} className={styles.plainListRow}>
                {item.content}
              </div>
            ))}
            {hiddenDistractionsCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAllDistractions((prev) => !prev)}
                className={styles.textBtn}
              >
                {showAllDistractions
                  ? lang === "bn"
                    ? "কম দেখান"
                    : "Show less"
                  : lang === "bn"
                  ? `+${toBanglaDigits(hiddenDistractionsCount)}টি আরও`
                  : `+${hiddenDistractionsCount} more`}
              </button>
            )}
          </div>
        )}

        {/* J: Overall Performance Graph (Weekly & Monthly only) */}
        {(mode === "weekly" || mode === "monthly") && (
          <>
            <hr className={styles.sectionDivider} />
            <PerformanceLineGraph
              mode={mode}
              points={stats.graph.points}
              bestPoint={stats.graph.bestPoint}
              lang={lang}
            />
          </>
        )}

        <hr className={styles.sectionDivider} />

        {/* E + F + G + H + I: Phone Time, Social Time Circles, Other Apps, Blocked Apps */}
        {!flags.nativeAvailable ? (
          <p className="text-[13px] text-[var(--color-muted-foreground)] m-0 py-1">
            {lang === "bn" ? "অ্যান্ড্রয়েডে উপলব্ধ" : "Available on Android"}
          </p>
        ) : (
          <div className="flex flex-col gap-5">
            {!flags.usageAccessGranted ? (
              <button
                type="button"
                onClick={() => void stats.openUsageAccessSettings()}
                className="w-full text-left rounded-2xl px-4 py-3.5 min-h-[44px] flex items-center justify-between gap-3 cursor-pointer transition-colors"
                style={{
                  background: "var(--color-bg-secondary)",
                  border: "1px solid var(--color-border-subtle)",
                }}
              >
                <span className="text-[13px] font-medium text-[var(--color-foreground)]">
                  {lang === "bn"
                    ? "ফোনের সময় দেখতে ইউসেজ অ্যাক্সেস চালু করুন"
                    : "Allow usage access to see phone time"}
                </span>
                <span className="text-[13px] font-semibold text-[var(--color-accent)] shrink-0">
                  {lang === "bn" ? "চালু করুন" : "Allow"}
                </span>
              </button>
            ) : flags.isLoading ? (
              <div className="space-y-3 animate-pulse" aria-busy="true">
                <div className="h-8 w-36 rounded-xl bg-[var(--skeleton-base)]" />
                <div className="flex justify-between gap-3">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="w-16 h-16 md:w-20 md:h-20 rounded-full bg-[var(--skeleton-base)]"
                    />
                  ))}
                </div>
              </div>
            ) : flags.usageError ? (
              <p className="text-[13px] text-[var(--color-muted-foreground)] m-0">
                {lang === "bn"
                  ? "এই মুহূর্তে ফোনের ব্যবহারের ডেটা পড়া যাচ্ছে না"
                  : "Phone usage data is temporarily unavailable"}
              </p>
            ) : (
              <>
                {/* E: Total Phone Time (ONE exact figure) */}
                <div className={styles.phoneTimeRow}>
                  <span className={styles.phoneTimeLabel}>
                    {lang === "bn" ? "ফোন ব্যবহার" : "Phone time"}
                  </span>
                  <span className={styles.phoneTimeValue}>
                    {formatDurationMinutes(stats.phoneTime.totalMinutes, lang)}
                  </span>
                </div>

                {/* F + G: Social Time Circles + Per-platform details + Social Habit */}
                <SocialTimeCircles
                  platforms={stats.social.platforms}
                  habitScore={stats.social.habitScore}
                  lang={lang}
                  animationKey={`${mode}-${stats.range.startDate}`}
                />

                {/* H: Other Apps */}
                {stats.phoneTime.otherApps.length > 0 && (
                  <>
                    <hr className={styles.sectionDivider} />
                    <div className="flex flex-col">
                      <span className="text-[13px] font-medium text-[var(--color-muted-foreground)] mb-2">
                        {lang === "bn" ? "অন্যান্য অ্যাপ" : "Other apps"}
                      </span>
                      {visibleOtherApps.map((app) => (
                        <div key={app.packageName} className={styles.detailRow}>
                          <div className="flex items-center gap-2.5 min-w-0">
                            {app.iconBase64 ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={
                                  app.iconBase64.startsWith("data:")
                                    ? app.iconBase64
                                    : `data:image/png;base64,${app.iconBase64}`
                                }
                                alt=""
                                width={22}
                                height={22}
                                className="w-[22px] h-[22px] rounded-md shrink-0 object-cover"
                              />
                            ) : (
                              <Smartphone
                                size={16}
                                className="text-[var(--color-muted-foreground)] shrink-0"
                              />
                            )}
                            <span className="font-medium text-[var(--color-foreground)] truncate">
                              {app.label}
                            </span>
                          </div>
                          <span className="font-mono tabular-nums text-[var(--color-muted-foreground)] shrink-0">
                            {formatDurationMinutes(app.totalMinutes, lang)}
                          </span>
                        </div>
                      ))}
                      {hiddenOtherAppsCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowAllOtherApps((prev) => !prev)}
                          className={styles.textBtn}
                        >
                          {showAllOtherApps
                            ? lang === "bn"
                              ? "কম দেখান"
                              : "Show less"
                            : lang === "bn"
                            ? `সব দেখুন (+${toBanglaDigits(hiddenOtherAppsCount)})`
                            : `Show all (+${hiddenOtherAppsCount})`}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </>
            )}

            {/* I: Blocked Apps (Very last part of Performance — plain tidy text lines, no graphics) */}
            <hr className={styles.sectionDivider} />
            <div className="flex flex-col gap-1">
              {stats.blockedApps.length === 0 ? (
                <p className="text-[13px] text-[var(--color-muted-foreground)] m-0">
                  {lang === "bn" ? "কোনো অ্যাপ ব্লক ছিল না" : "No apps were blocked"}
                </p>
              ) : (
                stats.blockedApps.map((item) => {
                  const dur = formatDurationMinutes(item.blockedMinutes, lang);
                  return (
                    <p
                      key={item.packageName}
                      className="text-[13px] text-[var(--color-muted-foreground)] m-0 leading-relaxed tabular-nums"
                    >
                      {lang === "bn"
                        ? `${item.label} — ${dur} ব্লক ছিল`
                        : `${item.label} — blocked ${dur}`}
                    </p>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
