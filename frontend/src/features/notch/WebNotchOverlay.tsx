"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CloudSun,
  ExternalLink,
  Home,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Target,
  Timer,
} from "lucide-react";
import { AIOrbFace } from "@/components/ai-agent/AIOrbFace";
import type { OrbMood } from "@/components/ai-agent/useOrbMood";
import { GloryOrbIcon } from "@/components/icons/GloryOrbIcon";
import LatticeLoader from "@/components/ui/LatticeLoader";
import { APP_NAV_ITEMS, SIDEBAR_TRANSLATION_KEYS } from "@/config/appNavigation";
import { useAppContext } from "@/context/AppContext";
import { useGloryRuntime } from "@/context/GloryRuntimeContext";
import { useTimer } from "@/context/TimerContext";
import { WebNotchGloryPanel } from "./WebNotchGloryPanel";
import { NotchVoiceCard } from "./NotchVoiceCard";
import { useNotchVoiceSession } from "./useNotchVoiceSession";
import { getFocusPauseMotivation } from "@/features/focus/focusPauseMotivation";
import { useTranslation } from "@/hooks/useTranslation";
import { getLocalDateString, getTodayTasks } from "@/services/taskService";
import { type GloryFaceMood } from "./GloryFaceSvg";
import {
  getLastWebFocusState,
  isAndroidNotchSupported,
  loadWebNotchConfig,
  readLiveAccentHex,
  resolveNotchAppearanceTheme,
  saveWebNotchConfig,
  WEB_NOTCH_CONFIG_EVENT,
  WEB_NOTCH_FOCUS_STATE_EVENT,
  WEB_NOTCH_PREVIEW_EVENT,
} from "./notchBridge";
import {
  NOTCH_IDLE_FADE_MS,
  notchScaleFromSizeDp,
  type NotchBallEdge,
  type NotchConfig,
  type NotchFocusState,
} from "./types";
import {
  fetchWebWeather,
  formatWeatherCondition,
  loadCachedWebWeather,
  localizeDigits,
  type WebWeatherSnapshot,
} from "./weatherClient";

type NotchTab = "home" | "ai" | "focus" | "timer";

const EASE_CURVE = "cubic-bezier(0.4, 0, 0.2, 1)";
const EDGE_MARGIN_PX = 4;

const DAILY_MOTIVATIONS_EN = [
  "Your time matters. You don't have to be available every moment.",
  "One calm block at a time.",
  "Protect your focus, finish what matters.",
  "Small steady steps beat rushing.",
];
const DAILY_MOTIVATIONS_BN = [
  "তোমার সময় মূল্যবান। সবসময় সবার জন্য উপস্থিত থাকতে হবে না।",
  "একবারে একটি শান্ত ফোকাস সেশন।",
  "মনোযোগ ধরে রাখো, জরুরি কাজটা শেষ করো।",
  "ধীর স্থির অগ্রগতিই সবচেয়ে বড় শক্তি।",
];

const GLORY_GENTLE_MESSAGES_EN = [
  "Just five focused minutes.",
  "Drink a sip of water.",
  "You're doing great — keep going!",
  "Check one small task off today.",
  "Stay calm and finish one thing.",
  "Ready for a quick focus sprint?",
];
const GLORY_GENTLE_MESSAGES_BN = [
  "মাত্র পাঁচ মিনিট মনোযোগ দাও।",
  "একটু পানি খেয়ে নাও।",
  "দারুণ করছো — এগিয়ে যাও!",
  "আজকের একটি ছোট কাজ শেষ করো।",
  "শান্ত থাকো, একটা কাজ আগে শেষ করো।",
  "একটা ছোট ফোকাস সেশন শুরু করবে?",
];

function formatHomeDateInfo(date: Date, isBn: boolean) {
  const h24 = date.getHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const mins = String(date.getMinutes()).padStart(2, "0");
  const period = h24 >= 12 ? (isBn ? "PM" : "PM") : isBn ? "AM" : "AM";
  const dayPeriod =
    h24 < 5
      ? isBn
        ? "রাত"
        : "Night"
      : h24 < 12
        ? isBn
          ? "সকাল"
          : "Morning"
        : h24 < 17
          ? isBn
            ? "দুপুর"
            : "Afternoon"
          : h24 < 20
            ? isBn
              ? "সন্ধ্যা"
              : "Evening"
            : isBn
              ? "রাত"
              : "Night";
  const dateStr = date.toLocaleDateString(isBn ? "bn-BD" : "en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
  return {
    clock: localizeDigits(`${h12}:${mins}`, isBn),
    period,
    dateLine: `${dayPeriod} · ${dateStr}`,
  };
}

function formatMmSs(totalSec: number, isBn: boolean): string {
  const s = Math.max(0, Math.floor(totalSec));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return localizeDigits(`${mm}:${ss}`, isBn);
}

function resolveBallPosition(
  edge: NotchBallEdge,
  offsetPercent: number,
  ballSize: number,
  vw: number,
  vh: number
): { x: number; y: number } {
  const minX = EDGE_MARGIN_PX;
  const maxX = Math.max(minX, vw - EDGE_MARGIN_PX - ballSize);
  const minY = 56;
  const maxY = Math.max(minY, vh - 24 - ballSize);
  const p = Math.max(0, Math.min(100, offsetPercent)) / 100;
  switch (edge) {
    case "left":
      return { x: minX, y: Math.round(minY + (maxY - minY) * p) };
    case "top":
      return { x: Math.round(minX + (maxX - minX) * p), y: minY };
    case "bottom":
      return { x: Math.round(minX + (maxX - minX) * p), y: maxY };
    default:
      return { x: maxX, y: Math.round(minY + (maxY - minY) * p) };
  }
}

function resolveNearestEdge(
  x: number,
  y: number,
  ballSize: number,
  vw: number,
  vh: number
): { edge: NotchBallEdge; offsetPercent: number } {
  const minX = EDGE_MARGIN_PX;
  const maxX = Math.max(minX, vw - EDGE_MARGIN_PX - ballSize);
  const minY = 56;
  const maxY = Math.max(minY, vh - 24 - ballSize);
  const cx = Math.max(minX, Math.min(maxX, x));
  const cy = Math.max(minY, Math.min(maxY, y));

  const dLeft = Math.abs(cx - minX);
  const dRight = Math.abs(maxX - cx);
  const dTop = Math.abs(cy - minY);
  const dBottom = Math.abs(maxY - cy);
  const minDist = Math.min(dLeft, dRight, dTop, dBottom);

  if (minDist === dLeft) {
    return {
      edge: "left",
      offsetPercent: Math.round(((cy - minY) / Math.max(1, maxY - minY)) * 100),
    };
  }
  if (minDist === dRight) {
    return {
      edge: "right",
      offsetPercent: Math.round(((cy - minY) / Math.max(1, maxY - minY)) * 100),
    };
  }
  if (minDist === dTop) {
    return {
      edge: "top",
      offsetPercent: Math.round(((cx - minX) / Math.max(1, maxX - minX)) * 100),
    };
  }
  return {
    edge: "bottom",
    offsetPercent: Math.round(((cx - minX) / Math.max(1, maxX - minX)) * 100),
  };
}

export function WebNotchOverlay() {
  const { state, isOnline, addTask, updateTask, startFocusSession, navigateTo, showToast } = useAppContext();
  const {
    ownerId,
    agent,
    isLimitExhausted,
    isGuestLimit,
    submitGloryMessage,
    openInFullGlory,
    notchCollapseHandlerRef,
    setNotchAiFocused,
    backgroundStatus,
    openBackgroundAnswer,
    retryBackgroundRequest,
  } = useGloryRuntime();
  const { t } = useTranslation();
  const sharedTimer = useTimer();
  const isBn = state.lang === "bn";
  const isAndroid = isAndroidNotchSupported();

  const [mounted, setMounted] = useState(false);
  const [viewport, setViewport] = useState({ w: 1280, h: 800 });
  const [config, setConfig] = useState<NotchConfig>(() => loadWebNotchConfig());
  const [expanded, setExpanded] = useState(false);
  const [voiceCardOpen, setVoiceCardOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<NotchTab>("home");
  const [now, setNow] = useState<Date>(() => new Date());
  const [previewHighlight, setPreviewHighlight] = useState(false);
  const [weather, setWeather] = useState<WebWeatherSnapshot | null>(null);
  const [externalFocusState, setExternalFocusState] = useState<NotchFocusState | null>(() =>
    getLastWebFocusState()
  );
  const openPanelContentRef = useRef<HTMLDivElement | null>(null);
  const [measuredPanelHeight, setMeasuredPanelHeight] = useState(380);

  // Quick Focus & Timer state inside PC notch (Stopwatch reads single TimerContext store)
  const [focusPresetMin, setFocusPresetMin] = useState(25);
  const [focusRunning, setFocusRunning] = useState(false);
  const [focusRemainingSec, setFocusRemainingSec] = useState(25 * 60);
  const [focusPauseConfirm, setFocusPauseConfirm] = useState<"pause" | "stop" | null>(null);
  const [pauseMotivationIdx, setPauseMotivationIdx] = useState(0);

  const [timerMode, setTimerMode] = useState<"countdown" | "stopwatch">("countdown");
  const [timerPresetMin, setTimerPresetMin] = useState(10);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerSec, setTimerSec] = useState(10 * 60);

  // Inline add-task popup
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState("");

  // Glory collapsed message
  const [activeMessage, setActiveMessage] = useState<{ text: string; mood: GloryFaceMood } | null>(null);

  // Side Ball drag & fixed 10s idle auto-fade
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
    const loaded = loadWebNotchConfig();
    setConfig(loaded);
    const updateVp = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    updateVp();
    window.addEventListener("resize", updateVp);
    return () => window.removeEventListener("resize", updateVp);
  }, []);

  // Fetch & refresh MET Norway weather via server-side /api/weather whenever saved city changes or panel opens
  useEffect(() => {
    if (isAndroid || !mounted) return;
    const city = config.weatherCity?.trim();
    if (!city) {
      setWeather(null);
      return;
    }
    const cached = loadCachedWebWeather(city);
    if (cached) {
      setWeather(cached);
      return;
    }
    let cancelled = false;
    void fetchWebWeather(city, config.weatherLat, config.weatherLon).then((snap) => {
      if (!cancelled && snap) setWeather(snap);
    });
    return () => {
      cancelled = true;
    };
  }, [isAndroid, mounted, config.weatherCity, config.weatherLat, config.weatherLon, expanded]);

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
      if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
      msgTimerRef.current = setTimeout(() => {
        setPreviewHighlight(false);
        setActiveMessage(null);
      }, ms);
    };
    const onFocusState = (ev: Event) => {
      const detail = (ev as CustomEvent<NotchFocusState>).detail;
      if (detail) setExternalFocusState(detail);
    };
    window.addEventListener(WEB_NOTCH_CONFIG_EVENT, onCfg);
    window.addEventListener(WEB_NOTCH_PREVIEW_EVENT, onPreview);
    window.addEventListener(WEB_NOTCH_FOCUS_STATE_EVENT, onFocusState);
    return () => {
      window.removeEventListener(WEB_NOTCH_CONFIG_EVENT, onCfg);
      window.removeEventListener(WEB_NOTCH_PREVIEW_EVENT, onPreview);
      window.removeEventListener(WEB_NOTCH_FOCUS_STATE_EVENT, onFocusState);
    };
  }, [isAndroid, isBn]);

  // Measure open panel height for smooth continuous morph animation
  const todayTasks = useMemo(() => getTodayTasks(state.tasks || []), [state.tasks]);

  useEffect(() => {
    const el = openPanelContentRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const updateHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 80) setMeasuredPanelHeight(h);
    };
    updateHeight();
    const ro = new ResizeObserver(updateHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded, activeTab, addTaskOpen, todayTasks.length]);

  // Clock + active focus/timer tick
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
      if (timerRunning && timerMode === "countdown") {
        setTimerSec((prev) => {
          if (prev <= 1) {
            setTimerRunning(false);
            setActiveMessage({
              text: isBn ? "টাইমার শেষ!" : "Time's up!",
              mood: "happy",
            });
            return timerPresetMin * 60;
          }
          return prev - 1;
        });
      }
    }, 1000);
    return () => clearInterval(id);
  }, [isAndroid, mounted, focusRunning, focusPresetMin, timerRunning, timerMode, timerPresetMin, isBn]);

  // Periodic gentle Glory message (replaces clock while shown, same 6s hold)
  useEffect(() => {
    if (isAndroid || !mounted || !config.enabled) return;
    let idx = 0;
    const showNext = () => {
      if (expanded || isDragging) return;
      const pool = isBn ? GLORY_GENTLE_MESSAGES_BN : GLORY_GENTLE_MESSAGES_EN;
      const text = pool[idx % pool.length];
      idx += 1;
      setActiveMessage({ text, mood: idx % 3 === 0 ? "happy" : idx % 2 === 0 ? "caring" : "side_text" });
      setIsFaded(false);
      if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
      msgTimerRef.current = setTimeout(() => setActiveMessage(null), 6000);
    };
    const initialTimer = setTimeout(showNext, 18_000);
    const id = setInterval(showNext, 55_000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(id);
      if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
    };
  }, [isAndroid, mounted, config.enabled, expanded, isDragging, isBn]);

  // Fixed 10-second silent idle auto-fade for Side Ball (Section 6.2 & 8)
  const resetFadeTimer = useCallback(() => {
    if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    setIsFaded(false);
    if (
      config.placementMode !== "side" ||
      expanded ||
      isDragging ||
      isHovered ||
      Boolean(activeMessage)
    ) {
      return;
    }
    fadeTimerRef.current = setTimeout(() => {
      setIsFaded(true);
    }, NOTCH_IDLE_FADE_MS);
  }, [config.placementMode, expanded, isDragging, isHovered, activeMessage]);

  useEffect(() => {
    resetFadeTimer();
    return () => {
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    };
  }, [resetFadeTimer]);

  const notchVoice = useNotchVoiceSession({
    isOpen: voiceCardOpen,
    isBn,
    isOnline,
    isLimitExhausted,
    onCreateNewChat: () => {
      agent.createNewSession();
      return crypto.randomUUID();
    },
    onAskAi: async (chatId, cleanText, signal) => {
      return await submitGloryMessage({
        text: cleanText,
        mode: "default",
        notchMode: true,
        voiceChatMode: true,
        sessionId: chatId,
        signal,
        deferCommit: true,
      });
    },
    onCommitReply: async (chatId, userText, reply, signal) => {
      if (signal.aborted) return;
      await agent.commitDeferredTurn(chatId, userText, reply);
    },
  });

  const handleOpenVoiceCard = useCallback(() => {
    agent.createNewSession();
    setExpanded(false);
    setVoiceCardOpen(true);
  }, [agent]);

  const handleVoiceCopyReply = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        showToast(isBn ? "কপি করা যায়নি।" : "Could not copy.", "info");
        return false;
      }
    },
    [isBn, showToast]
  );

  const handleVoiceShareReply = useCallback(
    async (text: string) => {
      try {
        if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
          await navigator.share({ text });
          return;
        }
        await navigator.clipboard.writeText(text);
        showToast(isBn ? "শেয়ারের জন্য কপি হয়েছে।" : "Copied to share.", "info");
      } catch {}
    },
    [isBn, showToast]
  );

  const handleVoiceRegenerateReply = useCallback(
    (assistantIdx: number) => {
      if (agent.isThinking || agent.isTyping || isLimitExhausted) return;
      for (let i = assistantIdx - 1; i >= 0; i -= 1) {
        const prev = agent.messages[i];
        if (prev?.role === "user" && prev.content?.trim()) {
          void submitGloryMessage({
            text: prev.content.trim(),
            mode: "default",
            notchMode: true,
            voiceChatMode: true,
          });
          return;
        }
      }
    },
    [agent.isThinking, agent.isTyping, agent.messages, isLimitExhausted, submitGloryMessage]
  );

  useEffect(() => {
    setVoiceCardOpen(false);
  }, [ownerId]);

  useEffect(() => {
    setNotchAiFocused((expanded && activeTab === "ai") || voiceCardOpen);
  }, [expanded, activeTab, voiceCardOpen, setNotchAiFocused]);

  useEffect(() => {
    notchCollapseHandlerRef.current = () => {
      notchVoice.shutOff();
      setVoiceCardOpen(false);
      setExpanded(false);
      setAddTaskOpen(false);
    };
    return () => {
      if (notchCollapseHandlerRef.current) notchCollapseHandlerRef.current = null;
    };
  }, [notchCollapseHandlerRef, notchVoice]);

  // Close on click outside or Escape (no cross button per Image 7)
  useEffect(() => {
    if (!expanded && !voiceCardOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        if (voiceCardOpen) {
          notchVoice.shutOff();
          setVoiceCardOpen(false);
        }
        setExpanded(false);
        setAddTaskOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (voiceCardOpen) {
          notchVoice.shutOff();
          setVoiceCardOpen(false);
          setExpanded(false);
        } else if (addTaskOpen) {
          setAddTaskOpen(false);
        } else {
          setExpanded(false);
        }
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [expanded, voiceCardOpen, addTaskOpen, notchVoice]);

  if (isAndroid || !mounted || (!config.enabled && !previewHighlight)) {
    return null;
  }

  const effectiveTheme = resolveNotchAppearanceTheme(config.appearanceMode, state.theme?.mode);
  const isDark = effectiveTheme === "dark";
  const accentHex = readLiveAccentHex(state.theme?.mode);
  const onAccentHex = isDark ? "#0F1A2E" : "#FFFFFF";
  const isSide = config.placementMode === "side";
  const sizeScale = config.sizeScale || 48;
  const scaleFactor = notchScaleFromSizeDp(sizeScale);

  const panelGlassBg = isDark
    ? "rgba(17, 24, 39, 0.94)"
    : "rgba(255, 255, 255, 0.94)";
  const railGlassBg = isDark
    ? "rgba(15, 23, 41, 0.72)"
    : "rgba(247, 250, 254, 0.72)";
  const innerCardBg = isDark
    ? "#0F1729"
    : "#F7FAFE";
  const glassBorder = isDark
    ? "#1F2937"
    : "#DCE5F0";
  const ballGlassBg = isDark
    ? "rgba(17, 24, 39, 0.92)"
    : "rgba(255, 255, 255, 0.92)";
  const textPrimary = isDark ? "#F5F7FA" : "#111827";
  const textSecondary = isDark ? "#94A3B8" : "#52627A";
  const textMuted = isDark ? "#94A3B8" : "#52627A";

  const { clock: clockDigits, period: clockPeriod, dateLine } = formatHomeDateInfo(now, isBn);
  const dayIndex = now.getDate() % DAILY_MOTIVATIONS_EN.length;
  const dailyMotivation = isBn ? DAILY_MOTIVATIONS_BN[dayIndex] : DAILY_MOTIVATIONS_EN[dayIndex];

  const externalFocusRunning = Boolean(
    externalFocusState &&
      externalFocusState.mode !== "idle" &&
      externalFocusState.running
  );
  const externalRemainingSec =
    externalFocusRunning && externalFocusState
      ? externalFocusState.mode === "timer_stopwatch"
        ? Math.max(
            0,
            Math.floor(
              (now.getTime() -
                externalFocusState.startedAtWallMs -
                externalFocusState.accumulatedPausedMs) /
                1000
            )
          )
        : Math.max(0, Math.ceil((externalFocusState.endsAtWallMs - now.getTime()) / 1000))
      : 0;

  const activeTimerText = focusRunning
    ? formatMmSs(focusRemainingSec, isBn)
    : externalFocusRunning && externalRemainingSec > 0
      ? formatMmSs(externalRemainingSec, isBn)
      : sharedTimer.status === "running"
        ? localizeDigits(sharedTimer.formattedTime, isBn)
        : timerRunning && timerMode === "countdown"
          ? formatMmSs(timerSec, isBn)
          : "";

  const currentOrbMood: OrbMood = activeMessage
    ? activeMessage.mood === "happy"
      ? "happy"
      : activeMessage.mood === "caring"
        ? "caring"
        : activeMessage.mood === "side_text"
          ? "curious"
          : activeMessage.mood === "focus"
            ? "focused"
            : activeMessage.mood === "timer"
              ? "working"
              : "idle"
    : focusRunning || externalFocusRunning
      ? "focused"
      : timerRunning || sharedTimer.status === "running"
        ? "working"
        : "idle";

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
  };

  // =========================================================================
  // SHARED IMAGE 7 OPENED PANEL (used identically by PC Top Notch & PC Side Ball)
  // =========================================================================
  const quickAccessIds = new Set([
    "planner",
    "tasks",
    "mind",
    "diary",
    "learning",
    "pdf",
  ]);
  const quickAccessItems = APP_NAV_ITEMS.filter((item) => quickAccessIds.has(item.id)).map(
    (item) => {
      const keys = SIDEBAR_TRANSLATION_KEYS[item.id];
      const translatedLabel =
        keys?.label && t.sidebar[keys.label as keyof typeof t.sidebar]
          ? t.sidebar[keys.label as keyof typeof t.sidebar]
          : item.id === "pdf"
            ? isBn
              ? "পিডিএফ"
              : "PDF"
            : item.label;
      return {
        route: item.id,
        label: translatedLabel,
        Icon: item.icon,
      };
    }
  );

  const renderImage7Panel = (continuousTopNotch = false) => (
    <div
      ref={continuousTopNotch ? openPanelContentRef : undefined}
      style={
        continuousTopNotch
          ? { width: "100%" }
          : {
              width: activeTab === "ai" ? "min(400px, calc(100vw - 24px))" : "min(350px, calc(100vw - 24px))",
              background: panelGlassBg,
              border: `1px solid ${glassBorder}`,
              backdropFilter: "blur(26px) saturate(165%)",
              WebkitBackdropFilter: "blur(26px) saturate(165%)",
              boxShadow: isDark
                ? "0 18px 42px rgba(0, 0, 0, 0.48)"
                : "0 16px 38px rgba(15, 23, 42, 0.16)",
              borderRadius: "20px",
              transition: `transform 280ms ${EASE_CURVE}, opacity 280ms ${EASE_CURVE}`,
            }
      }
      className="flex overflow-hidden select-none"
    >
      {/* Left Vertical Rail: icon-only tabs (Home, Glory AI, Focus, Timer), NO Glory face */}
      <div
        style={{ background: railGlassBg }}
        className="w-[42px] shrink-0 flex flex-col items-center py-2.5 gap-1"
      >
        {(
          [
            ["home", Home, isBn ? "হোম" : "Home"],
            ["ai", GloryOrbIcon, isBn ? "গ্লোরি AI" : "Glory AI"],
            ["focus", Target, isBn ? "ফোকাস" : "Focus"],
            ["timer", Timer, isBn ? "টাইমার" : "Timer"],
          ] as const
        ).map(([tabKey, IconComp, label]) => {
          const active = activeTab === tabKey;
          return (
            <button
              key={tabKey}
              type="button"
              aria-label={label}
              onClick={() => setActiveTab(tabKey)}
              className="w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer"
              style={{
                background: active ? `${accentHex}28` : "transparent",
                color: active ? accentHex : textSecondary,
              }}
            >
              <IconComp size={15} />
            </button>
          );
        })}
      </div>

      {/* Main Panel Column (compact for laptop) */}
      <div className="flex-1 min-w-0 p-2.5 flex flex-col gap-2">
        {/* Header: tab title left, single small open-in-app icon right (NO Glory face) */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold" style={{ color: textSecondary }}>
            {activeTab === "home"
              ? isBn
                ? "হোম"
                : "Home"
              : activeTab === "ai"
                ? isBn
                  ? "গ্লোরি AI"
                  : "Glory AI"
                : activeTab === "focus"
                  ? isBn
                    ? "ফোকাস"
                    : "Focus"
                  : isBn
                    ? "টাইমার"
                    : "Timer"}
          </span>
          <button
            type="button"
            title={isBn ? "অ্যাপে খুলুন" : "Open in app"}
            onClick={() => {
              if (activeTab === "ai") {
                openInFullGlory(agent.activeSessionId);
                return;
              }
              setExpanded(false);
              navigateTo(activeTab === "home" ? "today" : "focus");
            }}
            className="w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer"
            style={{ background: innerCardBg, color: textSecondary }}
          >
            <ExternalLink size={12} />
          </button>
        </div>

        {/* GLORY AI TAB (Section 4) */}
        {activeTab === "ai" && (
          <WebNotchGloryPanel
            isDark={isDark}
            isBn={isBn}
            accentHex={accentHex}
            onAccentHex={onAccentHex}
            innerCardBg={innerCardBg}
            glassBorder={glassBorder}
            textPrimary={textPrimary}
            textSecondary={textSecondary}
            onCollapseNotch={() => setExpanded(false)}
            onOpenVoiceCard={handleOpenVoiceCard}
          />
        )}

        {/* HOME TAB (compact Image 7 layout & order for laptop) */}
        {activeTab === "home" && (
          <div className="space-y-2">
            {/* 1. Big Clock + AM/PM + Date line (left) + Live MET Norway Weather (right) */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-baseline gap-1">
                  <span
                    className="text-[24px] font-bold leading-none tracking-tight tabular-nums"
                    style={{ color: textPrimary }}
                  >
                    {clockDigits}
                  </span>
                  <span className="text-[10.5px] font-medium" style={{ color: textSecondary }}>
                    {clockPeriod}
                  </span>
                </div>
                <p className="text-[10.5px] mt-0.5 truncate" style={{ color: textSecondary }}>
                  {dateLine}
                </p>
              </div>

              {/* Weather block on the right */}
              {weather?.valid ? (
                <div className="text-right shrink-0">
                  <div className="inline-flex items-center gap-1 justify-end">
                    <CloudSun size={13} style={{ color: accentHex }} />
                    <span className="text-[11px] font-semibold" style={{ color: textPrimary }}>
                      {localizeDigits(`${weather.tempC}°`, isBn)}{" "}
                      {formatWeatherCondition(weather.symbolCode, weather.tempC, isBn)}
                    </span>
                  </div>
                  <p className="text-[10px] truncate max-w-[96px]" style={{ color: textSecondary }}>
                    {weather.city}
                  </p>
                </div>
              ) : config.weatherCity ? (
                <div className="text-right shrink-0">
                  <p className="text-[10px]" style={{ color: textMuted }}>
                    {config.weatherCity}
                  </p>
                </div>
              ) : null}
            </div>

            {/* 2. Daily motivation card */}
            <div
              className="px-2.5 py-1.5 rounded-xl text-[11.5px] font-medium leading-snug"
              style={{ background: innerCardBg, color: textPrimary }}
            >
              {dailyMotivation}
            </div>

            {/* 3. Today's tasks + round plus button */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-semibold" style={{ color: textSecondary }}>
                  {isBn ? "আজকের কাজ" : "Today's tasks"}
                </span>
                <button
                  type="button"
                  onClick={() => setAddTaskOpen((v) => !v)}
                  className="w-6 h-6 rounded-full flex items-center justify-center cursor-pointer"
                  style={{ background: `${accentHex}24`, color: accentHex }}
                  aria-label={isBn ? "কাজ যোগ করুন" : "Add task"}
                >
                  <Plus size={12} />
                </button>
              </div>

              {addTaskOpen && (
                <form onSubmit={handleAddTaskSubmit} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder={isBn ? "নতুন কাজ লিখুন..." : "Add a task..."}
                    autoFocus
                    className="flex-1 px-2.5 py-1 rounded-lg text-[11px] outline-none"
                    style={{
                      background: innerCardBg,
                      color: textPrimary,
                      border: `1px solid ${glassBorder}`,
                    }}
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-white cursor-pointer"
                    style={{ background: accentHex }}
                  >
                    {isBn ? "যোগ" : "Add"}
                  </button>
                </form>
              )}

              {todayTasks.length === 0 ? (
                <div
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-[11px]"
                  style={{ background: innerCardBg, color: textSecondary }}
                >
                  <AIOrbFace
                    mood="idle"
                    compact
                    interactive={false}
                    sizePx={22}
                    isLight={!isDark}
                    language={isBn ? "bn" : "en"}
                  />
                  <span>{isBn ? "সব কাজ শেষ — শান্ত থাকুন" : "All clear — enjoy the calm"}</span>
                </div>
              ) : (
                <div className="max-h-[92px] overflow-y-auto space-y-1 pr-0.5">
                  {todayTasks.slice(0, 4).map((t) => {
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
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[11px] transition-colors cursor-pointer"
                        style={{ background: innerCardBg, color: textPrimary }}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0"
                          style={{
                            background: done ? accentHex : "transparent",
                            border: `1.5px solid ${done ? accentHex : textSecondary}`,
                          }}
                        >
                          {done && <Check size={9} color={onAccentHex} />}
                        </span>
                        <span
                          className={`truncate ${done ? "line-through opacity-70" : ""}`}
                          style={{ color: textPrimary }}
                        >
                          {t.name || t.title}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 4. Glory AI entry under Home (removed from Quick access) */}
            <button
              type="button"
              onClick={() => setActiveTab("ai")}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl transition-colors cursor-pointer"
              style={{ background: innerCardBg, color: textPrimary }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <GloryOrbIcon size={15} style={{ color: accentHex }} />
                <span className="text-[11.5px] font-semibold truncate">
                  {isBn ? "গ্লোরি AI" : "Glory AI"}
                </span>
              </div>
              <span className="text-[10.5px]" style={{ color: textSecondary }}>
                {isBn ? "জিজ্ঞাসা করো" : "Ask"}
              </span>
            </button>

            {/* 5. Quick access grid (compact 6 items matching Image 7; Glory omitted) */}
            <div className="space-y-1">
              <span className="text-[10px] font-semibold" style={{ color: textMuted }}>
                {isBn ? "দ্রুত প্রবেশ" : "Quick access"}
              </span>
              <div className="grid grid-cols-4 gap-1">
                {quickAccessItems.map(({ route, label, Icon }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      setExpanded(false);
                      navigateTo(route);
                    }}
                    className="flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl transition-colors cursor-pointer"
                    style={{ background: innerCardBg, color: textSecondary }}
                  >
                    <Icon size={13} style={{ color: textPrimary }} />
                    <span className="text-[9.5px] font-medium truncate max-w-full" style={{ color: textSecondary }}>
                      {label}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* FOCUS TAB */}
        {activeTab === "focus" && (
          <div className="space-y-3 text-center py-2 relative">
            <div className="text-3xl font-bold tabular-nums" style={{ color: textPrimary }}>
              {formatMmSs(focusRemainingSec, isBn)}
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
                    background: focusPresetMin === m ? accentHex : innerCardBg,
                    color: focusPresetMin === m ? onAccentHex : textSecondary,
                  }}
                >
                  {localizeDigits(`${m}m`, isBn)}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (focusRunning) {
                    setPauseMotivationIdx((v) => v + 1);
                    setFocusPauseConfirm("pause");
                    return;
                  }
                  startFocusSession(
                    isBn ? "ফোকাস সেশন" : "Focus Session",
                    "",
                    undefined,
                    focusPresetMin
                  );
                  setFocusRunning(true);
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
                  if (focusRunning) {
                    setPauseMotivationIdx((v) => v + 1);
                    setFocusPauseConfirm("stop");
                    return;
                  }
                  setFocusRunning(false);
                  setFocusRemainingSec(focusPresetMin * 60);
                }}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                style={{ background: innerCardBg, color: textSecondary }}
                aria-label="Reset focus"
              >
                <RotateCcw size={13} />
              </button>
            </div>

            {focusPauseConfirm && (
              <div
                onClick={() => setFocusPauseConfirm(null)}
                className="absolute inset-0 rounded-xl flex items-center justify-center p-2 z-20"
                style={{ background: isDark ? "rgba(10,14,26,0.88)" : "rgba(255,255,255,0.92)" }}
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full rounded-xl p-3 space-y-2 text-center"
                  style={{ background: innerCardBg, border: `1px solid ${glassBorder}` }}
                >
                  <p className="text-[10.5px] font-medium tabular-nums" style={{ color: textMuted }}>
                    {isBn
                      ? `ফোকাস · ${formatMmSs(focusRemainingSec, true)} · এখনো চলছে`
                      : `Focus · ${formatMmSs(focusRemainingSec, false)} · still running`}
                  </p>
                  <p className="text-[11px] leading-snug" style={{ color: textPrimary }}>
                    {getFocusPauseMotivation(isBn ? "bn" : "en", pauseMotivationIdx)}
                  </p>
                  <button
                    type="button"
                    onClick={() => setFocusPauseConfirm(null)}
                    className="w-full py-1.5 rounded-full text-[11px] font-semibold cursor-pointer"
                    style={{ background: accentHex, color: onAccentHex }}
                  >
                    {isBn ? "চালিয়ে যাই" : "Resume"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const intent = focusPauseConfirm;
                      setFocusPauseConfirm(null);
                      setFocusRunning(false);
                      if (intent === "stop") setFocusRemainingSec(focusPresetMin * 60);
                    }}
                    className="w-full py-1 rounded-full text-[11px] font-medium cursor-pointer"
                    style={{ color: textSecondary }}
                  >
                    {isBn ? "থামাও" : focusPauseConfirm === "stop" ? "Stop" : "Pause"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TIMER TAB */}
        {activeTab === "timer" && (
          <div className="space-y-3 text-center py-2">
            <div className="inline-flex p-0.5 rounded-full" style={{ background: innerCardBg }}>
              {(["countdown", "stopwatch"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    if (mode === "stopwatch") {
                      setTimerRunning(false);
                    }
                    setTimerMode(mode);
                    if (mode === "countdown") {
                      setTimerSec(timerPresetMin * 60);
                    }
                  }}
                  className="px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer"
                  style={{
                    background: timerMode === mode ? accentHex : "transparent",
                    color: timerMode === mode ? onAccentHex : textSecondary,
                  }}
                >
                  {mode === "countdown"
                    ? isBn
                      ? "কাউন্টডাউন"
                      : "Countdown"
                    : isBn
                      ? "স্টপওয়াচ"
                      : "Stopwatch"}
                </button>
              ))}
            </div>
            <div className="text-3xl font-bold tabular-nums" style={{ color: textPrimary }}>
              {timerMode === "stopwatch"
                ? localizeDigits(sharedTimer.formattedTime, isBn)
                : formatMmSs(timerSec, isBn)}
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
                      background: timerPresetMin === m ? accentHex : innerCardBg,
                      color: timerPresetMin === m ? onAccentHex : textSecondary,
                    }}
                  >
                    {localizeDigits(`${m}m`, isBn)}
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center justify-center gap-2">
              {timerMode === "stopwatch" ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      sharedTimer.status === "running"
                        ? sharedTimer.pause()
                        : sharedTimer.play()
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold text-white cursor-pointer"
                    style={{ background: accentHex }}
                  >
                    {sharedTimer.status === "running" ? <Pause size={13} /> : <Play size={13} />}
                    {sharedTimer.status === "running"
                      ? isBn
                        ? "বিরতি"
                        : "Pause"
                      : isBn
                        ? "শুরু"
                        : "Start"}
                  </button>
                  {sharedTimer.status !== "idle" && (
                    <button
                      type="button"
                      onClick={() => sharedTimer.reset()}
                      className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                      style={{ background: innerCardBg, color: textSecondary }}
                      aria-label="Reset timer"
                    >
                      <RotateCcw size={13} />
                    </button>
                  )}
                </>
              ) : (
                <>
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
                      setTimerSec(timerPresetMin * 60);
                    }}
                    className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                    style={{ background: innerCardBg, color: textSecondary }}
                    aria-label="Reset timer"
                  >
                    <RotateCcw size={13} />
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  // =========================================================================
  // RENDER 1: PC SIDE BALL (Perfect round circle, 4-edge snap, lengthwise message pill)
  // =========================================================================
  if (isSide) {
    const ballSize = Math.max(46, sizeScale); // 46..64 px
    const glorySize = Math.round(ballSize * 0.78);
    const docked = resolveBallPosition(
      config.ballEdge,
      config.ballOffsetPercent,
      ballSize,
      viewport.w,
      viewport.h
    );
    const growLeft =
      config.ballEdge === "right" ||
      ((config.ballEdge === "top" || config.ballEdge === "bottom") &&
        config.ballOffsetPercent > 50);

    const handleSidePointerDown = (e: React.PointerEvent) => {
      if (expanded) return;
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: docked.x,
        origY: docked.y,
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
        const minX = EDGE_MARGIN_PX;
        const maxX = Math.max(minX, viewport.w - EDGE_MARGIN_PX - ballSize);
        const minY = 56;
        const maxY = Math.max(minY, viewport.h - 24 - ballSize);
        setDragPos({
          x: Math.max(minX, Math.min(maxX, d.origX + dx)),
          y: Math.max(minY, Math.min(maxY, d.origY + dy)),
        });
      }
    };

    const handleSidePointerUp = (e: React.PointerEvent) => {
      const d = dragRef.current;
      dragRef.current = null;
      if (!d) return;
      if (d.moved) {
        const fx = dragPos ? dragPos.x : d.origX;
        const fy = dragPos ? dragPos.y : d.origY;
        const snapped = resolveNearestEdge(fx, fy, ballSize, viewport.w, viewport.h);
        const updated: NotchConfig = {
          ...config,
          ballEdge: snapped.edge,
          ballOffsetPercent: snapped.offsetPercent,
        };
        setConfig(updated);
        saveWebNotchConfig(updated);
        setDragPos(null);
        setIsDragging(false);
      } else {
        if (backgroundStatus.doneReady) {
          openBackgroundAnswer();
          return;
        }
        setExpanded(true);
      }
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };

    const bgSideText = !isDragging && backgroundStatus.active ? backgroundStatus.statusText : "";
    const ballText = bgSideText || (!isDragging ? activeMessage?.text || activeTimerText : "");
    const isStretched = Boolean(ballText);

    // Position opened panel safely inside viewport away from the ball's edge
    const panelW = Math.min(activeTab === "ai" ? 400 : 350, viewport.w - 24);
    const panelLeft =
      config.ballEdge === "left"
        ? 12
        : config.ballEdge === "right"
          ? Math.max(12, viewport.w - panelW - 12)
          : Math.max(12, Math.min(viewport.w - panelW - 12, docked.x - panelW / 2 + ballSize / 2));
    const panelTop = Math.max(56, Math.min(viewport.h - 320, docked.y));

    const collapsedPosStyle: React.CSSProperties = dragPos
      ? {
          position: "fixed",
          left: `${dragPos.x}px`,
          top: `${dragPos.y}px`,
          zIndex: 70,
        }
      : growLeft && config.ballEdge === "right"
        ? {
            position: "fixed",
            right: `${EDGE_MARGIN_PX}px`,
            top: `${docked.y}px`,
            zIndex: 70,
            transition: `top 280ms ${EASE_CURVE}, right 280ms ${EASE_CURVE}, opacity 280ms ${EASE_CURVE}`,
          }
        : {
            position: "fixed",
            left: `${docked.x}px`,
            top: `${docked.y}px`,
            zIndex: 70,
            transition: `left 280ms ${EASE_CURVE}, top 280ms ${EASE_CURVE}, opacity 280ms ${EASE_CURVE}`,
          };

    const isOpenView = expanded || voiceCardOpen;

    return (
      <div
        ref={containerRef}
        style={
          isOpenView
            ? {
                position: "fixed",
                left: `${panelLeft}px`,
                top: `${panelTop}px`,
                zIndex: 70,
              }
            : collapsedPosStyle
        }
        onMouseEnter={() => {
          setIsHovered(true);
          setIsFaded(false);
        }}
        onMouseLeave={() => setIsHovered(false)}
      >
        {!isOpenView ? (
          /* Perfect round Glory ball that stretches lengthwise into a Dynamic-Island pill for AI thinking / messages */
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
              minWidth: `${ballSize}px`,
              minHeight: `${ballSize}px`,
              maxWidth: "min(360px, 75vw)",
              paddingLeft: isStretched ? "12px" : "0px",
              paddingRight: isStretched ? "14px" : "0px",
              paddingTop: "5px",
              paddingBottom: "5px",
              background: ballGlassBg,
              border: `1px solid ${glassBorder}`,
              borderRadius: "999px",
              backdropFilter: "blur(20px) saturate(160%)",
              WebkitBackdropFilter: "blur(20px) saturate(160%)",
              boxShadow: "0 8px 24px rgba(0, 0, 0, 0.22)",
              opacity: isFaded && !isStretched ? 0.4 : 1,
              transition: `opacity 280ms ${EASE_CURVE}, padding 280ms ${EASE_CURVE}`,
            }}
            className={`flex items-center justify-center gap-2.5 cursor-grab active:cursor-grabbing select-none ${
              growLeft && isStretched ? "flex-row-reverse" : "flex-row"
            }`}
          >
            {backgroundStatus.active && backgroundStatus.running ? (
              <div className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ background: `${accentHex}22` }}>
                <LatticeLoader
                  iconOnly
                  autoShuffle
                  cellSize={3.5}
                  gap={1.5}
                  color={accentHex}
                />
              </div>
            ) : (
              <AIOrbFace
                mood={currentOrbMood}
                compact
                interactive={false}
                cursorTrackingEnabled={state.activePage !== "ai-agent"}
                sizePx={glorySize}
                isLight={!isDark}
                language={isBn ? "bn" : "en"}
              />
            )}
            {isStretched && (
              <div className="flex items-center gap-2 min-w-0">
                <div className="flex flex-col min-w-0">
                  {backgroundStatus.active && (
                    <span
                      className="text-[9.5px] font-medium leading-tight truncate"
                      style={{ color: textMuted }}
                    >
                      {isBn ? "গ্লোরি AI" : "Glory AI"}
                    </span>
                  )}
                  <span
                    className="text-[12px] font-semibold leading-snug truncate"
                    style={{ color: textPrimary }}
                  >
                    {ballText}
                  </span>
                </div>
                {backgroundStatus.active && backgroundStatus.doneReady && (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: accentHex }}
                  />
                )}
                {backgroundStatus.active && backgroundStatus.failed && (
                  <button
                    type="button"
                    onPointerDown={(ev) => ev.stopPropagation()}
                    onPointerUp={(ev) => {
                      ev.stopPropagation();
                      retryBackgroundRequest();
                    }}
                    className="px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 cursor-pointer"
                    style={{ background: accentHex, color: onAccentHex }}
                  >
                    {isBn ? "আবার" : "Retry"}
                  </button>
                )}
              </div>
            )}
          </div>
        ) : voiceCardOpen ? (
          <div style={{ width: "min(340px, calc(100vw - 24px))" }}>
            <NotchVoiceCard
              isDark={isDark}
              isBn={isBn}
              sessionState={notchVoice.sessionState}
              rmsLevel={notchVoice.rmsLevel}
              isTranscribing={notchVoice.isTranscribing}
              isThinking={agent.isThinking}
              isTyping={agent.isTyping}
              gloryPhase={agent.gloryPhase ?? undefined}
              toolSteps={agent.toolSteps}
              streamingText={agent.streamingText}
              liveTranscript={notchVoice.liveTranscript}
              errorMsg={notchVoice.errorMsg}
              messages={agent.messages.map((m) => ({
                id: m.id,
                role: m.role === "user" ? "user" : "assistant",
                content: m.content || "",
              }))}
              limitLeftPercent={agent.limitLeftPercent}
              showLimitLeft={isGuestLimit || Boolean(agent.tokenStatus && agent.tokenStatus.total > 0)}
              showScreenShareTopRight={false}
              onClose={() => {
                notchVoice.shutOff();
                setVoiceCardOpen(false);
                setExpanded(true);
                setActiveTab("ai");
              }}
              onToggleMic={notchVoice.toggleMic}
              onCopyReply={handleVoiceCopyReply}
              onShareReply={handleVoiceShareReply}
              onRegenerateReply={handleVoiceRegenerateReply}
            />
          </div>
        ) : (
          renderImage7Panel()
        )}
      </div>
    );
  }

  // =========================================================================
  // RENDER 2: PC TOP NOTCH (Single continuous element: closed <-> open morph)
  // =========================================================================
  const collapsedText = backgroundStatus.active
    ? backgroundStatus.statusText
    : activeMessage?.text || activeTimerText;
  const sizeT = Math.max(0, Math.min(1, (sizeScale - 40) / 24));
  const topNotchH = Math.round(36 + sizeT * 10);          // 36px..46px
  const topBaseW = Math.round(138 + sizeT * 64);          // 138px..202px
  const topGlorySz = Math.round(26 + sizeT * 8);          // 26px..34px (fills ~93% of box)
  const topExtraW = backgroundStatus.active && backgroundStatus.failed ? 64 : 0;
  const topNotchW = collapsedText
    ? Math.max(topBaseW + 96, Math.min(440, topGlorySz + 52 + topExtraW + Math.round(collapsedText.length * 7.0)))
    : topBaseW;
  const topFontPx = +(13 + sizeT * 1.5).toFixed(1);       // 13px..14.5px
  const topEar = 14;
  const topCornerR = Math.round(14 + sizeT * 3);
  const topNotchBg = isDark ? "#111827" : "#FFFFFF";
  const topNotchText = isDark ? "#F5F7FA" : "#111827";
  const topNotchSubText = isDark ? "#94A3B8" : "#52627A";
  const isTopOpen = expanded || voiceCardOpen;
  const openWidthExpr = voiceCardOpen
    ? "min(340px, calc(100vw - 24px))"
    : activeTab === "ai"
      ? "min(460px, calc(100vw - 24px))"
      : "min(356px, calc(100vw - 24px))";
  const topActiveBg = voiceCardOpen ? "transparent" : isTopOpen ? panelGlassBg : topNotchBg;

  return (
    <div
      ref={containerRef}
      style={{
        width: isTopOpen ? openWidthExpr : `${topNotchW}px`,
        height: voiceCardOpen ? "auto" : expanded ? `${measuredPanelHeight}px` : `${backgroundStatus.active ? Math.max(topNotchH, 46) : topNotchH}px`,
        borderBottomLeftRadius: voiceCardOpen ? "26px" : expanded ? "22px" : `${topCornerR}px`,
        borderBottomRightRadius: voiceCardOpen ? "26px" : expanded ? "22px" : `${topCornerR}px`,
        borderTopLeftRadius: voiceCardOpen ? "26px" : "0px",
        borderTopRightRadius: voiceCardOpen ? "26px" : "0px",
        marginTop: voiceCardOpen ? "10px" : "0px",
        background: topActiveBg,
        backdropFilter: expanded && !voiceCardOpen ? "blur(26px) saturate(165%)" : "none",
        WebkitBackdropFilter: expanded && !voiceCardOpen ? "blur(26px) saturate(165%)" : "none",
        boxShadow: voiceCardOpen
          ? "none"
          : expanded
            ? isDark
              ? "0 18px 42px rgba(0, 0, 0, 0.48)"
              : "0 16px 38px rgba(15, 23, 42, 0.16)"
            : isDark
              ? "0 6px 14px rgba(0, 0, 0, 0.32)"
              : "0 4px 12px rgba(15, 23, 42, 0.14)",
        transition:
          "width 250ms ease-out, height 250ms ease-out, border-radius 250ms ease-out, background-color 250ms ease-out, margin-top 220ms ease-out",
      }}
      className="hidden md:block fixed top-0 left-1/2 -translate-x-1/2 z-[70] select-none"
    >
      {/* Left & Right curved shoulder corners attached seamlessly to top edge (hidden when standalone Voice Card floats) */}
      {!voiceCardOpen && (
        <>
          <svg
            width={topEar}
            height={topEar}
            viewBox={`0 0 ${topEar} ${topEar}`}
            className="absolute top-0 pointer-events-none"
            style={{ left: `-${topEar}px` }}
            aria-hidden="true"
          >
            <path
              d={`M 0 0 L ${topEar} 0 L ${topEar} ${topEar} Q ${topEar} 0 0 0 Z`}
              fill={expanded ? panelGlassBg : topNotchBg}
            />
          </svg>
          <svg
            width={topEar}
            height={topEar}
            viewBox={`0 0 ${topEar} ${topEar}`}
            className="absolute top-0 pointer-events-none"
            style={{ right: `-${topEar}px` }}
            aria-hidden="true"
          >
            <path
              d={`M 0 0 L ${topEar} 0 Q 0 0 0 ${topEar} Z`}
              fill={expanded ? panelGlassBg : topNotchBg}
            />
          </svg>
        </>
      )}

      {/* Closed state trigger (with MP4-video Dynamic Island animated thinking pill) */}
      {!isTopOpen && (
        <div
          role="button"
          tabIndex={0}
          aria-label="Focentia Top Notch"
          onClick={() => {
            if (backgroundStatus.doneReady) {
              openBackgroundAnswer();
              return;
            }
            setExpanded(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              if (backgroundStatus.doneReady) openBackgroundAnswer();
              else setExpanded(true);
            }
          }}
          className="w-full h-full flex items-center justify-center gap-2.5 px-4 cursor-pointer"
        >
          {backgroundStatus.active && backgroundStatus.running ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <LatticeLoader
                iconOnly
                autoShuffle
                cellSize={3.5}
                gap={1.5}
                color={accentHex}
              />
              <div className="flex flex-col leading-tight min-w-0">
                <span
                  className="text-[9.5px] font-medium truncate"
                  style={{ color: topNotchSubText }}
                >
                  {isBn ? "গ্লোরি AI কাজ করছে" : "Glory AI"}
                </span>
                <span
                  className="font-semibold whitespace-nowrap truncate"
                  style={{
                    color: topNotchText,
                    fontSize: `${Math.max(12.5, topFontPx - 0.5)}px`,
                    maxWidth: `${topNotchW - 76}px`,
                  }}
                >
                  {collapsedText}
                </span>
              </div>
            </div>
          ) : (
            <>
              <AIOrbFace
                mood={currentOrbMood}
                compact
                interactive={false}
                cursorTrackingEnabled={state.activePage !== "ai-agent"}
                sizePx={topGlorySz}
                isLight={!isDark}
                language={isBn ? "bn" : "en"}
              />
              {collapsedText ? (
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="font-semibold whitespace-nowrap truncate"
                    style={{
                      color: topNotchText,
                      fontSize: `${Math.max(12.5, topFontPx - 1)}px`,
                      maxWidth: `${topNotchW - topGlorySz - 48 - topExtraW}px`,
                    }}
                  >
                    {collapsedText}
                  </span>
                  {backgroundStatus.active && backgroundStatus.doneReady && (
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ background: accentHex }}
                    />
                  )}
                  {backgroundStatus.active && backgroundStatus.failed && (
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        retryBackgroundRequest();
                      }}
                      className="px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 cursor-pointer"
                      style={{ background: accentHex, color: onAccentHex }}
                    >
                      {isBn ? "আবার" : "Retry"}
                    </button>
                  )}
                </div>
              ) : (
                <span
                  className="font-semibold tabular-nums whitespace-nowrap"
                  style={{ color: topNotchSubText, fontSize: `${topFontPx}px` }}
                >
                  {clockDigits}
                </span>
              )}
            </>
          )}
        </div>
      )}

      {/* Open state content: either Standalone Glassmorphic Voice Card OR Normal Notch Panel */}
      {voiceCardOpen ? (
        <NotchVoiceCard
          isDark={isDark}
          isBn={isBn}
          sessionState={notchVoice.sessionState}
          rmsLevel={notchVoice.rmsLevel}
          isTranscribing={notchVoice.isTranscribing}
          isThinking={agent.isThinking}
          isTyping={agent.isTyping}
          gloryPhase={agent.gloryPhase ?? undefined}
          toolSteps={agent.toolSteps}
          streamingText={agent.streamingText}
          liveTranscript={notchVoice.liveTranscript}
          errorMsg={notchVoice.errorMsg}
          messages={agent.messages.map((m) => ({
            id: m.id,
            role: m.role === "user" ? "user" : "assistant",
            content: m.content || "",
          }))}
          limitLeftPercent={agent.limitLeftPercent}
          showLimitLeft={isGuestLimit || Boolean(agent.tokenStatus && agent.tokenStatus.total > 0)}
          showScreenShareTopRight={false}
          onClose={() => {
            notchVoice.shutOff();
            setVoiceCardOpen(false);
            setExpanded(true);
            setActiveTab("ai");
          }}
          onToggleMic={notchVoice.toggleMic}
          onCopyReply={handleVoiceCopyReply}
          onShareReply={handleVoiceShareReply}
          onRegenerateReply={handleVoiceRegenerateReply}
        />
      ) : (
        <div
          className="w-full overflow-hidden"
          style={{
            opacity: expanded ? 1 : 0,
            pointerEvents: expanded ? "auto" : "none",
            transition: expanded ? "opacity 180ms ease-out 70ms" : "opacity 90ms ease-out",
            borderBottomLeftRadius: "22px",
            borderBottomRightRadius: "22px",
          }}
        >
          {expanded && renderImage7Panel(true)}
        </div>
      )}
    </div>
  );
}

export default WebNotchOverlay;
