"use client";

import React, { useState, useEffect, useRef, useCallback, memo } from "react";
import { createPortal } from "react-dom";
import { useAppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { focusDbService } from "../../services/focusDbService";
import { getLocalDateString } from "../../services/taskService";
import { useTranslation } from "../../hooks/useTranslation";
import { useAnimateExit } from "../../hooks/useAnimateExit";
import { RollingDigit } from "./RollingDigit";
import confetti from "canvas-confetti";
import {
  Play,
  Pause,
  RotateCcw,
  Tag,
  CheckCircle2,
  X,
  ArrowLeft,
  LayoutDashboard,
  Check,
  Trash2,
  Clock,
  History,
} from "lucide-react";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { notchBridge } from "../../features/notch/notchBridge";

interface StopwatchTimerProps {
  onSessionSaved?: () => void;
  onActiveChange?: (isActive: boolean) => void;
  onStopwatchStart?: () => void;
  onStopwatchStop?: () => void;
  armedStatusText?: string | null;
  reconcileStartedAtEpochMs?: number | null;
}

type TimerViewMode = "setup" | "active";

interface TimerHistoryItem {
  name: string;
  totalSeconds: number;
  lastDate?: string;
  lastTimestamp?: number;
}

// Clean helper to format duration in seconds/minutes/hours without floating decimals
function formatDurationDisplay(totalSeconds: number, lang?: string): string {
  if (!totalSeconds || isNaN(totalSeconds) || totalSeconds <= 0) {
    return lang === "bn" ? "০মি." : "0m";
  }
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    if (minutes === 0) return `${hours}h`;
    return `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    if (seconds === 0) return `${minutes}m`;
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}

export const StopwatchTimer = memo(function StopwatchTimer({
  onSessionSaved,
  onActiveChange,
  onStopwatchStart,
  onStopwatchStop,
  armedStatusText,
  reconcileStartedAtEpochMs,
}: StopwatchTimerProps) {
  const { state, updateState, showToast, navigateTo } = useAppContext();
  const { user } = useAuth();
  const { t } = useTranslation();

  const [viewMode, setViewMode] = useState<TimerViewMode>("setup");
  const [isRunning, setIsRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [topicName, setTopicName] = useState("");

  // Timer topic history state
  const [timerHistory, setTimerHistory] = useState<TimerHistoryItem[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("timer_task_history");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            return parsed.sort((a, b) => (b.lastTimestamp || 0) - (a.lastTimestamp || 0));
          }
        }
      } catch {}
    }
    return [];
  });
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  // Load timer history from local database and merge with state (newest first)
  useEffect(() => {
    let isMounted = true;
    const loadFromDb = async () => {
      try {
        const { localDb } = await import("../../services/localDbService");
        const cleanUserId = user?.id || "guest";
        const allSessions = await localDb.getAllForUser<any>("focus_sessions", cleanUserId);
        const timerSessions = (allSessions || []).filter(
          (s: any) => s.sessionType === "timer" || s.category === "Timer"
        );

        if (timerSessions.length > 0 && isMounted) {
          const aggregatedMap = new Map<string, { totalSeconds: number; lastDate?: string; lastTimestamp?: number }>();
          timerSessions.forEach((s: any) => {
            const name = s.taskName?.trim();
            if (!name) return;
            const secs = s.elapsedSeconds || Math.round((s.durationMinutes || 0) * 60);
            const dateStr = s.date || (s.startedAt ? s.startedAt.split("T")[0] : undefined);
            const timeNum = s.startedAt ? new Date(s.startedAt).getTime() : (s.createdAt ? new Date(s.createdAt).getTime() : 0);
            const existing = aggregatedMap.get(name);
            if (existing) {
              existing.totalSeconds += secs;
              if (timeNum > (existing.lastTimestamp || 0)) {
                existing.lastTimestamp = timeNum;
                existing.lastDate = dateStr;
              }
            } else {
              aggregatedMap.set(name, { totalSeconds: secs, lastDate: dateStr, lastTimestamp: timeNum });
            }
          });

          const items: TimerHistoryItem[] = Array.from(aggregatedMap.entries()).map(([name, data]) => ({
            name,
            totalSeconds: data.totalSeconds,
            lastDate: data.lastDate,
            lastTimestamp: data.lastTimestamp,
          }));

          setTimerHistory((prev) => {
            const combinedMap = new Map<string, TimerHistoryItem>();
            items.forEach((it) => combinedMap.set(it.name, it));
            prev.forEach((it) => {
              const existing = combinedMap.get(it.name);
              if (existing) {
                existing.totalSeconds = Math.max(existing.totalSeconds, it.totalSeconds);
                if ((it.lastTimestamp || 0) > (existing.lastTimestamp || 0)) {
                  existing.lastTimestamp = it.lastTimestamp;
                  existing.lastDate = it.lastDate;
                }
              } else {
                combinedMap.set(it.name, it);
              }
            });
            const merged = Array.from(combinedMap.values())
              .sort((a, b) => (b.lastTimestamp || 0) - (a.lastTimestamp || 0))
              .slice(0, 50);
            try {
              localStorage.setItem("timer_task_history", JSON.stringify(merged));
            } catch {}
            return merged;
          });
        }
      } catch (err) {
        console.warn("[StopwatchTimer] Error loading timer history from localDb:", err);
      }
    };

    loadFromDb();
    return () => {
      isMounted = false;
    };
  }, [user?.id]);

  // Modals
  const [showCompletionModal, setShowCompletionModal] = useState(false);
  const [lastSavedDurationStr, setLastSavedDurationStr] = useState("00:00:00");
  const [showExitConfirm, setShowExitConfirm] = useState(false);

  // Modal smooth entrance & exit animations
  const historyModalAnim = useAnimateExit({ isOpen: showHistoryModal, durationMs: 200 });
  const exitConfirmAnim = useAnimateExit({ isOpen: showExitConfirm, durationMs: 200 });
  const completionModalAnim = useAnimateExit({ isOpen: showCompletionModal, durationMs: 200 });

  // High-precision timing refs to prevent browser background tab drift
  const startTimeRef = useRef<number | null>(null);
  const accumulatedMsRef = useRef<number>(0);
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const reconciledEpochRef = useRef<number | null>(null);

  useEffect(() => {
    if (
      reconcileStartedAtEpochMs &&
      reconciledEpochRef.current !== reconcileStartedAtEpochMs &&
      viewMode === "setup" &&
      !isRunning
    ) {
      reconciledEpochRef.current = reconcileStartedAtEpochMs;
      const elapsedMs = Math.max(0, Date.now() - reconcileStartedAtEpochMs);
      accumulatedMsRef.current = elapsedMs;
      setElapsedSeconds(Math.floor(elapsedMs / 1000));
      setViewMode("active");
      setIsRunning(true);
    }
  }, [reconcileStartedAtEpochMs, viewMode, isRunning]);

  // Notify parent of active view state
  useEffect(() => {
    if (onActiveChange) {
      onActiveChange(viewMode === "active");
    }
  }, [viewMode, onActiveChange]);

  // Sync elapsed seconds smoothly
  const tick = useCallback(() => {
    if (!startTimeRef.current) return;
    const now = performance.now();
    const currentElapsedMs = accumulatedMsRef.current + (now - startTimeRef.current);
    const secs = Math.floor(currentElapsedMs / 1000);
    setElapsedSeconds(secs);
  }, []);

  useEffect(() => {
    if (isRunning) {
      startTimeRef.current = performance.now();
      timerIntervalRef.current = setInterval(tick, 200);
    } else {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      if (startTimeRef.current) {
        accumulatedMsRef.current += performance.now() - startTimeRef.current;
        startTimeRef.current = null;
      }
    }

    return () => {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
      }
    };
  }, [isRunning, tick]);

  // Digits calculation
  const hours = Math.floor(elapsedSeconds / 3600);
  const minutes = Math.floor((elapsedSeconds % 3600) / 60);
  const seconds = elapsedSeconds % 60;

  const hStr = String(hours).padStart(2, "0");
  const mStr = String(minutes).padStart(2, "0");
  const sStr = String(seconds).padStart(2, "0");

  const h1 = hStr[0];
  const h2 = hStr[1];
  const m1 = mStr[0];
  const m2 = mStr[1];
  const s1 = sStr[0];
  const s2 = sStr[1];

  // Save topic to history helper
  const saveTopicToHistory = useCallback((name: string, addedSeconds: number) => {
    if (!name.trim()) return;
    const cleanName = name.trim();
    const today = new Date().toLocaleDateString(state.lang === "bn" ? "bn-BD" : "en-US", {
      month: "short",
      day: "numeric",
    });

    setTimerHistory((prev) => {
      const existing = prev.find((item) => item.name === cleanName);
      const updatedTotal = existing ? existing.totalSeconds + addedSeconds : addedSeconds;
      const updated = [
        { name: cleanName, totalSeconds: updatedTotal, lastDate: today, lastTimestamp: Date.now() },
        ...prev.filter((item) => item.name !== cleanName),
      ].slice(0, 50);

      try {
        localStorage.setItem("timer_task_history", JSON.stringify(updated));
      } catch {}
      return updated;
    });
  }, [state.lang]);

  const deleteHistoryItem = async (name: string) => {
    setTimerHistory((prev) => {
      const updated = prev.filter((item) => item.name !== name);
      try {
        localStorage.setItem("timer_task_history", JSON.stringify(updated));
      } catch {}
      return updated;
    });

    try {
      const { localDb } = await import("../../services/localDbService");
      const cleanUserId = user?.id || "guest";
      const allSessions = await localDb.getAllForUser<any>("focus_sessions", cleanUserId);
      const toDelete = (allSessions || []).filter(
        (s: any) => (s.sessionType === "timer" || s.category === "Timer") && s.taskName === name
      );
      for (const s of toDelete) {
        await localDb.softDelete("focus_sessions", cleanUserId, s.id);
      }
      updateState({
        focusSessions: (state.focusSessions || []).filter(
          (s) => !( (s.sessionType === "timer" || s.category === "Timer") && s.taskName === name )
        ),
      });
    } catch (err) {
      console.warn("[StopwatchTimer] Error deleting timer history from localDb:", err);
    }
  };

  // Start from setup screen -> enters active view directly
  const handleStartFromSetup = () => {
    setViewMode("active");
    setIsRunning(true);
    onStopwatchStart?.();
    const nowMs = Date.now();
    void notchBridge.setFocusState({
      mode: "timer_stopwatch",
      running: true,
      durationMs: 0,
      startedAtWallMs: nowMs,
      accumulatedPausedMs: 0,
      pausedAtWallMs: 0,
      endsAtWallMs: 0,
      taskTitle: topicName.trim(),
      sessionId: "",
      updatedAtWallMs: nowMs,
    });
  };

  const handleStart = () => {
    setIsRunning(true);
    onStopwatchStart?.();
    const nowMs = Date.now();
    const elapsedMs = Math.max(0, Math.round(accumulatedMsRef.current));
    void notchBridge.setFocusState({
      mode: "timer_stopwatch",
      running: true,
      durationMs: 0,
      startedAtWallMs: nowMs - elapsedMs,
      accumulatedPausedMs: 0,
      pausedAtWallMs: 0,
      endsAtWallMs: 0,
      taskTitle: topicName.trim(),
      sessionId: "",
      updatedAtWallMs: nowMs,
    });
  };

  const handlePause = () => {
    setIsRunning(false);
    onStopwatchStop?.();
    const nowMs = Date.now();
    const currentElapsedMs =
      accumulatedMsRef.current + (startTimeRef.current ? performance.now() - startTimeRef.current : 0);
    void notchBridge.setFocusState({
      mode: "timer_stopwatch",
      running: false,
      durationMs: 0,
      startedAtWallMs: nowMs - Math.max(0, Math.round(currentElapsedMs)),
      accumulatedPausedMs: 0,
      pausedAtWallMs: nowMs,
      endsAtWallMs: 0,
      taskTitle: topicName.trim(),
      sessionId: "",
      updatedAtWallMs: nowMs,
    });
  };

  // Instant reset without prompt
  const handleReset = () => {
    setIsRunning(false);
    setElapsedSeconds(0);
    accumulatedMsRef.current = 0;
    startTimeRef.current = null;
    onStopwatchStop?.();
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
      updatedAtWallMs: Date.now(),
    });
  };

  const handleBackAttempt = useCallback(() => {
    if (elapsedSeconds > 0 || isRunning) {
      setIsRunning(false);
      onStopwatchStop?.();
      setShowExitConfirm(true);
    } else {
      setIsRunning(false);
      setElapsedSeconds(0);
      accumulatedMsRef.current = 0;
      startTimeRef.current = null;
      setViewMode("setup");
    }
  }, [elapsedSeconds, isRunning, onStopwatchStop]);

  // Synchronize active stopwatch timer screen with phone back gestures
  const { triggerBack: handleTimerActiveBack } = useSubViewBack({
    active: viewMode === "active",
    subViewName: "timer-active",
    page: "focus",
    hash: "#focus/timer-active",
    onBack: () => {
      if (showExitConfirm) {
        setShowExitConfirm(false);
        if (elapsedSeconds > 0) {
          setIsRunning(true);
          onStopwatchStart?.();
        }
      } else if (elapsedSeconds > 0 || isRunning) {
        setIsRunning(false);
        onStopwatchStop?.();
        setShowExitConfirm(true);
      } else {
        setIsRunning(false);
        setElapsedSeconds(0);
        accumulatedMsRef.current = 0;
        startTimeRef.current = null;
        setViewMode("setup");
      }
    },
  });

  // Synchronize timer history modal with phone back gestures
  const { triggerBack: handleTimerHistoryBack } = useSubViewBack({
    active: showHistoryModal,
    subViewName: "timer-history",
    page: "focus",
    onBack: () => setShowHistoryModal(false),
  });

  const handleDiscardAndExit = () => {
    setIsRunning(false);
    setElapsedSeconds(0);
    accumulatedMsRef.current = 0;
    startTimeRef.current = null;
    setShowExitConfirm(false);
    setViewMode("setup");
    onStopwatchStop?.();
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
      updatedAtWallMs: Date.now(),
    });
  };

  const handleSaveAndStop = async () => {
    if (elapsedSeconds < 1) {
      showToast(
        state.lang === "bn"
          ? "টাইমার এখনো শুরু হয়নি!"
          : "Timer has not run yet!",
        "info"
      );
      return;
    }

    setIsRunning(false);
    onStopwatchStop?.();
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
      updatedAtWallMs: Date.now(),
    });

    // Precise minutes calculation for database storage
    const durationMinutes = Math.round((elapsedSeconds / 60) * 100) / 100;

    const formattedDate = new Date().toLocaleDateString(
      state.lang === "bn" ? "bn-BD" : "en-US",
      { month: "short", day: "numeric" }
    );

    const fallbackName =
      state.lang === "bn"
        ? `টাইমার সেশন (${formattedDate})`
        : `Timer Session (${formattedDate})`;

    const finalTaskName = topicName.trim() || fallbackName;
    const durationDisplay = formatDurationDisplay(elapsedSeconds, state.lang);
    setLastSavedDurationStr(durationDisplay);

    // Save to topic history
    saveTopicToHistory(finalTaskName, elapsedSeconds);

    const localDate = getLocalDateString();
    const isoNow = new Date().toISOString();
    const newSession = {
      id: "timer_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7),
      taskName: finalTaskName,
      category: "Timer",
      date: localDate,
      createdAt: isoNow,
      startedAt: new Date(Date.now() - elapsedSeconds * 1000).toISOString(),
      endedAt: isoNow,
      durationMinutes: durationMinutes,
      breakMinutes: 0,
      distractions: [],
      completed: true,
      sessionType: "timer" as const,
      elapsedSeconds: elapsedSeconds,
    };

    // Save to AppContext state
    const updatedSessions = [newSession, ...(state.focusSessions || [])];
    updateState({
      focusSessions: updatedSessions,
    });

    // Also persist through localDb and focusDbService directly
    const cleanUserId = user?.id || "guest";
    try {
      const { localDb } = await import("../../services/localDbService");
      await localDb.put("focus_sessions", {
        ...newSession,
        userId: cleanUserId,
        updatedAt: new Date().toISOString(),
      });
      focusDbService.saveFocusSession(newSession as any, cleanUserId).catch(() => {});
    } catch (e) {
      console.warn("[StopwatchTimer] Error persisting session:", e);
    }

    confetti({
      particleCount: 140,
      spread: 80,
      origin: { y: 0.6 },
      colors: ["#223A5E", "#4A6C9B", "#3A67B0", "#8AAEE0", "#FFFFFF"],
    });

    setShowExitConfirm(false);
    setShowCompletionModal(true);

    if (onSessionSaved) {
      onSessionSaved();
    }
  };

  const handleStartAgain = () => {
    setShowCompletionModal(false);
    setElapsedSeconds(0);
    accumulatedMsRef.current = 0;
    startTimeRef.current = null;
    setViewMode("active");
    onStopwatchStart?.();
    setTimeout(() => {
      setIsRunning(true);
    }, 100);
  };

  const handleReturnToDashboard = () => {
    setShowCompletionModal(false);
    setElapsedSeconds(0);
    accumulatedMsRef.current = 0;
    startTimeRef.current = null;
    setViewMode("setup");
    navigateTo("today");
  };

  const starterTopics = [
    { en: "Deep Study", bn: "গভীর পড়াশোনা" },
    { en: "Coding & Dev", bn: "কোডিং ও ডেভেলপমেন্ট" },
    { en: "Book Reading", bn: "বই পড়া" },
    { en: "Project Work", bn: "প্রজেক্টের কাজ" },
  ];

  // =========================================================================
  // 1. ACTIVE DIRECT VIEW (Clean Back button, perfectly centered, NO page header)
  // =========================================================================
  if (viewMode === "active") {
    return (
      <div className="w-full min-h-[calc(100dvh-130px)] flex flex-col justify-start animate-in fade-in duration-200">
        {/* Top Navigation Bar: Back icon button on Left, Active status on Right */}
        <div className="flex items-center justify-between w-full shrink-0 pt-1 pb-2">
          <button
            type="button"
            onClick={handleTimerActiveBack}
            className="ff-glass-icon-btn w-10 h-10 shrink-0"
            title={state.lang === "bn" ? "ফিরে যান" : "Back"}
            aria-label={state.lang === "bn" ? "ফিরে যান" : "Back"}
          >
            <ArrowLeft className="w-5 h-5" strokeWidth={2} />
          </button>

          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--secondary-ink)]">
            <span
              className={`w-2 h-2 rounded-full ${
                isRunning ? "bg-[var(--secondary)] animate-pulse" : "bg-[var(--text-muted)]"
              }`}
            />
            <span>
              {isRunning
                ? state.lang === "bn"
                  ? "চলমান"
                  : "Active"
                : state.lang === "bn"
                ? "পজ করা"
                : "Paused"}
            </span>
          </div>
        </div>

        {/* Center Container: Positioned in upper section like reference picture 2 */}
        <div className="max-w-2xl mx-auto w-full flex flex-col items-center justify-start text-center pt-8 sm:pt-14 pb-8">
          {/* Topic / Task Pill if provided */}
          {topicName && (
            <div className="mb-5 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--secondary-soft)] border border-[var(--border)] text-xs sm:text-sm font-semibold text-[var(--text)]">
              <Tag className="w-3.5 h-3.5 text-[var(--secondary-ink)]" />
              <span>{topicName}</span>
            </div>
          )}

          {/* MAIN ROLLING DIGIT TICKER */}
          <div className="w-full flex items-center justify-center gap-2 sm:gap-4 md:gap-6 my-4 select-none">
            {/* Hours Pair */}
            <div className="flex flex-col items-center gap-2">
              <div className="flex items-center gap-1 sm:gap-2">
                <RollingDigit value={h1} size="lg" />
                <RollingDigit value={h2} size="lg" />
              </div>
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {state.lang === "bn" ? "ঘণ্টা" : "Hours"}
              </span>
            </div>

            {/* Steady Colon Separator */}
            <div className="flex flex-col items-center justify-center pb-5">
              <span className="text-2xl sm:text-4xl md:text-5xl font-bold font-mono text-[var(--text-muted)] select-none">
                :
              </span>
            </div>

            {/* Minutes Pair */}
            <div className="flex flex-col items-center gap-2">
              <div className="flex items-center gap-1 sm:gap-2">
                <RollingDigit value={m1} size="lg" />
                <RollingDigit value={m2} size="lg" />
              </div>
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {state.lang === "bn" ? "মিনিট" : "Minutes"}
              </span>
            </div>

            {/* Steady Colon Separator */}
            <div className="flex flex-col items-center justify-center pb-5">
              <span className="text-2xl sm:text-4xl md:text-5xl font-bold font-mono text-[var(--text-muted)] select-none">
                :
              </span>
            </div>

            {/* Seconds Pair */}
            <div className="flex flex-col items-center gap-2">
              <div className="flex items-center gap-1 sm:gap-2">
                <RollingDigit value={s1} size="lg" />
                <RollingDigit value={s2} size="lg" />
              </div>
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-[var(--secondary-ink)]">
                {state.lang === "bn" ? "সেকেন্ড" : "Seconds"}
              </span>
            </div>
          </div>

          {/* Controls Row: Play/Pause, Save Session (solid primary), Instant Reset */}
          <div className="flex flex-wrap items-center justify-center gap-3.5 mt-8 w-full">
            {/* Play/Pause/Resume Button */}
            <button
              type="button"
              onClick={isRunning ? handlePause : handleStart}
              className="w-24 h-12 rounded-full font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-none bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] border border-[var(--primary)]"
              title={isRunning ? (state.lang === "bn" ? "থামান" : "Pause") : (state.lang === "bn" ? "চালিয়ে যান" : "Resume")}
            >
              {isRunning ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : (
                <Play className="w-5 h-5 fill-current ml-0.5" />
              )}
            </button>

            {/* Save Session Button */}
            {elapsedSeconds > 0 && (
              <button
                type="button"
                onClick={handleSaveAndStop}
                className="btn-primary h-12 px-7 rounded-full font-bold text-xs sm:text-sm transition-all flex items-center justify-center cursor-pointer shadow-none"
              >
                <span>{state.lang === "bn" ? "সেশন সেভ করুন" : "Save Session"}</span>
              </button>
            )}

            {/* Reset Button (Instant 00:00:00 without annoying prompt) */}
            {elapsedSeconds > 0 && (
              <button
                type="button"
                onClick={handleReset}
                className="w-12 h-12 rounded-full bg-[var(--surface)] hover:bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] transition-all flex items-center justify-center cursor-pointer shadow-none"
                title={state.lang === "bn" ? "রিসেট করুন" : "Reset Timer"}
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

          {/* Optical spacing balance on bottom */}
        <div className="h-6 shrink-0 pointer-events-none" />
        {armedStatusText && (
          <p className="text-center text-xs text-[var(--text-muted)] pb-4">
            {armedStatusText}
          </p>
        )}

        {/* Exit / Save Prompt Modal */}
        {exitConfirmAnim.shouldRender && typeof document !== "undefined" && createPortal(
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setShowExitConfirm(false);
                if (elapsedSeconds > 0) {
                  setIsRunning(true);
                  onStopwatchStart?.();
                }
              }
            }}
            className={`fixed inset-0 z-[150] flex items-center justify-center p-4 bg-transparent ${
              exitConfirmAnim.isExiting ? "motion-exit-fade" : "fade-in duration-200"
            }`}
          >
            <div
              className={`relative w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center shadow-none ${
                exitConfirmAnim.isExiting ? "motion-exit-reveal" : "motion-reveal"
              }`}
            >
              <h4 className="text-base font-bold text-[var(--text)] mb-2">
                {state.lang === "bn" ? "টাইমার সেশন বন্ধ করবেন?" : "Exit Timer Session?"}
              </h4>
              <p className="text-xs text-[var(--text-muted)] mb-5 leading-relaxed">
                {state.lang === "bn"
                  ? "আপনি কি এই সেশনটি সংরক্ষণ করতে চান, মুছে বের হতে চান, নাকি টাইমার চালিয়ে যেতে চান?"
                  : "Would you like to save this session, discard and stop the timer, or keep timing?"}
              </p>
              <div className="flex flex-col gap-2.5">
                {/* 1. Save and Exit */}
                {elapsedSeconds > 0 && (
                  <button
                    type="button"
                    onClick={handleSaveAndStop}
                    className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] transition-colors cursor-pointer shadow-none"
                  >
                    {state.lang === "bn" ? "সেশন সেভ করে বের হোন" : "Save & Exit"}
                  </button>
                )}
                <div className="flex items-center gap-2">
                  {/* 2. Stop and Discard */}
                  <button
                    type="button"
                    onClick={handleDiscardAndExit}
                    className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold text-[var(--danger)] hover:bg-[var(--surface-muted)] bg-[var(--surface)] border border-[var(--danger)] transition-colors cursor-pointer"
                  >
                    {state.lang === "bn" ? "টাইমার অফ করুন" : "Stop Timer"}
                  </button>
                  {/* 3. Continue */}
                  <button
                    type="button"
                    onClick={() => {
                      setShowExitConfirm(false);
                      setIsRunning(true);
                      onStopwatchStart?.();
                    }}
                    className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold text-[var(--text)] bg-[var(--surface-muted)] border border-[var(--border)] hover:bg-[var(--secondary-soft)] transition-colors cursor-pointer"
                  >
                    {state.lang === "bn" ? "চালিয়ে যান" : "Continue"}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Celebratory Completion Modal */}
        {completionModalAnim.shouldRender && typeof document !== "undefined" && createPortal(
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowCompletionModal(false);
            }}
            className={`fixed inset-0 z-[150] flex items-center justify-center p-4 bg-transparent ${
              completionModalAnim.isExiting ? "motion-exit-fade" : "fade-in duration-200"
            }`}
          >
            <div
              className={`relative w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-7 text-center shadow-none ${
                completionModalAnim.isExiting ? "motion-exit-reveal" : "motion-reveal"
              }`}
            >
              <div className="w-12 h-12 mx-auto mb-3.5 rounded-full bg-[var(--secondary-soft)] border border-[var(--success)] flex items-center justify-center text-[var(--success)]">
                <CheckCircle2 className="w-6 h-6" />
              </div>

              <h3 className="text-lg font-bold text-[var(--text)] mb-1.5">
                {state.lang === "bn" ? "অভিনন্দন!" : "Congratulations!"}
              </h3>

              <p className="text-sm font-semibold text-[var(--secondary-ink)] mb-2">
                {state.lang === "bn"
                  ? `আপনি সফলভাবে ${lastSavedDurationStr} সময় সম্পন্ন করেছেন`
                  : `You completed ${lastSavedDurationStr} of focus time`}
              </p>

              <p className="text-xs text-[var(--text-muted)] mb-6 leading-relaxed">
                {state.lang === "bn"
                  ? "আপনার ধারাবাহিকতাই সফলতার মূল চাবিকাঠি। এই দারুণ গতি ধরে রাখুন!"
                  : "Your consistency is the foundation of progress. Keep this incredible momentum going!"}
              </p>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleStartAgain}
                  className="w-full sm:w-auto flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] transition-colors cursor-pointer flex items-center justify-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{state.lang === "bn" ? "পুনরায় শুরু করুন" : "Start Again"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleReturnToDashboard}
                  className="w-full sm:w-auto flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold text-[var(--text)] bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer flex items-center justify-center gap-2"
                >
                  <LayoutDashboard className="w-4 h-4" />
                  <span>{state.lang === "bn" ? "ড্যাশবোর্ডে ফিরে যান" : "Back to Dashboard"}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      </div>
    );
  }

  // =========================================================================
  // 2. SETUP SCREEN (Side-by-Side 2 Cards Grid with History & View All Modal)
  // =========================================================================
  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* LEFT COLUMN: Topic or Task Name Card */}
        <div className="lg:col-span-6 flex flex-col">
          <div className="card rounded-2xl p-5 sm:p-6 border border-[var(--border)] bg-[var(--surface)] shadow-none flex flex-col h-full justify-between gap-5">
            <div>
              {/* Card Title */}
              <div className="mb-4">
                <h3 className="text-base font-semibold text-[var(--text)]">
                  {state.lang === "bn" ? "টপিক বা কাজের নাম" : "Topic or Task Name"}
                </h3>
              </div>

              {/* Topic Input Box */}
              <div className="relative mb-5">
                <input
                  type="text"
                  value={topicName}
                  onChange={(e) => setTopicName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      handleStartFromSetup();
                    }
                  }}
                  placeholder={
                    state.lang === "bn"
                      ? "টাস্ক বা পড়ার বিষয়ের নাম লিখুন..."
                      : "Enter your task or topic..."
                  }
                  className="w-full py-3 px-4 text-sm rounded-xl transition-all border bg-[var(--surface)] border-[var(--border)] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--secondary)] shadow-none font-medium"
                />
                {topicName && (
                  <button
                    type="button"
                    onClick={() => setTopicName("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text)] p-1 rounded-md cursor-pointer transition-colors"
                    title="Clear input"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Quick Select from Recent Timer Tasks History */}
              {timerHistory.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text)]">
                      {state.lang === "bn" ? "সাম্প্রতিক টাস্কসমূহ" : "Recent Tasks"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowHistoryModal(true)}
                      className="text-xs text-[var(--secondary-ink)] hover:underline cursor-pointer font-semibold"
                    >
                      {state.lang === "bn" ? "ভিউ অল" : "View all"}
                    </button>
                  </div>
                  <div className="flex flex-col divide-y divide-[var(--border)] pt-0.5">
                    {timerHistory.slice(0, 3).map((item, idx) => {
                      const isSelected = topicName === item.name;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setTopicName(item.name)}
                          className={`w-full text-left py-2 px-1 text-xs sm:text-sm transition-colors flex items-center justify-between cursor-pointer rounded-lg ${
                            isSelected
                              ? "text-[var(--secondary-ink)] font-semibold"
                              : "text-[var(--text)] hover:text-[var(--secondary-ink)]"
                          }`}
                        >
                          <span className="truncate mr-2 font-medium">{item.name}</span>
                          <span
                            className={`text-xs shrink-0 whitespace-nowrap ${
                              isSelected
                                ? "text-[var(--secondary-ink)] font-semibold"
                                : "text-[var(--text-muted)] font-mono"
                            }`}
                          >
                            {formatDurationDisplay(item.totalSeconds, state.lang)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quick Select Popular Topics (if no history) */}
              {timerHistory.length === 0 && (
                <div className="space-y-2.5">
                  <span className="text-xs font-semibold text-[var(--text)]">
                    {t.focus.popularTopics ||
                      (state.lang === "bn" ? "জনপ্রিয় টপিকসমূহ" : "Popular Topics")}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {starterTopics.map((topic, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() =>
                          setTopicName(state.lang === "bn" ? topic.bn : topic.en)
                        }
                        className="px-3.5 py-2 rounded-xl text-xs bg-[var(--surface)] hover:bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] transition-all cursor-pointer font-medium"
                      >
                        {state.lang === "bn" ? topic.bn : topic.en}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Selected Task feedback pill */}
            <div>
              {topicName && (
                <div className="p-3 rounded-xl bg-[var(--secondary-soft)] border border-[var(--border)] flex items-center justify-between text-xs text-[var(--secondary-ink)]">
                  <div className="flex items-center gap-2 truncate">
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {state.lang === "bn" ? "বাছাইকৃত বিষয়:" : "Selected:"}{" "}
                      <strong>{topicName}</strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTopicName("")}
                    className="text-[11px] underline opacity-80 hover:opacity-100 ml-2 shrink-0 cursor-pointer"
                  >
                    {state.lang === "bn" ? "মুছুন" : "Clear"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Stopwatch Timer Card */}
        <div className="lg:col-span-6 flex flex-col">
          <div className="card rounded-2xl p-5 sm:p-6 border border-[var(--border)] bg-[var(--surface)] shadow-none flex flex-col h-full justify-between gap-5">
            <div>
              {/* Card Title */}
              <div className="mb-4">
                <h3 className="text-base font-semibold text-[var(--text)]">
                  {state.lang === "bn" ? "স্টপওয়াচ টাইমার" : "Stopwatch Timer"}
                </h3>
              </div>

              {/* Compact Preview of Rolling Digits */}
              <div className="py-4 my-2 flex flex-col items-center justify-center">
                <div className="flex items-center justify-center gap-2 sm:gap-3 my-2 select-none">
                  {/* Hours Pair */}
                  <div className="flex flex-col items-center gap-1.5">
                    <div className="flex items-center gap-1">
                      <RollingDigit value="0" size="md" />
                      <RollingDigit value="0" size="md" />
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {state.lang === "bn" ? "ঘণ্টা" : "Hours"}
                    </span>
                  </div>

                  {/* Steady Colon Separator */}
                  <div className="flex flex-col items-center justify-center pb-4">
                    <span className="text-xl sm:text-2xl font-bold font-mono text-[var(--text-muted)] select-none">
                      :
                    </span>
                  </div>

                  {/* Minutes Pair */}
                  <div className="flex flex-col items-center gap-1.5">
                    <div className="flex items-center gap-1">
                      <RollingDigit value="0" size="md" />
                      <RollingDigit value="0" size="md" />
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {state.lang === "bn" ? "মিনিট" : "Minutes"}
                    </span>
                  </div>

                  {/* Steady Colon Separator */}
                  <div className="flex flex-col items-center justify-center pb-4">
                    <span className="text-xl sm:text-2xl font-bold font-mono text-[var(--text-muted)] select-none">
                      :
                    </span>
                  </div>

                  {/* Seconds Pair */}
                  <div className="flex flex-col items-center gap-1.5">
                    <div className="flex items-center gap-1">
                      <RollingDigit value="0" size="md" />
                      <RollingDigit value="0" size="md" />
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--secondary-ink)]">
                      {state.lang === "bn" ? "সেকেন্ড" : "Seconds"}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Start Timer Button (Launches direct into active timer) */}
            <div className="pt-2">
              <button
                type="button"
                onClick={handleStartFromSetup}
                className="btn-primary w-full py-3.5 px-6 rounded-xl text-sm sm:text-base font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Play className="w-4 h-4 fill-current ml-0.5" />
                <span>{state.lang === "bn" ? "টাইমার শুরু করুন" : "Start Timer"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Task History Modal ("View all") */}
      {historyModalAnim.shouldRender && typeof document !== "undefined" && createPortal(
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowHistoryModal(false);
          }}
          className={`fixed inset-0 z-[150] flex items-center justify-center p-4 sm:p-6 overflow-y-auto bg-transparent ${
            historyModalAnim.isExiting ? "motion-exit-fade" : "fade-in duration-200"
          }`}
          style={{ minHeight: "100dvh" }}
        >
          <div
            className={`w-full max-w-sm sm:max-w-md my-auto p-0 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-none overflow-hidden flex flex-col max-h-[80vh] ${
              historyModalAnim.isExiting ? "motion-exit-reveal" : "motion-reveal"
            }`}
          >
            {/* Modal Header */}
            <div className="p-3.5 sm:p-4 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-muted)]">
              <h2 className="text-xs sm:text-sm font-semibold text-[var(--text)] flex items-center gap-2">
                <History className="w-3.5 h-3.5 text-[var(--secondary-ink)]" />
                <span>{state.lang === "bn" ? "সকল টাইমার রেকর্ড" : "Timer Task History"}</span>
              </h2>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 rounded-lg hover:bg-[var(--secondary-soft)] transition-colors cursor-pointer"
                title="Close"
                aria-label="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Modal Content - Clean line separated list without boxed shapes */}
            <div className="p-3.5 sm:p-4 overflow-y-auto custom-scrollbar flex-1 bg-[var(--surface)]">
              {timerHistory.length === 0 ? (
                <p className="text-center text-[var(--text-muted)] text-xs py-8">
                  {state.lang === "bn" ? "কোনো হিস্ট্রি পাওয়া যায়নি" : "No history recorded yet"}
                </p>
              ) : (
                <div className="divide-y divide-[var(--border)]">
                  {timerHistory.map((item, idx) => (
                    <div
                      key={idx}
                      onClick={() => {
                        setTopicName(item.name);
                        setShowHistoryModal(false);
                      }}
                      className="group w-full py-2.5 px-1 text-xs sm:text-sm transition-colors hover:bg-[var(--surface-muted)] text-[var(--text)] flex items-center justify-between cursor-pointer"
                    >
                      <div className="flex items-center gap-2 truncate mr-3">
                        <span className="font-medium text-[var(--text)] truncate group-hover:text-[var(--secondary-ink)] transition-colors">
                          {item.name}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap font-mono">
                          ({formatDurationDisplay(item.totalSeconds, state.lang)}{item.lastDate ? ` • ${item.lastDate}` : ""})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteHistoryItem(item.name);
                        }}
                        className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer shrink-0"
                        title={state.lang === "bn" ? "মুছুন" : "Delete"}
                        aria-label="Delete task"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
});

export default StopwatchTimer;
