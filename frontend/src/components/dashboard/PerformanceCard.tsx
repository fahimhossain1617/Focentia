"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, ShieldPlus, Smartphone } from "lucide-react";
import { useAppContext } from "../../context/AppContext";
import {
  formatDurationMinutes,
  formatPeriodLabel,
  shiftAnchorDate,
  toBanglaDigits,
  toLocalDateKey,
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
 * Merged Home Performance card.
 * Dumb presentation layer: every number comes from `usePerformanceStats(mode)`.
 * Default mode is always "today" on fresh mount.
 */
export default function PerformanceCard({ lang }: PerformanceCardProps) {
  const { navigateTo } = useAppContext();
  const [mode, setMode] = useState<PerformanceMode>("today");
  const [anchorDate, setAnchorDate] = useState<string | undefined>(undefined);
  const [showAllDistractions, setShowAllDistractions] = useState(false);
  const [showAllOtherApps, setShowAllOtherApps] = useState(false);

  const stats = usePerformanceStats(mode, mode === "today" ? undefined : anchorDate);
  const { flags } = stats;

  const todayKey = toLocalDateKey(new Date());
  const isCurrentPeriod = stats.range.endDate >= todayKey;

  const isDaily = mode === "today";
  const pendingCount = Math.max(0, stats.tasks.total - stats.tasks.done);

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
    setAnchorDate(undefined);
    setShowAllDistractions(false);
    setShowAllOtherApps(false);
  };

  const handleShiftPeriod = (delta: number) => {
    const base = anchorDate || todayKey;
    const next = shiftAnchorDate(mode, base, delta);
    if (delta > 0 && next > todayKey) {
      setAnchorDate(undefined);
      return;
    }
    setAnchorDate(next);
  };

  const handleOpenBlocker = () => {
    if (typeof window !== "undefined") {
      try {
        sessionStorage.setItem("focusforge_focus_open_blocker", "true");
      } catch {}
      window.dispatchEvent(new CustomEvent("focusforge:open_blocker"));
    }
    navigateTo("focus");
  };

  return (
    <section className={styles.card} aria-label={lang === "bn" ? "পারফরম্যান্স" : "Performance"}>
      {/* Header: Title on left (no subtitle), calm ⋮ morphing menu on right */}
      <div className={styles.perfHeader}>
        <div className="flex items-center gap-2 min-w-0">
          <h2 className={styles.perfTitle}>
            {lang === "bn" ? "পারফরম্যান্স" : "Performance"}
          </h2>
          {!isDaily && (
            <div className="flex items-center gap-0.5 ml-1">
              <button
                type="button"
                onClick={() => handleShiftPeriod(-1)}
                aria-label={
                  mode === "weekly"
                    ? lang === "bn"
                      ? "আগের সপ্তাহ"
                      : "Previous week"
                    : lang === "bn"
                    ? "আগের মাস"
                    : "Previous month"
                }
                className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
              >
                <ChevronLeft size={15} />
              </button>
              <span className="text-[12px] font-medium text-[var(--color-muted-foreground)] tabular-nums whitespace-nowrap px-0.5">
                {formatPeriodLabel(stats.range, lang)}
              </span>
              <button
                type="button"
                onClick={() => handleShiftPeriod(1)}
                disabled={isCurrentPeriod}
                aria-label={
                  mode === "weekly"
                    ? lang === "bn"
                      ? "পরের সপ্তাহ"
                      : "Next week"
                    : lang === "bn"
                    ? "পরের মাস"
                    : "Next month"
                }
                className="w-7 h-7 rounded-full inline-flex items-center justify-center text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-default"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          )}
        </div>
        <PerformanceModeMenu mode={mode} onChangeMode={handleModeChange} lang={lang} />
      </div>

      <div className={styles.perfBody}>
        {/* Focus scalloped badge (unchanged) + Dense Task blocks + Pending/Missed & Distractions */}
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
                {isDaily
                  ? lang === "bn"
                    ? "বাকি"
                    : "Pending"
                  : lang === "bn"
                  ? "মিস হওয়া কাজ"
                  : "Missed"}
              </span>
              <span
                className={`${styles.statTileNumber} ${
                  !isDaily && stats.tasks.missed > 0 ? styles.statTileDangerNumber : ""
                }`}
              >
                {isDaily
                  ? lang === "bn"
                    ? toBanglaDigits(pendingCount)
                    : pendingCount
                  : lang === "bn"
                  ? toBanglaDigits(stats.tasks.missed)
                  : stats.tasks.missed}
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

        {/* Overall Performance Graph (Weekly & Monthly only) */}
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

        {/* Phone Time, Social Time Circles, Other Apps, Blocked Apps */}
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
                <div className="flex justify-between gap-2">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className="w-14 h-14 md:w-18 md:h-18 rounded-full bg-[var(--skeleton-base)]"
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
                {/* Phone time + quiet Social time line */}
                <div className={styles.phoneTimeRow}>
                  <span className={styles.phoneTimeLabel}>
                    {lang === "bn" ? "ফোন ব্যবহার" : "Phone time"}
                  </span>
                  <div className="flex flex-col items-end">
                    <span className={styles.phoneTimeValue}>
                      {formatDurationMinutes(stats.phoneTime.totalMinutes, lang)}
                    </span>
                    <span className={styles.socialTimeSubline}>
                      {lang === "bn" ? "সোশ্যাল সময়" : "Social time"}{" "}
                      <span className="font-semibold text-[var(--color-foreground)]/80 tabular-nums">
                        {formatDurationMinutes(stats.social.totalSocialMinutes, lang)}
                      </span>
                    </span>
                  </div>
                </div>

                {/* 5 Social Time Circles (FB, IG, YT, TikTok, Messenger) + Social Habit */}
                <SocialTimeCircles
                  platforms={stats.social.platforms}
                  habitScore={stats.social.habitScore}
                  lang={lang}
                  animationKey={`${mode}-${stats.range.startDate}`}
                />

                {/* Other Apps: clean rows with inset hairlines */}
                {stats.phoneTime.otherApps.length > 0 && (
                  <>
                    <hr className={styles.sectionDivider} />
                    <div className="flex flex-col">
                      <span className="text-[13px] font-medium text-[var(--color-muted-foreground)] mb-1.5">
                        {lang === "bn" ? "অন্যান্য অ্যাপ" : "Other apps"}
                      </span>
                      <div className={styles.otherAppsList}>
                        {visibleOtherApps.map((app, idx) => {
                          const isLast = idx === visibleOtherApps.length - 1;
                          return (
                            <div key={app.packageName} className={styles.otherAppRow}>
                              {app.packageName === "com.focentia.app" ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src="/logo.png"
                                  alt=""
                                  width={24}
                                  height={24}
                                  className="w-6 h-6 rounded-md shrink-0 object-cover"
                                />
                              ) : app.iconBase64 ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={
                                    app.iconBase64.startsWith("data:")
                                      ? app.iconBase64
                                      : `data:image/png;base64,${app.iconBase64}`
                                  }
                                  alt=""
                                  width={24}
                                  height={24}
                                  className="w-6 h-6 rounded-md shrink-0 object-cover"
                                />
                              ) : (
                                <Smartphone
                                  size={18}
                                  className="text-[var(--color-muted-foreground)] shrink-0 mx-[3px]"
                                />
                              )}
                              <div
                                className={`${styles.otherAppContent} ${
                                  isLast ? styles.otherAppContentLast : ""
                                }`}
                              >
                                <span className="text-[13px] font-medium text-[var(--color-foreground)] truncate">
                                  {app.label}
                                </span>
                                <span className="text-[13px] font-mono tabular-nums text-[var(--color-muted-foreground)] shrink-0">
                                  {formatDurationMinutes(app.totalMinutes, lang)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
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

            {/* Blocked Apps: very last section — icons + durations + "+" blocker shortcut */}
            <hr className={styles.sectionDivider} />
            <div className="flex flex-col gap-2.5">
              <span className="text-[13px] font-medium text-[var(--color-muted-foreground)]">
                {lang === "bn" ? "ব্লক করা অ্যাপ" : "Blocked apps"}
              </span>

              {stats.blockedApps.length === 0 ? (
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[13px] text-[var(--color-muted-foreground)] m-0">
                    {lang === "bn" ? "কোনো অ্যাপ ব্লক করা নেই" : "No apps blocked"}
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenBlocker}
                    className={styles.blockedAddTile}
                    aria-label={lang === "bn" ? "ডিস্ট্র্যাকশন ব্লকার খুলুন" : "Open Distraction Blocker"}
                    title={lang === "bn" ? "ডিস্ট্র্যাকশন ব্লকার খুলুন" : "Open Distraction Blocker"}
                  >
                    <ShieldPlus size={20} strokeWidth={2} />
                  </button>
                </div>
              ) : (
                <div className={styles.blockedAppsScroller}>
                  {stats.blockedApps.map((item) => {
                    const dur = formatDurationMinutes(item.blockedMinutes, lang);
                    const usedMins = item.usedPassMinutes ?? 0;
                    const usedDur = usedMins > 0 ? formatDurationMinutes(usedMins, lang) : null;
                    return (
                      <div
                        key={item.packageName}
                        className={styles.blockedAppItem}
                        title={
                          usedDur
                            ? `${item.label} — ${dur} (${lang === "bn" ? "ব্যবহৃত" : "used"} ${usedDur})`
                            : `${item.label} — ${dur}`
                        }
                        aria-label={
                          usedDur
                            ? `${item.label}: ${dur}, ${lang === "bn" ? "ব্যবহৃত" : "used"} ${usedDur}`
                            : `${item.label}: ${dur}`
                        }
                      >
                        <div className={styles.blockedAppIconBox}>
                          {item.iconBase64 ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={
                                item.iconBase64.startsWith("data:")
                                  ? item.iconBase64
                                  : `data:image/png;base64,${item.iconBase64}`
                              }
                              alt={item.label}
                              width={30}
                              height={30}
                              className="w-full h-full object-contain rounded-[6px]"
                            />
                          ) : (
                            <Smartphone size={20} className="text-[var(--color-muted-foreground)]" />
                          )}
                        </div>
                        <span className={styles.blockedAppDuration}>{dur}</span>
                        {usedDur && (
                          <span className="text-[10px] leading-tight text-[var(--color-muted-foreground)] tabular-nums">
                            {lang === "bn" ? `ব্যবহার ${usedDur}` : `used ${usedDur}`}
                          </span>
                        )}
                      </div>
                    );
                  })}
                  <div className={styles.blockedAppItem}>
                    <button
                      type="button"
                      onClick={handleOpenBlocker}
                      className={styles.blockedAddTile}
                      aria-label={lang === "bn" ? "ডিস্ট্র্যাকশন ব্লকার খুলুন" : "Open Distraction Blocker"}
                      title={lang === "bn" ? "ডিস্ট্র্যাকশন ব্লকার খুলুন" : "Open Distraction Blocker"}
                    >
                      <ShieldPlus size={20} strokeWidth={2} />
                    </button>
                    <span className={styles.blockedAppDuration}>
                      {lang === "bn" ? "ম্যানেজ" : "Manage"}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
