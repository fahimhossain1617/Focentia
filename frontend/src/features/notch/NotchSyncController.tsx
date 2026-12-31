"use client";

import { useCallback, useEffect, useRef } from "react";
import { useAppContext } from "@/context/AppContext";
import { useAuth } from "@/context/AuthContext";
import { useGloryRuntime } from "@/context/GloryRuntimeContext";
import { resolveApiUrl } from "@/lib/backendUrl";
import { getOrCreateGuestId } from "@/lib/guestId";
import { supabase } from "@/lib/supabaseClient";
import { focusDbService } from "@/services/focusDbService";
import { saveConversationLocal, saveMessageLocal } from "@/lib/ai/gloryChatHistory";
import { getLocalDateString, getTodayTasks } from "@/services/taskService";
import {
  isAndroidNotchSupported,
  notchBridge,
  readLiveAccentHex,
  resolveEffectiveThemeMode,
} from "./notchBridge";
import type { NotchActionItem, NotchHistoryItem, NotchTaskItem } from "./types";

/**
 * Headless bridge keeping Android Notch V2 synchronized with today's tasks,
 * Light/Dark theme + accent + language, pending native actions (add_task, tick_task,
 * focus start/done), and all Quick Access deep-link routes.
 */
export function NotchSyncController() {
  const {
    state,
    updateState,
    addTask,
    updateTask,
    startFocusSession,
    endFocusSession,
    navigateTo,
  } = useAppContext();
  const { user } = useAuth();
  const {
    agent: gloryAgent,
    isLimitExhausted,
    greetingText,
    submitGloryMessage,
    backgroundStatus,
  } = useGloryRuntime();

  const isAndroid = isAndroidNotchSupported();
  const tasksRef = useRef(state.tasks);
  tasksRef.current = state.tasks;
  const sessionsRef = useRef(state.focusSessions);
  sessionsRef.current = state.focusSessions;

  const processedActionIdsRef = useRef<Set<string>>(new Set());
  const ingestedInboxIdsRef = useRef<Set<string>>(new Set());
  const nativeSessionMapRef = useRef<Map<string, string>>(new Map());
  const lastDateRef = useRef<string>(getLocalDateString());
  const gloryAgentRef = useRef(gloryAgent);
  gloryAgentRef.current = gloryAgent;
  const submitGloryRef = useRef(submitGloryMessage);
  submitGloryRef.current = submitGloryMessage;
  const userIdRef = useRef<string | null>(user?.id ?? null);
  userIdRef.current = user?.id ?? null;

  const pushTasksSnapshot = useCallback(() => {
    if (!isAndroid) return;
    const todayStr = getLocalDateString();
    const todayTasks = getTodayTasks(tasksRef.current || []);
    const payload: NotchTaskItem[] = todayTasks
      .filter((t) => typeof t.id === "number" && Number.isFinite(t.id))
      .map((t) => {
        const updatedMs = t.updatedAt ? Date.parse(t.updatedAt) : 0;
        return {
          id: t.id,
          title: (t.name || t.title || "").trim(),
          time: (t.time || "").trim(),
          date: (t.targetDate || t.date || todayStr).trim(),
          completed: Boolean(t.completed || t.status === "completed"),
          updatedAtMs: Number.isFinite(updatedMs) ? updatedMs : 0,
        };
      });
    void notchBridge.setTasksSnapshot(payload, todayStr);
  }, [isAndroid]);

  const pushHistorySnapshot = useCallback(() => {
    if (!isAndroid) return;
    const todayStr = getLocalDateString();
    const sessions = sessionsRef.current || [];
    const items: NotchHistoryItem[] = sessions
      .filter((s) => {
        if (!s || !s.id) return false;
        const d = s.date || (s.startedAt ? s.startedAt.split("T")[0] : "");
        return d === todayStr;
      })
      .map((s) => {
        const isTimer = s.sessionType === "timer" || s.category === "Timer";
        const tsStr = s.endedAt || s.startedAt;
        const tsMs = tsStr ? Date.parse(tsStr) : Date.now();
        const elapsedSec =
          typeof s.elapsedSeconds === "number" && s.elapsedSeconds > 0
            ? s.elapsedSeconds
            : Math.round((s.durationMinutes || 0) * 60);
        return {
          id: String(s.id),
          sessionType: (isTimer ? "timer" : "focus") as "focus" | "timer",
          taskName: (s.taskName || "").trim(),
          durationMinutes: Math.max(0, Math.round(s.durationMinutes || 0)),
          elapsedSeconds: Math.max(0, elapsedSec),
          completedAtMs: Number.isFinite(tsMs) ? tsMs : Date.now(),
          date: todayStr,
        };
      })
      .sort((a, b) => b.completedAtMs - a.completedAtMs);
    void notchBridge.setHistorySnapshot(items, todayStr);
  }, [isAndroid]);

  const applyPendingAction = useCallback(
    (action: NotchActionItem) => {
      if (!action?.actionId) return;
      if (processedActionIdsRef.current.has(action.actionId)) return;
      processedActionIdsRef.current.add(action.actionId);

      if (processedActionIdsRef.current.size > 400) {
        const first = processedActionIdsRef.current.values().next().value;
        if (first) processedActionIdsRef.current.delete(first);
      }

      if (action.type === "add_task" && action.taskId && action.taskTitle?.trim()) {
        const alreadyExists = (tasksRef.current || []).some((t) => t.id === action.taskId);
        if (!alreadyExists) {
          const targetDate = action.taskDate?.trim() || getLocalDateString();
          addTask({
            id: action.taskId,
            name: action.taskTitle.trim(),
            title: action.taskTitle.trim(),
            time: (action.taskTime || "").trim(),
            targetDate,
            date: targetDate,
            completed: false,
            status: "not_started",
          });
        }
        return;
      }

      if (action.type === "tick_task" && action.taskId) {
        const existing = (tasksRef.current || []).find((t) => t.id === action.taskId);
        const existingUpdatedMs = existing?.updatedAt ? Date.parse(existing.updatedAt) : 0;
        if (!Number.isFinite(existingUpdatedMs) || action.clientTsMs >= existingUpdatedMs) {
          updateTask(action.taskId, {
            completed: action.completed,
            status: action.completed ? "completed" : "not_started",
          });
        }
        return;
      }

      if (action.type === "focus_start") {
        if (!nativeSessionMapRef.current.has(action.sessionId)) {
          const appSessionId = startFocusSession(
            action.taskTitle || (state.lang === "bn" ? "ফোকাস সেশন" : "Focus Session"),
            "",
            undefined,
            action.durationMinutes || 25
          );
          if (action.sessionId) {
            nativeSessionMapRef.current.set(action.sessionId, appSessionId);
          }
        }
        return;
      }

      if (action.type === "focus_done") {
        const mappedId = action.sessionId
          ? nativeSessionMapRef.current.get(action.sessionId)
          : undefined;
        const durationMins =
          action.durationMinutes > 0
            ? action.durationMinutes
            : Math.round((action.elapsedSeconds / 60) * 100) / 100;
        const existingAppSession = action.sessionId
          ? (sessionsRef.current || []).find((s) => String(s.id) === String(action.sessionId))
          : undefined;

        if (mappedId) {
          endFocusSession(mappedId, durationMins, true, action.elapsedSeconds);
          if (action.sessionId) nativeSessionMapRef.current.delete(action.sessionId);
        } else if (existingAppSession) {
          if (!existingAppSession.completed) {
            endFocusSession(existingAppSession.id, durationMins, true, action.elapsedSeconds);
          }
        } else if (action.elapsedSeconds >= 10) {
          const sid = startFocusSession(
            action.taskTitle || (state.lang === "bn" ? "ফোকাস সেশন" : "Focus Session"),
            "",
            undefined,
            Math.max(1, Math.round(action.elapsedSeconds / 60))
          );
          endFocusSession(sid, durationMins, true, action.elapsedSeconds);
        }
        return;
      }

      if (action.type === "timer_done") {
        const sid = action.sessionId || action.actionId;
        const alreadyExists = (sessionsRef.current || []).some((s) => String(s.id) === sid);
        if (!alreadyExists && action.elapsedSeconds >= 5) {
          const todayStr = getLocalDateString();
          const completedIso = new Date(action.clientTsMs || Date.now()).toISOString();
          const startedIso = new Date(
            Math.max(0, (action.clientTsMs || Date.now()) - action.elapsedSeconds * 1000)
          ).toISOString();
          const durationMins =
            action.durationMinutes > 0
              ? action.durationMinutes
              : Math.max(1, Math.round(action.elapsedSeconds / 60));
          const newSession = {
            id: sid,
            taskName: action.taskTitle || (state.lang === "bn" ? "টাইমার" : "Timer"),
            category: "Timer",
            sessionType: "timer" as const,
            durationMinutes: durationMins,
            elapsedSeconds: action.elapsedSeconds,
            startedAt: startedIso,
            endedAt: completedIso,
            date: todayStr,
            completed: true,
            distractions: [],
          };
          const nextSessions = [newSession, ...(sessionsRef.current || [])];
          updateState({ focusSessions: nextSessions });
          void focusDbService.saveFocusSession(newSession, user?.id || "guest").catch(() => {});
        }
        return;
      }

      if (action.type === "set_custom_focus" && action.durationMinutes > 0) {
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem("focusforge_custom_focus_minutes", String(action.durationMinutes));
          } catch {}
          window.dispatchEvent(
            new CustomEvent("focusforge:custom_focus_updated", {
              detail: { minutes: action.durationMinutes },
            })
          );
        }
      }
    },
    [addTask, endFocusSession, startFocusSession, state.lang, updateState, updateTask, user?.id]
  );

  const drainActions = useCallback(async () => {
    if (!isAndroid) return;
    const actions = await notchBridge.drainPendingActions();
    for (const action of actions) {
      applyPendingAction(action);
    }
  }, [applyPendingAction, isAndroid]);

  // A4: Idempotently ingest finished replies from native Android Notch encrypted inbox into Dexie + E2EE sync
  const drainAiInbox = useCallback(async () => {
    if (!isAndroid) return;
    const activeOwner = userIdRef.current || getOrCreateGuestId();
    const items = await notchBridge.drainAiInbox();
    if (!items.length) return;

    let lastConvId: string | null = null;
    for (const item of items) {
      if (!item?.assistantMessageId || !item?.userId) continue;
      if (item.userId !== activeOwner) continue;
      if (ingestedInboxIdsRef.current.has(item.assistantMessageId)) {
        await notchBridge.ackAiInbox(item.assistantMessageId);
        continue;
      }
      ingestedInboxIdsRef.current.add(item.assistantMessageId);
      const convId = item.conversationId || item.assistantMessageId;
      lastConvId = convId;
      const createdAt = item.createdAt ? new Date(item.createdAt) : new Date();
      try {
        await saveConversationLocal({
          userId: userIdRef.current,
          conversationId: convId,
          title: (item.userText || "Glory AI").trim().slice(0, 48),
          titleSource: "fallback",
          createdAt: createdAt.toISOString(),
          updatedAt: createdAt.toISOString(),
        });
        if (item.clientMessageId && item.userText?.trim()) {
          await saveMessageLocal({
            userId: userIdRef.current,
            conversationId: convId,
            message: {
              id: item.clientMessageId,
              role: "user",
              content: item.userText.trim(),
              createdAt,
            },
            source: "local",
          });
        }
        await saveMessageLocal({
          userId: userIdRef.current,
          conversationId: convId,
          message: {
            id: item.assistantMessageId,
            role: "assistant",
            content: item.assistantText || "",
            createdAt: new Date(createdAt.getTime() + 1),
          },
          source: "gemini",
        });
        await notchBridge.ackAiInbox(item.assistantMessageId);
      } catch {
        ingestedInboxIdsRef.current.delete(item.assistantMessageId);
      }
    }
    if (lastConvId && gloryAgentRef.current.activeSessionId === lastConvId) {
      void gloryAgentRef.current.selectSession(lastConvId);
    }
  }, [isAndroid]);

  const handleRouteFromNotch = useCallback(
    (route: string | null) => {
      if (!route) return;
      if (route === "settings_notch") {
        if (typeof window !== "undefined") {
          try {
            sessionStorage.setItem(
              "focentia_settings_open_detail",
              JSON.stringify({ group: "preferences", subItem: "notch" })
            );
          } catch {}
          window.dispatchEvent(
            new CustomEvent("focentia:open_settings_detail", {
              detail: { group: "preferences", subItem: "notch" },
            })
          );
        }
        navigateTo("settings");
        return;
      }
      if (route === "planner_add") {
        if (typeof window !== "undefined") {
          try {
            sessionStorage.setItem("focusforge_planner_open_add", "true");
          } catch {}
          window.dispatchEvent(new CustomEvent("focusforge:open_planner_add"));
        }
        navigateTo("planner");
        return;
      }
      if (route === "blocker") {
        if (typeof window !== "undefined") {
          try {
            sessionStorage.setItem("focusforge_focus_open_blocker", "true");
          } catch {}
          window.dispatchEvent(new CustomEvent("focusforge:open_blocker"));
        }
        navigateTo("focus");
        return;
      }
      if (route === "focus_custom" || route === "focus") {
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem("focusforge_focus_initial_tab", "focus");
          } catch {}
          window.dispatchEvent(new CustomEvent("focusforge:open_focus_tab", { detail: { tab: "focus" } }));
        }
        navigateTo("focus");
        return;
      }
      if (route === "focus_timer") {
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem("focusforge_focus_initial_tab", "timer");
          } catch {}
          window.dispatchEvent(new CustomEvent("focusforge:open_focus_tab", { detail: { tab: "timer" } }));
        }
        navigateTo("focus");
        return;
      }
      if (route.startsWith("ai-agent?pick=")) {
        const pickKind = route.split("=")[1]?.trim();
        if (typeof window !== "undefined" && pickKind) {
          window.dispatchEvent(
            new CustomEvent("focusforge:glory_open_picker", { detail: { kind: pickKind } })
          );
        }
        navigateTo("ai-agent");
        return;
      }
      const directRoutes = new Set([
        "planner",
        "focus",
        "tasks",
        "mind",
        "diary",
        "learning",
        "ai-agent",
        "today",
      ]);
      if (directRoutes.has(route)) {
        navigateTo(route);
      }
    },
    [navigateTo]
  );

  useEffect(() => {
    pushTasksSnapshot();
  }, [state.tasks, pushTasksSnapshot]);

  useEffect(() => {
    pushHistorySnapshot();
  }, [state.focusSessions, pushHistorySnapshot]);

  // Keep native Android Screen Share privacy guard synced with current route (blocks Diary)
  useEffect(() => {
    if (!isAndroid) return;
    void notchBridge.setActiveAppRoute(state.activePage || "");
  }, [isAndroid, state.activePage]);

  // Sync resolved Light/Dark theme, accent & language immediately
  useEffect(() => {
    if (!isAndroid) return;
    const pushTheme = () => {
      const lang: "en" | "bn" = state.lang === "bn" ? "bn" : "en";
      const themeMode = resolveEffectiveThemeMode(state.theme?.mode);
      const accent = readLiveAccentHex(state.theme?.mode);
      void notchBridge.setThemeAndLang(accent, lang, themeMode);
    };
    pushTheme();

    if (state.theme?.mode === "system" && typeof window !== "undefined" && window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", pushTheme);
      return () => mq.removeEventListener("change", pushTheme);
    }
  }, [isAndroid, state.lang, state.theme?.mode, state.theme?.accent]);

  // Midnight day rollover check
  useEffect(() => {
    if (!isAndroid) return;
    const id = setInterval(() => {
      const today = getLocalDateString();
      if (today !== lastDateRef.current) {
        lastDateRef.current = today;
        pushTasksSnapshot();
      }
    }, 60_000);
    return () => clearInterval(id);
  }, [isAndroid, pushTasksSnapshot]);

  // Drain pending actions & handle deep-link routes on launch, resume, and live events
  useEffect(() => {
    if (!isAndroid) return;
    let disposed = false;

    const syncOnActive = async () => {
      await drainActions();
      await drainAiInbox();
      const pendingRoute = await notchBridge.consumePendingRoute();
      if (!disposed && pendingRoute) {
        handleRouteFromNotch(pendingRoute);
      }
    };

    void syncOnActive();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void syncOnActive();
      }
    };
    window.addEventListener("focus", onVisibility);
    document.addEventListener("visibilitychange", onVisibility);

    const actionSub = notchBridge.addActionListener(() => {
      void drainActions();
    });
    const inboxSub = notchBridge.addAiInboxListener(() => {
      void drainAiInbox();
    });
    const routeSub = notchBridge.addRouteListener((payload) => {
      if (payload?.route) {
        void notchBridge.consumePendingRoute();
        handleRouteFromNotch(payload.route);
      }
    });
    // Native Notch now owns its own single job execution; only listen to stop requests cleanly.
    const aiStopSub = notchBridge.addAiStopListener(() => {
      gloryAgentRef.current.stopGeneration();
    });

    return () => {
      disposed = true;
      window.removeEventListener("focus", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
      void actionSub.then((h) => h?.remove());
      void inboxSub.then((h) => h?.remove());
      void routeSub.then((h) => h?.remove());
      void aiStopSub.then((h) => h?.remove());
    };
  }, [drainActions, drainAiInbox, handleRouteFromNotch, isAndroid]);

  // Keep encrypted Android Notch AI Auth & live token refreshed per ownerId
  useEffect(() => {
    if (!isAndroid) return;
    let active = true;
    const pushAuthToken = async (explicitToken?: string) => {
      let token = explicitToken || "";
      if (!token) {
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          token = session?.access_token || "";
        } catch {}
      }
      if (!active) return;
      const base = resolveApiUrl("/api/glory/chat").replace(/\/api\/glory\/chat$/, "");
      const owner = user?.id || getOrCreateGuestId();
      void notchBridge.setAiAuthContext({
        authToken: token,
        guestId: getOrCreateGuestId(),
        apiBaseUrl: base,
        appLang: state.lang === "bn" ? "bn" : "en",
        userId: owner,
      });
    };
    void pushAuthToken();

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED" || event === "SIGNED_IN" || event === "USER_UPDATED") {
        void pushAuthToken(session?.access_token || "");
      } else if (event === "SIGNED_OUT") {
        void notchBridge.clearUserData();
      }
    });

    return () => {
      active = false;
      authListener?.subscription?.unsubscribe();
    };
  }, [isAndroid, user?.id, state.lang]);

  useEffect(() => {
    if (!isAndroid) return;
    const trimmedMsgs = gloryAgent.messages.slice(-24).map((m) => ({
      id: m.id,
      role: (m.role === "user" ? "user" : "assistant") as "user" | "assistant",
      content: typeof m.content === "string" ? m.content : "",
    }));
    const currentStep =
      gloryAgent.toolSteps.length > 0
        ? gloryAgent.toolSteps[gloryAgent.toolSteps.length - 1]
        : "";
    const statusText = backgroundStatus.active
      ? backgroundStatus.statusText
      : currentStep ||
        (gloryAgent.isTyping && gloryAgent.streamingText
          ? state.lang === "bn"
            ? "উত্তর লিখছি…"
            : "Writing…"
          : gloryAgent.gloryPhase === "reading"
            ? state.lang === "bn"
              ? "পড়ছি…"
              : "Reading…"
            : gloryAgent.gloryPhase === "acting"
              ? state.lang === "bn"
                ? "কাজ করছি…"
                : "Working…"
              : gloryAgent.isThinking
                ? state.lang === "bn"
                  ? "ভাবছি…"
                  : "Thinking…"
                : "");

    let assistantName = "Glory";
    try {
      if (typeof window !== "undefined") {
        const rawPrefs = localStorage.getItem("focentia_glory_assistant_prefs_v1");
        if (rawPrefs) {
          const parsed = JSON.parse(rawPrefs);
          if (parsed?.assistantCharacter === "figi") assistantName = "Figi";
        }
      }
    } catch {}

    const recentChats = (gloryAgent.sessions || [])
      .filter((s) => Boolean(s && s.id))
      .slice(0, 12)
      .map((s) => ({
        id: s.id,
        title: (s.title || "").trim() || "Chat",
        updatedAt: s.updated_at ? Date.parse(s.updated_at) || 0 : 0,
        messages: s.id === gloryAgent.activeSessionId ? trimmedMsgs.slice(-12) : [],
      }));

    void notchBridge.setAiSnapshot({
      sessionId: gloryAgent.activeSessionId || "",
      greeting: greetingText,
      streamingText: gloryAgent.streamingText || "",
      isThinking: gloryAgent.isThinking,
      isTyping: gloryAgent.isTyping,
      statusText,
      errorText: gloryAgent.error || "",
      isLimitExhausted,
      doneReady: backgroundStatus.doneReady,
      assistantName,
      messages: trimmedMsgs,
      recentChats,
    });
  }, [
    isAndroid,
    gloryAgent.activeSessionId,
    gloryAgent.sessions,
    gloryAgent.messages,
    gloryAgent.streamingText,
    gloryAgent.isThinking,
    gloryAgent.isTyping,
    gloryAgent.gloryPhase,
    gloryAgent.toolSteps,
    gloryAgent.error,
    isLimitExhausted,
    greetingText,
    backgroundStatus.active,
    backgroundStatus.doneReady,
    backgroundStatus.statusText,
    state.lang,
  ]);

  // In-app "looking at you" gaze: gently look down while typing or scrolling inside Focentia
  useEffect(() => {
    if (!isAndroid || typeof window === "undefined") return;
    let isInputFocused = false;
    let isScrolling = false;
    let lastSent: "down" | "neutral" = "neutral";
    let scrollIdleTimer: ReturnType<typeof setTimeout> | null = null;

    const pushGaze = () => {
      const next: "down" | "neutral" = isInputFocused || isScrolling ? "down" : "neutral";
      if (next !== lastSent) {
        lastSent = next;
        void notchBridge.setGazeHint(next);
      }
    };

    const isEditableTarget = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
    };

    const onFocusIn = (ev: FocusEvent) => {
      if (isEditableTarget(ev.target)) {
        isInputFocused = true;
        pushGaze();
      }
    };

    const onFocusOut = () => {
      const active = document.activeElement;
      isInputFocused = isEditableTarget(active);
      pushGaze();
    };

    const onScroll = () => {
      isScrolling = true;
      pushGaze();
      if (scrollIdleTimer) clearTimeout(scrollIdleTimer);
      scrollIdleTimer = setTimeout(() => {
        isScrolling = false;
        pushGaze();
      }, 1200);
    };

    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });

    return () => {
      if (scrollIdleTimer) clearTimeout(scrollIdleTimer);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      window.removeEventListener("scroll", onScroll, true);
      if (lastSent !== "neutral") {
        void notchBridge.setGazeHint("neutral");
      }
    };
  }, [isAndroid]);

  return null;
}

export default NotchSyncController;
