export type AppCategory = "social" | "video" | "game" | "browser" | "other";

export interface BlockTheme {
  background: string;
  foreground: string;
  muted: string;
  primary: string;
  onPrimary: string;
}

export interface BlockSchedule {
  id: string;
  name: string;
  enabled: boolean;
  /** ISO weekdays: 1 = Monday ... 7 = Sunday */
  days: number[];
  /** Minutes from local midnight (0..1439) */
  startMin: number;
  /** Minutes from local midnight (0..1439). If endMin <= startMin, crosses midnight. */
  endMin: number;
  apps: string[];
  useFocusApps: boolean;
}

export interface BlockerConfig {
  enabled: boolean;
  focusModeEnabled: boolean;
  focusApps: string[];
  alwaysApps: string[];
  schedules: BlockSchedule[];
  unblockDuringBreaks: boolean;
  strictMode: boolean;
  language?: "en" | "bn";
  theme?: BlockTheme;
}

export interface FocusState {
  active: boolean;
  phase: "focus" | "break";
  /** 0 = stopwatch (no end time) */
  endsAtMillis: number;
  startedAtMillis: number;
}

export interface PermissionStatus {
  usageAccess: boolean;
  overlay: boolean;
  batteryOptimizationIgnored: boolean;
  notifications: boolean;
  microphone?: boolean;
  installUnknownApps?: boolean;
  sdkInt?: number;
  manufacturer?: string;
}

export interface InstalledAppInfo {
  packageName: string;
  label: string;
  iconBase64: string;
  category: AppCategory;
}

export interface BlockerStateChangedEvent {
  config: BlockerConfig;
  focus: FocusState;
  serviceConnected: boolean;
}

export const ALL_ISO_DAYS: readonly number[] = [1, 2, 3, 4, 5, 6, 7];

export const DEFAULT_DARK_BLOCK_THEME: BlockTheme = {
  background: "#0A0E1A",
  foreground: "#F5F7FA",
  muted: "#94A3B8",
  primary: "#3A67B0",
  onPrimary: "#FFFFFF",
};

export const DEFAULT_LIGHT_BLOCK_THEME: BlockTheme = {
  background: "#F3F6FB",
  foreground: "#111827",
  muted: "#52627A",
  primary: "#223A5E",
  onPrimary: "#FFFFFF",
};

export function createDefaultBlockerConfig(): BlockerConfig {
  return {
    enabled: false,
    focusModeEnabled: true,
    focusApps: [],
    alwaysApps: [],
    schedules: [],
    // Forced permanently on (More Options UI removed per owner decision; keys retained for compatibility).
    unblockDuringBreaks: true,
    strictMode: true,
    language: "en",
    theme: { ...DEFAULT_LIGHT_BLOCK_THEME },
  };
}

export function createDefaultFocusState(): FocusState {
  return {
    active: false,
    phase: "focus",
    endsAtMillis: 0,
    startedAtMillis: 0,
  };
}

export function generateScheduleId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sched_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function clampMinutes(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1439, Math.floor(n)));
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
  const h = Math.max(0, Math.min(23, Number.parseInt(match[1], 10)));
  const m = Math.max(0, Math.min(59, Number.parseInt(match[2], 10)));
  return h * 60 + m;
}

function sanitizePackageList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed) seen.add(trimmed);
    }
  }
  return Array.from(seen);
}

export function sanitizeBlockerConfig(raw: unknown): BlockerConfig {
  const def = createDefaultBlockerConfig();
  if (!raw || typeof raw !== "object") return def;

  const obj = raw as Record<string, unknown>;
  const isLegacyV1 = obj.version === 1 || Array.isArray(obj.blockedPackages);

  const focusApps = Array.isArray(obj.focusApps)
    ? sanitizePackageList(obj.focusApps)
    : sanitizePackageList(obj.blockedPackages);

  const alwaysApps = Array.isArray(obj.alwaysApps)
    ? sanitizePackageList(obj.alwaysApps)
    : isLegacyV1 && obj.alwaysOn === true
    ? [...focusApps]
    : [];

  const focusModeEnabled =
    typeof obj.focusModeEnabled === "boolean"
      ? obj.focusModeEnabled
      : typeof obj.blockDuringFocusSession === "boolean"
      ? obj.blockDuringFocusSession
      : true;

  const legacyUnlock =
    obj.unlock && typeof obj.unlock === "object"
      ? (obj.unlock as Record<string, unknown>)
      : null;

  // Forced permanently on (More Options UI removed per owner decision).
  // Stored keys are preserved silently so existing users do not lose their configuration.
  const strictMode = true;
  const unblockDuringBreaks = true;

  const schedules: BlockSchedule[] = [];
  if (Array.isArray(obj.schedules)) {
    const seenIds = new Set<string>();
    for (const item of obj.schedules) {
      if (!item || typeof item !== "object") continue;
      const s = item as Record<string, unknown>;
      const id =
        typeof s.id === "string" && s.id.trim() ? s.id.trim() : generateScheduleId();
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const rawDays = Array.isArray(s.days) ? s.days.map((d) => Number(d)) : [...ALL_ISO_DAYS];
      const hasZero = rawDays.includes(0);
      const isoDays = Array.from(
        new Set(
          rawDays
            .map((d) => (isLegacyV1 || hasZero ? (d === 0 ? 7 : d) : d))
            .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
        )
      ).sort((a, b) => a - b);

      const apps = sanitizePackageList(s.apps);
      const useFocusApps =
        typeof s.useFocusApps === "boolean" ? s.useFocusApps : apps.length === 0;

      schedules.push({
        id,
        name: typeof s.name === "string" ? s.name.trim() : "",
        enabled: typeof s.enabled === "boolean" ? s.enabled : true,
        days: isoDays.length > 0 ? isoDays : [...ALL_ISO_DAYS],
        startMin: clampMinutes(s.startMin, 420),
        endMin: clampMinutes(s.endMin, 1260),
        apps,
        useFocusApps,
      });
    }
  }

  let theme: BlockTheme | undefined;
  if (obj.theme && typeof obj.theme === "object") {
    const t = obj.theme as Record<string, unknown>;
    const pick = (v: unknown, fb: string) =>
      typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim() : fb;
    theme = {
      background: pick(t.background, DEFAULT_DARK_BLOCK_THEME.background),
      foreground: pick(t.foreground, DEFAULT_DARK_BLOCK_THEME.foreground),
      muted: pick(t.muted, DEFAULT_DARK_BLOCK_THEME.muted),
      primary: pick(t.primary, DEFAULT_DARK_BLOCK_THEME.primary),
      onPrimary: pick(t.onPrimary, DEFAULT_DARK_BLOCK_THEME.onPrimary),
    };
  }

  const language: "en" | "bn" = obj.language === "bn" ? "bn" : "en";

  return {
    enabled: typeof obj.enabled === "boolean" ? obj.enabled : false,
    focusModeEnabled,
    focusApps,
    alwaysApps,
    schedules,
    unblockDuringBreaks,
    strictMode,
    language,
    theme,
  };
}

export function sanitizeFocusState(raw: unknown): FocusState {
  if (!raw || typeof raw !== "object") return createDefaultFocusState();
  const obj = raw as Record<string, unknown>;
  const phase = obj.phase === "break" ? "break" : "focus";
  const endsAtMillis =
    typeof obj.endsAtMillis === "number" && Number.isFinite(obj.endsAtMillis)
      ? Math.max(0, Math.floor(obj.endsAtMillis))
      : 0;
  const startedAtMillis =
    typeof obj.startedAtMillis === "number" && Number.isFinite(obj.startedAtMillis)
      ? Math.max(0, Math.floor(obj.startedAtMillis))
      : 0;
  return {
    active: Boolean(obj.active),
    phase,
    endsAtMillis,
    startedAtMillis,
  };
}

export function isFocusLiveNow(focus: FocusState, nowMs = Date.now()): boolean {
  if (!focus.active) return false;
  if (focus.endsAtMillis > 0) return nowMs < focus.endsAtMillis;
  if (focus.startedAtMillis <= 0) return false;
  return nowMs - focus.startedAtMillis < 8 * 60 * 60 * 1000;
}
