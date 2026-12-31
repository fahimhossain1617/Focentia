export type NotchPillSize = "low" | "small" | "medium" | "high" | "large";
export type NotchThemeMode = "light" | "dark";
export type NotchAppearanceMode = "follow" | "light" | "dark";
export type NotchPlacementMode = "top" | "side";
export type NotchBallEdge = "left" | "right" | "top" | "bottom";

export const NOTCH_MIN_SIZE_DP = 40;
export const NOTCH_DEFAULT_SIZE_DP = 48;
export const NOTCH_MAX_SIZE_DP = 64;
export const NOTCH_IDLE_FADE_MS = 10_000;

export function notchScaleFromSizeDp(sizeDp: number): number {
  const clamped = Math.max(NOTCH_MIN_SIZE_DP, Math.min(NOTCH_MAX_SIZE_DP, sizeDp));
  return clamped / NOTCH_DEFAULT_SIZE_DP;
}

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
  /** Always true (permanently enabled per v2 spec) */
  showGlory: boolean;
  /** Always true (permanently enabled per v2 spec) */
  gloryMovement: boolean;
  /** Always true (permanently enabled per v2 spec) */
  showTasks: boolean;
  /** Always true (permanently enabled per v2 spec) */
  showFocusTimer: boolean;
  language: "en" | "bn";
  accentHex: string;
  themeMode: NotchThemeMode;
  appearanceMode: NotchAppearanceMode;
  /** Shared continuous size value (40..64 dp for side ball; top notch scales proportionally by sizeScale/48) */
  sizeScale: number;
  weatherCity: string;
  weatherLat?: number;
  weatherLon?: number;
  customFocusMinutes: number;
  placementMode: NotchPlacementMode;
  /** Internal persisted edge for Side Ball (never shown in Settings UI) */
  ballEdge: NotchBallEdge;
  /** Internal persisted 0..100 position along the docked edge */
  ballOffsetPercent: number;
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
    language: "en",
    accentHex: "#4A6C9B",
    themeMode: "light",
    appearanceMode: "follow",
    sizeScale: NOTCH_DEFAULT_SIZE_DP,
    weatherCity: "Dhaka",
    weatherLat: 23.8103,
    weatherLon: 90.4125,
    customFocusMinutes: 0,
    placementMode: "top",
    ballEdge: "right",
    ballOffsetPercent: 38,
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

export interface NotchAiMessageSnapshot {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export interface NotchAiChatSummarySnapshot {
  id: string;
  title: string;
  updatedAt?: number;
  messages: NotchAiMessageSnapshot[];
}

export interface NotchAiSnapshot {
  sessionId: string;
  greeting: string;
  streamingText: string;
  isThinking: boolean;
  isTyping: boolean;
  statusText: string;
  errorText: string;
  isLimitExhausted: boolean;
  doneReady: boolean;
  assistantName?: string;
  messages: NotchAiMessageSnapshot[];
  recentChats?: NotchAiChatSummarySnapshot[];
}

export interface NotchAiAuthContext {
  authToken: string;
  guestId: string;
  apiBaseUrl: string;
  appLang: "en" | "bn";
  userId?: string;
}

export interface NotchInboxItem {
  userId: string;
  conversationId: string;
  clientMessageId: string;
  userText: string;
  assistantMessageId: string;
  assistantText: string;
  createdAt: number;
  source?: string;
  actionsJson?: string;
}

export interface NotchJobSnapshot {
  jobId: string;
  userId: string;
  conversationId: string;
  clientMessageId: string;
  assistantMessageId: string;
  state: "queued" | "thinking" | "tool" | "responding" | "done" | "error" | "cancelled";
  label: string;
  previousLabel?: string;
  toolName?: string;
  seq: number;
  startedAt: number;
  updatedAt: number;
  error?: string;
  source?: string;
}
