export type BlockerLang = "bn" | "en";

export type BlockSessionMode = "countdown" | "stopwatch";

export interface BlockSessionConfig {
  active: boolean;
  endsAtEpochMs: number | null;
  mode: BlockSessionMode;
  startedAtEpochMs: number | null;
}

export interface BlockSchedule {
  id: string;
  /** 0 = Sunday ... 6 = Saturday */
  days: number[];
  /** Minutes from local midnight (0..1439) */
  startMin: number;
  /** Minutes from local midnight (0..1439). If endMin <= startMin, window crosses midnight. */
  endMin: number;
  enabled: boolean;
}

export interface BlockUnlockConfig {
  delaySeconds: 30 | 60;
  passMinutes: 1 | 5 | 10 | 15;
  strict: boolean;
}

export interface BlockThemeTokens {
  isDark: boolean;
  background: string;
  foreground: string;
  muted: string;
  primary: string;
  onPrimary: string;
}

export interface BlockConfig {
  version: 1;
  enabled: boolean;
  /** Controls Mode A (block during Focus / Stopwatch sessions). Default true. */
  blockDuringFocusSession: boolean;
  blockedPackages: string[];
  session: BlockSessionConfig;
  alwaysOn: boolean;
  schedules: BlockSchedule[];
  unlock: BlockUnlockConfig;
  theme: BlockThemeTokens;
  /** Active UI language synced to native BlockActivity & notifications. */
  lang: BlockerLang;
}

export interface InstalledAppInfo {
  packageName: string;
  label: string;
  iconBase64?: string;
}

export interface BlockState {
  armed: boolean;
  sessionActive: boolean;
  sessionEndsAtEpochMs: number | null;
  sessionMode?: BlockSessionMode | null;
  sessionStartedAtEpochMs?: number | null;
  schedulesActiveNow: boolean;
  passes: Record<string, number>;
  serviceConnected?: boolean;
}

export interface BlockPermissionStatus {
  accessibility: boolean;
  overlay: boolean;
  notifications: boolean;
  batteryOptimizationIgnored: boolean;
  restrictedSettingsLikelyNeeded: boolean;
  manufacturer?: string;
  sdkInt?: number;
}

export const DEFAULT_DARK_THEME_TOKENS: BlockThemeTokens = {
  isDark: true,
  background: "#0A0E1A",
  foreground: "#F5F7FA",
  muted: "#94A3B8",
  primary: "#3B82F6",
  onPrimary: "#FFFFFF",
};

export const DEFAULT_LIGHT_THEME_TOKENS: BlockThemeTokens = {
  isDark: false,
  background: "#F3F7FC",
  foreground: "#111827",
  muted: "#52627A",
  primary: "#223A5E",
  onPrimary: "#FFFFFF",
};

export function createDefaultBlockConfig(
  lang: BlockerLang = "bn",
  isDark = true
): BlockConfig {
  return {
    version: 1,
    enabled: false,
    blockDuringFocusSession: true,
    blockedPackages: [],
    session: {
      active: false,
      endsAtEpochMs: null,
      mode: "countdown",
      startedAtEpochMs: null,
    },
    alwaysOn: false,
    schedules: [],
    unlock: {
      delaySeconds: 30,
      passMinutes: 5,
      strict: false,
    },
    theme: isDark
      ? { ...DEFAULT_DARK_THEME_TOKENS }
      : { ...DEFAULT_LIGHT_THEME_TOKENS },
    lang,
  };
}

export function generateScheduleId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `sched_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function clampMinutes(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  const floored = Math.floor(n);
  if (floored < 0) return 0;
  if (floored > 1439) return 1439;
  return floored;
}

export function minutesToHHMM(min: number): string {
  const safe = clampMinutes(min, 0);
  const hh = Math.floor(safe / 60);
  const mm = safe % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function hhmmToMinutes(hhmm: string): number {
  if (typeof hhmm !== "string") return 0;
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{1,2})$/);
  if (!match) return 0;
  const hh = Number.parseInt(match[1], 10);
  const mm = Number.parseInt(match[2], 10);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return 0;
  const clampedH = Math.min(23, Math.max(0, hh));
  const clampedM = Math.min(59, Math.max(0, mm));
  return clampedH * 60 + clampedM;
}

export function isValidSchedule(schedule: BlockSchedule): boolean {
  if (!schedule || typeof schedule.id !== "string" || !schedule.id.trim()) {
    return false;
  }
  if (!Array.isArray(schedule.days) || schedule.days.length === 0) {
    return false;
  }
  const validDays = schedule.days.every(
    (d) => Number.isInteger(d) && d >= 0 && d <= 6
  );
  if (!validDays) return false;
  if (
    !Number.isInteger(schedule.startMin) ||
    schedule.startMin < 0 ||
    schedule.startMin > 1439
  ) {
    return false;
  }
  if (
    !Number.isInteger(schedule.endMin) ||
    schedule.endMin < 0 ||
    schedule.endMin > 1439
  ) {
    return false;
  }
  return typeof schedule.enabled === "boolean";
}

function sanitizeThemeTokens(
  rawTheme: unknown,
  fallbackIsDark: boolean
): BlockThemeTokens {
  const obj =
    rawTheme && typeof rawTheme === "object"
      ? (rawTheme as Record<string, unknown>)
      : null;
  const isDark =
    obj && typeof obj.isDark === "boolean" ? obj.isDark : fallbackIsDark;
  const defaults = isDark
    ? DEFAULT_DARK_THEME_TOKENS
    : DEFAULT_LIGHT_THEME_TOKENS;

  const pickHex = (val: unknown, fallback: string): string => {
    if (typeof val === "string" && /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(val.trim())) {
      return val.trim();
    }
    return fallback;
  };

  return {
    isDark,
    background: pickHex(obj?.background, defaults.background),
    foreground: pickHex(obj?.foreground, defaults.foreground),
    muted: pickHex(obj?.muted, defaults.muted),
    primary: pickHex(obj?.primary, defaults.primary),
    onPrimary: pickHex(obj?.onPrimary, defaults.onPrimary),
  };
}

export function sanitizeBlockConfig(
  raw: unknown,
  fallbackLang: BlockerLang = "bn"
): BlockConfig {
  const defaults = createDefaultBlockConfig(fallbackLang, true);
  if (!raw || typeof raw !== "object") {
    return defaults;
  }

  const obj = raw as Record<string, unknown>;
  const lang: BlockerLang =
    obj.lang === "en" || obj.lang === "bn" ? obj.lang : fallbackLang;

  const blockedPackagesSet = new Set<string>();
  if (Array.isArray(obj.blockedPackages)) {
    for (const pkg of obj.blockedPackages) {
      if (typeof pkg === "string") {
        const trimmed = pkg.trim();
        if (trimmed.length > 0) {
          blockedPackagesSet.add(trimmed);
        }
      }
    }
  }

  const rawSession =
    obj.session && typeof obj.session === "object"
      ? (obj.session as Record<string, unknown>)
      : {};
  const sessionMode: BlockSessionMode =
    rawSession.mode === "stopwatch" ? "stopwatch" : "countdown";
  const sessionEndsAt =
    typeof rawSession.endsAtEpochMs === "number" &&
    Number.isFinite(rawSession.endsAtEpochMs)
      ? rawSession.endsAtEpochMs
      : null;
  const sessionStartedAt =
    typeof rawSession.startedAtEpochMs === "number" &&
    Number.isFinite(rawSession.startedAtEpochMs)
      ? rawSession.startedAtEpochMs
      : null;
  const sessionActive =
    Boolean(rawSession.active) &&
    (sessionMode === "stopwatch" ||
      (sessionEndsAt !== null && sessionEndsAt > Date.now()));

  const schedules: BlockSchedule[] = [];
  if (Array.isArray(obj.schedules)) {
    const seenIds = new Set<string>();
    for (const item of obj.schedules) {
      if (!item || typeof item !== "object") continue;
      const s = item as Record<string, unknown>;
      const id =
        typeof s.id === "string" && s.id.trim()
          ? s.id.trim()
          : generateScheduleId();
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const dayNums = Array.isArray(s.days)
        ? Array.from(
            new Set(
              s.days
                .map((d) => Number(d))
                .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
            )
          ).sort((a, b) => a - b)
        : [0, 1, 2, 3, 4, 5, 6];

      const candidate: BlockSchedule = {
        id,
        days: dayNums.length > 0 ? dayNums : [0, 1, 2, 3, 4, 5, 6],
        startMin: clampMinutes(s.startMin, 480),
        endMin: clampMinutes(s.endMin, 1260),
        enabled: typeof s.enabled === "boolean" ? s.enabled : true,
      };
      if (isValidSchedule(candidate)) {
        schedules.push(candidate);
      }
    }
  }

  const rawUnlock =
    obj.unlock && typeof obj.unlock === "object"
      ? (obj.unlock as Record<string, unknown>)
      : {};
  const delaySeconds: 30 | 60 = rawUnlock.delaySeconds === 60 ? 60 : 30;
  const rawPass = Number(rawUnlock.passMinutes);
  const passMinutes: 1 | 5 | 10 | 15 =
    rawPass === 1 || rawPass === 5 || rawPass === 10 || rawPass === 15
      ? rawPass
      : 5;

  return {
    version: 1,
    enabled: typeof obj.enabled === "boolean" ? obj.enabled : false,
    blockDuringFocusSession:
      typeof obj.blockDuringFocusSession === "boolean"
        ? obj.blockDuringFocusSession
        : true,
    blockedPackages: Array.from(blockedPackagesSet),
    session: {
      active: sessionActive,
      endsAtEpochMs: sessionActive ? sessionEndsAt : null,
      mode: sessionMode,
      startedAtEpochMs: sessionActive ? sessionStartedAt : null,
    },
    alwaysOn: typeof obj.alwaysOn === "boolean" ? obj.alwaysOn : false,
    schedules,
    unlock: {
      delaySeconds,
      passMinutes,
      strict: typeof rawUnlock.strict === "boolean" ? rawUnlock.strict : false,
    },
    theme: sanitizeThemeTokens(obj.theme, true),
    lang,
  };
}
