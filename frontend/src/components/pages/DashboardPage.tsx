"use client";

import { useMemo, useState, useLayoutEffect, useRef } from "react";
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
  Folder,
} from "lucide-react";

import { useAppContext } from "../../context/AppContext";
import { useAuth } from "../../context/AuthContext";
import { useNotificationCenter } from "../../hooks/useNotificationCenter";
import { getLocalDateString } from "../../services/taskService";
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
      user?.identifier?.split("@")[0]?.trim() ||
      "";
    if (raw) return raw;
    return lang === "bn" ? "চ্যাম্পিয়ন" : "Champion";
  }, [user, lang]);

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

  return (
    <main className={styles.homeShell}>
      {/* Greeting Row — duplicate update icon removed (lives in app header only) */}
      <header className="pt-0.5 px-0.5 flex items-center justify-between gap-2.5 min-h-[40px]">
        <h1
          ref={greetingRef}
          className="dashboard-greeting min-w-0 flex-1 text-foreground whitespace-nowrap"
        >
          {fullGreeting}
        </h1>
        <div className="hidden sm:flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={(e) => toggleTheme(e)}
            className="flex w-10 h-10 rounded-xl items-center justify-center transition-colors cursor-pointer bg-transparent border-none text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-[var(--color-surface-hover)] outline-none active:scale-95"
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
            onClick={() => navigateTo("notifications")}
            className="relative flex w-10 h-10 rounded-xl items-center justify-center transition-colors cursor-pointer bg-transparent border-none text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-[var(--color-surface-hover)] outline-none active:scale-95"
            title={lang === "bn" ? "নোটিফিকেশন" : "Notifications"}
            aria-label={lang === "bn" ? "নোটিফিকেশন" : "Notifications"}
          >
            <Bell size={19} strokeWidth={2} />
            {hasUnread && (
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[var(--color-accent)] pointer-events-none" />
            )}
          </button>
        </div>
      </header>

      {/* Row 1 (Mobile: Tasks -> Notes & Files; Tablet/PC: 2-column side by side) */}
      <div className={styles.topGrid}>
        {/* 1. Today's Tasks Card (with compact 32px scrollable Date Capsule, hugs content) */}
        <section className={styles.card}>
          <div>
            <div className="relative flex items-start justify-between gap-2 pb-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0 min-h-[28px]">
                  <h2 className="text-[15px] md:text-[16px] font-semibold text-[var(--color-foreground)] tracking-tight leading-none truncate">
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
                <p className="text-xs text-[var(--color-muted-foreground)] mt-1 font-normal tabular-nums">
                  {lang === "bn"
                    ? `${toBanglaDigits(tasksList.length)}টি কাজ | ${toBanglaDigits(completedCount)}টি সম্পন্ন | ${toBanglaDigits(pendingCount)}টি বাকি`
                    : `${tasksList.length} tasks | ${completedCount} completed | ${pendingCount} pending`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigateTo("planner")}
                className="text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] transition-colors rounded-lg cursor-pointer shrink-0 w-7 h-7 flex items-center justify-center relative after:content-[''] after:absolute after:-inset-2 active:scale-[0.94]"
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
                    className="group flex items-center justify-between gap-2.5 py-2.5 px-3 rounded-xl bg-[var(--color-surface-hover)] border border-[var(--color-border)] transition-colors cursor-pointer hover:border-[var(--color-accent)]"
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
                            ? "text-[var(--color-muted-foreground)] line-through opacity-75"
                            : "text-[var(--color-foreground)]"
                        }`}
                        title={item.name}
                      >
                        {item.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.time && (
                        <span className="text-[12px] text-[var(--color-muted-foreground)] font-mono tabular-nums whitespace-nowrap mr-0.5">
                          {item.time}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => handleOpenTaskInPlanner(item, e)}
                        className="text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] w-8 h-8 flex items-center justify-center rounded-lg transition-colors cursor-pointer hover:bg-[var(--color-border-subtle)] shrink-0"
                        title={lang === "bn" ? "প্ল্যানারে খুলুন" : "Open in Planner"}
                        aria-label={lang === "bn" ? "প্ল্যানারে খুলুন" : "Open in Planner"}
                      >
                        <MoreVertical size={15} />
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-4 px-2 text-center text-[var(--color-muted-foreground)] text-[13px] flex flex-col items-center justify-center gap-1.5 max-h-[72px]">
                  <Check size={20} className="text-[var(--color-muted-foreground)] opacity-75" />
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

        {/* 2. Notes & Files Card (moved directly under Today's Tasks) */}
        <section className={styles.card}>
          <div>
            <div className="flex items-start justify-between gap-3 pb-3">
              <div className="min-w-0">
                <h2 className="text-[16px] md:text-[17px] font-semibold text-[var(--color-foreground)] tracking-tight">
                  {lang === "bn" ? "নোটস ও ফাইলস" : "Notes & Files"}
                </h2>
                <p className="text-[13px] text-[var(--color-muted-foreground)] mt-0.5 font-normal">
                  {lang === "bn"
                    ? "নির্বাচিত ফোল্ডারগুলো দ্রুত খুলুন"
                    : "Quick access to your selected folders"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigateTo("tasks")}
                className="w-11 h-11 -mr-2 -mt-2 rounded-xl flex items-center justify-center text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] transition-colors cursor-pointer shrink-0"
                title={lang === "bn" ? "নোটস ও ফাইলস খুলুন" : "Open Notes & Files"}
                aria-label={lang === "bn" ? "নোটস ও ফাইলস খুলুন" : "Open Notes & Files"}
              >
                <Plus size={20} strokeWidth={2.2} />
              </button>
            </div>

            <div className="mt-1 space-y-2">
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
                    className="flex items-center gap-2.5 py-2.5 px-3 rounded-xl bg-[var(--color-surface-hover)] border border-[var(--color-border)] transition-colors cursor-pointer hover:border-[var(--color-accent)]"
                  >
                    <Folder size={16} className="text-[var(--color-accent)] shrink-0" />
                    <span
                      className="text-[13px] font-medium text-[var(--color-foreground)] truncate flex-1"
                      title={note.title || (lang === "bn" ? "শিরোনামহীন নোট" : "Untitled Note")}
                    >
                      {note.title || (lang === "bn" ? "শিরোনামহীন নোট" : "Untitled Note")}
                    </span>
                  </div>
                ))
              ) : (
                <div className="py-7 text-center text-[var(--color-muted-foreground)] text-[13px] flex flex-col items-center">
                  <Folder size={22} className="text-[var(--color-muted-foreground)] mb-2 opacity-75" />
                  <p className="font-semibold text-[var(--color-foreground)] m-0">
                    {lang === "bn"
                      ? "এখনো কোনো ফোল্ডার বাছাই করা হয়নি"
                      : "No folders selected yet"}
                  </p>
                  <p className="text-[13px] text-[var(--color-muted-foreground)] mt-1 m-0">
                    {lang === "bn"
                      ? "নোটস ও ফাইলস থেকে যেকোনো ফোল্ডারে টিক দিলে এখানে দেখাবে"
                      : "Select any folder in Notes & Files to display it here"}
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* 3. Time Log Card (directly after Notes & Files, unchanged in content) */}
      <section className={styles.card}>
        <div className="flex items-start justify-between gap-3 pb-3">
          <div className="min-w-0">
            <h2 className="text-[16px] md:text-[17px] font-semibold text-[var(--color-foreground)] tracking-tight">
              {lang === "bn" ? "টাইম লগ" : "Time Log"}
            </h2>
            <p className="text-[13px] text-[var(--color-muted-foreground)] mt-0.5 font-normal">
              {lang === "bn"
                ? "পড়াশোনা ও প্র্যাকটিসের সময়"
                : "Track study & practice hours"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigateTo("learning")}
            className="w-11 h-11 -mr-2 -mt-2 rounded-xl flex items-center justify-center text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] transition-colors cursor-pointer shrink-0"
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
                  className="flex items-center gap-3 py-2.5 px-3 rounded-xl bg-[var(--color-surface-hover)] border border-[var(--color-border)] transition-colors cursor-pointer hover:border-[var(--color-accent)]"
                >
                  <IconComponent size={16} className="text-[var(--color-accent)] shrink-0" />
                  <span
                    className="text-[13px] font-medium text-[var(--color-foreground)] truncate flex-1"
                    title={skill.name}
                  >
                    {skill.name}
                  </span>
                  <span className="text-[13px] font-semibold text-[var(--color-accent)] font-mono tabular-nums shrink-0">
                    {skill.totalTimeFormatted}
                  </span>
                </div>
              );
            })
          ) : (
            <div className="py-7 text-center text-[var(--color-muted-foreground)] text-[13px] flex flex-col items-center">
              <Clock size={22} className="text-[var(--color-muted-foreground)] mb-2 opacity-75" />
              <p className="font-semibold text-[var(--color-foreground)] m-0">
                {lang === "bn" ? "এখনো কোনো বিষয় যোগ করা হয়নি" : "No topics added yet"}
              </p>
              <p className="text-[13px] text-[var(--color-muted-foreground)] mt-1 m-0">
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
