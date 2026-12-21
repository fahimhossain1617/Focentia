import type { FocusSession, Task, TimeBlock } from "../../types";
import {
  SOCIAL_PLATFORM_KEYS,
  type DailyUsageRecord,
  type SocialPlatformKey,
} from "../../features/social-time/types";
import {
  computeSocialHabitScore,
  type SocialHabitScoreResult,
} from "../../features/social-time/socialHabitScore";
import { PERFORMANCE_SCORE_CONFIG } from "./constants";
import {
  buildRangeForMode,
  formatShortDate,
  formatShortDayName,
  getLocalMidnightBoundsMs,
  toBanglaDigits,
  toLocalDateKey,
} from "./dateRanges";
import type {
  BlockedAppSummaryItem,
  DailyBlockedAppRecord,
  DayTaskBreakdown,
  DistractionDisplayItem,
  LiveFocusSnapshot,
  OtherAppUsageItem,
  PerformanceGraphPoint,
  PerformanceMode,
  PerformanceStatsResult,
  SocialPlatformCircleData,
} from "./types";

const PLATFORM_LABELS: Record<SocialPlatformKey, { en: string; bn: string }> = {
  facebook: { en: "Facebook", bn: "ফেসবুক" },
  instagram: { en: "Instagram", bn: "ইনস্টাগ্রাম" },
  youtube: { en: "YouTube", bn: "ইউটিউব" },
  tiktok: { en: "TikTok", bn: "টিকটক" },
  messenger: { en: "Messenger", bn: "মেসেঞ্জার" },
};

/**
 * Formats minutes with NO "<1m":
 * - < 1 minute (0 or unused or sub-minute) -> "0m" (Bangla: "০মি")
 * - 1..59 minutes -> "12m"
 * - >= 60 minutes -> "1h 05m", "5h 12m"
 */
export function formatDurationMinutes(
  totalMinutes: number,
  lang: "en" | "bn" = "en"
): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) {
    return lang === "bn" ? "০মি" : "0m";
  }
  const rounded = Math.round(totalMinutes);
  if (rounded <= 0) {
    return lang === "bn" ? "০মি" : "0m";
  }
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;

  if (hours <= 0) {
    return lang === "bn" ? `${toBanglaDigits(mins)}মি` : `${mins}m`;
  }
  const paddedMins = String(mins).padStart(2, "0");
  if (lang === "bn") {
    return `${toBanglaDigits(hours)}ঘ ${toBanglaDigits(paddedMins)}মি`;
  }
  return `${hours}h ${paddedMins}m`;
}

export function formatDurationMs(ms: number, lang: "en" | "bn" = "en"): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return lang === "bn" ? "০মি" : "0m";
  }
  return formatDurationMinutes(ms / 60_000, lang);
}

/**
 * Parses "HH:MM" (24h) or "H:MM AM/PM" into minutes from local midnight [0..1439].
 */
export function parseTimeToMinutes(raw?: string | null): number | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const ampm = /^(\d{1,2}):(\d{2})\s*(am|pm)$/i.exec(trimmed);
  if (ampm) {
    let h = Number(ampm[1]);
    const m = Number(ampm[2]);
    const period = ampm[3].toLowerCase();
    if (!Number.isFinite(h) || !Number.isFinite(m) || m < 0 || m > 59 || h < 1 || h > 12) {
      return null;
    }
    if (period === "am") {
      if (h === 12) h = 0;
    } else {
      if (h !== 12) h += 12;
    }
    return h * 60 + m;
  }

  const h24 = /^(\d{1,2}):(\d{2})/.exec(trimmed);
  if (h24) {
    const h = Number(h24[1]);
    const m = Number(h24[2]);
    if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
      return null;
    }
    return h * 60 + m;
  }
  return null;
}

/**
 * Determines whether a task scheduled for `dateKey` is missed at `nowMs`.
 * - Past day (`dateKey < todayKey`): uncompleted => missed.
 * - Today (`dateKey === todayKey`): uncompleted AND has a time block / endTime strictly in the past => missed.
 * - Future day: never missed.
 */
export function isTaskMissedOnDate(
  task: Task,
  timeBlocks: TimeBlock[],
  dateKey: string,
  todayKey: string,
  nowMinutesFromMidnight: number
): boolean {
  const isCompleted = Boolean(task.completed || task.status === "completed");
  if (isCompleted) return false;
  if (dateKey > todayKey) return false;
  if (dateKey < todayKey) return true;

  // Today: check task's endTime, linked timeBlock's endTime, or start time if no endTime
  const linkedBlock = timeBlocks.find(
    (b) =>
      (task.id !== undefined && b.taskId !== undefined && String(b.taskId) === String(task.id)) ||
      (b.date === dateKey && b.label === (task.name || task.title))
  );

  const endMin =
    parseTimeToMinutes(task.endTime) ??
    parseTimeToMinutes(linkedBlock?.endTime);

  if (endMin !== null) {
    return endMin <= nowMinutesFromMidnight;
  }

  const startMin =
    parseTimeToMinutes(task.time) ??
    parseTimeToMinutes(linkedBlock?.startTime);

  if (startMin !== null) {
    return startMin < nowMinutesFromMidnight;
  }

  return false;
}

/**
 * Splits a focus session across local calendar days if it started before local midnight
 * and ended after local midnight.
 */
export function splitFocusSessionByLocalDay(
  session: FocusSession
): Array<{ date: string; focusMinutes: number; breakMinutes: number }> {
  const isPomodoro = session.sessionType !== "timer" && session.category !== "Timer";
  const focusMins = isPomodoro ? Math.max(0, Number(session.durationMinutes) || 0) : 0;
  const breakMins = Math.max(0, Number(session.breakMinutes) || 0);

  if (focusMins <= 0 && breakMins <= 0) {
    return [];
  }

  const startRaw = session.startedAt || session.createdAt;
  const startDate = startRaw ? new Date(startRaw) : null;
  const validStart = startDate && !Number.isNaN(startDate.getTime()) ? startDate : null;

  // If no valid startedAt timestamp, fall back to session.date
  if (!validStart) {
    const fallbackDate = (session.date || "").slice(0, 10);
    return fallbackDate ? [{ date: fallbackDate, focusMinutes: focusMins, breakMinutes: breakMins }] : [];
  }

  const startMs = validStart.getTime();
  let endMs: number;
  if (session.endedAt) {
    const endD = new Date(session.endedAt);
    endMs = !Number.isNaN(endD.getTime()) && endD.getTime() > startMs
      ? endD.getTime()
      : startMs + (focusMins + breakMins) * 60_000;
  } else {
    endMs = startMs + (focusMins + breakMins) * 60_000;
  }

  const startDayKey = toLocalDateKey(validStart);
  const endDayKey = toLocalDateKey(new Date(Math.max(startMs, endMs - 1)));

  if (startDayKey === endDayKey || endMs <= startMs) {
    return [{ date: startDayKey, focusMinutes: focusMins, breakMinutes: breakMins }];
  }

  // Cross-midnight split proportional to overlap with each local day
  const totalSpanMs = endMs - startMs;
  const results: Array<{ date: string; focusMinutes: number; breakMinutes: number }> = [];
  let cursorMs = startMs;
  let guard = 0;

  while (cursorMs < endMs && guard < 7) {
    const dayKey = toLocalDateKey(new Date(cursorMs));
    const bounds = getLocalMidnightBoundsMs(dayKey);
    const sliceEnd = Math.min(endMs, bounds.endMs);
    const sliceMs = Math.max(0, sliceEnd - cursorMs);
    if (sliceMs > 0) {
      const ratio = sliceMs / totalSpanMs;
      results.push({
        date: dayKey,
        focusMinutes: focusMins * ratio,
        breakMinutes: breakMins * ratio,
      });
    }
    cursorMs = bounds.endMs;
    guard++;
  }

  return results;
}

/**
 * Pure Overall Performance Score function (Section 11):
 *   score = 100 * (0.50 * taskCompletionRate + 0.40 * focusRate + 0.10 * (1 - min(1, distractions / 5)))
 *   - If nothing was scheduled (tasksScheduled === 0), drop taskCompletionRate and redistribute its
 *     weight proportionally to focusRate (0.80) and distractionScore (0.20).
 *   - A day with no data at all returns `null` (never 0).
 */
export function computeDailyPerformanceScore(input: {
  tasksDone: number;
  tasksScheduled: number;
  focusMinutes: number;
  distractionsCount: number;
  dailyFocusTarget?: number;
}): number | null {
  const scheduled = Math.max(0, Math.floor(Number(input.tasksScheduled) || 0));
  const done = Math.max(0, Math.min(scheduled, Math.floor(Number(input.tasksDone) || 0)));
  const focus = Math.max(0, Number(input.focusMinutes) || 0);
  const distractions = Math.max(0, Math.floor(Number(input.distractionsCount) || 0));
  const target =
    input.dailyFocusTarget && input.dailyFocusTarget > 0
      ? input.dailyFocusTarget
      : PERFORMANCE_SCORE_CONFIG.DEFAULT_DAILY_FOCUS_TARGET_MINUTES;

  const hasAnyData = scheduled > 0 || focus > 0 || distractions > 0;
  if (!hasAnyData) return null;

  const focusRate = Math.min(1, focus / target);
  const distractionScore =
    1 - Math.min(1, distractions / PERFORMANCE_SCORE_CONFIG.DISTRACTION_PENALTY_CAP);

  const wTask = PERFORMANCE_SCORE_CONFIG.TASK_WEIGHT;
  const wFocus = PERFORMANCE_SCORE_CONFIG.FOCUS_WEIGHT;
  const wDist = PERFORMANCE_SCORE_CONFIG.DISTRACTION_WEIGHT;

  let rawScore: number;
  if (scheduled > 0) {
    const taskCompletionRate = done / scheduled;
    rawScore = 100 * (wTask * taskCompletionRate + wFocus * focusRate + wDist * distractionScore);
  } else {
    const remainingWeight = wFocus + wDist;
    const normFocus = remainingWeight > 0 ? wFocus / remainingWeight : 0.8;
    const normDist = remainingWeight > 0 ? wDist / remainingWeight : 0.2;
    rawScore = 100 * (normFocus * focusRate + normDist * distractionScore);
  }

  return Math.max(0, Math.min(100, Math.round(rawScore)));
}

/**
 * Computes proportional fill ratios (0..1) relative to the highest-time platform.
 * All-zero returns 0 for every platform (no division by zero).
 */
export function computeRelativeFillRatios(
  platformMs: Record<SocialPlatformKey, number>
): Record<SocialPlatformKey, number> {
  let maxMs = 0;
  for (const key of SOCIAL_PLATFORM_KEYS) {
    const v = Math.max(0, Number(platformMs[key]) || 0);
    if (v > maxMs) maxMs = v;
  }

  const out: Record<SocialPlatformKey, number> = {
    facebook: 0,
    instagram: 0,
    youtube: 0,
    tiktok: 0,
    messenger: 0,
  };
  if (maxMs <= 0) return out;

  for (const key of SOCIAL_PLATFORM_KEYS) {
    const v = Math.max(0, Number(platformMs[key]) || 0);
    out[key] = Math.max(0, Math.min(1, v / maxMs));
  }
  return out;
}

/**
 * Merges overlapping [startMs, endMs] intervals so overlapping rules/events never double-count.
 */
export function mergeTimeIntervals(
  intervals: Array<[number, number]>
): Array<[number, number]> {
  const valid = intervals
    .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s)
    .sort((a, b) => a[0] - b[0]);

  if (valid.length === 0) return [];
  const merged: Array<[number, number]> = [[valid[0][0], valid[0][1]]];
  for (let i = 1; i < valid.length; i++) {
    const [s, e] = valid[i];
    const last = merged[merged.length - 1];
    if (s <= last[1]) {
      last[1] = Math.max(last[1], e);
    } else {
      merged.push([s, e]);
    }
  }
  return merged;
}

/**
 * Subtracts `subtractions` intervals (e.g. 5-minute temp passes) from `base` intervals.
 */
export function subtractTimeIntervals(
  base: Array<[number, number]>,
  subtractions: Array<[number, number]>
): Array<[number, number]> {
  let current = mergeTimeIntervals(base);
  const subs = mergeTimeIntervals(subtractions);
  if (current.length === 0 || subs.length === 0) return current;

  for (const [subS, subE] of subs) {
    const next: Array<[number, number]> = [];
    for (const [s, e] of current) {
      if (subE <= s || subS >= e) {
        next.push([s, e]);
      } else {
        if (subS > s) next.push([s, subS]);
        if (subE < e) next.push([subE, e]);
      }
    }
    current = next;
  }
  return current;
}

export function sumIntervalsMs(intervals: Array<[number, number]>): number {
  return intervals.reduce((acc, [s, e]) => acc + Math.max(0, e - s), 0);
}

export interface ComputePerformanceInput {
  mode: PerformanceMode;
  anchorDate: string; // YYYY-MM-DD (local)
  todayDate: string;  // YYYY-MM-DD (local)
  nowMs: number;
  lang?: "en" | "bn";
  dailyFocusTargetMinutes?: number;
  tasks: Task[];
  timeBlocks: TimeBlock[];
  focusSessions: FocusSession[];
  liveFocus?: LiveFocusSnapshot | null;
  socialDailyRecords: DailyUsageRecord[];
  blockedDailyRecords: DailyBlockedAppRecord[];
  liveBlockedTodayByPkg?: Record<
    string,
    { label: string; minutes: number; usedPassMinutes?: number; isLive: boolean }
  >;
  appIconsByPkg?: Record<string, string | null>;
  flags?: Partial<PerformanceStatsResult["flags"]>;
}

/**
 * Master pure aggregator for the entire Home Performance card.
 * Every single number on the redesigned Home dashboard flows from this function.
 */
export function computePerformanceStats(
  input: ComputePerformanceInput
): PerformanceStatsResult {
  const lang = input.lang ?? "en";
  const range = buildRangeForMode(input.mode, input.anchorDate, input.todayDate);
  const daySet = new Set(range.days);
  const nowDate = new Date(input.nowMs);
  const nowMinutesFromMidnight = nowDate.getHours() * 60 + nowDate.getMinutes();

  // 1. Focus, Break & Distractions per day
  const focusByDay = new Map<string, number>();
  const breakByDay = new Map<string, number>();
  const distractionsByDay = new Map<string, DistractionDisplayItem[]>();

  for (const session of input.focusSessions || []) {
    if (!session) continue;
    const splits = splitFocusSessionByLocalDay(session);
    for (const sp of splits) {
      if (!daySet.has(sp.date)) continue;
      focusByDay.set(sp.date, (focusByDay.get(sp.date) || 0) + sp.focusMinutes);
      breakByDay.set(sp.date, (breakByDay.get(sp.date) || 0) + sp.breakMinutes);
    }

    if (Array.isArray(session.distractions) && session.distractions.length > 0) {
      for (const d of session.distractions) {
        const text = (d?.content || "").trim();
        if (!text) continue;
        const dDate = d.timestamp
          ? (() => {
              const dt = new Date(d.timestamp);
              return !Number.isNaN(dt.getTime()) ? toLocalDateKey(dt) : (session.date || "").slice(0, 10);
            })()
          : (session.date || "").slice(0, 10);
        if (!daySet.has(dDate)) continue;
        const list = distractionsByDay.get(dDate) || [];
        list.push({
          id: d.id || `${session.id}-${list.length}`,
          content: text,
          date: dDate,
          timestamp: d.timestamp || session.startedAt || "",
        });
        distractionsByDay.set(dDate, list);
      }
    }
  }

  // Add currently running focus session live to Today (clamped at local midnight)
  let hasLiveFocus = false;
  if (
    input.liveFocus?.active &&
    input.liveFocus.startedAtMillis > 0 &&
    daySet.has(input.todayDate)
  ) {
    const todayBounds = getLocalMidnightBoundsMs(input.todayDate);
    const liveStart = Math.max(input.liveFocus.startedAtMillis, todayBounds.startMs);
    const liveEnd = Math.min(
      input.nowMs,
      input.liveFocus.endsAtMillis > 0 ? input.liveFocus.endsAtMillis : input.nowMs,
      todayBounds.endMs
    );
    const liveMinutes = Math.max(0, (liveEnd - liveStart) / 60_000);
    if (liveMinutes > 0) {
      hasLiveFocus = true;
      if (input.liveFocus.phase === "break") {
        breakByDay.set(input.todayDate, (breakByDay.get(input.todayDate) || 0) + liveMinutes);
      } else {
        focusByDay.set(input.todayDate, (focusByDay.get(input.todayDate) || 0) + liveMinutes);
      }
    }
  }

  // 2. Tasks per day
  const tasksByDay = new Map<string, Task[]>();
  for (const task of input.tasks || []) {
    if (!task) continue;
    const tDate = (task.targetDate || task.date || "").slice(0, 10);
    if (!daySet.has(tDate)) continue;
    const arr = tasksByDay.get(tDate) || [];
    arr.push(task);
    tasksByDay.set(tDate, arr);
  }

  let totalFocusMinutes = 0;
  let totalBreakMinutes = 0;
  let totalTasksDone = 0;
  let totalTasksScheduled = 0;
  let totalTasksMissed = 0;
  const allDistractions: DistractionDisplayItem[] = [];
  const dayBlocks: DayTaskBreakdown[] = [];
  const dayMetrics = new Map<
    string,
    {
      focusMinutes: number;
      breakMinutes: number;
      done: number;
      total: number;
      missed: number;
      distractions: number;
      score: number | null;
      isFuture: boolean;
      isToday: boolean;
    }
  >();

  for (const dayKey of range.days) {
    const isFuture = dayKey > input.todayDate;
    const isToday = dayKey === input.todayDate;
    const dayFocus = focusByDay.get(dayKey) || 0;
    const dayBreak = breakByDay.get(dayKey) || 0;
    const dayTasks = tasksByDay.get(dayKey) || [];
    const dayDistractions = distractionsByDay.get(dayKey) || [];

    const done = dayTasks.filter((t) => Boolean(t.completed || t.status === "completed")).length;
    const total = dayTasks.length;
    // Weekly & Monthly "Missed" strictly counts uncompleted tasks on days that are ALREADY over.
    // Today's open tasks are Pending, never Missed.
    const missed =
      input.mode === "today"
        ? dayTasks.filter((t) =>
            isTaskMissedOnDate(t, input.timeBlocks || [], dayKey, input.todayDate, nowMinutesFromMidnight)
          ).length
        : isToday || isFuture
        ? 0
        : Math.max(0, total - done);

    totalFocusMinutes += dayFocus;
    totalBreakMinutes += dayBreak;
    totalTasksDone += done;
    totalTasksScheduled += total;
    totalTasksMissed += missed;
    allDistractions.push(...dayDistractions);

    dayBlocks.push({
      date: dayKey,
      done,
      total,
      missed,
      completionRate: total > 0 ? done / total : 0,
      isToday,
      isFuture,
    });

    const score = isFuture
      ? null
      : computeDailyPerformanceScore({
          tasksDone: done,
          tasksScheduled: total,
          focusMinutes: dayFocus,
          distractionsCount: dayDistractions.length,
          dailyFocusTarget: input.dailyFocusTargetMinutes,
        });

    dayMetrics.set(dayKey, {
      focusMinutes: dayFocus,
      breakMinutes: dayBreak,
      done,
      total,
      missed,
      distractions: dayDistractions.length,
      score,
      isFuture,
      isToday,
    });
  }

  // Most recent distractions first
  allDistractions.sort((a, b) => (b.timestamp || b.date).localeCompare(a.timestamp || a.date));

  const todayTaskList = tasksByDay.get(input.anchorDate) || [];
  const todayItems = todayTaskList.map((t) => ({
    id: String(t.id),
    completed: Boolean(t.completed || t.status === "completed"),
  }));

  // 3. Social Time + Phone Time + Other Apps across range
  const socialTotalsMs: Record<SocialPlatformKey, number> = {
    facebook: 0,
    instagram: 0,
    youtube: 0,
    tiktok: 0,
    messenger: 0,
  };
  const socialOpens: Record<SocialPlatformKey, number> = {
    facebook: 0,
    instagram: 0,
    youtube: 0,
    tiktok: 0,
    messenger: 0,
  };
  const socialLongestMs: Record<SocialPlatformKey, number> = {
    facebook: 0,
    instagram: 0,
    youtube: 0,
    tiktok: 0,
    messenger: 0,
  };

  let totalPhoneTimeMs = 0;
  let dailyHabitScoreSum = 0;
  let dailyHabitDaysWithData = 0;
  let canonicalSocialDaysWithData = 0;
  const otherAppsMap = new Map<string, { label: string; totalTimeMs: number }>();

  const recordsByDate = new Map<string, DailyUsageRecord>();
  for (const rec of input.socialDailyRecords || []) {
    if (rec?.date && daySet.has(rec.date)) {
      recordsByDate.set(rec.date, rec);
    }
  }

  for (const dayKey of range.days) {
    const rec = recordsByDate.get(dayKey);
    if (!rec) continue;

    let daySocialMs = Math.max(0, Number(rec.otherSocialMediaTimeMs) || 0);
    let daySocialOpens = Math.max(0, Number(rec.otherSocialMediaOpenCount) || 0);
    let dayCanonicalMs = 0;
    let dayCanonicalOpens = 0;

    for (const key of SOCIAL_PLATFORM_KEYS) {
      const p = rec.platforms?.[key];
      const ms = Math.max(0, Number(p?.totalTimeMs) || 0);
      const opens = Math.max(0, Number(p?.openCount) || 0);
      const longest = Math.max(0, Number(p?.longestSessionMs) || 0);

      socialTotalsMs[key] += ms;
      socialOpens[key] += opens;
      if (longest > socialLongestMs[key]) {
        socialLongestMs[key] = longest;
      }
      daySocialMs += ms;
      daySocialOpens += opens;
      dayCanonicalMs += ms;
      dayCanonicalOpens += opens;
    }

    if (dayCanonicalMs > 0 || dayCanonicalOpens > 0) {
      canonicalSocialDaysWithData += 1;
    }

    if (daySocialMs > 0 || daySocialOpens > 0) {
      const dayHabit = computeSocialHabitScore(daySocialMs / 60_000, daySocialOpens);
      dailyHabitScoreSum += dayHabit.score;
      dailyHabitDaysWithData += 1;
    }

    totalPhoneTimeMs += Math.max(0, Number(rec.totalPhoneTimeMs) || 0);

    if (Array.isArray(rec.otherApps)) {
      for (const app of rec.otherApps) {
        if (!app?.packageName) continue;
        const ms = Math.max(0, Number(app.totalTimeMs) || 0);
        if (ms <= 0) continue;
        const prev = otherAppsMap.get(app.packageName);
        otherAppsMap.set(app.packageName, {
          label: app.label || prev?.label || app.packageName,
          totalTimeMs: (prev?.totalTimeMs || 0) + ms,
        });
      }
    }
  }

  const fillRatios = computeRelativeFillRatios(socialTotalsMs);
  const socialPlatforms: SocialPlatformCircleData[] = SOCIAL_PLATFORM_KEYS.map((key) => ({
    key,
    labelEn: PLATFORM_LABELS[key].en,
    labelBn: PLATFORM_LABELS[key].bn,
    totalTimeMs: socialTotalsMs[key],
    totalMinutes: socialTotalsMs[key] / 60_000,
    openCount: socialOpens[key],
    longestSessionMs: socialLongestMs[key],
    longestSessionMinutes: socialLongestMs[key] / 60_000,
    fillRatio: fillRatios[key],
  }));

  // Total social time across the 5 canonical social platforms (FB, IG, YT, TikTok, Messenger)
  const totalSocialPlatformsMs = SOCIAL_PLATFORM_KEYS.reduce(
    (acc, k) => acc + Math.max(0, socialTotalsMs[k] || 0),
    0
  );
  const totalSocialPlatformsMinutes = totalSocialPlatformsMs / 60_000;

  // Habit score: Today = today's social time; Weekly/Monthly = daily average social time
  let habitScore: SocialHabitScoreResult;
  if (input.mode === "today") {
    const todayRec = recordsByDate.get(input.anchorDate);
    const todaySocialMs = SOCIAL_PLATFORM_KEYS.reduce(
      (acc, k) => acc + Math.max(0, Number(todayRec?.platforms?.[k]?.totalTimeMs) || 0),
      0
    );
    const todaySocialOpens = SOCIAL_PLATFORM_KEYS.reduce(
      (acc, k) => acc + Math.max(0, Number(todayRec?.platforms?.[k]?.openCount) || 0),
      0
    );
    habitScore = computeSocialHabitScore(todaySocialMs / 60_000, todaySocialOpens);
  } else {
    const totalSocialOpens = SOCIAL_PLATFORM_KEYS.reduce((acc, k) => acc + socialOpens[k], 0);
    // Current week/month divides by elapsed days so far (not 7 or 30);
    // past periods divide by days that actually have data in the 5 canonical platforms.
    const isCurrentPeriod = daySet.has(input.todayDate);
    const elapsedDays = range.days.filter((d) => d <= input.todayDate).length;
    const divisor = isCurrentPeriod
      ? Math.max(1, elapsedDays)
      : Math.max(1, canonicalSocialDaysWithData || dailyHabitDaysWithData || range.days.length);
    habitScore = computeSocialHabitScore(totalSocialPlatformsMinutes / divisor, totalSocialOpens / divisor);
  }

  const isSystemShellPkg = (pkg: string): boolean => {
    const lower = pkg.toLowerCase();
    if (lower === "com.focentia.app") return false;
    return (
      lower.includes(".launcher") ||
      lower.endsWith("launcher") ||
      lower.includes("securityhub") ||
      lower.includes("setupwizard") ||
      lower === "com.google.android.dialer" ||
      lower === "com.android.dialer" ||
      lower === "com.google.android.gms" ||
      lower === "com.google.android.gsf" ||
      lower === "com.android.vending" ||
      lower === "com.android.systemui" ||
      lower === "com.android.settings" ||
      lower === "com.facebook.orca" ||
      lower === "com.facebook.mlite" ||
      lower.includes(".inputmethod.") ||
      lower === "com.samsung.android.honeyboard" ||
      lower === "com.touchtype.swiftkey"
    );
  };

  const looksLikeRawPackage = (label: string, pkg: string): boolean => {
    const trimmed = label.trim();
    if (!trimmed) return true;
    if (pkg.toLowerCase() === "com.focentia.app") return false;
    if (trimmed === pkg) return true;
    return /^[a-z0-9_]+\.[a-z0-9_]+\.[a-z0-9_.]+$/i.test(trimmed);
  };

  const otherApps: OtherAppUsageItem[] = Array.from(otherAppsMap.entries())
    .filter(([packageName, info]) => {
      if (isSystemShellPkg(packageName)) return false;
      if (looksLikeRawPackage(info.label, packageName)) return false;
      return true;
    })
    .map(([packageName, info]) => ({
      packageName,
      label: packageName === "com.focentia.app" ? "Focentia" : info.label,
      totalTimeMs: info.totalTimeMs,
      totalMinutes: info.totalTimeMs / 60_000,
      iconBase64: input.appIconsByPkg?.[packageName] ?? null,
    }))
    .sort((a, b) => b.totalTimeMs - a.totalTimeMs);

  const hasAnySocialData =
    socialPlatforms.some((p) => p.totalTimeMs > 0 || p.openCount > 0) || totalPhoneTimeMs > 0;

  // 4. Blocked Apps aggregation across range
  const blockedMap = new Map<
    string,
    { label: string; minutes: number; usedPassMinutes: number; isLive: boolean }
  >();
  for (const rec of input.blockedDailyRecords || []) {
    if (!rec?.date || !daySet.has(rec.date)) continue;
    // If we have live today calculation, skip stored today to avoid double-counting
    if (rec.date === input.todayDate && input.liveBlockedTodayByPkg) continue;
    for (const [pkg, info] of Object.entries(rec.apps || {})) {
      const mins = Math.max(0, Number(info?.minutes) || 0);
      const usedMins = Math.max(0, Number(info?.usedPassMinutes) || 0);
      if (mins <= 0 && usedMins <= 0) continue;
      const prev = blockedMap.get(pkg);
      blockedMap.set(pkg, {
        label: info.label || prev?.label || pkg,
        minutes: (prev?.minutes || 0) + mins,
        usedPassMinutes: (prev?.usedPassMinutes || 0) + usedMins,
        isLive: prev?.isLive || false,
      });
    }
  }
  if (daySet.has(input.todayDate) && input.liveBlockedTodayByPkg) {
    for (const [pkg, info] of Object.entries(input.liveBlockedTodayByPkg)) {
      const mins = Math.max(0, Number(info?.minutes) || 0);
      const usedMins = Math.max(0, Number(info?.usedPassMinutes) || 0);
      if (mins <= 0 && usedMins <= 0) continue;
      const prev = blockedMap.get(pkg);
      blockedMap.set(pkg, {
        label: info.label || prev?.label || pkg,
        minutes: (prev?.minutes || 0) + mins,
        usedPassMinutes: (prev?.usedPassMinutes || 0) + usedMins,
        isLive: Boolean(info.isLive || prev?.isLive),
      });
    }
  }

  const blockedApps: BlockedAppSummaryItem[] = Array.from(blockedMap.entries())
    .map(([packageName, info]) => ({
      packageName,
      label: info.label,
      blockedMinutes: info.minutes,
      usedPassMinutes: info.usedPassMinutes,
      isLive: info.isLive,
      iconBase64: input.appIconsByPkg?.[packageName] ?? null,
    }))
    .sort((a, b) => b.blockedMinutes - a.blockedMinutes);

  // 5. Weekly / Monthly Graph Points
  const graphPoints: PerformanceGraphPoint[] = [];
  if (input.mode === "weekly") {
    for (const dayKey of range.days) {
      const m = dayMetrics.get(dayKey)!;
      const dayName = formatShortDayName(dayKey, lang);
      const shortDate = formatShortDate(dayKey, lang);
      graphPoints.push({
        key: dayKey,
        label: dayName,
        shortLabel: shortDate,
        tooltipTitle: `${dayName}, ${shortDate}`,
        tooltipRange: shortDate,
        score: m.score,
        focusMinutes: m.focusMinutes,
        breakMinutes: m.breakMinutes,
        tasksDone: m.done,
        tasksTotal: m.total,
        tasksMissed: m.missed,
        distractionsCount: m.distractions,
        isFuture: m.isFuture,
        isToday: m.isToday,
        isBest: false,
      });
    }
  } else if (input.mode === "monthly") {
    for (const bucket of range.weekBuckets) {
      let focusSum = 0;
      let breakSum = 0;
      let doneSum = 0;
      let totalSum = 0;
      let missedSum = 0;
      let distSum = 0;
      let scoreSum = 0;
      let scoreCount = 0;
      let allFuture = true;
      let containsToday = false;

      for (const dayKey of bucket.days) {
        const m = dayMetrics.get(dayKey);
        if (!m) continue;
        if (!m.isFuture) allFuture = false;
        if (m.isToday) containsToday = true;
        focusSum += m.focusMinutes;
        breakSum += m.breakMinutes;
        doneSum += m.done;
        totalSum += m.total;
        missedSum += m.missed;
        distSum += m.distractions;
        if (m.score !== null) {
          scoreSum += m.score;
          scoreCount += 1;
        }
      }

      const avgScore = scoreCount > 0 ? Math.round(scoreSum / scoreCount) : null;
      const rangeStr = `${formatShortDate(bucket.startDate, lang)} – ${formatShortDate(bucket.endDate, lang)}`;
      graphPoints.push({
        key: bucket.key,
        label: bucket.label,
        shortLabel: bucket.label,
        tooltipTitle: bucket.label,
        tooltipRange: rangeStr,
        score: allFuture ? null : avgScore,
        focusMinutes: focusSum,
        breakMinutes: breakSum,
        tasksDone: doneSum,
        tasksTotal: totalSum,
        tasksMissed: missedSum,
        distractionsCount: distSum,
        isFuture: allFuture,
        isToday: containsToday,
        isBest: false,
      });
    }
  }

  let bestPoint: PerformanceGraphPoint | null = null;
  for (const pt of graphPoints) {
    if (pt.score === null || pt.isFuture) continue;
    if (!bestPoint || pt.score > (bestPoint.score ?? -1)) {
      bestPoint = pt;
    }
  }
  if (bestPoint) {
    bestPoint.isBest = true;
  }

  return {
    mode: input.mode,
    range,
    focusMinutes: totalFocusMinutes,
    breakMinutes: totalBreakMinutes,
    hasLiveFocus,
    tasks: {
      done: totalTasksDone,
      total: totalTasksScheduled,
      missed: totalTasksMissed,
      todayItems,
      dayBlocks,
    },
    distractions: {
      count: allDistractions.length,
      items: allDistractions,
    },
    social: {
      platforms: socialPlatforms,
      totalSocialTimeMs: totalSocialPlatformsMs,
      totalSocialMinutes: totalSocialPlatformsMinutes,
      habitScore,
      hasAnyData: hasAnySocialData,
    },
    phoneTime: {
      totalMinutes: totalPhoneTimeMs / 60_000,
      totalTimeMs: totalPhoneTimeMs,
      otherApps,
    },
    blockedApps,
    graph: {
      points: graphPoints,
      bestPoint,
    },
    flags: {
      nativeAvailable: input.flags?.nativeAvailable ?? false,
      usageAccessGranted: input.flags?.usageAccessGranted ?? false,
      socialTimeEnabled: input.flags?.socialTimeEnabled ?? false,
      isLoading: input.flags?.isLoading ?? false,
      usageError: input.flags?.usageError ?? false,
      blockerError: input.flags?.blockerError ?? false,
    },
  };
}
