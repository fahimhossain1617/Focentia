"use client";

import { useCallback, useEffect, useRef } from "react";
import { useAppContext } from "@/context/AppContext";
import { getLocalDateString, getTodayTasks } from "@/services/taskService";
import {
  isAndroidNotchSupported,
  notchBridge,
  readLiveAccentHex,
  resolveEffectiveThemeMode,
} from "./notchBridge";
import type { NotchActionItem, NotchTaskItem } from "./types";

/**
 * Headless bridge keeping Android Notch V2 synchronized with today's tasks,
 * Light/Dark theme + accent + language, pending native actions (add_task, tick_task,
 * focus start/done), and all Quick Access deep-link routes.
 */
export function NotchSyncController() {
  const {
    state,
    addTask,
    updateTask,
    startFocusSession,
    endFocusSession,
    navigateTo,
  } = useAppContext();

  const isAndroid = isAndroidNotchSupported();
  const tasksRef = useRef(state.tasks);
  tasksRef.current = state.tasks;

  const processedActionIdsRef = useRef<Set<string>>(new Set());
  const nativeSessionMapRef = useRef<Map<string, string>>(new Map());
  const lastDateRef = useRef<string>(getLocalDateString());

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
        if (mappedId) {
          endFocusSession(mappedId, durationMins, true, action.elapsedSeconds);
          if (action.sessionId) nativeSessionMapRef.current.delete(action.sessionId);
        } else if (action.elapsedSeconds >= 10) {
          const sid = startFocusSession(
            action.taskTitle || (state.lang === "bn" ? "ফোকাস সেশন" : "Focus Session"),
            "",
            undefined,
            Math.max(1, Math.round(action.elapsedSeconds / 60))
          );
          endFocusSession(sid, durationMins, true, action.elapsedSeconds);
        }
      }
    },
    [addTask, endFocusSession, startFocusSession, state.lang, updateTask]
  );

  const drainActions = useCallback(async () => {
    if (!isAndroid) return;
    const actions = await notchBridge.drainPendingActions();
    for (const action of actions) {
      applyPendingAction(action);
    }
  }, [applyPendingAction, isAndroid]);

  const handleRouteFromNotch = useCallback(
    (route: string | null) => {
      if (!route) return;
      if (route === "settings_notch") {
        if (typeof window !== "undefined") {
          window.history.pushState(
            { page: "settings", subView: "settings-detail", group: "preferences", subItem: "notch" },
            "",
            "#settings/preferences/notch"
          );
          window.dispatchEvent(new PopStateEvent("popstate"));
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
    const routeSub = notchBridge.addRouteListener((payload) => {
      if (payload?.route) {
        void notchBridge.consumePendingRoute();
        handleRouteFromNotch(payload.route);
      }
    });

    return () => {
      disposed = true;
      window.removeEventListener("focus", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
      void actionSub.then((h) => h?.remove());
      void routeSub.then((h) => h?.remove());
    };
  }, [drainActions, handleRouteFromNotch, isAndroid]);

  return null;
}

export default NotchSyncController;
