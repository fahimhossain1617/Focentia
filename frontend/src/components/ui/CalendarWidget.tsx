"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useAppContext } from "../../context/AppContext";
import { toBanglaDigits } from "../../lib/performance/dateRanges";

interface CalendarWidgetProps {
  currentDate: Date;
  selectedDateStr: string;
  onDateSelect: (date: Date) => void;
  onAddEvent: () => void;
  /** When true the popover anchors to the nearest positioned ancestor (e.g. a card header) instead of the icon. */
  anchorToParent?: boolean;
}

type ViewMode = "Monthly" | "Yearly";
type SubView = "Calendar" | "MonthPicker" | "YearPicker";

function formatLocalKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function CalendarWidget({
  currentDate,
  selectedDateStr,
  onDateSelect,
  onAddEvent,
  anchorToParent = false,
}: CalendarWidgetProps) {
  const { state } = useAppContext();
  const lang: "en" | "bn" = state.lang === "bn" ? "bn" : "en";

  const [isOpen, setIsOpen] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("Monthly");
  const [subView, setSubView] = useState<SubView>("Calendar");
  const [viewDate, setViewDate] = useState(currentDate);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const daysOfWeek = ["S", "M", "T", "W", "T", "F", "S"];

  const fmtNum = (n: number) => (lang === "bn" ? toBanglaDigits(n) : String(n));

  // Single source of truth: compute task counts directly from local repository state (state.tasks).
  const { taskCountsByDate, taskCountsByMonth, maxMonthCount } = useMemo(() => {
    const byDate = new Map<string, number>();
    const byMonth = new Map<string, number>();

    for (const task of state.tasks || []) {
      if (!task) continue;
      const key = (task.targetDate || task.date || "").slice(0, 10);
      if (!key || key.length < 10) continue;
      byDate.set(key, (byDate.get(key) || 0) + 1);
      const monthKey = key.slice(0, 7); // YYYY-MM
      byMonth.set(monthKey, (byMonth.get(monthKey) || 0) + 1);
    }

    let maxM = 0;
    for (const count of byMonth.values()) {
      if (count > maxM) maxM = count;
    }

    return {
      taskCountsByDate: byDate,
      taskCountsByMonth: byMonth,
      maxMonthCount: maxM,
    };
  }, [state.tasks]);

  // Smooth open/close transition (~220ms)
  const openPopover = () => {
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    if (unmountTimeoutRef.current) clearTimeout(unmountTimeoutRef.current);
    setIsOpen(true);
    requestAnimationFrame(() => {
      setIsVisible(true);
    });
  };

  const closePopover = () => {
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    setIsVisible(false);
    setIsLocked(false);
    if (unmountTimeoutRef.current) clearTimeout(unmountTimeoutRef.current);
    unmountTimeoutRef.current = setTimeout(() => {
      setIsOpen(false);
      setSubView("Calendar");
    }, 220);
  };

  // Sync internal view date when external selected date changes
  useEffect(() => {
    if (selectedDateStr && typeof selectedDateStr === "string") {
      const parts = selectedDateStr.split("-").map(Number);
      if (parts.length >= 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
        setViewDate(new Date(parts[0], parts[1] - 1, parts[2]));
      }
    }
  }, [selectedDateStr]);

  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
      if (unmountTimeoutRef.current) clearTimeout(unmountTimeoutRef.current);
    };
  }, []);

  // Click outside listener
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        closePopover();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Hover mechanics (desktop)
  const handleMouseEnter = () => {
    if (typeof window !== "undefined" && window.matchMedia("(hover: none)").matches) return;
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    if (!isOpen) openPopover();
  };

  const handleMouseLeave = () => {
    if (typeof window !== "undefined" && window.matchMedia("(hover: none)").matches) return;
    if (isLocked) return;
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    closeTimeoutRef.current = setTimeout(() => {
      closePopover();
    }, 200);
  };

  const handleToggle = () => {
    if (isOpen && isVisible) {
      if (isLocked) {
        closePopover();
      } else {
        setIsLocked(true);
      }
    } else {
      setSubView("Calendar");
      setViewMode("Monthly");
      setIsLocked(true);
      openPopover();
    }
  };

  // Calendar math
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDay = new Date(year, month, 1).getDay();

  const changeMonth = (offset: number) => {
    setViewDate(new Date(year, month + offset, 1));
  };

  const changeYear = (offset: number) => {
    setViewDate(new Date(year + offset, month, 1));
  };

  const handleDaySelect = (day: number) => {
    const newDate = new Date(year, month, day);
    onDateSelect(newDate);
    closePopover();
  };

  const renderMonthPicker = () => (
    <div className="grid grid-cols-3 gap-2 p-1.5">
      {monthNames.map((m, i) => {
        const monthKey = `${year}-${String(i + 1).padStart(2, "0")}`;
        const count = taskCountsByMonth.get(monthKey) || 0;
        const isCurrentMonth = i === month;
        const intensity = count > 0 && maxMonthCount > 0 ? Math.min(1, count / maxMonthCount) : 0;

        return (
          <button
            key={m}
            type="button"
            onClick={() => {
              setViewDate(new Date(year, i, 1));
              setSubView("Calendar");
              setViewMode("Monthly");
            }}
            className={`relative py-2.5 px-2 rounded-xl text-xs font-semibold transition-all duration-150 cursor-pointer flex flex-col items-center justify-center gap-0.5 border ${
              isCurrentMonth
                ? "bg-[var(--color-accent)] text-white border-transparent"
                : "text-[var(--color-foreground)] border-[var(--color-border-subtle)] hover:border-[var(--color-accent)]"
            }`}
            style={
              !isCurrentMonth && intensity > 0
                ? {
                    backgroundColor: `color-mix(in srgb, var(--color-accent) ${Math.round(
                      8 + intensity * 18
                    )}%, transparent)`,
                  }
                : !isCurrentMonth
                ? { backgroundColor: "transparent" }
                : undefined
            }
          >
            <span>{m}</span>
            {count > 0 && (
              <span
                className={`text-[10px] leading-none font-medium tabular-nums ${
                  isCurrentMonth ? "text-white/85" : "text-[var(--color-muted-foreground)]"
                }`}
              >
                {fmtNum(count)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  const renderYearPicker = () => {
    const startYear = year - 5;
    return (
      <div className="grid grid-cols-3 gap-2 p-1.5 max-h-[196px] overflow-y-auto scrollbar-thin">
        {Array.from({ length: 15 }).map((_, i) => {
          const y = startYear + i;
          return (
            <button
              key={y}
              type="button"
              onClick={() => {
                setViewDate(new Date(y, month, 1));
                setSubView("Calendar");
              }}
              className={`py-2.5 px-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                y === year
                  ? "bg-[var(--color-accent)] text-white"
                  : "text-[var(--color-foreground)] hover:bg-[var(--color-surface-hover)]"
              }`}
            >
              {fmtNum(y)}
            </button>
          );
        })}
      </div>
    );
  };

  const renderMonthlyGrid = () => {
    const days: React.ReactNode[] = [];
    const todayStr = formatLocalKey(new Date());

    for (let i = 0; i < firstDay; i++) {
      days.push(<div key={`empty-${i}`} className="h-9" />);
    }

    for (let i = 1; i <= daysInMonth; i++) {
      const d = new Date(year, month, i);
      const dateStr = formatLocalKey(d);
      const isSelected = dateStr === selectedDateStr;
      const isToday = dateStr === todayStr;
      const taskCount = taskCountsByDate.get(dateStr) || 0;

      days.push(
        <button
          key={`day-${i}`}
          type="button"
          onClick={() => handleDaySelect(i)}
          aria-label={`${dateStr}${taskCount > 0 ? `, ${taskCount} tasks` : ""}`}
          className={`h-9 w-9 mx-auto flex flex-col items-center justify-center rounded-full transition-all duration-150 cursor-pointer active:scale-[0.94] ${
            isSelected
              ? "bg-[var(--color-accent)] text-white font-bold"
              : isToday
              ? "border border-[var(--color-accent)]/60 text-[var(--color-accent)] bg-[var(--color-accent)]/10 font-bold"
              : "text-[var(--color-foreground)] hover:bg-[var(--color-surface-hover)]"
          }`}
        >
          <span className="text-[12px] leading-none tabular-nums">{fmtNum(i)}</span>
          {taskCount > 0 ? (
            <span
              className={`text-[8.5px] leading-none mt-[2px] font-medium tabular-nums ${
                isSelected ? "text-white/90" : "text-[var(--color-muted-foreground)]"
              }`}
            >
              {fmtNum(taskCount)}
            </span>
          ) : (
            <span className="h-[10px]" aria-hidden="true" />
          )}
        </button>
      );
    }

    return (
      <>
        <div className="grid grid-cols-7 mb-1.5">
          {daysOfWeek.map((d, i) => (
            <div
              key={i}
              className="text-center text-[10px] font-semibold text-[var(--color-muted-foreground)]"
            >
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-0.5">{days}</div>
      </>
    );
  };

  return (
    <div
      ref={wrapperRef}
      className={anchorToParent ? "static inline-flex items-center" : "relative inline-flex items-center"}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {/* Compact rounded-square trigger (~28px visual, 44px invisible touch hit area) */}
      <button
        type="button"
        onClick={handleToggle}
        className="calendar-trigger relative w-7 h-7 rounded-[9px] flex items-center justify-center transition-all duration-150 ease-out cursor-pointer bg-[var(--color-surface-hover)] border border-[var(--color-border-subtle)] text-[var(--color-muted-foreground)] hover:text-[var(--color-accent)] hover:border-[var(--color-border)] active:scale-[0.94] after:content-[''] after:absolute after:-inset-2 shrink-0"
        aria-label={lang === "bn" ? "ক্যালেন্ডার খুলুন" : "Open Calendar"}
        aria-expanded={isOpen}
      >
        <CalendarIcon className="w-[15px] h-[15px]" strokeWidth={2} />
      </button>

      {/* Popover */}
      {isOpen && (
        <div
          className={`calendar-popover absolute right-0 ${
            anchorToParent ? "top-full max-w-full" : "top-[110%]"
          } mt-2 w-[304px] z-50 overflow-hidden origin-top-right rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border)] shadow-lg transition-all duration-[220ms] ease-out motion-reduce:transition-none ${
            isVisible
              ? "opacity-100 scale-100 translate-y-0 pointer-events-auto"
              : "opacity-0 scale-95 -translate-y-1 pointer-events-none"
          }`}
        >
          {/* Segmented Tabs: Monthly (default) & Yearly evenly filling width */}
          <div className="flex items-center gap-1 p-1 m-2.5 rounded-xl bg-[var(--color-bg-secondary)] border border-[var(--color-border-subtle)]">
            {(["Monthly", "Yearly"] as ViewMode[]).map((tab) => {
              const active = viewMode === tab;
              const label =
                lang === "bn" ? (tab === "Monthly" ? "মাসিক" : "বার্ষিক") : tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setViewMode(tab);
                    setSubView(tab === "Yearly" ? "Calendar" : "Calendar");
                  }}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer ${
                    active
                      ? "bg-[var(--color-accent)] text-white"
                      : "text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Header Controls */}
          {subView === "Calendar" && (
            <div className="flex items-center justify-between px-3.5 pb-2 border-b border-[var(--color-border-subtle)]">
              <button
                type="button"
                onClick={() => (viewMode === "Yearly" ? changeYear(-1) : changeMonth(-1))}
                className="w-7 h-7 flex items-center justify-center hover:bg-[var(--color-surface-hover)] rounded-lg text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] transition-colors cursor-pointer"
                aria-label={viewMode === "Yearly" ? "Previous year" : "Previous month"}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1">
                {viewMode === "Monthly" && (
                  <button
                    type="button"
                    onClick={() => setSubView("MonthPicker")}
                    className="text-sm font-semibold text-[var(--color-foreground)] hover:text-[var(--color-accent)] transition-colors cursor-pointer px-2 py-0.5 rounded-lg hover:bg-[var(--color-surface-hover)]"
                  >
                    {monthNames[month]}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSubView("YearPicker")}
                  className="text-sm font-semibold text-[var(--color-foreground)] hover:text-[var(--color-accent)] transition-colors cursor-pointer px-2 py-0.5 rounded-lg hover:bg-[var(--color-surface-hover)] tabular-nums"
                >
                  {fmtNum(year)}
                </button>
              </div>

              <button
                type="button"
                onClick={() => (viewMode === "Yearly" ? changeYear(1) : changeMonth(1))}
                className="w-7 h-7 flex items-center justify-center hover:bg-[var(--color-surface-hover)] rounded-lg text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] transition-colors cursor-pointer"
                aria-label={viewMode === "Yearly" ? "Next year" : "Next month"}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Main Body */}
          <div className="p-2.5 min-h-[208px]">
            {subView === "MonthPicker"
              ? renderMonthPicker()
              : subView === "YearPicker"
              ? renderYearPicker()
              : viewMode === "Yearly"
              ? renderMonthPicker()
              : renderMonthlyGrid()}
          </div>

          {/* Action Bar: compact primary button */}
          <div className="p-2.5 border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-secondary)]">
            <button
              type="button"
              onClick={() => {
                closePopover();
                onAddEvent();
              }}
              className="w-full h-9 flex items-center justify-center gap-1.5 px-3 rounded-xl text-xs font-semibold text-white bg-[var(--color-accent)] hover:opacity-95 active:scale-[0.98] transition-all cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.4} />
              <span>{lang === "bn" ? "নতুন ইভেন্ট" : "New Event"}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
