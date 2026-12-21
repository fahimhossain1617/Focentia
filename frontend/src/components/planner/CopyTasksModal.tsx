"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useAppContext } from "../../context/AppContext";
import { useTranslation } from "../../hooks/useTranslation";
import { useAnimateExit } from "../../hooks/useAnimateExit";
import { formatTime12hr } from "../../utils/timeUtils";
import {
  X,
  Calendar as CalendarIcon,
  Clock,
  Check,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

interface CopyTasksModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetDateStr: string; // The currently open date in Planner (YYYY-MM-DD)
}

type CopyDirection = "to" | "from";

function formatLocalDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDaysStr(dateStr: string, offset: number): string {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + offset);
  return formatLocalDate(d);
}

function formatShortLabel(dateStr: string): string {
  return parseLocalDate(dateStr).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export default function CopyTasksModal({
  isOpen,
  onClose,
  targetDateStr,
}: CopyTasksModalProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const { state, copyTasksToDate, deleteTask, deleteTimeBlock, showToast, trackMeaningfulAction } =
    useAppContext();
  const { t } = useTranslation();
  const { shouldRender, isExiting } = useAnimateExit({ isOpen, durationMs: 200 });

  const lang: "en" | "bn" = state.lang === "bn" ? "bn" : "en";
  const realToday = useMemo(() => formatLocalDate(new Date()), []);
  const openDate = targetDateStr || realToday;

  // Direction switch: default is "to" ("To another day")
  const [direction, setDirection] = useState<CopyDirection>("to");

  // "To another day": target date chosen by user (defaults to Tomorrow relative to open day)
  const [toDate, setToDate] = useState<string>(() => addDaysStr(openDate, 1));

  // "From another day": source date chosen by user
  const [fromDate, setFromDate] = useState<string>(() => addDaysStr(openDate, -1));

  // Strip start date for "From another day" mode (and calendar picker)
  const [stripStartDate, setStripStartDate] = useState<Date>(() => {
    const d = parseLocalDate(openDate);
    d.setDate(d.getDate() - 3);
    return d;
  });

  // Compact calendar popover state
  const [showCalendarPopover, setShowCalendarPopover] = useState(false);
  const [popoverViewDate, setPopoverViewDate] = useState<Date>(() => parseLocalDate(openDate));
  const popoverRef = useRef<HTMLDivElement>(null);

  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string | number>>(new Set());
  const [isCopying, setIsCopying] = useState(false);

  // Reset modal state on open
  useEffect(() => {
    if (isOpen) {
      const base = targetDateStr || formatLocalDate(new Date());
      setDirection("to");
      setToDate(addDaysStr(base, 1));
      setFromDate(addDaysStr(base, -1));
      const d = parseLocalDate(base);
      d.setDate(d.getDate() - 3);
      setStripStartDate(d);
      setPopoverViewDate(parseLocalDate(addDaysStr(base, 1)));
      setSelectedTaskIds(new Set());
      setIsCopying(false);
      setShowCalendarPopover(false);
    }
  }, [isOpen, targetDateStr]);

  // Clear selection when switching directions
  const handleDirectionChange = (next: CopyDirection) => {
    if (next === direction) return;
    setDirection(next);
    setSelectedTaskIds(new Set());
    setShowCalendarPopover(false);
    const activePickerDate = next === "to" ? toDate : fromDate;
    setPopoverViewDate(parseLocalDate(activePickerDate));
    const centered = parseLocalDate(activePickerDate);
    centered.setDate(centered.getDate() - 3);
    setStripStartDate(centered);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setShowCalendarPopover(false);
      }
    };
    if (showCalendarPopover) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showCalendarPopover]);

  const effectiveSourceDate = direction === "to" ? openDate : fromDate;
  const effectiveDestDate = direction === "to" ? toDate : openDate;

  // Dates that contain tasks (for subtle dot in calendar strip/picker)
  const datesWithTasks = useMemo(() => {
    const set = new Set<string>();
    (state.tasks || []).forEach((task) => {
      const key = task.targetDate || task.date;
      if (key) set.add(key);
    });
    (state.timeBlocks || []).forEach((b) => {
      if (b.date) set.add(b.date);
    });
    return set;
  }, [state.tasks, state.timeBlocks]);

  // Tasks for effectiveSourceDate
  const sourceTasks = useMemo(() => {
    const tasksOnDate = (state.tasks || []).filter(
      (task) => task.targetDate === effectiveSourceDate || task.date === effectiveSourceDate
    );
    const blocksOnDate = (state.timeBlocks || []).filter((b) => b.date === effectiveSourceDate);

    const combined: Array<{
      id: string | number;
      title: string;
      startTime: string;
      endTime: string;
      priority: string;
    }> = [];
    const seenIds = new Set<string>();

    tasksOnDate.forEach((task) => {
      const matchingBlock = blocksOnDate.find((b) => String(b.taskId) === String(task.id));
      seenIds.add(String(task.id));
      combined.push({
        id: task.id,
        title: task.title || task.name || "Untitled Task",
        startTime: task.time || matchingBlock?.startTime || "",
        endTime: task.endTime || matchingBlock?.endTime || "",
        priority: task.priority || "medium",
      });
    });

    blocksOnDate.forEach((b) => {
      if (b.taskId && seenIds.has(String(b.taskId))) return;
      if (seenIds.has(String(b.id))) return;
      seenIds.add(String(b.id));
      combined.push({
        id: b.id,
        title: b.label || "Untitled Task",
        startTime: b.startTime || "",
        endTime: b.endTime || "",
        priority: "medium",
      });
    });

    return combined.sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
  }, [state.tasks, state.timeBlocks, effectiveSourceDate]);

  // Destination tasks for duplicate indicator
  const destinationExisting = useMemo(() => {
    const dTasks = (state.tasks || []).filter(
      (task) => task.targetDate === effectiveDestDate || task.date === effectiveDestDate
    );
    const dBlocks = (state.timeBlocks || []).filter((b) => b.date === effectiveDestDate);
    return { dTasks, dBlocks };
  }, [state.tasks, state.timeBlocks, effectiveDestDate]);

  const isDuplicateOnDest = (title: string, startTime: string) => {
    const normTitle = title.trim().toLowerCase();
    const tTime = startTime || "10:00";
    return (
      destinationExisting.dTasks.some(
        (ext) =>
          (ext.title || ext.name || "").trim().toLowerCase() === normTitle &&
          (ext.time || "") === tTime
      ) ||
      destinationExisting.dBlocks.some(
        (exb) =>
          (exb.label || "").trim().toLowerCase() === normTitle &&
          (exb.startTime || "") === tTime
      )
    );
  };

  // Strip days for "From another day" mode
  const stripDays = useMemo(() => {
    const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const activeDate = direction === "from" ? fromDate : toDate;
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(
        stripStartDate.getFullYear(),
        stripStartDate.getMonth(),
        stripStartDate.getDate() + i
      );
      const dateStr = formatLocalDate(d);
      return {
        dateStr,
        dayNum: d.getDate(),
        weekdayShort: weekdays[d.getDay()],
        isToday: dateStr === realToday,
        isSelected: dateStr === activeDate,
        hasTasks: datesWithTasks.has(dateStr),
      };
    });
  }, [stripStartDate, fromDate, toDate, direction, realToday, datesWithTasks]);

  const selectPickerDate = (dateStr: string) => {
    if (direction === "to") {
      setToDate(dateStr);
    } else {
      setFromDate(dateStr);
      setSelectedTaskIds(new Set());
    }
    const d = parseLocalDate(dateStr);
    setPopoverViewDate(d);
    const centered = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 3);
    setStripStartDate(centered);
  };

  const shiftFromDay = (offset: number) => {
    selectPickerDate(addDaysStr(fromDate, offset));
  };

  const handleToggleTask = (id: string | number) => {
    setSelectedTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllToggle = () => {
    if (selectedTaskIds.size === sourceTasks.length && sourceTasks.length > 0) {
      setSelectedTaskIds(new Set());
    } else {
      setSelectedTaskIds(new Set(sourceTasks.map((task) => task.id)));
    }
  };

  // Quick target chips for "To another day"
  const quickTargetChips = useMemo(
    () => [
      { key: "tomorrow", label: lang === "bn" ? "আগামীকাল" : "Tomorrow", dateStr: addDaysStr(openDate, 1) },
      { key: "plus2", label: lang === "bn" ? "+২ দিন" : "+2 days", dateStr: addDaysStr(openDate, 2) },
      { key: "nextWeek", label: lang === "bn" ? "পরের সপ্তাহ" : "Next week", dateStr: addDaysStr(openDate, 7) },
    ],
    [openDate, lang]
  );

  // Calendar popover grid
  const popYear = popoverViewDate.getFullYear();
  const popMonth = popoverViewDate.getMonth();
  const daysInPopMonth = new Date(popYear, popMonth + 1, 0).getDate();
  const firstDayOfPopMonth = new Date(popYear, popMonth, 1).getDay();
  const activeCalendarDate = direction === "to" ? toDate : fromDate;

  const renderCalendarPopover = () => (
    <div
      ref={popoverRef}
      className="absolute right-0 bottom-full mb-2 z-50 w-[264px] rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-xl p-2.5"
    >
      <div className="flex items-center justify-between mb-2 px-1">
        <button
          type="button"
          onClick={() => setPopoverViewDate(new Date(popYear, popMonth - 1, 1))}
          className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-[var(--color-surface-hover)] text-[var(--color-muted-foreground)] cursor-pointer"
          aria-label="Previous month"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="text-xs font-semibold text-[var(--color-foreground)]">
          {popoverViewDate.toLocaleDateString("en-US", { month: "short", year: "numeric" })}
        </span>
        <button
          type="button"
          onClick={() => setPopoverViewDate(new Date(popYear, popMonth + 1, 1))}
          className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-[var(--color-surface-hover)] text-[var(--color-muted-foreground)] cursor-pointer"
          aria-label="Next month"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center mb-1">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
          <span key={i} className="text-[10px] font-semibold text-[var(--color-muted-foreground)]">
            {d}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {Array.from({ length: firstDayOfPopMonth }).map((_, i) => (
          <div key={`pad-${i}`} className="h-7" />
        ))}
        {Array.from({ length: daysInPopMonth }, (_, idx) => {
          const day = idx + 1;
          const dateStr = formatLocalDate(new Date(popYear, popMonth, day));
          const isSelected = dateStr === activeCalendarDate;
          const isToday = dateStr === realToday;
          const hasTasks = datesWithTasks.has(dateStr);
          return (
            <button
              key={day}
              type="button"
              onClick={() => {
                selectPickerDate(dateStr);
                setShowCalendarPopover(false);
              }}
              className={`relative h-7 w-7 mx-auto rounded-full text-[11px] font-medium flex items-center justify-center transition-colors cursor-pointer ${
                isSelected
                  ? "bg-[var(--color-accent)] text-white font-bold"
                  : isToday
                  ? "border border-[var(--color-accent)]/60 text-[var(--color-accent)] font-bold"
                  : "text-[var(--color-foreground)] hover:bg-[var(--color-surface-hover)]"
              }`}
            >
              {day}
              {hasTasks && !isSelected && (
                <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-[var(--color-accent)]" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  // Copy handler with duplicate protection + Undo toast (5 seconds)
  const handleCopyTasks = () => {
    if (selectedTaskIds.size === 0) {
      showToast(t.planner.noTasksSelected || "Select at least one task to copy", "info");
      return;
    }

    setIsCopying(true);
    try {
      const result = copyTasksToDate({
        taskIds: Array.from(selectedTaskIds),
        sourceDateStr: effectiveSourceDate,
        destinationDateStr: effectiveDestDate,
        skipDuplicates: true,
      });

      const undoAction =
        result.createdTaskIds.length > 0
          ? {
              label: lang === "bn" ? "আনডু" : "Undo",
              onClick: () => {
                result.createdTaskIds.forEach((tid) => deleteTask(tid));
                result.createdBlockIds.forEach((bid) => deleteTimeBlock(bid));
              },
            }
          : undefined;

      if (result.copiedCount > 0 && result.skippedCount > 0) {
        showToast(
          lang === "bn"
            ? `${result.copiedCount}টি কপি হয়েছে, ${result.skippedCount}টি আগেই ছিল`
            : `${result.copiedCount} copied, ${result.skippedCount} already there`,
          "success",
          { durationMs: 5000, action: undoAction }
        );
        if (typeof trackMeaningfulAction === "function") trackMeaningfulAction("copy_tasks");
        onClose();
      } else if (result.copiedCount > 0) {
        showToast(
          lang === "bn"
            ? `${result.copiedCount}টি কাজ কপি হয়েছে`
            : `${result.copiedCount} task${result.copiedCount > 1 ? "s" : ""} copied to ${formatShortLabel(effectiveDestDate)}`,
          "success",
          { durationMs: 5000, action: undoAction }
        );
        if (typeof trackMeaningfulAction === "function") trackMeaningfulAction("copy_tasks");
        onClose();
      } else if (result.skippedCount > 0) {
        showToast(
          lang === "bn"
            ? `${result.skippedCount}টি কাজ আগেই ওই দিনে আছে`
            : `${result.skippedCount} already there`,
          "info"
        );
      }
    } catch (err) {
      console.error("[CopyTasksModal] Error copying tasks:", err);
      showToast("Failed to copy tasks. Please try again.", "error");
    } finally {
      setIsCopying(false);
    }
  };

  if (!shouldRender || !mounted) return null;

  const selectedCount = selectedTaskIds.size;
  const allSelected = sourceTasks.length > 0 && selectedCount === sourceTasks.length;
  const destShort = formatShortLabel(effectiveDestDate);
  const srcShort = formatShortLabel(effectiveSourceDate);
  const isLightMode = state.theme?.mode === "light";

  const primaryButtonLabel =
    selectedCount === 0
      ? direction === "to"
        ? lang === "bn"
          ? `${destShort}-এ কপি করুন`
          : `Copy to ${destShort}`
        : lang === "bn"
        ? `${destShort}-এ কপি করুন`
        : `Copy into ${destShort}`
      : direction === "to"
      ? lang === "bn"
        ? `${selectedCount}টি কাজ ${destShort}-এ কপি করুন`
        : `Copy ${selectedCount} task${selectedCount > 1 ? "s" : ""} to ${destShort}`
      : lang === "bn"
      ? `${selectedCount}টি কাজ ${destShort}-এ কপি করুন`
      : `Copy ${selectedCount} task${selectedCount > 1 ? "s" : ""} into ${destShort}`;

  return createPortal(
    <div
      className={`fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-slate-900/45 dark:bg-black/75 backdrop-blur-sm pointer-events-auto ${
        isExiting ? "motion-exit-fade" : "fade-in duration-200"
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-theme={isLightMode ? "light" : "dark"}
        role="dialog"
        aria-modal="true"
        aria-label="Copy Tasks"
        className={`app-modal-panel relative w-full max-w-[420px] rounded-2xl border flex flex-col overflow-hidden bg-[var(--color-surface)] border-[var(--color-border)] max-h-[85dvh] my-auto ${
          isExiting ? "motion-exit-reveal" : "motion-reveal"
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 pt-3.5 pb-3 border-b border-[var(--color-border-subtle)]">
          <h2 className="text-[15px] font-bold text-[var(--color-foreground)] tracking-tight leading-none">
            {t.planner.copyTasksModalTitle || "Copy Tasks"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Direction segmented switch */}
        <div className="px-4 pt-3 pb-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--color-bg-secondary)] border border-[var(--color-border-subtle)]">
            {(
              [
                { key: "from", label: lang === "bn" ? "অন্য দিন থেকে" : "From another day" },
                { key: "to", label: lang === "bn" ? "অন্য দিনে" : "To another day" },
              ] as const
            ).map((opt) => {
              const active = direction === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleDirectionChange(opt.key)}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer ${
                    active
                      ? "bg-[var(--color-accent)] text-white"
                      : "text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Compact horizontal date strip (shown for "From another day" mode) */}
        {direction === "from" && (
          <div className="px-4 pb-2.5 border-b border-[var(--color-border-subtle)]">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold text-[var(--color-foreground)]">
                {parseLocalDate(fromDate).toLocaleDateString("en-US", {
                  month: "long",
                  year: "numeric",
                })}
              </span>
              <button
                type="button"
                onClick={() => selectPickerDate(realToday)}
                className="text-xs font-semibold text-[var(--color-accent)] hover:underline cursor-pointer"
              >
                {t.planner.today || "Today"}
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftFromDay(-1)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--color-muted-foreground)] hover:bg-[var(--color-surface-hover)] cursor-pointer shrink-0"
                aria-label="Previous Day"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="flex-1 grid grid-cols-7 gap-1">
                {stripDays.map((day) => (
                  <button
                    key={day.dateStr}
                    type="button"
                    onClick={() => selectPickerDate(day.dateStr)}
                    className={`py-1.5 rounded-xl flex flex-col items-center justify-center transition-colors cursor-pointer ${
                      day.isSelected
                        ? "bg-[var(--color-accent)] text-white font-bold"
                        : day.isToday
                        ? "border border-[var(--color-accent)]/50 text-[var(--color-accent)] font-semibold"
                        : "text-[var(--color-foreground)] hover:bg-[var(--color-surface-hover)]"
                    }`}
                  >
                    <span
                      className={`text-[10px] leading-none font-medium ${
                        day.isSelected ? "text-white/85" : "text-[var(--color-muted-foreground)]"
                      }`}
                    >
                      {day.weekdayShort}
                    </span>
                    <span className="text-xs font-semibold mt-1 leading-none tabular-nums">
                      {day.dayNum}
                    </span>
                    <span className="h-1.5 flex items-center justify-center mt-0.5">
                      {day.hasTasks && (
                        <span
                          className={`w-1 h-1 rounded-full ${
                            day.isSelected ? "bg-white" : "bg-[var(--color-accent)]"
                          }`}
                        />
                      )}
                    </span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => shiftFromDay(1)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--color-muted-foreground)] hover:bg-[var(--color-surface-hover)] cursor-pointer shrink-0"
                aria-label="Next Day"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Task selection list */}
        <div className="px-4 py-3 overflow-y-auto flex-1 min-h-[120px] max-h-[260px]">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <span className="text-xs font-semibold text-[var(--color-foreground)]">
              {direction === "to"
                ? lang === "bn"
                  ? `${srcShort}-এর কাজগুলো`
                  : srcShort
                : lang === "bn"
                ? `${srcShort} থেকে বাছাই করুন`
                : srcShort}
            </span>

            {sourceTasks.length > 0 && (
              <button
                type="button"
                onClick={handleSelectAllToggle}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold text-[var(--color-accent)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
              >
                {allSelected
                  ? lang === "bn"
                    ? "সব বাদ দিন"
                    : "Clear"
                  : lang === "bn"
                  ? "সব বাছাই করুন"
                  : "Select all"}
              </button>
            )}
          </div>

          {sourceTasks.length > 0 ? (
            <div className="space-y-1.5">
              {sourceTasks.map((task) => {
                const isSelected = selectedTaskIds.has(task.id);
                const isDup = isDuplicateOnDest(task.title, task.startTime);

                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => handleToggleTask(task.id)}
                    className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer flex items-center gap-2.5 ${
                      isSelected
                        ? "bg-[var(--color-accent)]/10 border-[var(--color-accent)]/50"
                        : "bg-[var(--color-bg-secondary)] border-[var(--color-border-subtle)] hover:border-[var(--color-border)]"
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded flex items-center justify-center shrink-0 transition-colors ${
                        isSelected
                          ? "bg-[var(--color-accent)] text-white"
                          : "border border-[var(--color-border)] bg-[var(--color-surface)]"
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3" strokeWidth={3} />}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-[var(--color-foreground)] truncate">
                        {task.title}
                      </div>
                      {task.startTime && (
                        <div className="flex items-center gap-1 text-[11px] text-[var(--color-muted-foreground)] font-mono mt-0.5">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>
                            {formatTime12hr(task.startTime)}
                            {task.endTime ? ` – ${formatTime12hr(task.endTime)}` : ""}
                          </span>
                        </div>
                      )}
                    </div>

                    {isDup && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--color-surface-hover)] text-[var(--color-muted-foreground)] shrink-0">
                        {lang === "bn" ? "আছে" : "Exists"}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-[var(--color-muted-foreground)]">
              {lang === "bn" ? "এই দিনে কোনো কাজ নেই" : "No tasks on this day"}
            </div>
          )}
        </div>

        {/* Quick target chips for "To another day" */}
        {direction === "to" && (
          <div className="relative px-4 pt-2 pb-2.5 border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-secondary)]">
            <div className="flex items-center gap-1.5 flex-wrap">
              {quickTargetChips.map((chip) => {
                const active = toDate === chip.dateStr;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => selectPickerDate(chip.dateStr)}
                    className={`h-8 px-3 rounded-full text-xs font-semibold transition-all cursor-pointer border ${
                      active
                        ? "bg-[var(--color-accent)] text-white border-transparent"
                        : "bg-[var(--color-surface)] text-[var(--color-foreground)] border-[var(--color-border)] hover:border-[var(--color-accent)]"
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setShowCalendarPopover((prev) => !prev)}
                className={`h-8 px-2.5 rounded-full text-xs font-semibold transition-all cursor-pointer border flex items-center gap-1 ${
                  !quickTargetChips.some((c) => c.dateStr === toDate)
                    ? "bg-[var(--color-accent)] text-white border-transparent"
                    : "bg-[var(--color-surface)] text-[var(--color-foreground)] border-[var(--color-border)] hover:border-[var(--color-accent)]"
                }`}
                aria-label="Pick a date"
              >
                <CalendarIcon className="w-3.5 h-3.5" />
                {!quickTargetChips.some((c) => c.dateStr === toDate) && (
                  <span>{formatShortLabel(toDate)}</span>
                )}
              </button>
            </div>

            {showCalendarPopover && renderCalendarPopover()}
          </div>
        )}

        {/* Footer primary button */}
        <div className="px-4 py-3 border-t border-[var(--color-border-subtle)] bg-[var(--color-surface)] flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-xl text-xs font-semibold text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer"
          >
            {lang === "bn" ? "বাতিল" : "Cancel"}
          </button>
          <button
            type="button"
            disabled={selectedCount === 0 || isCopying}
            onClick={handleCopyTasks}
            className={`flex-1 h-10 px-4 rounded-xl text-xs font-semibold text-white transition-all cursor-pointer truncate ${
              selectedCount === 0 || isCopying
                ? "bg-[var(--color-accent)]/40 cursor-not-allowed"
                : "bg-[var(--color-accent)] hover:opacity-95 active:scale-[0.98]"
            }`}
          >
            {primaryButtonLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
