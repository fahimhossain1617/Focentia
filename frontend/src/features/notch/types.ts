export type NotchPillSize = "low" | "small" | "medium" | "high" | "large";
export type NotchThemeMode = "light" | "dark";
export type NotchAppearanceMode = "follow" | "light" | "dark";
export type NotchPlacementMode = "top" | "side";
export type NotchDisplayStyle = "full" | "button_only";
export type NotchSideDock = "left" | "right";
export type NotchIdleFadeDelaySec = 8 | 12 | 15;

export interface NotchPillSpec {
  heightDp: number;
  idleMinWidthDp: number;
  activeMinWidthDp: number;
  glorySizeDp: number;
  textSp: number;
  padStartDp: number;
  padEndDp: number;
  topGrowOffsetDp: number;
}

/** Exact 1:1 mirror of `NotchPillDimensions` in Android `NotchModels.kt`. */
export const NOTCH_PILL_SPECS: Record<"low" | "small" | "medium" | "high", NotchPillSpec> = {
  low: {
    heightDp: 32,
    idleMinWidthDp: 96,
    activeMinWidthDp: 128,
    glorySizeDp: 24,
    textSp: 12.0,
    padStartDp: 12,
    padEndDp: 14,
    topGrowOffsetDp: 2,
  },
  small: {
    heightDp: 36,
    idleMinWidthDp: 112,
    activeMinWidthDp: 148,
    glorySizeDp: 27,
    textSp: 12.8,
    padStartDp: 14,
    padEndDp: 16,
    topGrowOffsetDp: 4,
  },
  medium: {
    heightDp: 41,
    idleMinWidthDp: 128,
    activeMinWidthDp: 168,
    glorySizeDp: 31,
    textSp: 13.8,
    padStartDp: 16,
    padEndDp: 18,
    topGrowOffsetDp: 6,
  },
  high: {
    heightDp: 46,
    idleMinWidthDp: 146,
    activeMinWidthDp: 190,
    glorySizeDp: 35,
    textSp: 14.8,
    padStartDp: 18,
    padEndDp: 20,
    topGrowOffsetDp: 8,
  },
};

export interface NotchDisplayMetrics {
  screenWidthDp: number;
  statusBarHeightDp: number;
  cutoutSafeTopDp: number;
  hasCutout: boolean;
  cutoutLeftDp: number;
  cutoutTopDp: number;
  cutoutRightDp: number;
  cutoutBottomDp: number;
  isDebugBuild: boolean;
}

export interface NotchConfig {
  enabled: boolean;
  showGlory: boolean;
  gloryMovement: boolean;
  showTasks: boolean;
  showFocusTimer: boolean;
  verticalOffsetDp: number;
  language: "en" | "bn";
  accentHex: string;
  themeMode: NotchThemeMode;
  appearanceMode: NotchAppearanceMode;
  pillSize: NotchPillSize;
  weatherCity: string;
  weatherLat?: number;
  weatherLon?: number;
  customFocusMinutes: number;
  placementMode: NotchPlacementMode;
  displayStyle: NotchDisplayStyle;
  sideDock: NotchSideDock;
  /** 0..100 vertical position percentage inside safe vertical bounds */
  sideVerticalPercent: number;
  idleFadeEnabled: boolean;
  idleFadeDelaySec: NotchIdleFadeDelaySec;
}

export type NotchMode =
  | "idle"
  | "focus"
  | "break"
  | "timer_countdown"
  | "timer_stopwatch";

export interface NotchFocusState {
  mode: NotchMode;
  running: boolean;
  durationMs: number;
  startedAtWallMs: number;
  accumulatedPausedMs: number;
  pausedAtWallMs: number;
  endsAtWallMs: number;
  taskTitle: string;
  sessionId: string;
  updatedAtWallMs: number;
}

export interface NotchTaskItem {
  id: number;
  title: string;
  time: string;
  date: string;
  completed: boolean;
  updatedAtMs: number;
}

export interface NotchHistoryItem {
  id: string;
  sessionType: "focus" | "timer";
  taskName: string;
  durationMinutes: number;
  elapsedSeconds: number;
  completedAtMs: number;
  date: string;
}

export interface NotchActionItem {
  actionId: string;
  type:
    | "tick_task"
    | "add_task"
    | "focus_start"
    | "focus_pause"
    | "focus_resume"
    | "focus_done"
    | "timer_done"
    | "set_custom_focus";
  taskId: number;
  completed: boolean;
  durationMinutes: number;
  taskTitle: string;
  taskTime?: string;
  taskDate?: string;
  sessionId: string;
  startedAtWallMs: number;
  endsAtWallMs: number;
  elapsedSeconds: number;
  clientTsMs: number;
}

export interface NotchPermissionStatus {
  overlay: boolean;
  notifications: boolean;
  sdkInt?: number;
  manufacturer?: string;
}

export function createDefaultNotchConfig(): NotchConfig {
  return {
    enabled: false,
    showGlory: true,
    gloryMovement: true,
    showTasks: true,
    showFocusTimer: true,
    verticalOffsetDp: 4,
    language: "en",
    accentHex: "#5B8DEF",
    themeMode: "light",
    appearanceMode: "follow",
    pillSize: "small",
    weatherCity: "Dhaka",
    weatherLat: 23.8103,
    weatherLon: 90.4125,
    customFocusMinutes: 0,
    placementMode: "top",
    displayStyle: "full",
    sideDock: "right",
    sideVerticalPercent: 38,
    idleFadeEnabled: true,
    idleFadeDelaySec: 12,
  };
}

export function createDefaultNotchFocusState(): NotchFocusState {
  return {
    mode: "idle",
    running: false,
    durationMs: 25 * 60_000,
    startedAtWallMs: 0,
    accumulatedPausedMs: 0,
    pausedAtWallMs: 0,
    endsAtWallMs: 0,
    taskTitle: "",
    sessionId: "",
    updatedAtWallMs: 0,
  };
}
