export type NotchPillSize = "low" | "small" | "medium" | "high" | "large";
export type NotchThemeMode = "light" | "dark";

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
  pillSize: NotchPillSize;
  weatherCity: string;
  weatherLat?: number;
  weatherLon?: number;
  customFocusMinutes: number;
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
    pillSize: "small",
    weatherCity: "Dhaka",
    weatherLat: 23.8103,
    weatherLon: 90.4125,
    customFocusMinutes: 0,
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
