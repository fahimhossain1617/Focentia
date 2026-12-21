import type { SocialPlatformKey } from "../../features/social-time/types";
import type { SocialHabitScoreResult } from "../../features/social-time/socialHabitScore";

export type PerformanceMode = "today" | "weekly" | "monthly";

export interface WeekBucket {
  /** "W1" | "W2" | "W3" | "W4" | "W5" */
  key: string;
  label: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  days: string[];    // YYYY-MM-DD[]
}

export interface DateRangeWindow {
  mode: PerformanceMode;
  anchorDate: string; // YYYY-MM-DD (local)
  todayDate: string;  // YYYY-MM-DD (local)
  startDate: string;  // YYYY-MM-DD
  endDate: string;    // YYYY-MM-DD
  days: string[];     // YYYY-MM-DD[] ascending
  weekBuckets: WeekBucket[];
}

export interface DayTaskBreakdown {
  date: string;
  done: number;
  total: number;
  missed: number;
  completionRate: number; // 0..1
  isToday: boolean;
  isFuture: boolean;
}

export interface DistractionDisplayItem {
  id: string;
  content: string;
  date: string;
  timestamp: string;
}

export interface SocialPlatformCircleData {
  key: SocialPlatformKey;
  labelEn: string;
  labelBn: string;
  totalTimeMs: number;
  totalMinutes: number;
  openCount: number;
  longestSessionMs: number;
  longestSessionMinutes: number;
  /** 0..1 relative to the highest-time platform in the range (0 when all zero). */
  fillRatio: number;
}

export interface OtherAppUsageItem {
  packageName: string;
  label: string;
  totalTimeMs: number;
  totalMinutes: number;
  iconBase64?: string | null;
}

export interface BlockedAppSummaryItem {
  packageName: string;
  label: string;
  blockedMinutes: number;
  usedPassMinutes?: number;
  isLive: boolean;
  iconBase64?: string | null;
}

export interface PerformanceGraphPoint {
  key: string;
  label: string;
  shortLabel: string;
  tooltipTitle: string;
  tooltipRange: string;
  score: number | null; // 0..100 or null when no data / future
  focusMinutes: number;
  breakMinutes: number;
  tasksDone: number;
  tasksTotal: number;
  tasksMissed: number;
  distractionsCount: number;
  isFuture: boolean;
  isToday: boolean;
  isBest: boolean;
}

export interface LiveFocusSnapshot {
  active: boolean;
  phase: "focus" | "break";
  startedAtMillis: number;
  endsAtMillis: number;
}

export interface DailyBlockedAppRecord {
  date: string; // YYYY-MM-DD
  deviceId: string;
  /** packageName -> { label, minutes, usedPassMinutes? } */
  apps: Record<string, { label: string; minutes: number; usedPassMinutes?: number }>;
}

export interface PerformanceStatsResult {
  mode: PerformanceMode;
  range: DateRangeWindow;
  focusMinutes: number;
  breakMinutes: number;
  hasLiveFocus: boolean;
  tasks: {
    done: number;
    total: number;
    missed: number;
    /** Individual task statuses for Today mode */
    todayItems: Array<{ id: string; completed: boolean }>;
    /** Day-level completion blocks for Weekly/Monthly modes */
    dayBlocks: DayTaskBreakdown[];
  };
  distractions: {
    count: number;
    items: DistractionDisplayItem[];
  };
  social: {
    platforms: SocialPlatformCircleData[];
    totalSocialTimeMs: number;
    totalSocialMinutes: number;
    habitScore: SocialHabitScoreResult;
    hasAnyData: boolean;
  };
  phoneTime: {
    totalMinutes: number;
    totalTimeMs: number;
    otherApps: OtherAppUsageItem[];
  };
  blockedApps: BlockedAppSummaryItem[];
  graph: {
    points: PerformanceGraphPoint[];
    bestPoint: PerformanceGraphPoint | null;
  };
  flags: {
    nativeAvailable: boolean;
    usageAccessGranted: boolean;
    socialTimeEnabled: boolean;
    isLoading: boolean;
    usageError: boolean;
    blockerError: boolean;
  };
}
