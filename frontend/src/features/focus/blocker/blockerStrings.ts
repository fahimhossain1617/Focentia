import type { BlockerLang } from "./types";
import type { BlockerStrings } from "./blockerStrings.types";
import { blockerStringsBn } from "./blockerStrings.bn";
import { blockerStringsEn } from "./blockerStrings.en";
import { MOTIVATION_LINES_BN } from "./motivation.bn";
import { MOTIVATION_LINES_EN } from "./motivation.en";

export type { BlockerStrings };
export { blockerStringsBn, blockerStringsEn };

const BENGALI_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"] as const;

export function getBlockerStrings(lang: BlockerLang): BlockerStrings {
  return lang === "en" ? blockerStringsEn : blockerStringsBn;
}

export function getMotivationLines(lang: BlockerLang): readonly string[] {
  return lang === "en" ? MOTIVATION_LINES_EN : MOTIVATION_LINES_BN;
}

export function formatBlockerNumber(value: number, lang: BlockerLang): string {
  const str = String(Math.trunc(value));
  if (lang !== "bn") return str;
  return str.replace(/\d/g, (d) => BENGALI_DIGITS[Number(d)] ?? d);
}

export function formatAppCount(count: number, lang: BlockerLang): string {
  const strings = getBlockerStrings(lang);
  if (count <= 0) return strings.appsNoneSelected;
  const num = formatBlockerNumber(count, lang);
  if (lang === "bn") {
    return `${num}${strings.appsCountSuffix}`;
  }
  return `${num} ${count === 1 ? "app" : strings.appsCountSuffix}`;
}

export function formatArmedStatus(count: number, lang: BlockerLang): string {
  const strings = getBlockerStrings(lang);
  const num = formatBlockerNumber(count, lang);
  if (lang === "bn") {
    return `${num}${strings.activeStatusArmedSuffix}`;
  }
  return `${num} ${count === 1 ? "app blocked" : strings.activeStatusArmedSuffix}`;
}

export function formatMinutesOfDay(minutesFromMidnight: number, lang: BlockerLang): string {
  const safe = Math.max(0, Math.min(1439, Math.floor(minutesFromMidnight)));
  const h24 = Math.floor(safe / 60);
  const m = safe % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  const hh = formatBlockerNumber(h12, lang).padStart(2, lang === "bn" ? "০" : "0");
  const mm = formatBlockerNumber(m, lang).padStart(2, lang === "bn" ? "০" : "0");
  return `${hh}:${mm} ${period}`;
}

export function formatScheduleDays(days: number[], lang: BlockerLang): string {
  const strings = getBlockerStrings(lang);
  const uniqueSorted = Array.from(
    new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
  ).sort((a, b) => a - b);

  if (uniqueSorted.length === 7) {
    return strings.scheduleEveryDay;
  }
  return uniqueSorted.map((d) => strings.dayShortNames[d]).join(", ");
}
