/**
 * Centralized time formatting utility for Focentia.
 * All time values stored internally as "HH:MM" (24-hour).
 * Displays in clean 12-hour English or natural Bangladeshi Bangla depending on lang.
 */

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"] as const;

export function toLocaleDigits(value: number | string, lang?: "en" | "bn"): string {
  const str = String(value);
  if (lang !== "bn") return str;
  return str.replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

/**
 * Converts a 24-hour "HH:MM" string to a 12-hour string.
 * Returns an empty string if the input is falsy or invalid.
 *
 * @example
 *   formatTime12hr("14:30") → "2:30 PM"
 *   formatTime12hr("14:30", "bn") → "দুপুর ২:৩০"
 */
export function formatTime12hr(
  time24: string | undefined | null,
  lang?: "en" | "bn"
): string {
  if (!time24 || !time24.includes(":")) return "";
  const [hourStr, minStr] = time24.split(":");
  const h24 = parseInt(hourStr, 10);
  const min = (minStr || "00").padStart(2, "0");
  if (isNaN(h24)) return "";

  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;

  if (lang === "bn") {
    let period = "রাত";
    if (h24 >= 4 && h24 <= 11) period = "সকাল";
    else if (h24 >= 12 && h24 <= 15) period = "দুপুর";
    else if (h24 >= 16 && h24 <= 18) period = "বিকাল";
    return `${period} ${toLocaleDigits(h12, "bn")}:${toLocaleDigits(min, "bn")}`;
  }

  const ampm = h24 >= 12 ? "PM" : "AM";
  return `${h12}:${min} ${ampm}`;
}

/**
 * Formats a start + end time pair.
 * If only start is available, returns just the formatted start time.
 */
export function formatTimeRange(
  start: string,
  end: string,
  lang?: "en" | "bn"
): string {
  const s = formatTime12hr(start, lang);
  const e = formatTime12hr(end, lang);
  if (s && e) return `${s} – ${e}`;
  return s || e || "";
}
