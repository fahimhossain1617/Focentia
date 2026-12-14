export interface NotchConfig {
  enabled: boolean;
  showGlory: boolean;
  gloryMovement: boolean;
  showTasks: boolean;
  showFocusTimer: boolean;
  musicInNotch: boolean;
  musicDisclosureAccepted: boolean;
  verticalOffsetDp: number;
  language: "en" | "bn";
  accentHex: string;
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

export interface NotchActionItem {
  actionId: string;
  type:
    | "tick_task"
    | "focus_start"
    | "focus_pause"
    | "focus_resume"
    | "focus_done";
  taskId: number;
  completed: boolean;
  durationMinutes: number;
  taskTitle: string;
  sessionId: string;
  startedAtWallMs: number;
  endsAtWallMs: number;
  elapsedSeconds: number;
  clientTsMs: number;
}

export interface NotchPermissionStatus {
  overlay: boolean;
  notifications: boolean;
  notificationAccess: boolean;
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
    musicInNotch: false,
    musicDisclosureAccepted: false,
    verticalOffsetDp: 4,
    language: "en",
    accentHex: "#5B8DEF",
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
