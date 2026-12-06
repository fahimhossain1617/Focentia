import rawConfig from "./release.config.json";

export interface ReleasePermission {
  id: string;
  androidPermission: string;
  title_en: string;
  title_bn: string;
  reason_en: string;
  reason_bn: string;
}

export interface ReleaseConfig {
  appName: string;
  packageName: string;
  version: string;
  buildNumber: number;
  apkFileName: string;
  apkUrl: string;
  sizeMB: number;
  sizeBytes: number;
  releaseDate: string;
  minAndroid: string;
  sha256: string;
  certFingerprint: string;
  permissions: ReleasePermission[];
}

export const releaseConfig: ReleaseConfig = rawConfig as ReleaseConfig;

const MONTHS_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const MONTHS_BN = [
  "জানুয়ারি",
  "ফেব্রুয়ারি",
  "মার্চ",
  "এপ্রিল",
  "মে",
  "জুন",
  "জুলাই",
  "আগস্ট",
  "সেপ্টেম্বর",
  "অক্টোবর",
  "নভেম্বর",
  "ডিসেম্বর",
] as const;

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"] as const;

/**
 * Converts Western digits to Bengali digits for Bangla UI copy.
 */
export function toBengaliDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

/**
 * Formats an ISO release date (`YYYY-MM-DD`) into a clean localized label.
 */
export function formatReleaseDate(isoDate: string, lang: "en" | "bn"): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIdx < 0 || monthIdx > 11) return isoDate;

  if (lang === "bn") {
    return `${toBengaliDigits(day)} ${MONTHS_BN[monthIdx]} ${toBengaliDigits(year)}`;
  }
  return `${day} ${MONTHS_EN[monthIdx]} ${year}`;
}
