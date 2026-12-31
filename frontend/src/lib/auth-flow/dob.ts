export interface DateOfBirth {
  day: number;
  month: number; // 1..12
  year: number;
}

export const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const MIN_BIRTH_YEAR = 1930;
export const MAX_BIRTH_YEAR = 2027;
const DEFAULT_AGE_YEARS = 20;

/**
 * Returns the exact number of days in a given month (1..12) and year (handles leap years).
 */
export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/**
 * Returns the latest selectable Date of Birth (full range through Dec 31, 2027).
 */
export function getMaxSelectableDob(): DateOfBirth {
  return {
    day: 31,
    month: 12,
    year: MAX_BIRTH_YEAR,
  };
}

/**
 * Returns the default pre-selected Date of Birth (~20 years before today, college student age).
 */
export function getDefaultDob(today: Date = new Date()): DateOfBirth {
  const targetYear = Math.min(MAX_BIRTH_YEAR, today.getFullYear() - DEFAULT_AGE_YEARS);
  const targetMonth = today.getMonth() + 1;
  const maxDayForMonth = getDaysInMonth(targetYear, targetMonth);
  const targetDay = Math.min(today.getDate(), maxDayForMonth);
  return clampDob({ day: targetDay, month: targetMonth, year: targetYear });
}

/**
 * Returns the selectable year list from MIN_BIRTH_YEAR up to MAX_BIRTH_YEAR (ascending).
 */
export function getSelectableYears(): number[] {
  const maxYear = getMaxSelectableDob().year;
  const years: number[] = [];
  for (let y = MIN_BIRTH_YEAR; y <= maxYear; y += 1) {
    years.push(y);
  }
  return years;
}

/**
 * Silently corrects any invalid calendar date (e.g., Feb 30 -> Feb 28/29)
 * and keeps year within [MIN_BIRTH_YEAR, MAX_BIRTH_YEAR].
 */
export function clampDob(dob: DateOfBirth): DateOfBirth {
  const maxDob = getMaxSelectableDob();

  const year = Math.max(MIN_BIRTH_YEAR, Math.min(maxDob.year, Math.round(dob.year)));
  const month = Math.max(1, Math.min(12, Math.round(dob.month)));
  const daysInMonth = getDaysInMonth(year, month);
  const day = Math.max(1, Math.min(daysInMonth, Math.round(dob.day)));

  return { day, month, year };
}

/**
 * Formats a DateOfBirth as ISO YYYY-MM-DD for profile storage.
 */
export function formatDobIso(dob: DateOfBirth): string {
  const mm = String(dob.month).padStart(2, '0');
  const dd = String(dob.day).padStart(2, '0');
  return `${dob.year}-${mm}-${dd}`;
}

/**
 * Parses an ISO YYYY-MM-DD string into a DateOfBirth, returning null if invalid.
 */
export function parseDobIso(iso: string | null | undefined): DateOfBirth | null {
  if (!iso || typeof iso !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }
  return clampDob({ day, month, year });
}
