import { WEEK_START } from "./constants";
import type { DateRangeWindow, PerformanceMode, WeekBucket } from "./types";

export { WEEK_START };

const SHORT_MONTHS_EN = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

const SHORT_MONTHS_BN = [
  "জানু", "ফেব্রু", "মার্চ", "এপ্রি", "মে", "জুন",
  "জুলাই", "আগ", "সেপ্টে", "অক্টো", "নভে", "ডিসে",
] as const;

const SHORT_DAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const SHORT_DAYS_BN = ["রবি", "সোম", "মঙ্গল", "বুধ", "বৃহ", "শুক্র", "শনি"] as const;

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"] as const;

export function toBanglaDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

/**
 * Formats a Date into local YYYY-MM-DD without ever converting through UTC.
 */
export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Parses a local YYYY-MM-DD string into a Date at local midnight (00:00:00.000).
 * Safe against DST transitions because it constructs via (year, monthIndex, day).
 */
export function parseLocalDateKey(dateKey: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateKey.trim());
  if (!match) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  return new Date(year, month, day, 0, 0, 0, 0);
}

/**
 * Adds `deltaDays` calendar days in local timezone (DST-safe).
 */
export function addLocalDays(dateKey: string, deltaDays: number): string {
  const d = parseLocalDateKey(dateKey);
  d.setDate(d.getDate() + deltaDays);
  return toLocalDateKey(d);
}

/**
 * Returns local calendar day difference (dateKeyB - dateKeyA).
 * Uses UTC noon on parsed Y/M/D components to avoid DST 23h/25h rounding errors.
 */
export function diffLocalDays(dateKeyA: string, dateKeyB: string): number {
  const a = parseLocalDateKey(dateKeyA);
  const b = parseLocalDateKey(dateKeyB);
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate(), 12, 0, 0);
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate(), 12, 0, 0);
  return Math.round((utcB - utcA) / 86_400_000);
}

export function getLocalMidnightBoundsMs(dateKey: string): { startMs: number; endMs: number } {
  const start = parseLocalDateKey(dateKey);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1, 0, 0, 0, 0);
  return { startMs: start.getTime(), endMs: end.getTime() };
}

export function formatShortDayName(dateKey: string, lang: "en" | "bn" = "en"): string {
  const d = parseLocalDateKey(dateKey);
  return lang === "bn" ? SHORT_DAYS_BN[d.getDay()] : SHORT_DAYS_EN[d.getDay()];
}

export function formatShortDate(dateKey: string, lang: "en" | "bn" = "en"): string {
  const d = parseLocalDateKey(dateKey);
  const dayNum = d.getDate();
  const month = lang === "bn" ? SHORT_MONTHS_BN[d.getMonth()] : SHORT_MONTHS_EN[d.getMonth()];
  if (lang === "bn") {
    return `${toBanglaDigits(dayNum)} ${month}`;
  }
  return `${dayNum} ${month}`;
}

export function formatChipDateLabel(
  dateKey: string,
  todayKey: string,
  lang: "en" | "bn" = "en"
): string {
  const diff = diffLocalDays(todayKey, dateKey);
  if (diff === 0) return lang === "bn" ? "আজ" : "Today";
  if (diff === -1) return lang === "bn" ? "গতকাল" : "Yesterday";
  if (diff === 1) return lang === "bn" ? "আগামীকাল" : "Tomorrow";
  const d = parseLocalDateKey(dateKey);
  const dayName = lang === "bn" ? SHORT_DAYS_BN[d.getDay()] : SHORT_DAYS_EN[d.getDay()];
  const dayNum = lang === "bn" ? toBanglaDigits(d.getDate()) : String(d.getDate());
  return `${dayName} ${dayNum}`;
}

export function formatFullDateAriaLabel(dateKey: string, lang: "en" | "bn" = "en"): string {
  const d = parseLocalDateKey(dateKey);
  try {
    return new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-US", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(d);
  } catch {
    return dateKey;
  }
}

export function formatTasksCardTitle(
  selectedDate: string,
  todayKey: string,
  lang: "en" | "bn" = "en"
): string {
  const diff = diffLocalDays(todayKey, selectedDate);
  if (diff === 0) return lang === "bn" ? "আজকের কাজ" : "Today's Tasks";
  if (diff === -1) return lang === "bn" ? "গতকালের কাজ" : "Yesterday's Tasks";
  if (diff === 1) return lang === "bn" ? "আগামীকালের কাজ" : "Tomorrow's Tasks";
  const d = parseLocalDateKey(selectedDate);
  const dayName = lang === "bn" ? SHORT_DAYS_BN[d.getDay()] : SHORT_DAYS_EN[d.getDay()];
  const dayNum = lang === "bn" ? toBanglaDigits(d.getDate()) : String(d.getDate());
  const month = lang === "bn" ? SHORT_MONTHS_BN[d.getMonth()] : SHORT_MONTHS_EN[d.getMonth()];
  return `${dayName} ${dayNum} ${month}`;
}

/**
 * Builds the 1-day range for `anchorDate`.
 */
export function buildDayRange(anchorDate: string, todayDate: string = anchorDate): DateRangeWindow {
  return {
    mode: "today",
    anchorDate,
    todayDate,
    startDate: anchorDate,
    endDate: anchorDate,
    days: [anchorDate],
    weekBuckets: [],
  };
}

/**
 * Builds the global 7-day calendar week containing `anchorDate` starting on `WEEK_START` (Sunday).
 */
export function buildWeekRange(anchorDate: string, todayDate: string = anchorDate): DateRangeWindow {
  const anchor = parseLocalDateKey(anchorDate);
  const dow = anchor.getDay(); // 0 = Sun .. 6 = Sat
  const offset = (dow - WEEK_START + 7) % 7;
  const startDate = addLocalDays(anchorDate, -offset);
  const days: string[] = [];
  for (let i = 0; i < 7; i++) {
    days.push(addLocalDays(startDate, i));
  }
  return {
    mode: "weekly",
    anchorDate,
    todayDate,
    startDate: days[0],
    endDate: days[6],
    days,
    weekBuckets: [],
  };
}

/**
 * Shifts an anchor date backward/forward by one period for Weekly or Monthly navigation.
 */
export function shiftAnchorDate(
  mode: PerformanceMode,
  anchorDate: string,
  delta: number
): string {
  if (mode === "weekly") {
    return addLocalDays(anchorDate, delta * 7);
  }
  if (mode === "monthly") {
    const d = parseLocalDateKey(anchorDate);
    return toLocalDateKey(new Date(d.getFullYear(), d.getMonth() + delta, 1, 0, 0, 0, 0));
  }
  return addLocalDays(anchorDate, delta);
}

/**
 * Formats a concise readable period label for Weekly / Monthly navigation.
 */
export function formatPeriodLabel(
  range: DateRangeWindow,
  lang: "en" | "bn" = "en"
): string {
  if (range.mode === "weekly") {
    const s = parseLocalDateKey(range.startDate);
    const e = parseLocalDateKey(range.endDate);
    const sameMonth = s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear();
    if (sameMonth) {
      const m = lang === "bn" ? SHORT_MONTHS_BN[s.getMonth()] : SHORT_MONTHS_EN[s.getMonth()];
      const sd = lang === "bn" ? toBanglaDigits(s.getDate()) : String(s.getDate());
      const ed = lang === "bn" ? toBanglaDigits(e.getDate()) : String(e.getDate());
      return `${sd}–${ed} ${m}`;
    }
    return `${formatShortDate(range.startDate, lang)} – ${formatShortDate(range.endDate, lang)}`;
  }
  if (range.mode === "monthly") {
    const d = parseLocalDateKey(range.startDate);
    const m = lang === "bn" ? SHORT_MONTHS_BN[d.getMonth()] : SHORT_MONTHS_EN[d.getMonth()];
    const y = lang === "bn" ? toBanglaDigits(d.getFullYear()) : String(d.getFullYear());
    return `${m} ${y}`;
  }
  return formatShortDate(range.startDate, lang);
}

/**
 * Builds the calendar month containing `anchorDate`, split into week buckets W1..W5.
 * Buckets are 7-day slices (days 1–7, 8–14, 15–21, 22–28, and 29–end if month > 28 days)
 * so every month has clean W1–W4 (Feb 28d) or W1–W5 (29/30/31d) buckets covering 100% of days.
 */
export function buildMonthRange(anchorDate: string, todayDate: string = anchorDate): DateRangeWindow {
  const anchor = parseLocalDateKey(anchorDate);
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const days: string[] = [];
  for (let day = 1; day <= daysInMonth; day++) {
    days.push(toLocalDateKey(new Date(year, month, day, 0, 0, 0, 0)));
  }

  const weekBuckets: WeekBucket[] = [];
  for (let i = 0; i < days.length; i += 7) {
    const slice = days.slice(i, i + 7);
    const idx = weekBuckets.length + 1;
    weekBuckets.push({
      key: `W${idx}`,
      label: `W${idx}`,
      startDate: slice[0],
      endDate: slice[slice.length - 1],
      days: slice,
    });
  }

  return {
    mode: "monthly",
    anchorDate,
    todayDate,
    startDate: days[0],
    endDate: days[days.length - 1],
    days,
    weekBuckets,
  };
}

export function buildRangeForMode(
  mode: PerformanceMode,
  anchorDate: string,
  todayDate: string = anchorDate
): DateRangeWindow {
  if (mode === "weekly") return buildWeekRange(anchorDate, todayDate);
  if (mode === "monthly") return buildMonthRange(anchorDate, todayDate);
  return buildDayRange(anchorDate, todayDate);
}
