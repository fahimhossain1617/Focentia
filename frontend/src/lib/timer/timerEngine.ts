export type TimerStatus = "idle" | "running" | "paused";

export interface TimerState {
  status: TimerStatus;
  /** Elapsed milliseconds accumulated before the current running span (or frozen on pause). */
  accumulatedMs: number;
  /** Wall-clock epoch ms when the current running span started; null when idle or paused. */
  startedAtMs: number | null;
  /** Unique identifier for the current timer session; null when idle. */
  sessionId: string | null;
  /** Optional topic/task label for the timer session. */
  topicName: string;
  /** Wall-clock epoch ms of the latest transition (used to ignore stale mirror events). */
  updatedAtMs: number;
}

export type TimerAllowedAction = "play" | "pause" | "reset" | "save";

export function createIdleTimerState(topicName = "", nowMs = 0): TimerState {
  return {
    status: "idle",
    accumulatedMs: 0,
    startedAtMs: null,
    sessionId: null,
    topicName,
    updatedAtMs: nowMs,
  };
}

export function createTimerSessionId(nowMs = Date.now()): string {
  return `timer_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Pure wall-clock elapsed calculation. NEVER counts interval ticks.
 */
export function computeTimerElapsedMs(state: TimerState, nowMs: number): number {
  if (state.status === "idle") {
    return 0;
  }
  const base = Math.max(0, Number.isFinite(state.accumulatedMs) ? state.accumulatedMs : 0);
  if (state.status === "paused" || state.startedAtMs === null) {
    return base;
  }
  const delta = Math.max(0, nowMs - state.startedAtMs);
  return base + delta;
}

export function computeTimerElapsedSeconds(state: TimerState, nowMs: number): number {
  return Math.floor(computeTimerElapsedMs(state, nowMs) / 1000);
}

/**
 * Formats seconds strictly as HH:MM:SS (e.g. 00:00:00, 01:05:09).
 */
export function formatHhMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function formatTimerDurationDisplay(totalSeconds: number, lang?: string): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  if (safe <= 0) {
    return lang === "bn" ? "০মি." : "0m";
  }
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  if (hours > 0) {
    return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}

/**
 * State table matching PDF specification page 2:
 * - idle (00:00:00): Play
 * - running: Reset, Pause, Save Session
 * - paused: Reset, Play, Save Session
 */
export function getAllowedTimerActions(status: TimerStatus): TimerAllowedAction[] {
  if (status === "running") return ["reset", "pause", "save"];
  if (status === "paused") return ["reset", "play", "save"];
  return ["play"];
}

export function transitionPlay(state: TimerState, nowMs: number): TimerState {
  if (state.status === "running" && state.startedAtMs !== null) {
    return state;
  }
  const isFresh = state.status === "idle";
  return {
    status: "running",
    accumulatedMs: isFresh ? 0 : Math.max(0, state.accumulatedMs),
    startedAtMs: nowMs,
    sessionId: !isFresh && state.sessionId ? state.sessionId : createTimerSessionId(nowMs),
    topicName: state.topicName,
    updatedAtMs: nowMs,
  };
}

export function transitionPause(state: TimerState, nowMs: number): TimerState {
  if (state.status !== "running") {
    return state;
  }
  const elapsedMs = computeTimerElapsedMs(state, nowMs);
  return {
    status: "paused",
    accumulatedMs: elapsedMs,
    startedAtMs: null,
    sessionId: state.sessionId || createTimerSessionId(nowMs),
    topicName: state.topicName,
    updatedAtMs: nowMs,
  };
}

export function transitionReset(state: TimerState, nowMs: number): TimerState {
  return {
    status: "idle",
    accumulatedMs: 0,
    startedAtMs: null,
    sessionId: null,
    topicName: state.topicName,
    updatedAtMs: nowMs,
  };
}

export function transitionFreezeForSave(
  state: TimerState,
  nowMs: number
): { frozenState: TimerState; elapsedMs: number; elapsedSeconds: number } {
  const elapsedMs = computeTimerElapsedMs(state, nowMs);
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const frozenState: TimerState = {
    status: "paused",
    accumulatedMs: elapsedMs,
    startedAtMs: null,
    sessionId: state.sessionId || createTimerSessionId(nowMs),
    topicName: state.topicName,
    updatedAtMs: nowMs,
  };
  return { frozenState, elapsedMs, elapsedSeconds };
}

export function parsePersistedTimerState(raw: string | null): TimerState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<TimerState> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const status: TimerStatus =
      parsed.status === "running" || parsed.status === "paused" || parsed.status === "idle"
        ? parsed.status
        : "idle";
    if (status === "idle") {
      return createIdleTimerState(typeof parsed.topicName === "string" ? parsed.topicName : "", Number(parsed.updatedAtMs) || 0);
    }
    const accumulatedMs = Math.max(0, Number(parsed.accumulatedMs) || 0);
    const startedAtMs =
      status === "running" && typeof parsed.startedAtMs === "number" && Number.isFinite(parsed.startedAtMs) && parsed.startedAtMs > 0
        ? parsed.startedAtMs
        : null;
    if (status === "running" && startedAtMs === null) {
      return createIdleTimerState(typeof parsed.topicName === "string" ? parsed.topicName : "", Number(parsed.updatedAtMs) || 0);
    }
    return {
      status,
      accumulatedMs,
      startedAtMs,
      sessionId: typeof parsed.sessionId === "string" && parsed.sessionId ? parsed.sessionId : createTimerSessionId(),
      topicName: typeof parsed.topicName === "string" ? parsed.topicName : "",
      updatedAtMs: Math.max(0, Number(parsed.updatedAtMs) || 0),
    };
  } catch {
    return null;
  }
}

export function isSameResetState(a: TimerState): boolean {
  return a.status === "idle" && a.accumulatedMs === 0 && a.startedAtMs === null && a.sessionId === null;
}
