"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { useAppContext } from "./AppContext";
import { useAuth } from "./AuthContext";
import { focusDbService } from "../services/focusDbService";
import { getLocalDateString } from "../services/taskService";
import { notchBridge } from "../features/notch/notchBridge";
import { appBlocker } from "../lib/native/appBlocker";
import {
  computeTimerElapsedMs,
  createIdleTimerState,
  createTimerSessionId,
  formatHhMmSs,
  formatTimerDurationDisplay,
  parsePersistedTimerState,
  transitionFreezeForSave,
  transitionPause,
  transitionPlay,
  transitionReset,
  type TimerState,
  type TimerStatus,
} from "../lib/timer/timerEngine";

import { resolveOwnerId } from "../lib/guestId";

const TIMER_STORE_KEY_PREFIX = "focentia_timer_store_v2::";
const LEGACY_STOPWATCH_KEY_PREFIX = "focentia_active_stopwatch_v1::";
const TIMER_HISTORY_KEY = "timer_task_history";

export interface TimerSavedResult {
  sessionId: string;
  durationDisplay: string;
  elapsedSeconds: number;
  burstKey: number;
}

export interface SaveTimerSessionOutcome {
  ok: boolean;
  reason?: "zero" | "busy" | "error";
  durationDisplay?: string;
  elapsedSeconds?: number;
}

export interface TimerContextValue {
  status: TimerStatus;
  elapsedMs: number;
  elapsedSeconds: number;
  formattedTime: string;
  topicName: string;
  isSaving: boolean;
  lastSavedResult: TimerSavedResult | null;
  confettiBurstKey: number;
  setTopicName: (name: string) => void;
  play: () => void;
  pause: () => void;
  reset: () => void;
  saveSession: () => Promise<SaveTimerSessionOutcome>;
  startAgain: () => void;
  clearLastSavedResult: () => void;
  clearConfetti: () => void;
}

const TimerContext = createContext<TimerContextValue | null>(null);

function getStorageKey(userId: string): string {
  return `${TIMER_STORE_KEY_PREFIX}${userId}`;
}

function readTimerStorage(userId: string): TimerState {
  if (typeof window === "undefined") return createIdleTimerState();
  try {
    // Drop legacy stopwatch persistence so old sessions never resurrect
    localStorage.removeItem(`${LEGACY_STOPWATCH_KEY_PREFIX}${userId}`);
    const raw = localStorage.getItem(getStorageKey(userId));
    return parsePersistedTimerState(raw) ?? createIdleTimerState();
  } catch {
    return createIdleTimerState();
  }
}

function writeTimerStorage(userId: string, state: TimerState): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(`${LEGACY_STOPWATCH_KEY_PREFIX}${userId}`);
    if (state.status === "idle") {
      localStorage.removeItem(getStorageKey(userId));
    } else {
      localStorage.setItem(getStorageKey(userId), JSON.stringify(state));
    }
  } catch {}
}

function pushToNativeNotchAndBlocker(state: TimerState): void {
  const nowMs = Date.now();
  const elapsedMs = computeTimerElapsedMs(state, nowMs);

  if (state.status === "idle") {
    void notchBridge.setFocusState({
      mode: "idle",
      running: false,
      durationMs: 0,
      startedAtWallMs: 0,
      accumulatedPausedMs: 0,
      pausedAtWallMs: 0,
      endsAtWallMs: 0,
      taskTitle: "",
      sessionId: "",
      updatedAtWallMs: state.updatedAtMs || nowMs,
    });
    void appBlocker.setFocusState({ active: false, phase: "focus", endsAtMillis: 0, startedAtMillis: 0 }).catch(() => {});
    return;
  }

  if (state.status === "running") {
    const startedAtWallMs = state.startedAtMs ?? nowMs - elapsedMs;
    void notchBridge.setFocusState({
      mode: "timer_stopwatch",
      running: true,
      durationMs: 0,
      startedAtWallMs: startedAtWallMs - state.accumulatedMs,
      accumulatedPausedMs: 0,
      pausedAtWallMs: 0,
      endsAtWallMs: 0,
      taskTitle: state.topicName.trim(),
      sessionId: state.sessionId || "",
      updatedAtWallMs: state.updatedAtMs || nowMs,
    });
    void appBlocker.setFocusState({
      active: true,
      phase: "focus",
      endsAtMillis: 0,
      startedAtMillis: startedAtWallMs - state.accumulatedMs,
    }).catch(() => {});
    return;
  }

  // paused
  void notchBridge.setFocusState({
    mode: "timer_stopwatch",
    running: false,
    durationMs: 0,
    startedAtWallMs: Math.max(1, nowMs - elapsedMs),
    accumulatedPausedMs: 0,
    pausedAtWallMs: nowMs,
    endsAtWallMs: 0,
    taskTitle: state.topicName.trim(),
    sessionId: state.sessionId || "",
    updatedAtWallMs: state.updatedAtMs || nowMs,
  });
  void appBlocker.setFocusState({ active: false, phase: "focus", endsAtMillis: 0, startedAtMillis: 0 }).catch(() => {});
}

function recordLocalTimerHistory(name: string, addedSeconds: number, lang: string, ownerId: string): void {
  if (typeof window === "undefined" || !name.trim() || addedSeconds <= 0) return;
  try {
    const cleanName = name.trim();
    const today = new Date().toLocaleDateString(lang === "bn" ? "bn-BD" : "en-US", {
      month: "short",
      day: "numeric",
    });
    const historyKey = `${TIMER_HISTORY_KEY}::${ownerId}`;
    const raw = localStorage.getItem(historyKey);
    const prev = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(prev) ? prev : [];
    const existing = list.find((item: { name?: string; totalSeconds?: number }) => item?.name === cleanName);
    const updatedTotal = (existing?.totalSeconds || 0) + addedSeconds;
    const updated = [
      { name: cleanName, totalSeconds: updatedTotal, lastDate: today, lastTimestamp: Date.now() },
      ...list.filter((item: { name?: string }) => item?.name !== cleanName),
    ].slice(0, 50);
    localStorage.setItem(historyKey, JSON.stringify(updated));
  } catch {}
}

/**
 * Single source of truth for the Stopwatch / Timer above page switches.
 * Screen (phone & PC), Side Notch, and ongoing notification read/dispatch only through this store.
 */
export function TimerProvider({ children }: { children: React.ReactNode }) {
  const { state: appState, updateState, showToast, setActiveStopwatchSession } = useAppContext();
  const { user } = useAuth();
  const userId = resolveOwnerId(user?.id);
  const userIdRef = useRef<string>(userId);
  const langRef = useRef(appState.lang);
  langRef.current = appState.lang;
  const focusSessionsRef = useRef(appState.focusSessions);
  focusSessionsRef.current = appState.focusSessions;

  const [timerState, setTimerState] = useState<TimerState>(() => createIdleTimerState());
  const timerStateRef = useRef<TimerState>(timerState);
  timerStateRef.current = timerState;

  const [displayNowMs, setDisplayNowMs] = useState<number>(() => Date.now());
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedResult, setLastSavedResult] = useState<TimerSavedResult | null>(null);
  const [confettiBurstKey, setConfettiBurstKey] = useState(0);

  const savingRef = useRef(false);
  const savedSessionIdsRef = useRef<Set<string>>(new Set());
  const burstSeqRef = useRef(0);
  const hydratedUserRef = useRef<string | null>(null);

  const applyAndPersist = useCallback(
    (next: TimerState, syncNative = true) => {
      timerStateRef.current = next;
      setTimerState(next);
      setDisplayNowMs(Date.now());
      writeTimerStorage(userIdRef.current, next);
      // Keep legacy AppContext field cleared so nothing reads a second copy
      setActiveStopwatchSession(null);
      if (syncNative) {
        pushToNativeNotchAndBlocker(next);
      }
    },
    [setActiveStopwatchSession]
  );

  // Hydrate cleanly when userId changes (login/logout/account switch)
  useEffect(() => {
    const prevUser = userIdRef.current;
    userIdRef.current = userId;
    if (hydratedUserRef.current === userId) return;
    hydratedUserRef.current = userId;

    // On account switch/logout, clear previous user's in-memory state cleanly
    if (prevUser !== userId) {
      setLastSavedResult(null);
      setConfettiBurstKey(0);
      savedSessionIdsRef.current.clear();
    }

    const restored = readTimerStorage(userId);
    timerStateRef.current = restored;
    setTimerState(restored);
    setDisplayNowMs(Date.now());
    setActiveStopwatchSession(null);
  }, [userId, setActiveStopwatchSession]);

  // Single lightweight display ticker computed strictly from wall-clock timestamps
  useEffect(() => {
    if (timerState.status !== "running") return;
    setDisplayNowMs(Date.now());
    const id = setInterval(() => {
      setDisplayNowMs(Date.now());
    }, 200);
    const onWake = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        setDisplayNowMs(Date.now());
      }
    };
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, [timerState.status]);

  // Clear confetti when user switches away from the Focus page
  useEffect(() => {
    if (appState.activePage !== "focus" && confettiBurstKey !== 0) {
      setConfettiBurstKey(0);
    }
  }, [appState.activePage, confettiBurstKey]);

  // Mirror explicit Side Notch timer updates ONLY if newer than local timestamp.
  // NEVER auto-opens or switches to the Timer tab.
  useEffect(() => {
    if (Capacitor.getPlatform() !== "android") return;
    let disposed = false;

    const handleNativeFocusEvent = (payload: {
      mode?: string;
      running?: boolean;
      startedAtWallMs?: number;
      accumulatedPausedMs?: number;
      pausedAtWallMs?: number;
      taskTitle?: string;
      sessionId?: string;
      updatedAtWallMs?: number;
    }) => {
      if (disposed || !payload) return;
      const local = timerStateRef.current;
      const nativeTs = Number(payload.updatedAtWallMs) || 0;
      if (nativeTs <= local.updatedAtMs) return;

      if (payload.mode === "idle") {
        if (local.status !== "idle") {
          const next = transitionReset(local, nativeTs);
          applyAndPersist(next, false);
        }
        return;
      }

      if (payload.mode === "timer_stopwatch") {
        const started = Number(payload.startedAtWallMs) || 0;
        const accPaused = Math.max(0, Number(payload.accumulatedPausedMs) || 0);
        if (started <= 0) return;

        if (payload.running) {
          const next: TimerState = {
            status: "running",
            accumulatedMs: 0,
            startedAtMs: started + accPaused,
            sessionId: payload.sessionId || local.sessionId || createTimerSessionId(nativeTs),
            topicName: typeof payload.taskTitle === "string" && payload.taskTitle.trim() ? payload.taskTitle.trim() : local.topicName,
            updatedAtMs: nativeTs,
          };
          applyAndPersist(next, false);
        } else {
          const pausedAt = Number(payload.pausedAtWallMs) || Date.now();
          const elapsed = Math.max(0, pausedAt - started - accPaused);
          const next: TimerState = {
            status: "paused",
            accumulatedMs: elapsed,
            startedAtMs: null,
            sessionId: payload.sessionId || local.sessionId || createTimerSessionId(nativeTs),
            topicName: typeof payload.taskTitle === "string" && payload.taskTitle.trim() ? payload.taskTitle.trim() : local.topicName,
            updatedAtMs: nativeTs,
          };
          applyAndPersist(next, false);
        }
      }
    };

    const sub = notchBridge.addFocusStateListener(handleNativeFocusEvent);
    return () => {
      disposed = true;
      void sub.then((h) => h?.remove());
    };
  }, [applyAndPersist]);

  const setTopicName = useCallback((name: string) => {
    const next: TimerState = {
      ...timerStateRef.current,
      topicName: name,
    };
    timerStateRef.current = next;
    setTimerState(next);
    if (next.status !== "idle") {
      writeTimerStorage(userIdRef.current, next);
    }
  }, []);

  const play = useCallback(() => {
    setLastSavedResult(null);
    setConfettiBurstKey(0);
    const next = transitionPlay(timerStateRef.current, Date.now());
    applyAndPersist(next, true);
  }, [applyAndPersist]);

  const pause = useCallback(() => {
    const next = transitionPause(timerStateRef.current, Date.now());
    if (next === timerStateRef.current) return;
    applyAndPersist(next, true);
  }, [applyAndPersist]);

  const reset = useCallback(() => {
    setConfettiBurstKey(0);
    const next = transitionReset(timerStateRef.current, Date.now());
    applyAndPersist(next, true);
  }, [applyAndPersist]);

  const clearLastSavedResult = useCallback(() => {
    setLastSavedResult(null);
    setConfettiBurstKey(0);
  }, []);

  const clearConfetti = useCallback(() => {
    setConfettiBurstKey(0);
  }, []);

  const saveSession = useCallback(async (): Promise<SaveTimerSessionOutcome> => {
    if (savingRef.current) {
      return { ok: false, reason: "busy" };
    }

    const nowMs = Date.now();
    const cur = timerStateRef.current;
    if (cur.status === "idle") {
      showToast(
        langRef.current === "bn" ? "টাইমার এখনো শুরু হয়নি!" : "Timer has not run yet!",
        "info"
      );
      return { ok: false, reason: "zero" };
    }

    const { frozenState, elapsedSeconds } = transitionFreezeForSave(cur, nowMs);
    if (elapsedSeconds < 1) {
      showToast(
        langRef.current === "bn" ? "টাইমার এখনো শুরু হয়নি!" : "Timer has not run yet!",
        "info"
      );
      return { ok: false, reason: "zero" };
    }

    const sid = frozenState.sessionId || createTimerSessionId(nowMs);
    if (
      savedSessionIdsRef.current.has(sid) ||
      (focusSessionsRef.current || []).some((s) => s.id === sid)
    ) {
      // Already saved this exact session — clear cleanly without creating a duplicate
      applyAndPersist(transitionReset(cur, Date.now()), true);
      return { ok: false, reason: "busy" };
    }

    // Freeze immediately and lock double-taps
    savingRef.current = true;
    setIsSaving(true);
    applyAndPersist({ ...frozenState, sessionId: sid }, true);

    const lang = langRef.current === "bn" ? "bn" : "en";
    const durationMinutes = Math.round((elapsedSeconds / 60) * 100) / 100;
    const formattedDate = new Date(nowMs).toLocaleDateString(
      lang === "bn" ? "bn-BD" : "en-US",
      { month: "short", day: "numeric" }
    );
    const fallbackName =
      lang === "bn" ? `টাইমার সেশন (${formattedDate})` : `Timer Session (${formattedDate})`;
    const finalTaskName = frozenState.topicName.trim() || fallbackName;
    const durationDisplay = formatTimerDurationDisplay(elapsedSeconds, lang);
    const isoNow = new Date(nowMs).toISOString();

    const newSession = {
      id: sid,
      taskName: finalTaskName,
      category: "Timer",
      date: getLocalDateString(),
      createdAt: isoNow,
      startedAt: new Date(nowMs - elapsedSeconds * 1000).toISOString(),
      endedAt: isoNow,
      durationMinutes,
      breakMinutes: 0,
      distractions: [],
      completed: true,
      sessionType: "timer" as const,
      elapsedSeconds,
    };

    try {
      const { localDb } = await import("../services/localDbService");
      await localDb.put("focus_sessions", {
        ...newSession,
        userId: userIdRef.current,
        updatedAt: isoNow,
      });

      savedSessionIdsRef.current.add(sid);
      recordLocalTimerHistory(finalTaskName, elapsedSeconds, lang, userIdRef.current);

      updateState({
        focusSessions: [
          newSession,
          ...(focusSessionsRef.current || []).filter((s) => s.id !== sid),
        ],
      });

      // Best-effort secondary persistence / cloud queue
      void focusDbService.saveFocusSession(newSession as any, userIdRef.current).catch(() => {});

      // Reset cleanly to idle 00:00:00 so old session can never return
      applyAndPersist(transitionReset(frozenState, Date.now()), true);

      burstSeqRef.current += 1;
      const burstKey = burstSeqRef.current;
      setConfettiBurstKey(burstKey);
      setLastSavedResult({
        sessionId: sid,
        durationDisplay,
        elapsedSeconds,
        burstKey,
      });

      return { ok: true, durationDisplay, elapsedSeconds };
    } catch (err) {
      console.warn("[TimerContext] Failed to save timer session:", err);
      // Keep frozen elapsed time, stay paused, show short error
      showToast(
        lang === "bn"
          ? "সেশন সেভ করা যায়নি। আবার চেষ্টা করুন।"
          : "Could not save session. Please try again.",
        "error"
      );
      return { ok: false, reason: "error" };
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }, [applyAndPersist, showToast, updateState]);

  const startAgain = useCallback(() => {
    setLastSavedResult(null);
    setConfettiBurstKey(0);
    const nowMs = Date.now();
    const freshIdle = transitionReset(timerStateRef.current, nowMs);
    const next = transitionPlay(freshIdle, nowMs);
    applyAndPersist(next, true);
  }, [applyAndPersist]);

  const elapsedMs = useMemo(
    () => computeTimerElapsedMs(timerState, displayNowMs),
    [timerState, displayNowMs]
  );
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const formattedTime = useMemo(() => formatHhMmSs(elapsedSeconds), [elapsedSeconds]);

  const value = useMemo<TimerContextValue>(
    () => ({
      status: timerState.status,
      elapsedMs,
      elapsedSeconds,
      formattedTime,
      topicName: timerState.topicName,
      isSaving,
      lastSavedResult,
      confettiBurstKey,
      setTopicName,
      play,
      pause,
      reset,
      saveSession,
      startAgain,
      clearLastSavedResult,
      clearConfetti,
    }),
    [
      timerState.status,
      timerState.topicName,
      elapsedMs,
      elapsedSeconds,
      formattedTime,
      isSaving,
      lastSavedResult,
      confettiBurstKey,
      setTopicName,
      play,
      pause,
      reset,
      saveSession,
      startAgain,
      clearLastSavedResult,
      clearConfetti,
    ]
  );

  return <TimerContext.Provider value={value}>{children}</TimerContext.Provider>;
}

export function useTimer(): TimerContextValue {
  const ctx = useContext(TimerContext);
  if (!ctx) {
    throw new Error("useTimer must be used within a TimerProvider");
  }
  return ctx;
}
