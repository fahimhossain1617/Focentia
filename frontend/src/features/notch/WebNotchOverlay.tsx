"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Clock,
  ExternalLink,
  Home,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Target,
  Timer,
  X,
} from "lucide-react";
import { useAppContext } from "@/context/AppContext";
import { getLocalDateString, getTodayTasks } from "@/services/taskService";
import { GloryFaceSvg, type GloryFaceMood } from "./GloryFaceSvg";
import {
  isAndroidNotchSupported,
  loadWebNotchConfig,
  readLiveAccentHex,
  resolveNotchAppearanceTheme,
  saveWebNotchConfig,
  WEB_NOTCH_CONFIG_EVENT,
  WEB_NOTCH_PREVIEW_EVENT,
} from "./notchBridge";
import type { NotchConfig } from "./types";

type NotchTab = "home" | "focus" | "timer";

const DAILY_MOTIVATIONS_EN = [
  "One calm block at a time.",
  "Protect your focus, finish what matters.",
  "Small steady steps beat rushing.",
  "Stay present for the next 25 minutes.",
];
const DAILY_MOTIVATIONS_BN = [
  "একবারে একটি শান্ত ফোকাস সেশন।",
  "মনোযোগ ধরে রাখো, জরুরি কাজটা শেষ করো।",
  "ধীর স্থির অগ্রগতিই সবচেয়ে বড় শক্তি।",
  "পরের ২৫ মিনিট শুধু এই কাজে থাকো।",
];

const GLORY_GENTLE_MESSAGES_EN = [
  "Just five focused minutes.",
  "Drink a sip of water.",
  "You're doing great — keep going!",
  "Check one small task off today.",
];
const GLORY_GENTLE_MESSAGES_BN = [
  "মাত্র পাঁচ মিনিট মনোযোগ দাও।",
  "একটু পানি খেয়ে নাও।",
  "দারুণ করছো — এগিয়ে যাও!",
  "আজকের একটি ছোট কাজ শেষ করো।",
];

function formatClock(date: Date, isBn: boolean): { time: string; period: string; dateStr: string } {
  const h24 = date.getHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const mins = String(date.getMinutes()).padStart(2, "0");
  const period = h24 >= 12 ? (isBn ? "অপরাহ্ণ" : "PM") : (isBn ? "পূর্বাহ্ণ" : "AM");
  const dateStr = date.toLocaleDateString(isBn ? "bn-BD" : "en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return { time: `${h12}:${mins}`, period, dateStr };
}

function formatMmSs(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function buttonSizePxForPreset(size: string | undefined): number {
  switch ((size || "").toLowerCase()) {
    case "low":
      return 42;
    case "medium":
      return 50;
    case "high":
    case "large":
      return 54;
    default:
      return 46;
  }
}

export function WebNotchOverlay() {
  const { state, addTask, updateTask, startFocusSession, navigateTo } = useAppContext();
  const isBn = state.lang === "bn";
  const isAndroid = isAndroidNotchSupported();

  const [mounted, setMounted] = useState(false);
  const [config, setConfig] = useState<NotchConfig>(() => loadWebNotchConfig());
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<NotchTab>("home");
  const [now, setNow] = useState<Date>(() => new Date());
  const [previewHighlight, setPreviewHighlight] = useState(false);

  // Local quick timer/focus state inside PC notch
  const [focusPresetMin, setFocusPresetMin] = useState(25);
  const [focusRunning, setFocusRunning] = useState(false);
  const [focusRemainingSec, setFocusRemainingSec] = useState(25 * 60);

  const [timerMode, setTimerMode] = useState<"countdown" | "stopwatch">("countdown");
  const [timerPresetMin, setTimerPresetMin] = useState(10);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerSec, setTimerSec] = useState(10 * 60);

  // Add task inline popup
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState("");

  // Glory collapsed message bubble
  const [activeMessage, setActiveMessage] = useState<{ text: string; mood: GloryFaceMood } | null>(null);

  // Side notch drag & idle auto-fade
  const [isDragging, setIsDragging] = useState(false);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const [isFaded, setIsFaded] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const msgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMounted(true);
    setConfig(loadWebNotchConfig());
  }, []);

  // Listen to live config & preview events from NotchSettingsPage
  useEffect(() => {
    if (isAndroid || typeof window === "undefined") return;
    const onCfg = (ev: Event) => {
      const detail = (ev as CustomEvent<NotchConfig>).detail;
      if (detail) setConfig(detail);
      else setConfig(loadWebNotchConfig());
      setIsFaded(false);
    };
    const onPreview = (ev: Event) => {
      const ms = (ev as CustomEvent<{ durationMs?: number }>).detail?.durationMs ?? 3500;
      setPreviewHighlight(true);
      setIsFaded(false);
      setActiveMessage({
        text: isBn ? "Focentia নচ প্রিভিউ!" : "Focentia Notch preview!",
        mood: "happy",
      });
      setTimeout(() => {
        setPreviewHighlight(false);
        setActiveMessage(null);
      }, ms);
    };
    window.addEventListener(WEB_NOTCH_CONFIG_EVENT, onCfg);
    window.addEventListener(WEB_NOTCH_PREVIEW_EVENT, onPreview);
    return () => {
      window.removeEventListener(WEB_NOTCH_CONFIG_EVENT, onCfg);
      window.removeEventListener(WEB_NOTCH_PREVIEW_EVENT, onPreview);
    };
  }, [isAndroid, isBn]);

  // Clock + running focus/timer tick (1s only when mounted)
  useEffect(() => {
    if (isAndroid || !mounted) return;
    const id = setInterval(() => {
      setNow(new Date());
      if (focusRunning) {
        setFocusRemainingSec((prev) => {
          if (prev <= 1) {
            setFocusRunning(false);
            setActiveMessage({
              text: isBn ? "ফোকাস সম্পন্ন!" : "Focus done!",
              mood: "happy",
            });
            return focusPresetMin * 60;
          }
          return prev - 1;
        });
      }
      if (timerRunning) {
        setTimerSec((prev) => {
          if (timerMode === "countdown") {
            if (prev <= 1) {
              setTimerRunning(false);
              setActiveMessage({
                text: isBn ? "টাইমার শেষ!" : "Time's up!",
                mood: "happy",
              });
              return timerPresetMin * 60;
            }
            return prev - 1;
          }
          return prev + 1;
        });
      }
    }, 1000);
    return () => clearInterval(id);
  }, [isAndroid, mounted, focusRunning, focusPresetMin, timerRunning, timerMode, timerPresetMin, isBn]);

  // Periodic gentle Glory tip/message (every 90s when collapsed & idle)
  useEffect(() => {
    if (isAndroid || !mounted || !config.enabled) return;
    let idx = 0;
    const id = setInterval(() => {
      if (expanded || isDragging) return;
      const pool = isBn ? GLORY_GENTLE_MESSAGES_BN : GLORY_GENTLE_MESSAGES_EN;
      const text = pool[idx % pool.length];
      idx += 1;
      setActiveMessage({ text, mood: idx % 2 === 0 ? "caring" : "side_text" });
      setIsFaded(false);
      if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
      msgTimerRef.current = setTimeout(() => setActiveMessage(null), 5500);
    }, 90_000);
    return () => {
      clearInterval(id);
      if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
    };
  }, [isAndroid, mounted, config.enabled, expanded, isDragging, isBn]);

  // Auto-fade idle timer for Side Notch
  const resetFadeTimer = useCallback(() => {
    if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    setIsFaded(false);
    if (
      config.placementMode !== "side" ||
      !config.idleFadeEnabled ||
      expanded ||
      isDragging ||
      isHovered ||
      Boolean(activeMessage)
    ) {
      return;
    }
    const delayMs = (config.idleFadeDelaySec || 12) * 1000;
    fadeTimerRef.current = setTimeout(() => {
      setIsFaded(true);
    }, delayMs);
  }, [
    config.placementMode,
    config.idleFadeEnabled,
    config.idleFadeDelaySec,
    expanded,
    isDragging,
    isHovered,
    activeMessage,
  ]);

  useEffect(() => {
    resetFadeTimer();
    return () => {
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    };
  }, [resetFadeTimer]);

  // Close on click outside or Escape
  useEffect(() => {
    if (!expanded) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setExpanded(false);
        setAddTaskOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (addTaskOpen) setAddTaskOpen(false);
        else setExpanded(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [expanded, addTaskOpen]);

  const todayTasks = useMemo(() => getTodayTasks(state.tasks || []), [state.tasks]);

  if (isAndroid || !mounted || (!config.enabled && !previewHighlight)) {
    return null;
  }

  const effectiveTheme = resolveNotchAppearanceTheme(config.appearanceMode, state.theme?.mode);
  const isDark = effectiveTheme === "dark";
  const accentHex = readLiveAccentHex(state.theme?.mode);
  const isSide = config.placementMode === "side";
  const isButtonOnly = config.displayStyle === "button_only";
  const dockLeft = config.sideDock === "left";

  const glassSurface = isDark
    ? "rgba(11, 17, 30, 0.94)"
    : "rgba(228, 237, 248, 0.93)";
  const glassBorder = isDark
    ? "rgba(255, 255, 255, 0.16)"
    : "rgba(148, 175, 210, 0.58)";
  const textPrimary = isDark ? "#F8FAFC" : "#0F172A";
  const textSecondary = isDark ? "#94A3B8" : "#475569";
  const softTint = isDark ? "rgba(148, 163, 255, 0.11)" : "rgba(34, 58, 94, 0.08)";

  const { time: clockDigits, period: clockPeriod, dateStr } = formatClock(now, isBn);
  const dayIndex = now.getDate() % DAILY_MOTIVATIONS_EN.length;
  const dailyMotivation = isBn ? DAILY_MOTIVATIONS_BN[dayIndex] : DAILY_MOTIVATIONS_EN[dayIndex];

  const activeTimerText = focusRunning
    ? formatMmSs(focusRemainingSec)
    : timerRunning
      ? formatMmSs(timerSec)
      : "";

  const currentMood: GloryFaceMood = activeMessage
    ? activeMessage.mood
    : focusRunning
      ? "focus"
      : timerRunning
        ? "timer"
        : "idle";

  const focusProgress = focusRunning
    ? 1 - focusRemainingSec / Math.max(1, focusPresetMin * 60)
    : 0.66;

  const handleAddTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTaskTitle.trim();
    if (!trimmed) return;
    const today = getLocalDateString();
    addTask({
      id: Date.now(),
      name: trimmed,
      title: trimmed,
      time: "",
      targetDate: today,
      date: today,
      completed: false,
      status: "not_started",
    });
    setNewTaskTitle("");
    setAddTaskOpen(false);
    setActiveMessage({ text: isBn ? "টাস্ক যোগ হয়েছে!" : "Task added!", mood: "happy" });
    setTimeout(() => setActiveMessage(null), 2600);
  };

  const handleSidePointerDown = (e: React.PointerEvent) => {
    if (!isSide || expanded) return;
    const btnSize = buttonSizePxForPreset(config.pillSize);
    const vh = window.innerHeight;
    const minY = 64;
    const maxY = Math.max(minY, vh - 96 - btnSize);
    const currentY = minY + ((maxY - minY) * config.sideVerticalPercent) / 100;
    const currentX = dockLeft ? 0 : window.innerWidth - btnSize;

    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: currentX,
      origY: currentY,
      moved: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleSidePointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && (Math.abs(dx) > 5 || Math.abs(dy) > 5)) {
      d.moved = true;
      setIsDragging(true);
      setIsFaded(false);
    }
    if (d.moved) {
      const btnSize = buttonSizePxForPreset(config.pillSize);
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const minY = 64;
      const maxY = Math.max(minY, vh - 96 - btnSize);
      const nextX = Math.max(0, Math.min(vw - btnSize, d.origX + dx));
      const nextY = Math.max(minY, Math.min(maxY, d.origY + dy));
      setDragPos({ x: nextX, y: nextY });
    }
  };

  const handleSidePointerUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    if (d.moved) {
      const btnSize = buttonSizePxForPreset(config.pillSize);
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const minY = 64;
      const maxY = Math.max(minY, vh - 96 - btnSize);
      const finalX = dragPos ? dragPos.x : d.origX;
      const finalY = dragPos ? dragPos.y : d.origY;
      const nextDock = finalX + btnSize / 2 < vw / 2 ? "left" : "right";
      const nextPercent = Math.max(
        0,
        Math.min(100, Math.round(((finalY - minY) / Math.max(1, maxY - minY)) * 100))
      );
      const updated: NotchConfig = {
        ...config,
        sideDock: nextDock,
        sideVerticalPercent: nextPercent,
      };
      setConfig(updated);
      saveWebNotchConfig(updated);
      setDragPos(null);
      setIsDragging(false);
    } else {
      setExpanded(true);
    }
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  // Shared inner tab content (Home / Focus / Timer) reused by BOTH Top Notch & Side Notch
  const renderPanelContent = () => (
    <div className="flex flex-col gap-2.5 min-w-0 flex-1">
      {/* Header row */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold tracking-wide" style={{ color: textSecondary }}>
          {activeTab === "home"
            ? isBn
              ? "হোম"
              : "Home"
            : activeTab === "focus"
              ? isBn
                ? "ফোকাস"
                : "Focus"
              : isBn
                ? "টাইমার"
                : "Timer"}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title={isBn ? "অ্যাপে খুলুন" : "Open in app"}
            onClick={() => {
              setExpanded(false);
              navigateTo(activeTab === "home" ? "today" : "focus");
            }}
            className="w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer"
            style={{ background: softTint, color: textSecondary }}
          >
            <ExternalLink size={13} />
          </button>
          <button
            type="button"
            title={isBn ? "বন্ধ করুন" : "Close"}
            onClick={() => setExpanded(false)}
            className="w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer"
            style={{ background: softTint, color: textSecondary }}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Active tab body */}
      {activeTab === "home" && (
        <div className="space-y-2.5">
          {/* Clock + Weather city */}
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-bold leading-none" style={{ color: textPrimary }}>
                  {clockDigits}
                </span>
                <span className="text-[11px] font-medium" style={{ color: textSecondary }}>
                  {clockPeriod}
                </span>
              </div>
              <p className="text-[11px] mt-0.5" style={{ color: textSecondary }}>
                {dateStr}
              </p>
            </div>
            {config.weatherCity && (
              <span
                className="text-[11px] px-2.5 py-1 rounded-full font-medium"
                style={{ background: softTint, color: textSecondary }}
              >
                {config.weatherCity}
              </span>
            )}
          </div>

          {/* Daily Motivation */}
          <div
            className="px-3 py-2 rounded-2xl text-xs font-medium leading-relaxed"
            style={{ background: softTint, color: textPrimary }}
          >
            {dailyMotivation}
          </div>

          {/* Today's Tasks */}
          {config.showTasks && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold" style={{ color: textSecondary }}>
                  {isBn ? "আজকের কাজ" : "Today's Tasks"} ({todayTasks.filter((t) => !t.completed).length})
                </span>
                <button
                  type="button"
                  onClick={() => setAddTaskOpen((v) => !v)}
                  className="w-6 h-6 rounded-full flex items-center justify-center cursor-pointer"
                  style={{ background: accentHex, color: "#fff" }}
                  aria-label={isBn ? "কাজ যোগ করুন" : "Add task"}
                >
                  <Plus size={13} />
                </button>
              </div>

              {addTaskOpen && (
                <form onSubmit={handleAddTaskSubmit} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder={isBn ? "নতুন কাজ..." : "New task..."}
                    autoFocus
                    className="flex-1 px-2.5 py-1.5 rounded-xl text-xs outline-none"
                    style={{
                      background: softTint,
                      color: textPrimary,
                      border: `1px solid ${glassBorder}`,
                    }}
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                    style={{ background: accentHex }}
                  >
                    {isBn ? "যোগ" : "Add"}
                  </button>
                </form>
              )}

              <div className="max-h-28 overflow-y-auto space-y-1 pr-0.5">
                {todayTasks.length === 0 ? (
                  <p className="text-[11px] py-1.5 text-center" style={{ color: textSecondary }}>
                    {isBn ? "আজকের কোনো কাজ নেই" : "No tasks for today"}
                  </p>
                ) : (
                  todayTasks.slice(0, 4).map((t) => {
                    const done = Boolean(t.completed || t.status === "completed");
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() =>
                          updateTask(t.id, {
                            completed: !done,
                            status: !done ? "completed" : "not_started",
                          })
                        }
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-left text-xs transition-colors cursor-pointer"
                        style={{ background: softTint, color: textPrimary }}
                      >
                        <span
                          className="w-4 h-4 rounded-full flex items-center justify-center shrink-0"
                          style={{
                            background: done ? accentHex : "transparent",
                            border: `1.5px solid ${done ? accentHex : textSecondary}`,
                          }}
                        >
                          {done && <Check size={10} color="#fff" />}
                        </span>
                        <span className={`truncate ${done ? "line-through opacity-55" : ""}`}>
                          {t.name || t.title}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Quick Access */}
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {(
              [
                ["planner", isBn ? "প্ল্যানার" : "Planner"],
                ["focus", isBn ? "ফোকাস" : "Focus"],
                ["ai-agent", "Glory AI"],
              ] as const
            ).map(([route, label]) => (
              <button
                key={route}
                type="button"
                onClick={() => {
                  setExpanded(false);
                  navigateTo(route);
                }}
                className="px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer"
                style={{ background: softTint, color: textPrimary }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {activeTab === "focus" && config.showFocusTimer && (
        <div className="space-y-3 text-center py-1">
          <div className="text-3xl font-bold tabular-nums" style={{ color: textPrimary }}>
            {formatMmSs(focusRemainingSec)}
          </div>
          <div className="flex justify-center gap-1.5">
            {[15, 25, 45, 60].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setFocusPresetMin(m);
                  if (!focusRunning) setFocusRemainingSec(m * 60);
                }}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                style={{
                  background: focusPresetMin === m ? accentHex : softTint,
                  color: focusPresetMin === m ? "#fff" : textSecondary,
                }}
              >
                {m}m
              </button>
            ))}
          </div>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (!focusRunning) {
                  startFocusSession(
                    isBn ? "ফোকাস সেশন" : "Focus Session",
                    "",
                    undefined,
                    focusPresetMin
                  );
                }
                setFocusRunning((r) => !r);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold text-white cursor-pointer"
              style={{ background: accentHex }}
            >
              {focusRunning ? <Pause size={13} /> : <Play size={13} />}
              {focusRunning ? (isBn ? "বিরতি" : "Pause") : isBn ? "শুরু" : "Start"}
            </button>
            <button
              type="button"
              onClick={() => {
                setFocusRunning(false);
                setFocusRemainingSec(focusPresetMin * 60);
              }}
              className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              style={{ background: softTint, color: textSecondary }}
              aria-label="Reset focus"
            >
              <RotateCcw size={13} />
            </button>
          </div>
        </div>
      )}

      {activeTab === "timer" && config.showFocusTimer && (
        <div className="space-y-3 text-center py-1">
          <div className="inline-flex p-0.5 rounded-full" style={{ background: softTint }}>
            {(["countdown", "stopwatch"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setTimerRunning(false);
                  setTimerMode(mode);
                  setTimerSec(mode === "countdown" ? timerPresetMin * 60 : 0);
                }}
                className="px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                style={{
                  background: timerMode === mode ? accentHex : "transparent",
                  color: timerMode === mode ? "#fff" : textSecondary,
                }}
              >
                {mode === "countdown"
                  ? isBn
                    ? "কাউন্টডাউন"
                    : "Countdown"
                  : isBn
                    ? "স্টপওয়াচ"
                    : "Stopwatch"}
              </button>
            ))}
          </div>
          <div className="text-3xl font-bold tabular-nums" style={{ color: textPrimary }}>
            {formatMmSs(timerSec)}
          </div>
          {timerMode === "countdown" && (
            <div className="flex justify-center gap-1.5">
              {[5, 10, 15, 30].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setTimerPresetMin(m);
                    if (!timerRunning) setTimerSec(m * 60);
                  }}
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                  style={{
                    background: timerPresetMin === m ? accentHex : softTint,
                    color: timerPresetMin === m ? "#fff" : textSecondary,
                  }}
                >
                  {m}m
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold text-white cursor-pointer"
              style={{ background: accentHex }}
            >
              {timerRunning ? <Pause size={13} /> : <Play size={13} />}
              {timerRunning ? (isBn ? "বিরতি" : "Pause") : isBn ? "শুরু" : "Start"}
            </button>
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setTimerSec(timerMode === "countdown" ? timerPresetMin * 60 : 0);
              }}
              className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              style={{ background: softTint, color: textSecondary }}
              aria-label="Reset timer"
            >
              <RotateCcw size={13} />
            </button>
          </div>
        </div>
      )}
    </div>
  );

  // =========================================================================
  // RENDER 1: PC SIDE NOTCH (Image 1 + Image 2 style)
  // =========================================================================
  if (isSide) {
    const btnSize = buttonSizePxForPreset(config.pillSize);
    const glorySize = Math.round(btnSize * 0.68);
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const minY = 64;
    const maxY = Math.max(minY, vh - 96 - btnSize);
    const dockedY = minY + ((maxY - minY) * config.sideVerticalPercent) / 100;

    const sideContainerStyle: React.CSSProperties = dragPos
      ? {
          position: "fixed",
          left: `${dragPos.x}px`,
          top: `${dragPos.y}px`,
          zIndex: 70,
        }
      : {
          position: "fixed",
          [dockLeft ? "left" : "right"]: 0,
          top: `${expanded ? Math.max(60, Math.min(vh - 340, dockedY - 36)) : dockedY}px`,
          zIndex: 70,
          transition: isDragging
            ? "none"
            : "top 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms ease, transform 300ms ease",
        };

    const restingTransform = isFaded
      ? `translateX(${dockLeft ? "-5px" : "5px"}) scale(0.92)`
      : "translateX(0) scale(1)";

    return (
      <div
        ref={containerRef}
        style={sideContainerStyle}
        onMouseEnter={() => {
          setIsHovered(true);
          setIsFaded(false);
        }}
        onMouseLeave={() => setIsHovered(false)}
      >
        {!expanded ? (
          <div
            className={`flex items-center ${dockLeft ? "flex-row" : "flex-row-reverse"} gap-2`}
          >
            {/* Docked edge button with concave curve transitions */}
            <div
              role="button"
              tabIndex={0}
              aria-label="Focentia Side Notch"
              onPointerDown={handleSidePointerDown}
              onPointerMove={handleSidePointerMove}
              onPointerUp={handleSidePointerUp}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") setExpanded(true);
              }}
              style={{
                width: `${btnSize + 4}px`,
                height: `${btnSize}px`,
                background: glassSurface,
                border: `1px solid ${glassBorder}`,
                borderLeft: dockLeft ? "none" : `1px solid ${glassBorder}`,
                borderRight: dockLeft ? `1px solid ${glassBorder}` : "none",
                borderRadius: dockLeft ? "0 999px 999px 0" : "999px 0 0 999px",
                backdropFilter: "blur(18px)",
                WebkitBackdropFilter: "blur(18px)",
                boxShadow: "0 8px 24px rgba(0,0,0,0.22)",
                opacity: isFaded ? 0.42 : 1,
                transform: restingTransform,
                transition: "opacity 300ms ease, transform 300ms ease",
              }}
              className="relative flex items-center justify-center cursor-grab active:cursor-grabbing select-none"
            >
              {/* Top & bottom concave edge flares */}
              <svg
                width="10"
                height="10"
                viewBox="0 0 10 10"
                className="pointer-events-none absolute -top-[9px]"
                style={{ [dockLeft ? "left" : "right"]: 0 }}
              >
                <path
                  d={dockLeft ? "M0,0 Q0,10 10,10 L0,10 Z" : "M10,0 Q10,10 0,10 L10,10 Z"}
                  fill={glassSurface}
                />
              </svg>
              <svg
                width="10"
                height="10"
                viewBox="0 0 10 10"
                className="pointer-events-none absolute -bottom-[9px]"
                style={{ [dockLeft ? "left" : "right"]: 0 }}
              >
                <path
                  d={dockLeft ? "M0,10 Q0,0 10,0 L0,0 Z" : "M10,10 Q10,0 0,0 L10,0 Z"}
                  fill={glassSurface}
                />
              </svg>

              {config.showGlory ? (
                <GloryFaceSvg
                  sizePx={glorySize}
                  accentHex={accentHex}
                  isDarkSurface={isDark}
                  movementEnabled={config.gloryMovement}
                  mood={currentMood}
                  showRing={focusRunning}
                  progressFraction={focusProgress}
                  resting={isFaded}
                />
              ) : (
                <Clock size={18} style={{ color: textPrimary }} />
              )}
            </div>

            {/* Speech-bubble popup for Glory messages (Image 2 style) */}
            {activeMessage && !isDragging && (
              <div
                onClick={() => setExpanded(true)}
                style={{
                  background: glassSurface,
                  border: `1px solid ${glassBorder}`,
                  color: textPrimary,
                  backdropFilter: "blur(18px)",
                  WebkitBackdropFilter: "blur(18px)",
                  boxShadow: "0 10px 28px rgba(0,0,0,0.28)",
                  maxWidth: "min(280px, 70vw)",
                }}
                className="relative px-3.5 py-2 rounded-2xl text-xs font-medium leading-snug cursor-pointer animate-[fadeIn_220ms_ease-out]"
              >
                {/* Small pointer toward the docked button */}
                <span
                  aria-hidden="true"
                  style={{
                    background: glassSurface,
                    borderLeft: dockLeft ? `1px solid ${glassBorder}` : "none",
                    borderBottom: dockLeft ? `1px solid ${glassBorder}` : "none",
                    borderRight: !dockLeft ? `1px solid ${glassBorder}` : "none",
                    borderTop: !dockLeft ? `1px solid ${glassBorder}` : "none",
                    [dockLeft ? "left" : "right"]: "-5px",
                  }}
                  className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rotate-45"
                />
                <span className="line-clamp-3">{activeMessage.text}</span>
              </div>
            )}
          </div>
        ) : (
          /* Expanded Vertical Side Panel (Image 1 vertical edge rail + Image 2 glass card) */
          <div
            className={`flex items-start ${dockLeft ? "flex-row" : "flex-row-reverse"} gap-2.5`}
          >
            {/* Edge-docked vertical rail capsule */}
            <div
              style={{
                background: glassSurface,
                border: `1px solid ${glassBorder}`,
                borderLeft: dockLeft ? "none" : `1px solid ${glassBorder}`,
                borderRight: dockLeft ? `1px solid ${glassBorder}` : "none",
                borderRadius: dockLeft ? "0 24px 24px 0" : "24px 0 0 24px",
                backdropFilter: "blur(20px)",
                WebkitBackdropFilter: "blur(20px)",
                boxShadow: "0 14px 36px rgba(0,0,0,0.28)",
              }}
              className="flex flex-col items-center gap-2 py-3 px-2"
            >
              {config.showGlory && (
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  title={isBn ? "বন্ধ করুন" : "Collapse"}
                  className="p-1 rounded-full cursor-pointer hover:scale-105 transition-transform"
                >
                  <GloryFaceSvg
                    sizePx={30}
                    accentHex={accentHex}
                    isDarkSurface={isDark}
                    movementEnabled={config.gloryMovement}
                    mood={currentMood}
                    showRing={focusRunning}
                    progressFraction={focusProgress}
                  />
                </button>
              )}
              {(
                [
                  ["home", Home, isBn ? "হোম" : "Home"],
                  ...(config.showFocusTimer
                    ? ([
                        ["focus", Target, isBn ? "ফোকাস" : "Focus"],
                        ["timer", Timer, isBn ? "টাইমার" : "Timer"],
                      ] as const)
                    : []),
                ] as const
              ).map(([tabKey, IconComp, label]) => {
                const active = activeTab === tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    aria-label={label}
                    onClick={() => setActiveTab(tabKey)}
                    className="w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer"
                    style={{
                      background: active ? `${accentHex}28` : "transparent",
                      color: active ? accentHex : textSecondary,
                    }}
                  >
                    <IconComp size={17} />
                  </button>
                );
              })}
            </div>

            {/* Anchored glass content card sliding out toward screen center */}
            <div
              style={{
                width: "min(330px, calc(100vw - 80px))",
                background: glassSurface,
                border: `1px solid ${glassBorder}`,
                backdropFilter: "blur(22px)",
                WebkitBackdropFilter: "blur(22px)",
                boxShadow: "0 16px 40px rgba(0,0,0,0.32)",
              }}
              className="relative rounded-3xl p-3.5"
            >
              {renderPanelContent()}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // RENDER 2: PC TOP NOTCH (Image 3 MacBook concave style + Button-only mode)
  // =========================================================================
  const handleTopMouseEnter = () => {
    if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
    setExpanded(true);
  };
  const handleTopMouseLeave = () => {
    if (addTaskOpen) return;
    if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
    hoverCloseTimerRef.current = setTimeout(() => setExpanded(false), 320);
  };

  if (isButtonOnly) {
    const btnSize = buttonSizePxForPreset(config.pillSize);
    return (
      <div
        ref={containerRef}
        className="hidden md:flex fixed top-2 left-1/2 -translate-x-1/2 z-[70] flex-col items-center gap-2"
      >
        {!expanded ? (
          <>
            <button
              type="button"
              onClick={() => setExpanded(true)}
              aria-label="Focentia Notch"
              style={{
                width: `${btnSize}px`,
                height: `${btnSize}px`,
                background: glassSurface,
                border: `1px solid ${glassBorder}`,
                backdropFilter: "blur(18px)",
                WebkitBackdropFilter: "blur(18px)",
                boxShadow: "0 8px 24px rgba(0,0,0,0.22)",
              }}
              className="rounded-full flex items-center justify-center cursor-pointer hover:scale-105 transition-transform"
            >
              <GloryFaceSvg
                sizePx={Math.round(btnSize * 0.7)}
                accentHex={accentHex}
                isDarkSurface={isDark}
                movementEnabled={config.gloryMovement}
                mood={currentMood}
                showRing={focusRunning}
                progressFraction={focusProgress}
              />
            </button>
            {activeMessage && (
              <div
                onClick={() => setExpanded(true)}
                style={{
                  background: glassSurface,
                  border: `1px solid ${glassBorder}`,
                  color: textPrimary,
                  backdropFilter: "blur(16px)",
                }}
                className="px-3.5 py-1.5 rounded-2xl text-xs font-medium shadow-lg cursor-pointer"
              >
                {activeMessage.text}
              </div>
            )}
          </>
        ) : (
          <div
            style={{
              width: "min(410px, calc(100vw - 32px))",
              background: glassSurface,
              border: `1px solid ${glassBorder}`,
              backdropFilter: "blur(22px)",
              WebkitBackdropFilter: "blur(22px)",
              boxShadow: "0 18px 44px rgba(0,0,0,0.34)",
            }}
            className="rounded-3xl p-3.5 flex gap-3"
          >
            <div className="flex flex-col items-center gap-1.5 pr-1">
              {(
                [
                  ["home", Home],
                  ...(config.showFocusTimer
                    ? ([
                        ["focus", Target],
                        ["timer", Timer],
                      ] as const)
                    : []),
                ] as const
              ).map(([tabKey, IconComp]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveTab(tabKey)}
                  className="w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer"
                  style={{
                    background: activeTab === tabKey ? `${accentHex}28` : "transparent",
                    color: activeTab === tabKey ? accentHex : textSecondary,
                  }}
                >
                  <IconComp size={16} />
                </button>
              ))}
            </div>
            {renderPanelContent()}
          </div>
        )}
      </div>
    );
  }

  // MacBook-style Top Center Concave Notch (Image 3)
  const collapsedText = activeMessage?.text || activeTimerText;

  return (
    <div
      ref={containerRef}
      onMouseEnter={handleTopMouseEnter}
      onMouseLeave={handleTopMouseLeave}
      className="hidden md:flex fixed top-0 left-1/2 -translate-x-1/2 z-[70] items-start justify-center"
    >
      {/* Left concave fillet blending into top bezel */}
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        className="pointer-events-none shrink-0"
        aria-hidden="true"
      >
        <path d="M0,0 L16,0 L16,16 C16,7.16 8.84,0 0,0 Z" fill={glassSurface} />
      </svg>

      {/* Main MacBook-style top notch body */}
      <div
        onClick={() => {
          if (!expanded) setExpanded(true);
        }}
        style={{
          background: glassSurface,
          borderLeft: `1px solid ${glassBorder}`,
          borderRight: `1px solid ${glassBorder}`,
          borderBottom: `1px solid ${glassBorder}`,
          backdropFilter: "blur(22px)",
          WebkitBackdropFilter: "blur(22px)",
          boxShadow: expanded
            ? "0 18px 46px rgba(0,0,0,0.34)"
            : "0 6px 20px rgba(0,0,0,0.22)",
          width: expanded
            ? "min(440px, calc(100vw - 48px))"
            : collapsedText
              ? "auto"
              : "146px",
          minWidth: expanded ? "360px" : "136px",
          borderRadius: expanded ? "0 0 26px 26px" : "0 0 18px 18px",
          transition:
            "width 300ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 260ms ease, padding 260ms ease",
        }}
        className={`overflow-hidden ${expanded ? "px-4 py-3.5" : "px-4 py-1.5 cursor-pointer"}`}
      >
        {!expanded ? (
          <div className="flex items-center justify-center gap-2.5 min-h-[28px]">
            {config.showGlory && (
              <GloryFaceSvg
                sizePx={24}
                accentHex={accentHex}
                isDarkSurface={isDark}
                movementEnabled={config.gloryMovement}
                mood={currentMood}
                showRing={focusRunning}
                progressFraction={focusProgress}
              />
            )}
            {collapsedText ? (
              <span
                className="text-xs font-medium whitespace-nowrap max-w-[220px] truncate"
                style={{ color: textPrimary }}
              >
                {collapsedText}
              </span>
            ) : (
              <span className="text-[11px] font-medium" style={{ color: textSecondary }}>
                {clockDigits}
              </span>
            )}
          </div>
        ) : (
          <div className="flex items-start gap-3">
            {/* Slim vertical tab rail */}
            <div
              className="flex flex-col items-center gap-1.5 py-1 px-1 rounded-2xl shrink-0"
              style={{ background: softTint }}
            >
              {config.showGlory && (
                <div className="py-1">
                  <GloryFaceSvg
                    sizePx={26}
                    accentHex={accentHex}
                    isDarkSurface={isDark}
                    movementEnabled={config.gloryMovement}
                    mood={currentMood}
                    showRing={focusRunning}
                    progressFraction={focusProgress}
                  />
                </div>
              )}
              {(
                [
                  ["home", Home, isBn ? "হোম" : "Home"],
                  ...(config.showFocusTimer
                    ? ([
                        ["focus", Target, isBn ? "ফোকাস" : "Focus"],
                        ["timer", Timer, isBn ? "টাইমার" : "Timer"],
                      ] as const)
                    : []),
                ] as const
              ).map(([tabKey, IconComp, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  aria-label={label}
                  onClick={() => setActiveTab(tabKey)}
                  className="w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer transition-colors"
                  style={{
                    background: activeTab === tabKey ? `${accentHex}28` : "transparent",
                    color: activeTab === tabKey ? accentHex : textSecondary,
                  }}
                >
                  <IconComp size={15} />
                </button>
              ))}
            </div>
            {renderPanelContent()}
          </div>
        )}
      </div>

      {/* Right concave fillet blending into top bezel */}
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        className="pointer-events-none shrink-0"
        aria-hidden="true"
      >
        <path d="M16,0 L0,0 L0,16 C0,7.16 7.16,0 16,0 Z" fill={glassSurface} />
      </svg>
    </div>
  );
}

export default WebNotchOverlay;
