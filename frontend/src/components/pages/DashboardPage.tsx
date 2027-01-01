"use client";

import { useMemo, useState, useLayoutEffect, useRef, useEffect, useCallback, type ReactNode } from "react";
import {
  Check,
  Clock,
  MoreVertical,
  Plus,
  Code2,
  Terminal,
  BookOpen,
  Palette,
  Globe,
  Moon,
  Sun,
  Bell,
  ChevronRight,
  Folder,
  FileText,
  Shield,
  ArrowRight,
  X,
} from "lucide-react";

import { useAppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { getOrCreateGuestId } from "../../lib/guestId";
import { useNotificationCenter } from "../../hooks/useNotificationCenter";
import { getLocalDateString } from "../../services/taskService";
import { syncService } from "../../services/syncService";
import { onboardingStorage } from "../../services/onboardingStorage";
import { appBlocker, isAppBlockerSupported } from "../../lib/native/appBlocker";
import {
  isAndroidAppOrDevPreview,
  isDevAndroidPreviewActive,
  isNativeAndroidApp,
} from "../../lib/platform";
import "../flow/focentiaFlow.css";
import { studyPagesService } from "../../features/study-pages/studyPagesService";
import type { StudyNoteRecord } from "../../features/study-pages/types";
import { formatTimeRange } from "../../utils/timeUtils";
import { toggleThemeWithCircularTransition } from "../../utils/themeTransition";
import { resolveIsLightTheme } from "../../utils/resolveTheme";
import { DashboardSkeleton } from "../ui/skeleton";
import GloryCheckIcon from "../ui/GloryCheckIcon";
import CalendarWidget from "../ui/CalendarWidget";
import PerformanceCard from "../dashboard/PerformanceCard";
import {
  formatDurationMinutes,
  formatTasksCardTitle,
  toBanglaDigits,
} from "../../lib/performance";
import styles from "../dashboard/home-dashboard.module.css";

interface TaskItem {
  id: string;
  taskId?: number;
  name: string;
  completed: boolean;
  time?: string;
  targetDate?: string;
  sourceType?: "routine" | "custom";
}

interface SkillDisplay {
  id: string;
  name: string;
  totalTimeFormatted: string;
  icon: typeof Code2;
}

function extractShortNickname(rawInput: string | undefined | null, lang?: string): string {
  const fallback = lang === "bn" ? "চ্যাম্পিয়ন" : "Champion";
  if (!rawInput) return fallback;

  const trimmed = rawInput.trim();
  if (!trimmed) return fallback;

  let chosen = trimmed.includes("@")
    ? trimmed
        .split("@")[0]
        .replace(/[._-]+/g, " ")
        .replace(/\d+$/, "")
        .trim()
    : trimmed.replace(/\s+/g, " ");

  if (!chosen) return fallback;

  if (/^[a-z]/.test(chosen)) {
    chosen = chosen.charAt(0).toUpperCase() + chosen.slice(1);
  }

  return chosen || fallback;
}

function greetingText(rawName: string, lang?: string) {
  const hour = new Date().getHours();
  const nickname = extractShortNickname(rawName, lang);
  if (lang === "bn") {
    let timeGreeting = "শুভ সন্ধ্যা";
    if (hour >= 4 && hour < 12) timeGreeting = "শুভ সকাল";
    else if (hour >= 12 && hour < 17) timeGreeting = "শুভ দুপুর";
    else if (hour >= 17 && hour < 21) timeGreeting = "শুভ সন্ধ্যা";
    else timeGreeting = "শুভ রাত্রি";
    return `${timeGreeting}, ${nickname}`;
  }
  let timeGreeting = "Good Evening";
  if (hour >= 4 && hour < 12) timeGreeting = "Good Morning";
  else if (hour >= 12 && hour < 17) timeGreeting = "Good Afternoon";
  else if (hour >= 17 && hour < 21) timeGreeting = "Good Evening";
  else timeGreeting = "Good Night";

  return `${timeGreeting}, ${nickname}`;
}

interface HomeListCardProps {
  title: string;
  subtitle: string;
  addTitle: string;
  onAdd: () => void;
  children: ReactNode;
}

function HomeListCard({ title, subtitle, addTitle, onAdd, children }: HomeListCardProps) {
  return (
    <section className={styles.card}>
      <div>
        <div className="flex items-start justify-between gap-3 pb-3">
          <div className="min-w-0">
            <h2 className="text-[16px] md:text-[17px] font-semibold text-[var(--text)] tracking-tight">
              {title}
            </h2>
            <p className="text-[13px] text-[var(--text-muted)] mt-0.5 font-normal">
              {subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onAdd}
            className="w-11 h-11 -mr-2 -mt-2 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer shrink-0"
            title={addTitle}
            aria-label={addTitle}
          >
            <Plus size={20} strokeWidth={2.2} />
          </button>
        </div>
        <div className="mt-1 space-y-2">{children}</div>
      </div>
    </section>
  );
}

export default function DashboardPage() {
  const { state, updateState, navigateTo, updateTask, isLoaded } = useAppContext();
  const { user } = useAuth();
  const lang: "en" | "bn" = state.lang === "bn" ? "bn" : "en";
  const today = getLocalDateString();

  const isLight = resolveIsLightTheme(state.theme?.mode);
  const toggleTheme = (e?: React.MouseEvent<HTMLElement>) => {
    const newMode = isLight ? "dark" : "light";
    toggleThemeWithCircularTransition(
      e,
      () => {
        updateState({
          theme: {
            ...state.theme,
            mode: newMode,
          },
        });
      },
      newMode
    );
  };

  // Resets to Today whenever Home opens fresh; kept while user stays on Home.
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const { hasUnread } = useNotificationCenter();

  const userName = useMemo(() => {
    const raw =
      user?.displayName?.trim() ||
      user?.fullName?.trim() ||
      user?.identifier?.split("@")[0]?.trim() ||
      "";
    if (raw) return raw;
    if (typeof window !== "undefined") {
      try {
        const guestRaw = localStorage.getItem("focusforge_guest_profile");
        if (guestRaw) {
          const guest = JSON.parse(guestRaw) as { displayName?: string; fullName?: string };
          const guestName = (guest.displayName || guest.fullName || "").trim();
          if (guestName && guestName.toLowerCase() !== "guest" && guestName.toLowerCase() !== "guest explorer") {
            return guestName;
          }
        }
      } catch {}
      const onbName = onboardingStorage.getLocalState()?.userName?.trim();
      if (onbName) return onbName;
    }
    return lang === "bn" ? "চ্যাম্পিয়ন" : "Champion";
  }, [user, lang]);

  const [showAndroidPermCard, setShowAndroidPermCard] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      if (localStorage.getItem(getHomePermDismissedKey()) === "true") return false;
      return localStorage.getItem("focentia_android_perm_banner_v1") === "true";
    } catch {
      return false;
    }
  });
  const [webNotifPermission, setWebNotifPermission] = useState<NotificationPermission | "unsupported">("granted");
  const [showNotifBlockedHint, setShowNotifBlockedHint] = useState(false);

  // Desktop / Web browser native notification permission:
  // Request native browser popup ONCE on first visit (never show custom modal on desktop).
  useEffect(() => {
    if (typeof window === "undefined" || isNativeAndroidApp()) return;
    if (typeof Notification === "undefined") {
      setWebNotifPermission("unsupported");
      return;
    }
    const syncPerm = () => {
      const perm = Notification.permission;
      setWebNotifPermission(perm);
      if (perm === "granted") {
        setShowNotifBlockedHint(false);
      }
    };
    syncPerm();

    const askedKey = "focentia_web_notif_asked_once_v1";
    if (Notification.permission === "default" && !localStorage.getItem(askedKey)) {
      try {
        localStorage.setItem(askedKey, "true");
      } catch {}
      try {
        const res = Notification.requestPermission();
        if (res && typeof res.then === "function") {
          void res.then(() => syncPerm()).catch(() => {});
        }
      } catch {}
    }

    const onVisible = () => {
      if (document.visibilityState === "visible") syncPerm();
    };
    window.addEventListener("focus", syncPerm);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", syncPerm);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Android App (or dev preview) Permission Card visibility:
  // Re-checks REAL permission status every time the app returns to foreground,
  // and stays closed permanently once dismissed via the X button (owner-scoped).
  const getHomePermDismissedKey = useCallback(() => {
    const ownerId = user?.id || getOrCreateGuestId();
    return `focentia_home_perm_card_dismissed::${ownerId}`;
  }, [user?.id]);

  const handleDismissAndroidPermCard = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      try {
        localStorage.setItem(getHomePermDismissedKey(), "true");
        localStorage.setItem("focentia_android_perm_banner_v1", "false");
      } catch {}
      setShowAndroidPermCard(false);
    },
    [getHomePermDismissedKey]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    let active = true;

    const isDismissed = () => {
      try {
        return localStorage.getItem(getHomePermDismissedKey()) === "true";
      } catch {
        return false;
      }
    };

    const persistPermBanner = (show: boolean) => {
      setShowAndroidPermCard(show);
      try {
        localStorage.setItem("focentia_android_perm_banner_v1", show ? "true" : "false");
      } catch {}
    };

    const evaluateAndroidPermissions = () => {
      if (!isAndroidAppOrDevPreview() || isDismissed()) {
        persistPermBanner(false);
        return;
      }

      if (isAppBlockerSupported()) {
        void appBlocker.getPermissionStatus().then((status) => {
          if (!active) return;
          if (isDismissed()) {
            persistPermBanner(false);
            return;
          }
          const allCoreOn =
            Boolean(status.notifications) &&
            Boolean(status.usageAccess) &&
            Boolean(status.overlay) &&
            Boolean(status.batteryOptimizationIgnored);
          persistPermBanner(!allCoreOn);
        });
      } else if (isDevAndroidPreviewActive()) {
        // Localhost development preview of Android Permission Card
        try {
          const previewDone = localStorage.getItem("focentia_dev_preview_perms_all_on") === "true";
          persistPermBanner(!previewDone && !isDismissed());
        } catch {
          persistPermBanner(!isDismissed());
        }
      } else {
        persistPermBanner(false);
      }
    };

    evaluateAndroidPermissions();

    const onVisible = () => {
      if (document.visibilityState === "visible") evaluateAndroidPermissions();
    };
    window.addEventListener("focus", evaluateAndroidPermissions);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focentia:perm_notice_acked", evaluateAndroidPermissions);

    let permHandle: { remove: () => Promise<void> } | null = null;
    if (isAppBlockerSupported()) {
      void appBlocker.addPermissionListener((status) => {
        if (!active) return;
        if (isDismissed()) {
          setShowAndroidPermCard(false);
          return;
        }
        const allCoreOn =
          Boolean(status.notifications) &&
          Boolean(status.usageAccess) &&
          Boolean(status.overlay) &&
          Boolean(status.batteryOptimizationIgnored);
        setShowAndroidPermCard(!allCoreOn);
      }).then((h) => {
        permHandle = h;
      });
    }

    return () => {
      active = false;
      window.removeEventListener("focus", evaluateAndroidPermissions);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focentia:perm_notice_acked", evaluateAndroidPermissions);
      if (permHandle) void permHandle.remove().catch(() => {});
    };
  }, [user?.id, state.activePage, getHomePermDismissedKey]);

  const handleDesktopBellClick = async () => {
    if (!isNativeAndroidApp() && typeof Notification !== "undefined") {
      const current = Notification.permission;
      setWebNotifPermission(current);
      if (current === "default") {
        try {
          const result = await Notification.requestPermission();
          setWebNotifPermission(result);
          if (result === "denied") {
            setShowNotifBlockedHint(true);
            return;
          }
          if (result === "granted") {
            setShowNotifBlockedHint(false);
          }
        } catch {}
      } else if (current === "denied") {
        setShowNotifBlockedHint((prev) => !prev);
        return;
      }
    }
    navigateTo("notifications");
  };

  const formatTaskTimeRange = (t: any): string => {
    const correspondingBlock = (state.timeBlocks || []).find(
      (b) =>
        (t.id && String(b.taskId) === String(t.id)) ||
        (b.date === (t.targetDate || t.date) && b.label === (t.name || t.title))
    );

    const start = t.time || correspondingBlock?.startTime || (t.reminderTime ? t.reminderTime : "");
    const end = t.endTime || correspondingBlock?.endTime || "";

    return formatTimeRange(start, end);
  };

  const tasksList: TaskItem[] = useMemo(() => {
    const realDayTasks = (state.tasks || []).filter(
      (task) => task.targetDate === selectedDate || task.date === selectedDate
    );
    return realDayTasks.map((t) => ({
      id: `task-${t.id}`,
      taskId: t.id,
      name: t.name || t.title || (lang === "bn" ? "শিরোনামহীন কাজ" : "Untitled Task"),
      completed: Boolean(t.completed || t.status === "completed"),
      time: formatTaskTimeRange(t),
      targetDate: t.targetDate || t.date || selectedDate,
      sourceType: t.sourceType || "custom",
    }));
  }, [state.tasks, state.timeBlocks, selectedDate, lang]);

  const completedCount = tasksList.filter((t) => t.completed).length;
  const pendingCount = tasksList.length - completedCount;
  const tasksTitle = formatTasksCardTitle(selectedDate, today, lang);

  const parseLocalKey = (key: string): Date => {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  };

  // Calendar popup "New Event": open the Planner on the chosen date with its drawer open.
  const handleAddEventFromCalendar = () => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem("focusforge_planner_selected_date", selectedDate);
      sessionStorage.setItem("focusforge_planner_open_drawer", "true");
      window.dispatchEvent(
        new CustomEvent("focusforge:open_planner_date", {
          detail: { date: selectedDate, openDrawer: true },
        })
      );
    }
    navigateTo("planner");
  };

  const handleToggleTask = (item: TaskItem) => {
    if (item.taskId !== undefined) {
      const nextCompleted = !item.completed;
      updateTask(item.taskId, {
        completed: nextCompleted,
        status: nextCompleted ? "completed" : "not_started",
      });
    }
  };

  const handleOpenTaskInPlanner = (item: TaskItem, e: React.MouseEvent) => {
    e.stopPropagation();
    const targetDate = item.targetDate || selectedDate;
    if (typeof window !== "undefined") {
      sessionStorage.setItem("focusforge_planner_selected_date", targetDate);
      sessionStorage.setItem("focusforge_planner_open_drawer", "true");
      window.dispatchEvent(
        new CustomEvent("focusforge:open_planner_date", {
          detail: { date: targetDate, openDrawer: true, taskId: item.taskId },
        })
      );
    }
    navigateTo("planner");
  };

  // Time Log active topics (unchanged in content)
  const skillsList: SkillDisplay[] = useMemo(() => {
    if (state.learningFolders && state.learningFolders.length > 0) {
      const icons = [Code2, Terminal, BookOpen, Palette, Globe];
      const activeFolders = (state.learningFolders || []).filter((folder) => folder && !folder.completed);

      return activeFolders.map((folder, idx) => {
        const logs = (state.learningLogs || []).filter((l) => l && l.folderId === folder.id);
        const totalMinutes = logs.reduce(
          (acc, l) => acc + (l?.watchMinutes || 0) + (l?.practiceMinutes || 0),
          0
        );
        return {
          id: folder.id,
          name: folder.name,
          totalTimeFormatted: formatDurationMinutes(totalMinutes, lang),
          icon: icons[idx % icons.length],
        };
      });
    }
    return [];
  }, [state.learningFolders, state.learningLogs, lang]);

  const dashboardNotes = useMemo(() => {
    return (state.notes || [])
      .filter((n) => n && n.showOnDashboard)
      .slice()
      .sort((a, b) => {
        const timeA = new Date(a?.createdAt || a?.updatedAt || 0).getTime();
        const timeB = new Date(b?.createdAt || b?.updatedAt || 0).getTime();
        if (timeA !== timeB) return timeA - timeB;
        return (a?.id || 0) - (b?.id || 0);
      });
  }, [state.notes]);

  const pdfUserId = user?.id ?? null;
  const [pdfNotes, setPdfNotes] = useState<StudyNoteRecord[]>(
    () => studyPagesService.getCachedAllNotes(pdfUserId) ?? []
  );
  const [pdfHasLoaded, setPdfHasLoaded] = useState<boolean>(
    () => studyPagesService.getCachedAllNotes(pdfUserId) !== null
  );

  const loadPdfNotes = useCallback(async () => {
    const cached = studyPagesService.getCachedAllNotes(pdfUserId);
    if (cached) {
      setPdfNotes(cached);
      setPdfHasLoaded(true);
    }
    const list = await studyPagesService.listAllNotes(pdfUserId);
    setPdfNotes(list);
    setPdfHasLoaded(true);
  }, [pdfUserId]);

  useEffect(() => {
    void loadPdfNotes();
  }, [loadPdfNotes]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStudyNotesChanged = () => {
      void loadPdfNotes();
    };
    window.addEventListener("focusforge:study_notes_changed", onStudyNotesChanged);
    const unsubPull = syncService.onPull((pulledCount) => {
      if (pulledCount > 0) {
        void loadPdfNotes();
      }
    });
    return () => {
      window.removeEventListener("focusforge:study_notes_changed", onStudyNotesChanged);
      unsubPull();
    };
  }, [loadPdfNotes]);

  const latestFivePdfs = useMemo(() => pdfNotes.slice(0, 5), [pdfNotes]);

  const fullGreeting = greetingText(userName, lang);
  const greetingRef = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    const el = greetingRef.current;
    if (!el) return;

    let cancelled = false;

    const fitGreeting = () => {
      if (cancelled) return;
      el.style.removeProperty("--greeting-font-size");
      const available = el.clientWidth;
      if (available <= 0) return;
      if (el.scrollWidth <= available) return;

      const computed = Number.parseFloat(window.getComputedStyle(el).fontSize) || 25;
      const minSize = 14;
      let nextSize = Math.max(
        minSize,
        Math.floor(computed * (available / el.scrollWidth) * 2) / 2
      );
      el.style.setProperty("--greeting-font-size", `${nextSize}px`);

      let guard = 0;
      while (el.scrollWidth > el.clientWidth && nextSize > minSize && guard < 40) {
        nextSize = Math.max(minSize, nextSize - 0.5);
        el.style.setProperty("--greeting-font-size", `${nextSize}px`);
        guard++;
      }
    };

    fitGreeting();

    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fitGreeting) : null;
    observer?.observe(el);
    window.addEventListener("resize", fitGreeting);
    window.visualViewport?.addEventListener("resize", fitGreeting);
    document.fonts?.ready?.then(fitGreeting).catch(() => {});

    return () => {
      cancelled = true;
      observer?.disconnect();
      window.removeEventListener("resize", fitGreeting);
      window.visualViewport?.removeEventListener("resize", fitGreeting);
    };
  }, [fullGreeting, isLoaded]);

  if (!isLoaded) {
    return <DashboardSkeleton />;
  }

  const displayShortName = extractShortNickname(userName, lang);
  const showBellDot =
    hasUnread || (!isNativeAndroidApp() && webNotifPermission !== "granted" && webNotifPermission !== "unsupported");

  return (
    <main className={styles.homeShell}>
      {/* Android-only compact navy Permission Card — persisted initial state prevents post-render jump */}
      {showAndroidPermCard && (
        <section
          aria-label="Finish setting up Focentia"
          data-testid="android-permission-card"
          onClick={() => navigateTo("permissions")}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              navigateTo("permissions");
            }
          }}
          style={{
            transition: "opacity 240ms ease-out, transform 240ms ease-out",
          }}
          className={`relative w-full rounded-2xl px-4 py-3.5 transition-colors cursor-pointer border shadow-none ${
            isLight
              ? "bg-[#223A5E] text-white border-[#223A5E] hover:bg-[#1C3151]"
              : "bg-[#132340] text-[#F5F7FA] border-[#1F3559] hover:bg-[#182C50]"
          }`}
        >
          <button
            type="button"
            onClick={handleDismissAndroidPermCard}
            aria-label="Close permission card"
            data-testid="android-permission-card-close"
            className="absolute top-2.5 right-2.5 inline-flex items-center justify-center w-7 h-7 rounded-full text-white/75 hover:text-white transition-colors cursor-pointer bg-transparent border-none shadow-none"
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>

          <div className="flex items-start gap-3 pr-7">
            <Shield
              size={20}
              strokeWidth={2}
              className={`shrink-0 mt-0.5 ${isLight ? "text-white" : "text-[#8AAEE0]"}`}
              aria-hidden="true"
            />

            <div className="min-w-0 flex-1">
              <div
                style={{ fontSize: "15px", fontWeight: 600, lineHeight: 1.3, color: "#FFFFFF" }}
              >
                Finish setting up Focentia
              </div>
              <p
                style={{ fontSize: "12.5px", lineHeight: 1.48, color: "rgba(255, 255, 255, 0.84)", marginTop: "3px" }}
              >
                Turn on a few permissions so Focentia can block distracting apps, keep your timer running and help you from the notch.
              </p>
              <div className="mt-2.5">
                <span
                  style={{
                    backgroundColor: isLight ? "#FFFFFF" : "#3A67B0",
                    color: isLight ? "#223A5E" : "#FFFFFF",
                    boxShadow: "none",
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-colors shadow-none"
                >
                  <span style={{ color: isLight ? "#223A5E" : "#FFFFFF" }}>Set permissions</span>
                  <ArrowRight size={13} strokeWidth={2.3} aria-hidden="true" />
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Clean Home Header — User Name + Theme Icon + Notification Bell (no Welcome line, no letter avatar) */}
      <header className="pt-0.5 px-0.5 flex items-center justify-between gap-2.5 min-h-[40px]">
        <h1
          ref={greetingRef}
          className="dashboard-greeting min-w-0 flex-1 text-foreground whitespace-nowrap truncate"
        >
          {displayShortName}
        </h1>
        <div className="hidden sm:flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={(e) => toggleTheme(e)}
            className="flex w-10 h-10 rounded-xl items-center justify-center transition-colors cursor-pointer bg-transparent border-none text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] outline-none"
            title={
              isLight
                ? lang === "bn"
                  ? "ডার্ক মোড চালু করুন"
                  : "Switch to dark mode"
                : lang === "bn"
                ? "লাইট মোড চালু করুন"
                : "Switch to light mode"
            }
            aria-label={
              isLight
                ? lang === "bn"
                  ? "ডার্ক মোড চালু করুন"
                  : "Switch to dark mode"
                : lang === "bn"
                ? "লাইট মোড চালু করুন"
                : "Switch to light mode"
            }
          >
            {isLight ? <Moon size={19} strokeWidth={2} /> : <Sun size={19} strokeWidth={2} />}
          </button>

          <button
            type="button"
            onClick={() => void handleDesktopBellClick()}
            className="relative flex w-10 h-10 rounded-xl items-center justify-center transition-colors cursor-pointer bg-transparent border-none text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] outline-none"
            title={
              !isNativeAndroidApp() && webNotifPermission !== "granted" && webNotifPermission !== "unsupported"
                ? "Enable browser notifications"
                : lang === "bn"
                ? "নোটিফিকেশন"
                : "Notifications"
            }
            aria-label={lang === "bn" ? "নোটিফিকেশন" : "Notifications"}
          >
            <Bell size={19} strokeWidth={2} />
            {showBellDot && (
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[var(--secondary)] pointer-events-none" />
            )}
          </button>
        </div>
      </header>

      {/* One short line when browser notifications are blocked */}
      {showNotifBlockedHint && !isNativeAndroidApp() && webNotifPermission === "denied" && (
        <p
          role="status"
          className="text-[12.5px] text-[var(--text-muted)] px-0.5 -mt-1"
        >
          Notifications are blocked in your browser. Click the site settings icon next to the address bar to allow them.
        </p>
      )}

      {/* Row 1 (Mobile: Tasks -> Notes & Files; Tablet/PC: 2-column side by side) */}
      <div className={styles.topGrid}>
        {/* 1. Today's Tasks Card (with compact 32px scrollable Date Capsule, hugs content) */}
        <section className={styles.card}>
          <div>
            <div className="relative flex items-start justify-between gap-2 pb-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0 min-h-[28px]">
                  <h2 className="text-[15px] md:text-[16px] font-semibold text-[var(--text)] tracking-tight leading-none truncate">
                    {tasksTitle}
                  </h2>
                  {/* Same calendar popup as the Planner's calendar icon */}
                  <CalendarWidget
                    anchorToParent
                    currentDate={parseLocalKey(selectedDate)}
                    selectedDateStr={selectedDate}
                    onDateSelect={(date) => setSelectedDate(getLocalDateString(date))}
                    onAddEvent={handleAddEventFromCalendar}
                  />
                </div>
                <p className="text-xs text-[var(--text-muted)] mt-1 font-normal tabular-nums">
                  {lang === "bn"
                    ? `${toBanglaDigits(tasksList.length)}টি কাজ | ${toBanglaDigits(completedCount)}টি সম্পন্ন | ${toBanglaDigits(pendingCount)}টি বাকি`
                    : `${tasksList.length} tasks | ${completedCount} completed | ${pendingCount} pending`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigateTo("planner")}
                className="text-[var(--text-muted)] hover:text-[var(--text)] transition-colors rounded-lg cursor-pointer shrink-0 w-7 h-7 flex items-center justify-center relative after:content-[''] after:absolute after:-inset-2 "
                title={lang === "bn" ? "প্ল্যানারে কাজ যোগ করুন" : "Add task in Planner"}
                aria-label={lang === "bn" ? "প্ল্যানারে কাজ যোগ করুন" : "Add task in Planner"}
              >
                <Plus size={18} strokeWidth={2.2} />
              </button>
            </div>

            {/* Task List */}
            <div className="space-y-2">
              {tasksList.length > 0 ? (
                tasksList.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => handleToggleTask(item)}
                    className="group flex items-center justify-between gap-2.5 py-2.5 px-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1 mr-1">
                      <GloryCheckIcon
                        checked={item.completed}
                        size={26}
                        onChange={(e) => {
                          e.stopPropagation();
                          handleToggleTask(item);
                        }}
                        ariaLabel={
                          lang === "bn"
                            ? item.completed
                              ? "কাজ অসম্পূর্ণ হিসেবে চিহ্নিত করুন"
                              : "কাজ সম্পন্ন হিসেবে চিহ্নিত করুন"
                            : `Mark task ${item.completed ? "pending" : "done"}`
                        }
                      />
                      <span
                        className={`text-[13px] font-medium leading-snug break-words line-clamp-2 transition-colors ${
                          item.completed
                            ? "text-[var(--text-muted)] line-through opacity-75"
                            : "text-[var(--text)]"
                        }`}
                        title={item.name}
                      >
                        {item.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.time && (
                        <span className="text-[12px] text-[var(--text-muted)] font-mono tabular-nums whitespace-nowrap mr-0.5">
                          {item.time}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => handleOpenTaskInPlanner(item, e)}
                        className="ff-glass-icon-btn w-8 h-8 shrink-0"
                        title={lang === "bn" ? "প্ল্যানারে খুলুন" : "Open in Planner"}
                        aria-label={lang === "bn" ? "প্ল্যানারে খুলুন" : "Open in Planner"}
                      >
                        <MoreVertical size={15} />
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-4 px-2 text-center text-[var(--text-muted)] text-[13px] flex flex-col items-center justify-center gap-1.5 max-h-[72px]">
                  <Check size={20} className="text-[var(--text-muted)] opacity-75" />
                  <span>
                    {lang === "bn"
                      ? "এই দিনের জন্য কোনো কাজ রেকর্ড করা হয়নি"
                      : "No tasks recorded for this day"}
                  </span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 2. PDF Files Card (directly after Today's Tasks) */}
        <HomeListCard
          title={lang === "bn" ? "PDF ফাইলস" : "PDF Files"}
          subtitle={
            lang === "bn"
              ? "সেভ করা পিডিএফগুলো দ্রুত খুলুন"
              : "Quick access to your saved PDFs"
          }
          addTitle={lang === "bn" ? "নতুন PDF তৈরি করুন" : "Create new PDF"}
          onAdd={() => {
            if (typeof window !== "undefined") {
              sessionStorage.setItem("focusforge_pdf_open_create", "true");
              window.dispatchEvent(new CustomEvent("focusforge:open_pdf_create"));
            }
            navigateTo("pdf");
          }}
        >
          {!pdfHasLoaded ? null : latestFivePdfs.length > 0 ? (
            <>
              {latestFivePdfs.map((pdf) => {
                const titleText =
                  pdf.title || (lang === "bn" ? "শিরোনামহীন PDF" : "Untitled PDF");
                return (
                  <div
                    key={pdf.id}
                    onClick={() => {
                      if (typeof window !== "undefined") {
                        sessionStorage.setItem("focusforge_pdf_open_note", pdf.id);
                        window.dispatchEvent(
                          new CustomEvent("focusforge:open_pdf_note", {
                            detail: { noteId: pdf.id },
                          })
                        );
                      }
                      navigateTo("pdf");
                    }}
                    className="flex items-center gap-2.5 py-2.5 px-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] transition-colors cursor-pointer"
                  >
                    <FileText size={16} className="text-[var(--secondary-ink)] shrink-0" />
                    <span
                      className="text-[13px] font-medium text-[var(--text)] truncate flex-1"
                      title={titleText}
                    >
                      {titleText}
                    </span>
                  </div>
                );
              })}
              {pdfNotes.length > 5 && (
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => navigateTo("pdf")}
                    className="text-[12px] font-semibold text-[var(--secondary-ink)] hover:underline cursor-pointer bg-transparent border-none p-0"
                  >
                    {lang === "bn" ? "সব দেখুন" : "View all"}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="py-7 text-center text-[var(--text-muted)] text-[13px] flex flex-col items-center">
              <FileText size={22} className="text-[var(--text-muted)] mb-2 opacity-75" />
              <p className="font-semibold text-[var(--text)] m-0">
                {lang === "bn" ? "এখনো কোনো PDF সেভ করা নেই" : "No PDFs saved yet"}
              </p>
            </div>
          )}
        </HomeListCard>
      </div>

      {/* 3. Notes & Files Card */}
      <HomeListCard
        title={lang === "bn" ? "নোটস ও ফাইলস" : "Notes & Files"}
        subtitle={
          lang === "bn"
            ? "নির্বাচিত ফোল্ডারগুলো দ্রুত খুলুন"
            : "Quick access to your selected folders"
        }
        addTitle={lang === "bn" ? "নোটস ও ফাইলস খুলুন" : "Open Notes & Files"}
        onAdd={() => navigateTo("tasks")}
      >
        {dashboardNotes.length > 0 ? (
          dashboardNotes.map((note) => (
            <div
              key={note.id}
              onClick={() => {
                if (typeof window !== "undefined") {
                  sessionStorage.setItem("focusforge_workspace_open_note", String(note.id));
                  window.dispatchEvent(
                    new CustomEvent("focusforge:open_workspace_note", {
                      detail: { noteId: note.id },
                    })
                  );
                }
                navigateTo("tasks");
              }}
              className="flex items-center gap-2.5 py-2.5 px-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] transition-colors cursor-pointer"
            >
              <Folder size={16} className="text-[var(--secondary-ink)] shrink-0" />
              <span
                className="text-[13px] font-medium text-[var(--text)] truncate flex-1"
                title={note.title || (lang === "bn" ? "শিরোনামহীন নোট" : "Untitled Note")}
              >
                {note.title || (lang === "bn" ? "শিরোনামহীন নোট" : "Untitled Note")}
              </span>
            </div>
          ))
        ) : (
          <div className="py-7 text-center text-[var(--text-muted)] text-[13px] flex flex-col items-center">
            <Folder size={22} className="text-[var(--text-muted)] mb-2 opacity-75" />
            <p className="font-semibold text-[var(--text)] m-0">
              {lang === "bn"
                ? "এখনো কোনো ফোল্ডার বাছাই করা হয়নি"
                : "No folders selected yet"}
            </p>
            <p className="text-[13px] text-[var(--text-muted)] mt-1 m-0">
              {lang === "bn"
                ? "নোটস ও ফাইলস থেকে যেকোনো ফোল্ডারে টিক দিলে এখানে দেখাবে"
                : "Select any folder in Notes & Files to display it here"}
            </p>
          </div>
        )}
      </HomeListCard>

      {/* 3. Time Log Card (directly after Notes & Files, unchanged in content) */}
      <section className={styles.card}>
        <div className="flex items-start justify-between gap-3 pb-3">
          <div className="min-w-0">
            <h2 className="text-[16px] md:text-[17px] font-semibold text-[var(--text)] tracking-tight">
              {lang === "bn" ? "টাইম লগ" : "Time Log"}
            </h2>
            <p className="text-[13px] text-[var(--text-muted)] mt-0.5 font-normal">
              {lang === "bn"
                ? "পড়াশোনা ও প্র্যাকটিসের সময়"
                : "Track study & practice hours"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigateTo("learning")}
            className="w-11 h-11 -mr-2 -mt-2 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] transition-colors cursor-pointer shrink-0"
            title={lang === "bn" ? "টাইম লগে পরিচালনা করুন" : "Manage in Time Log"}
            aria-label={lang === "bn" ? "টাইম লগে পরিচালনা করুন" : "Manage in Time Log"}
          >
            <Plus size={20} strokeWidth={2.2} />
          </button>
        </div>

        <div className="mt-1 space-y-2">
          {skillsList.length > 0 ? (
            skillsList.map((skill) => {
              const IconComponent = skill.icon;
              return (
                <div
                  key={skill.id}
                  onClick={() => {
                    if (typeof window !== "undefined") {
                      sessionStorage.setItem("focusforge_learning_open_folder", skill.id);
                      window.dispatchEvent(
                        new CustomEvent("focusforge:open_learning_folder", {
                          detail: { folderId: skill.id },
                        })
                      );
                    }
                    navigateTo("learning");
                  }}
                  className="flex items-center gap-3 py-2.5 px-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] transition-colors cursor-pointer"
                >
                  <IconComponent size={16} className="text-[var(--secondary-ink)] shrink-0" />
                  <span
                    className="text-[13px] font-medium text-[var(--text)] truncate flex-1"
                    title={skill.name}
                  >
                    {skill.name}
                  </span>
                  <span className="text-[13px] font-semibold text-[var(--secondary-ink)] font-mono tabular-nums shrink-0">
                    {skill.totalTimeFormatted}
                  </span>
                </div>
              );
            })
          ) : (
            <div className="py-7 text-center text-[var(--text-muted)] text-[13px] flex flex-col items-center">
              <Clock size={22} className="text-[var(--text-muted)] mb-2 opacity-75" />
              <p className="font-semibold text-[var(--text)] m-0">
                {lang === "bn" ? "এখনো কোনো বিষয় যোগ করা হয়নি" : "No topics added yet"}
              </p>
              <p className="text-[13px] text-[var(--text-muted)] mt-1 m-0">
                {lang === "bn"
                  ? "সময় হিসাব করতে টাইম লগে একটি বিষয় যোগ করুন"
                  : "Add a topic in Time Log to track your hours"}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* 4. Performance Card (new merged section; old Today's Focus card deleted) */}
      <PerformanceCard lang={lang} />
    </main>
  );
}
