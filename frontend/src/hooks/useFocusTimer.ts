"use client";

import { useState, useEffect, useCallback, useRef } from "react";

export interface FocusTimingMeta {
  endAtMs: number;
  durationMs: number;
  pausedProgress: number;
}

interface UseFocusTimerOptions {
  onWorkComplete?: () => void;
  onBreakComplete?: () => void;
}

export function useFocusTimer(options?: UseFocusTimerOptions) {
  const [remaining, setRemaining] = useState(0);
  const [total, setTotal] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [isWork, setIsWork] = useState(true);
  const [workMinutes, setWorkMinutes] = useState(0);
  const [breakMinutes, setBreakMinutes] = useState(5);
  const [timingMeta, setTimingMeta] = useState<FocusTimingMeta | null>(null);

  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const targetEndTimeRef = useRef<number>(0);
  const durationMsRef = useRef<number>(0);
  const remainingMsOnPauseRef = useRef<number>(0);
  const hasCompletedRef = useRef<boolean>(false);
  const isWorkRef = useRef<boolean>(true);
  const optionsRef = useRef(options);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  useEffect(() => {
    isWorkRef.current = isWork;
  }, [isWork]);

  const clearTimer = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      clearTimer();
    };
  }, [clearTimer]);

  const tick = useCallback(() => {
    const now = Date.now();
    const remainingMs = targetEndTimeRef.current - now;
    const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));

    setRemaining(remainingSec);

    if (remainingSec <= 0) {
      clearTimer();
      setIsRunning(false);

      if (!hasCompletedRef.current) {
        hasCompletedRef.current = true;
        const currentIsWork = isWorkRef.current;
        setTimeout(() => {
          if (currentIsWork) {
            optionsRef.current?.onWorkComplete?.();
          } else {
            optionsRef.current?.onBreakComplete?.();
          }
        }, 0);
      }
    }
  }, [clearTimer]);

  // Immediately sync timer state upon tab visibility change or window focus
  useEffect(() => {
    if (!isRunning) return;
    const handleVisibilitySync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        tick();
      }
    };
    window.addEventListener('focus', handleVisibilitySync);
    document.addEventListener('visibilitychange', handleVisibilitySync);
    return () => {
      window.removeEventListener('focus', handleVisibilitySync);
      document.removeEventListener('visibilitychange', handleVisibilitySync);
    };
  }, [isRunning, tick]);

  const start = useCallback((overrideMinutes?: number | any) => {
    if (isRunning) return;

    let currentSec = remaining;
    let totalDurationMs = durationMsRef.current;
    let remainingMs = remainingMsOnPauseRef.current;

    if (typeof overrideMinutes === 'number' && overrideMinutes > 0) {
      setWorkMinutes(overrideMinutes);
      currentSec = overrideMinutes * 60;
      setRemaining(currentSec);
      setTotal(currentSec);
      totalDurationMs = currentSec * 1000;
      remainingMs = totalDurationMs;
    } else if (currentSec <= 0) {
      const mins = isWorkRef.current ? (workMinutes || 25) : (breakMinutes || 5);
      currentSec = mins * 60;
      setRemaining(currentSec);
      setTotal(currentSec);
      totalDurationMs = currentSec * 1000;
      remainingMs = totalDurationMs;
    } else {
      if (totalDurationMs <= 0) {
        totalDurationMs = (total > 0 ? total : currentSec) * 1000;
      }
      if (remainingMs <= 0) {
        remainingMs = currentSec * 1000;
      }
    }

    durationMsRef.current = totalDurationMs;
    remainingMsOnPauseRef.current = 0;
    const endAtMs = Date.now() + remainingMs;
    targetEndTimeRef.current = endAtMs;
    hasCompletedRef.current = false;
    setTimingMeta({
      endAtMs,
      durationMs: totalDurationMs,
      pausedProgress: 0,
    });
    setIsRunning(true);

    clearTimer();
    intervalRef.current = setInterval(tick, 250);
  }, [isRunning, remaining, total, workMinutes, breakMinutes, tick, clearTimer]);

  const pause = useCallback(() => {
    let pausedProgress = 0;
    if (isRunning && targetEndTimeRef.current > 0) {
      const remMs = Math.max(0, targetEndTimeRef.current - Date.now());
      remainingMsOnPauseRef.current = remMs;
      const remainingSec = Math.max(0, Math.ceil(remMs / 1000));
      setRemaining(remainingSec);
      if (durationMsRef.current > 0) {
        pausedProgress = Math.min(1, Math.max(0, 1 - remMs / durationMsRef.current));
      }
    }
    setTimingMeta({
      endAtMs: 0,
      durationMs: durationMsRef.current,
      pausedProgress,
    });
    clearTimer();
    setIsRunning(false);
  }, [isRunning, clearTimer]);

  const reset = useCallback(() => {
    clearTimer();
    setIsRunning(false);
    hasCompletedRef.current = false;
    const secs = workMinutes * 60;
    durationMsRef.current = secs * 1000;
    remainingMsOnPauseRef.current = 0;
    targetEndTimeRef.current = 0;
    setTimingMeta(null);
    setRemaining(secs);
    setTotal(secs);
    setIsWork(true);
    isWorkRef.current = true;
  }, [clearTimer, workMinutes]);

  const startBreak = useCallback((minutes: number) => {
    clearTimer();
    const secs = minutes * 60;
    const durMs = secs * 1000;
    setBreakMinutes(minutes);
    setIsWork(false);
    isWorkRef.current = false;
    setTotal(secs);
    setRemaining(secs);
    durationMsRef.current = durMs;
    remainingMsOnPauseRef.current = 0;
    hasCompletedRef.current = false;
    const endAtMs = Date.now() + durMs;
    targetEndTimeRef.current = endAtMs;
    setTimingMeta({ endAtMs, durationMs: durMs, pausedProgress: 0 });
    setIsRunning(true);

    intervalRef.current = setInterval(tick, 250);
  }, [clearTimer, tick]);

  const switchToBreak = useCallback((minutes: number = breakMinutes) => {
    clearTimer();
    setIsRunning(false);
    hasCompletedRef.current = false;
    const secs = minutes * 60;
    durationMsRef.current = secs * 1000;
    remainingMsOnPauseRef.current = 0;
    setTimingMeta(null);
    setBreakMinutes(minutes);
    setRemaining(secs);
    setTotal(secs);
    setIsWork(false);
    isWorkRef.current = false;
  }, [clearTimer, breakMinutes]);

  const switchToWork = useCallback(() => {
    clearTimer();
    setIsRunning(false);
    hasCompletedRef.current = false;
    const secs = workMinutes * 60;
    durationMsRef.current = secs * 1000;
    remainingMsOnPauseRef.current = 0;
    setTimingMeta(null);
    setRemaining(secs);
    setTotal(secs);
    setIsWork(true);
    isWorkRef.current = true;
  }, [clearTimer, workMinutes]);

  const skipBreak = useCallback(() => {
    clearTimer();
    setIsRunning(false);
    hasCompletedRef.current = false;
    durationMsRef.current = 0;
    remainingMsOnPauseRef.current = 0;
    setTimingMeta(null);
    setIsWork(true);
    isWorkRef.current = true;
    setRemaining(0);
    setTotal(0);
  }, [clearTimer]);

  const setPreset = useCallback((minutes: number) => {
    clearTimer();
    setIsRunning(false);
    hasCompletedRef.current = false;
    setWorkMinutes(minutes);
    const secs = minutes * 60;
    durationMsRef.current = secs * 1000;
    remainingMsOnPauseRef.current = 0;
    targetEndTimeRef.current = 0;
    setTimingMeta(null);
    setRemaining(secs);
    setTotal(secs);
    setIsWork(true);
    isWorkRef.current = true;
  }, [clearTimer]);

  const resumeFromEpoch = useCallback(
    (endsAtEpochMs: number, startedAtEpochMs?: number | null, isWorkMode: boolean = true): boolean => {
      const now = Date.now();
      const remainingMs = endsAtEpochMs - now;
      if (!Number.isFinite(endsAtEpochMs) || remainingMs <= 0) {
        return false;
      }
      const totalMs =
        startedAtEpochMs && startedAtEpochMs < endsAtEpochMs
          ? endsAtEpochMs - startedAtEpochMs
          : remainingMs;
      const remainingSec = Math.max(1, Math.ceil(remainingMs / 1000));
      const totalSec = Math.max(remainingSec, Math.round(totalMs / 1000));

      clearTimer();
      setWorkMinutes(Math.max(1, Math.round(totalSec / 60)));
      setTotal(totalSec);
      setRemaining(remainingSec);
      durationMsRef.current = totalMs;
      remainingMsOnPauseRef.current = 0;
      setIsWork(isWorkMode);
      isWorkRef.current = isWorkMode;
      targetEndTimeRef.current = endsAtEpochMs;
      hasCompletedRef.current = false;
      setTimingMeta({ endAtMs: endsAtEpochMs, durationMs: totalMs, pausedProgress: 0 });
      setIsRunning(true);
      intervalRef.current = setInterval(tick, 250);
      return true;
    },
    [clearTimer, tick]
  );

  const restorePaused = useCallback(
    (remainingMs: number, totalDurationMs: number, isWorkMode: boolean = true): void => {
      const safeTotalMs = Math.max(1000, totalDurationMs);
      const safeRemainingMs = Math.max(1000, Math.min(safeTotalMs, remainingMs));
      const totalSec = Math.max(1, Math.round(safeTotalMs / 1000));
      const remainingSec = Math.max(1, Math.ceil(safeRemainingMs / 1000));
      const pausedProgress = Math.min(1, Math.max(0, 1 - safeRemainingMs / safeTotalMs));

      clearTimer();
      setWorkMinutes(Math.max(1, Math.round(totalSec / 60)));
      setTotal(totalSec);
      setRemaining(remainingSec);
      durationMsRef.current = safeTotalMs;
      remainingMsOnPauseRef.current = safeRemainingMs;
      targetEndTimeRef.current = 0;
      hasCompletedRef.current = false;
      setIsWork(isWorkMode);
      isWorkRef.current = isWorkMode;
      setIsRunning(false);
      setTimingMeta({ endAtMs: 0, durationMs: safeTotalMs, pausedProgress });
    },
    [clearTimer]
  );

  // Derived values
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  const display = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  const elapsedSeconds = total > 0 ? Math.max(0, total - remaining) : 0;
  const elapsedMinutes = total > 0
    ? Math.round((elapsedSeconds / 60) * 100) / 100
    : 0;
  const progress = total > 0 ? Math.min(1, Math.max(0, 1 - remaining / total)) : 0;

  return {
    remaining,
    total,
    isRunning,
    isWork,
    workMinutes,
    breakMinutes,
    minutes,
    seconds,
    display,
    progress,
    timingMeta,
    elapsedSeconds,
    elapsedMinutes,
    start,
    pause,
    reset,
    startBreak,
    switchToBreak,
    switchToWork,
    skipBreak,
    setPreset,
    resumeFromEpoch,
    restorePaused,
  };
}
