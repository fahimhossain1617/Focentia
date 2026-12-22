"use client";

import React, { useState, useEffect, useCallback, memo } from "react";
import { createPortal } from "react-dom";
import { useAppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { useTimer } from "../../context/TimerContext";
import { useTranslation } from "../../hooks/useTranslation";
import { useAnimateExit } from "../../hooks/useAnimateExit";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { RollingDigit } from "./RollingDigit";
import PhoneTimerRing from "./PhoneTimerRing";
import LightConfettiBurst from "./LightConfettiBurst";
import { formatTimerDurationDisplay } from "../../lib/timer/timerEngine";
import {
  Play,
  Pause,
  RotateCcw,
  Tag,
  CheckCircle2,
  X,
  ArrowLeft,
  Check,
  Trash2,
  History,
} from "lucide-react";

interface StopwatchTimerProps {
  onSessionSaved?: () => void;
  onActiveChange?: (isActive: boolean) => void;
  onStopwatchStart?: () => void;
  onStopwatchStop?: () => void;
  onReturnToFocus?: () => void;
  armedStatusText?: string | null;
}

interface TimerHistoryItem {
  name: string;
  totalSeconds: number;
  lastDate?: string;
  lastTimestamp?: number;
}

export const StopwatchTimer = memo(function StopwatchTimer({
  onSessionSaved,
  onActiveChange,
  onStopwatchStart,
  onStopwatchStop,
  onReturnToFocus,
  armedStatusText,
}: StopwatchTimerProps) {
  const { state, updateState } = useAppContext();
  const { user } = useAuth();
  const { t } = useTranslation();
  const lang: "en" | "bn" = state.lang === "bn" ? "bn" : "en";

  // SINGLE source of truth above page switch (TimerContext)
  const {
    status,
    elapsedMs,
    elapsedSeconds,
    formattedTime,
    topicName,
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
  } = useTimer();

  const isRunning = status === "running";
  const isIdle = status === "idle";
  // Desktop keeps original setup/active toggle; phone always shows the single calm ring view
  const [desktopShowActive, setDesktopShowActive] = useState<boolean>(() => status !== "idle");

  useEffect(() => {
    if (status !== "idle") {
      setDesktopShowActive(true);
    }
  }, [status]);

  // Notify parent so header toggles cleanly
  useEffect(() => {
    onActiveChange?.(desktopShowActive || status !== "idle");
  }, [desktopShowActive, status, onActiveChange]);

  // Timer topic history state (for desktop setup view)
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

  // Sync topic history from localDb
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
          const aggregatedMap = new Map<
            string,
            { totalSeconds: number; lastDate?: string; lastTimestamp?: number }
          >();
          timerSessions.forEach((s: any) => {
            const name = s.taskName?.trim();
            if (!name) return;
            const secs = s.elapsedSeconds || Math.round((s.durationMinutes || 0) * 60);
            const dateStr = s.date || (s.startedAt ? s.startedAt.split("T")[0] : undefined);
            const timeNum = s.startedAt
              ? new Date(s.startedAt).getTime()
              : s.createdAt
              ? new Date(s.createdAt).getTime()
              : 0;
            const existing = aggregatedMap.get(name);
            if (existing) {
              existing.totalSeconds += secs;
              if (timeNum > (existing.lastTimestamp || 0)) {
                existing.lastTimestamp = timeNum;
                existing.lastDate = dateStr;
              }
            } else {
              aggregatedMap.set(name, {
                totalSeconds: secs,
                lastDate: dateStr,
                lastTimestamp: timeNum,
              });
            }
          });

          const items: TimerHistoryItem[] = Array.from(aggregatedMap.entries()).map(
            ([name, data]) => ({
              name,
              totalSeconds: data.totalSeconds,
              lastDate: data.lastDate,
              lastTimestamp: data.lastTimestamp,
            })
          );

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

    void loadFromDb();
    return () => {
      isMounted = false;
    };
  }, [user?.id, lastSavedResult?.sessionId]);

  const showCompletionModal = Boolean(lastSavedResult);
  const historyModalAnim = useAnimateExit({ isOpen: showHistoryModal, durationMs: 200 });
  const completionModalAnim = useAnimateExit({ isOpen: showCompletionModal, durationMs: 200 });

  const handlePlay = useCallback(() => {
    setDesktopShowActive(true);
    play();
    onStopwatchStart?.();
  }, [play, onStopwatchStart]);

  const handlePause = useCallback(() => {
    pause();
    onStopwatchStop?.();
  }, [pause, onStopwatchStop]);

  const handleReset = useCallback(() => {
    reset();
    onStopwatchStop?.();
  }, [reset, onStopwatchStop]);

  const handleSave = useCallback(async () => {
    const res = await saveSession();
    if (res.ok) {
      onStopwatchStop?.();
      onSessionSaved?.();
    }
  }, [saveSession, onStopwatchStop, onSessionSaved]);

  const handleBackToFocus = useCallback(() => {
    clearLastSavedResult();
    clearConfetti();
    onReturnToFocus?.();
  }, [clearLastSavedResult, clearConfetti, onReturnToFocus]);

  // Android back / swipe / arrow ALWAYS returns to the Focus screen (never Home!).
  // A running timer keeps running; an idle timer stays idle.
  const { triggerBack: triggerTimerBack } = useSubViewBack({
    active: true,
    subViewName: "timer-view",
    page: "focus",
    hash: "#focus/timer",
    onBack: handleBackToFocus,
  });

  // Back closes history modal first if open
  useSubViewBack({
    active: showHistoryModal,
    subViewName: "timer-history",
    page: "focus",
    onBack: () => setShowHistoryModal(false),
  });

  // Back closes completion popup cleanly and removes confetti
  useSubViewBack({
    active: showCompletionModal,
    subViewName: "timer-complete",
    page: "focus",
    onBack: () => {
      clearLastSavedResult();
      clearConfetti();
    },
  });

  const handleStartAgain = useCallback(() => {
    startAgain();
    setDesktopShowActive(true);
    onStopwatchStart?.();
  }, [startAgain, onStopwatchStart]);

  const handleCloseCompletionAndReturn = useCallback(() => {
    clearLastSavedResult();
    clearConfetti();
    setDesktopShowActive(false);
    onReturnToFocus?.();
  }, [clearLastSavedResult, clearConfetti, onReturnToFocus]);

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
          (s) => !((s.sessionType === "timer" || s.category === "Timer") && s.taskName === name)
        ),
      });
    } catch (err) {
      console.warn("[StopwatchTimer] Error deleting timer history from localDb:", err);
    }
  };

  // Derive 6 individual digits strictly from formattedTime ("HH:MM:SS")
  const [hh, mm, ss] = formattedTime.split(":");
  const h1 = hh?.[0] || "0";
  const h2 = hh?.[1] || "0";
  const m1 = mm?.[0] || "0";
  const m2 = mm?.[1] || "0";
  const s1 = ss?.[0] || "0";
  const s2 = ss?.[1] || "0";

  const starterTopics = [
    { en: "Deep Study", bn: "গভীর পড়াশোনা" },
    { en: "Coding & Dev", bn: "কোডিং ও ডেভেলপমেন্ট" },
    { en: "Book Reading", bn: "বই পড়া" },
    { en: "Project Work", bn: "প্রজেক্টের কাজ" },
  ];

  const completionModal =
    completionModalAnim.shouldRender && typeof document !== "undefined"
      ? createPortal(
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                clearLastSavedResult();
                clearConfetti();
              }
            }}
            className={`fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs ${
              completionModalAnim.isExiting ? "motion-exit-fade" : "fade-in duration-200"
            }`}
          >
            <div
              className={`relative w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-7 text-center shadow-none ${
                completionModalAnim.isExiting ? "motion-exit-reveal" : "motion-reveal"
              }`}
            >
              <div className="w-12 h-12 mx-auto mb-3.5 rounded-full bg-[var(--secondary-soft)] border border-[var(--secondary)] flex items-center justify-center text-[var(--secondary-ink)]">
                <CheckCircle2 className="w-6 h-6" />
              </div>

              <h3 className="text-lg font-bold text-[var(--text)] mb-1.5">
                {lang === "bn" ? "অভিনন্দন!" : "Congratulations!"}
              </h3>

              <p className="text-sm font-semibold text-[var(--secondary-ink)] mb-2">
                {lang === "bn"
                  ? `আপনি সফলভাবে ${lastSavedResult?.durationDisplay || "0m"} সময় সম্পন্ন করেছেন`
                  : `You completed ${lastSavedResult?.durationDisplay || "0m"} of focus time`}
              </p>

              <p className="text-xs text-[var(--text-muted)] mb-6 leading-relaxed">
                {lang === "bn"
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
                  <span>{lang === "bn" ? "পুনরায় শুরু করুন" : "Start Again"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCloseCompletionAndReturn}
                  className="w-full sm:w-auto flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold text-[var(--text)] bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer flex items-center justify-center gap-2"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{lang === "bn" ? "ফোকাসে ফিরে যান" : "Back to Focus"}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      {/* Short lightweight theme-colored confetti burst (<1.2s, ~30 pieces, removed after completion) */}
      <LightConfettiBurst burstKey={confettiBurstKey} onComplete={clearConfetti} />

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* PHONE ONLY (< 768px): New calm living ring timer                   */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      <div className="md:hidden w-full">
        <PhoneTimerRing
          status={status}
          elapsedSeconds={elapsedSeconds}
          elapsedMs={elapsedMs}
          formattedTime={formattedTime}
          lang={lang}
          isSaving={isSaving}
          onPlay={handlePlay}
          onPause={handlePause}
          onReset={handleReset}
          onSave={handleSave}
          onBack={triggerTimerBack}
        />
      </div>

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* DESKTOP / PC (>= 768px): Original layout preserved untouched       */}
      {/* ══════════════════════════════════════════════════════════════════ */}
      <div className="hidden md:block w-full">
        {desktopShowActive ? (
          <div className="w-full min-h-[calc(100dvh-130px)] flex flex-col justify-start animate-in fade-in duration-200">
            {/* Top Navigation Bar */}
            <div className="flex items-center justify-between w-full shrink-0 pt-1 pb-2">
              <button
                type="button"
                onClick={triggerTimerBack}
                className="ff-glass-icon-btn w-10 h-10 shrink-0"
                title={lang === "bn" ? "ফিরে যান" : "Back"}
                aria-label={lang === "bn" ? "ফিরে যান" : "Back"}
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
                    ? lang === "bn"
                      ? "চলমান"
                      : "Active"
                    : isIdle
                    ? lang === "bn"
                      ? "প্রস্তুত"
                      : "Ready"
                    : lang === "bn"
                    ? "পজ করা"
                    : "Paused"}
                </span>
              </div>
            </div>

            {/* Center Container */}
            <div className="max-w-2xl mx-auto w-full flex flex-col items-center justify-start text-center pt-14 pb-8">
              {topicName && (
                <div className="mb-5 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--secondary-soft)] border border-[var(--border)] text-sm font-semibold text-[var(--text)]">
                  <Tag className="w-3.5 h-3.5 text-[var(--secondary-ink)]" />
                  <span>{topicName}</span>
                </div>
              )}

              {/* MAIN ROLLING DIGIT TICKER */}
              <div className="w-full flex flex-row items-center justify-center gap-6 my-4 select-none">
                <div className="flex flex-col items-center gap-2">
                  <div className="flex items-center gap-2">
                    <RollingDigit value={h1} size="stopwatch" />
                    <RollingDigit value={h2} size="stopwatch" />
                  </div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {lang === "bn" ? "ঘণ্টা" : "Hours"}
                  </span>
                </div>

                <div className="flex flex-col items-center justify-center pb-5">
                  <span className="text-5xl font-bold font-mono text-[var(--text-muted)] select-none">
                    :
                  </span>
                </div>

                <div className="flex flex-col items-center gap-2">
                  <div className="flex items-center gap-2">
                    <RollingDigit value={m1} size="stopwatch" />
                    <RollingDigit value={m2} size="stopwatch" />
                  </div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {lang === "bn" ? "মিনিট" : "Minutes"}
                  </span>
                </div>

                <div className="flex flex-col items-center justify-center pb-5">
                  <span className="text-5xl font-bold font-mono text-[var(--text-muted)] select-none">
                    :
                  </span>
                </div>

                <div className="flex flex-col items-center gap-2">
                  <div className="flex items-center gap-2">
                    <RollingDigit value={s1} size="stopwatch" />
                    <RollingDigit value={s2} size="stopwatch" />
                  </div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--secondary-ink)]">
                    {lang === "bn" ? "সেকেন্ড" : "Seconds"}
                  </span>
                </div>
              </div>

              {/* Controls Row strictly matching State Table */}
              <div className="flex flex-wrap items-center justify-center gap-3.5 mt-8 w-full">
                {!isIdle && (
                  <button
                    type="button"
                    onClick={handleReset}
                    className="w-12 h-12 rounded-full bg-[var(--surface)] hover:bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] transition-all flex items-center justify-center cursor-pointer shadow-none"
                    title={lang === "bn" ? "রিসেট করুন" : "Reset Timer"}
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={isRunning ? handlePause : handlePlay}
                  className="w-24 h-12 rounded-full font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-none bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] border border-[var(--primary)]"
                  title={
                    isRunning
                      ? lang === "bn"
                        ? "থামান"
                        : "Pause"
                      : lang === "bn"
                      ? "চালিয়ে যান"
                      : "Play"
                  }
                >
                  {isRunning ? (
                    <Pause className="w-5 h-5 fill-current" />
                  ) : (
                    <Play className="w-5 h-5 fill-current ml-0.5" />
                  )}
                </button>

                {!isIdle && (
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={isSaving}
                    className="btn-primary h-12 px-7 rounded-full font-bold text-sm transition-all flex items-center justify-center cursor-pointer shadow-none disabled:opacity-50"
                  >
                    <span>
                      {isSaving
                        ? lang === "bn"
                          ? "সেভ হচ্ছে..."
                          : "Saving..."
                        : lang === "bn"
                        ? "সেশন সেভ করুন"
                        : "Save Session"}
                    </span>
                  </button>
                )}
              </div>
            </div>

            <div className="h-6 shrink-0 pointer-events-none" />
            {armedStatusText && (
              <p className="text-center text-xs text-[var(--text-muted)] pb-4">
                {armedStatusText}
              </p>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* LEFT COLUMN: Topic or Task Name Card */}
            <div className="lg:col-span-6 flex flex-col">
              <div className="card rounded-2xl p-6 border border-[var(--border)] bg-[var(--surface)] shadow-none flex flex-col h-full justify-between gap-5">
                <div>
                  <div className="mb-4">
                    <h3 className="text-base font-semibold text-[var(--text)]">
                      {lang === "bn" ? "টপিক বা কাজের নাম" : "Topic or Task Name"}
                    </h3>
                  </div>

                  <div className="relative mb-5">
                    <input
                      type="text"
                      value={topicName}
                      onChange={(e) => setTopicName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handlePlay();
                      }}
                      placeholder={
                        lang === "bn"
                          ? "টাস্ক বা পড়ার বিষয়ের নাম লিখুন..."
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

                  {timerHistory.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[var(--text)]">
                          {lang === "bn" ? "সাম্প্রতিক টাস্কসমূহ" : "Recent Tasks"}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowHistoryModal(true)}
                          className="text-xs text-[var(--secondary-ink)] hover:underline cursor-pointer font-semibold"
                        >
                          {lang === "bn" ? "ভিউ অল" : "View all"}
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
                              className={`w-full text-left py-2 px-1 text-sm transition-colors flex items-center justify-between cursor-pointer rounded-lg ${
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
                                {formatTimerDurationDisplay(item.totalSeconds, lang)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {timerHistory.length === 0 && (
                    <div className="space-y-2.5">
                      <span className="text-xs font-semibold text-[var(--text)]">
                        {t.focus.popularTopics ||
                          (lang === "bn" ? "জনপ্রিয় টপিকসমূহ" : "Popular Topics")}
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {starterTopics.map((topic, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setTopicName(lang === "bn" ? topic.bn : topic.en)}
                            className="px-3.5 py-2 rounded-xl text-xs bg-[var(--surface)] hover:bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] transition-all cursor-pointer font-medium"
                          >
                            {lang === "bn" ? topic.bn : topic.en}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  {topicName && (
                    <div className="p-3 rounded-xl bg-[var(--secondary-soft)] border border-[var(--border)] flex items-center justify-between text-xs text-[var(--secondary-ink)]">
                      <div className="flex items-center gap-2 truncate">
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {lang === "bn" ? "বাছাইকৃত বিষয়:" : "Selected:"}{" "}
                          <strong>{topicName}</strong>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTopicName("")}
                        className="text-[11px] underline opacity-80 hover:opacity-100 ml-2 shrink-0 cursor-pointer"
                      >
                        {lang === "bn" ? "মুছুন" : "Clear"}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Stopwatch Timer Card */}
            <div className="lg:col-span-6 flex flex-col">
              <div className="card rounded-2xl p-6 border border-[var(--border)] bg-[var(--surface)] shadow-none flex flex-col h-full justify-between gap-5">
                <div>
                  <div className="mb-4">
                    <h3 className="text-base font-semibold text-[var(--text)]">
                      {lang === "bn" ? "স্টপওয়াচ টাইমার" : "Stopwatch Timer"}
                    </h3>
                  </div>

                  <div className="py-4 my-2 flex flex-col items-center justify-center">
                    <div className="flex items-center justify-center gap-3 my-2 select-none">
                      <div className="flex flex-col items-center gap-1.5">
                        <div className="flex items-center gap-1">
                          <RollingDigit value="0" size="md" />
                          <RollingDigit value="0" size="md" />
                        </div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          {lang === "bn" ? "ঘণ্টা" : "Hours"}
                        </span>
                      </div>

                      <div className="flex flex-col items-center justify-center pb-4">
                        <span className="text-2xl font-bold font-mono text-[var(--text-muted)] select-none">
                          :
                        </span>
                      </div>

                      <div className="flex flex-col items-center gap-1.5">
                        <div className="flex items-center gap-1">
                          <RollingDigit value="0" size="md" />
                          <RollingDigit value="0" size="md" />
                        </div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          {lang === "bn" ? "মিনিট" : "Minutes"}
                        </span>
                      </div>

                      <div className="flex flex-col items-center justify-center pb-4">
                        <span className="text-2xl font-bold font-mono text-[var(--text-muted)] select-none">
                          :
                        </span>
                      </div>

                      <div className="flex flex-col items-center gap-1.5">
                        <div className="flex items-center gap-1">
                          <RollingDigit value="0" size="md" />
                          <RollingDigit value="0" size="md" />
                        </div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--secondary-ink)]">
                          {lang === "bn" ? "সেকেন্ড" : "Seconds"}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handlePlay}
                    className="btn-primary w-full py-3.5 px-6 rounded-xl text-base font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                    <span>{lang === "bn" ? "টাইমার শুরু করুন" : "Start Timer"}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Completion Modal (Shared for both phone and desktop) */}
      {completionModal}

      {/* Task History Modal ("View all" - desktop) */}
      {historyModalAnim.shouldRender &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowHistoryModal(false);
            }}
            className={`fixed inset-0 z-[150] flex items-center justify-center p-4 sm:p-6 overflow-y-auto bg-black/45 backdrop-blur-xs ${
              historyModalAnim.isExiting ? "motion-exit-fade" : "fade-in duration-200"
            }`}
            style={{ minHeight: "100dvh" }}
          >
            <div
              className={`w-full max-w-sm sm:max-w-md my-auto p-0 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-none overflow-hidden flex flex-col max-h-[80vh] ${
                historyModalAnim.isExiting ? "motion-exit-reveal" : "motion-reveal"
              }`}
            >
              <div className="p-3.5 sm:p-4 border-b border-[var(--border)] flex items-center justify-between bg-[var(--surface-muted)]">
                <h2 className="text-xs sm:text-sm font-semibold text-[var(--text)] flex items-center gap-2">
                  <History className="w-3.5 h-3.5 text-[var(--secondary-ink)]" />
                  <span>{lang === "bn" ? "সকল টাইমার রেকর্ড" : "Timer Task History"}</span>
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

              <div className="p-3.5 sm:p-4 overflow-y-auto custom-mini-scrollbar flex-1 bg-[var(--surface)]">
                {timerHistory.length === 0 ? (
                  <p className="text-center text-[var(--text-muted)] text-xs py-8">
                    {lang === "bn" ? "কোনো হিস্ট্রি পাওয়া যায়নি" : "No history recorded yet"}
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
                            ({formatTimerDurationDisplay(item.totalSeconds, lang)}
                            {item.lastDate ? ` • ${item.lastDate}` : ""})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void deleteHistoryItem(item.name);
                          }}
                          className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer shrink-0"
                          title={lang === "bn" ? "মুছুন" : "Delete"}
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
