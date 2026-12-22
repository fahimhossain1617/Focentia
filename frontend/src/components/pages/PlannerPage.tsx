"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useAppContext } from "../../context/AppContext";
import { useTranslation } from "../../hooks/useTranslation";
import EmptyState from "../ui/EmptyState";
import CalendarWidget from "../ui/CalendarWidget";
import { ChevronLeft, ChevronRight, Plus, X, AlignLeft, Calendar as CalendarIcon, Clock, Bell, Layers, Sparkles, Copy, Pencil, Trash2 } from "lucide-react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { useAnimateExit } from "../../hooks/useAnimateExit";
import FocusForgeTimePicker from "../ui/FocusForgeTimePicker";
import AddTaskModal from "../planner/AddTaskModal";
import CopyTasksModal from "../planner/CopyTasksModal";
import PlannerEmptyIllustration from "../planner/PlannerEmptyIllustration";
import { Weekday } from "../../types";
import { formatTime12hr } from "../../utils/timeUtils";
import ConfirmDeleteModal from "../ui/ConfirmDeleteModal";
import GloryCheckIcon from "../ui/GloryCheckIcon";
import { useSubViewBack } from "../../hooks/useSubViewBack";

export default function PlannerPage() {
  const { state, addTimeBlock, deleteTimeBlock, updateTimeBlock, addTask, updateTask, deleteTask } = useAppContext();
  const { t } = useTranslation();
  const prefersReducedMotion = useReducedMotion();
  
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const [deleteConfirmItem, setDeleteConfirmItem] = useState<{ blockId?: string; taskId?: number | string; title?: string } | null>(null);

  const handleConfirmDelete = () => {
    if (deleteConfirmItem) {
      if (deleteConfirmItem.blockId) deleteTimeBlock(deleteConfirmItem.blockId);
      if (deleteConfirmItem.taskId) deleteTask(deleteConfirmItem.taskId);
      setDeleteConfirmItem(null);
    }
  };

  const handleTogglePlannerItem = (item: {
    id: string | number;
    taskId?: number | string;
    blockId?: string;
    label: string;
    startTime: string;
    endTime: string;
    category: string;
    completed: boolean;
  }) => {
    const nextCompleted = !item.completed;
    if (item.taskId !== undefined) {
      const numId = typeof item.taskId === "number" ? item.taskId : parseInt(String(item.taskId), 10);
      if (!isNaN(numId)) {
        updateTask(numId, {
          completed: nextCompleted,
          status: nextCompleted ? "completed" : "not_started",
        });
      }
    }
  };

  const drawerContentRef = useRef<HTMLDivElement>(null);
  
  // Timezone-safe local date formatting helpers
  const formatLocalDate = (d: Date = new Date()): string => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const parseLocalDate = (dateStr: string): Date => {
    if (!dateStr || typeof dateStr !== "string") return new Date();
    const parts = dateStr.split('-').map(Number);
    if (parts.length < 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) {
      return new Date();
    }
    return new Date(parts[0], parts[1] - 1, parts[2]);
  };

  const getWeekdayFromDate = (dateStr: string): Weekday => {
    const date = parseLocalDate(dateStr);
    const mapping: Weekday[] = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    return mapping[date.getDay()] || 'monday';
  };

  // Calendar Engine State
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [realToday, setRealToday] = useState<string>(formatLocalDate(new Date()));
  
  // Side Drawer & Highlight State
  const [selectedDateStr, setSelectedDateStr] = useState<string>(formatLocalDate(new Date()));
  const [drawerDateStr, setDrawerDateStr] = useState<string | null>(null);
  const [showAllHighlights, setShowAllHighlights] = useState(false);

  // Modals State
  const [showAddTaskModal, setShowAddTaskModal] = useState(false);
  const [showCopyTasksModal, setShowCopyTasksModal] = useState(false);
  const [editingTask, setEditingTask] = useState<{
    id: string | number;
    taskId?: number | string;
    blockId?: string;
    title: string;
    startTime: string;
    endTime: string;
  } | null>(null);

  // Synchronize mobile day drawer with phone back gestures
  useSubViewBack({
    active: Boolean(drawerDateStr),
    subViewName: "planner-drawer",
    page: "planner",
    onBack: () => setDrawerDateStr(null),
  });

  // Synchronize add/edit task modal with phone back gestures
  useSubViewBack({
    active: showAddTaskModal || Boolean(editingTask),
    subViewName: "planner-task-modal",
    page: "planner",
    onBack: () => {
      setShowAddTaskModal(false);
      setEditingTask(null);
    },
  });

  // Synchronize copy tasks modal with phone back gestures
  useSubViewBack({
    active: showCopyTasksModal,
    subViewName: "planner-copy-modal",
    page: "planner",
    onBack: () => setShowCopyTasksModal(false),
  });

  // Handle cross-navigation from Dashboard (e.g. 3-dots on a task)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const applySelectedDate = (dateStr: string, openDrawer: boolean = false) => {
      setSelectedDateStr(dateStr);
      setCurrentDate(parseLocalDate(dateStr));
      if (openDrawer) {
        setDrawerDateStr(dateStr);
      }
    };

    const handleOpenDate = (e: any) => {
      if (e.detail?.date) {
        applySelectedDate(e.detail.date, Boolean(e.detail.openDrawer));
      }
    };

    window.addEventListener("focusforge:open_planner_date", handleOpenDate);

    const handleOpenAddFromNotch = () => {
      const today = formatLocalDate(new Date());
      setSelectedDateStr(today);
      setCurrentDate(parseLocalDate(today));
      setShowAddTaskModal(true);
    };
    window.addEventListener("focusforge:open_planner_add", handleOpenAddFromNotch);

    // Check sessionStorage on mount
    const savedDate = sessionStorage.getItem("focusforge_planner_selected_date");
    const shouldOpenDrawer = sessionStorage.getItem("focusforge_planner_open_drawer");
    const shouldOpenAdd = sessionStorage.getItem("focusforge_planner_open_add");
    if (savedDate) {
      applySelectedDate(savedDate, shouldOpenDrawer === "true");
      sessionStorage.removeItem("focusforge_planner_selected_date");
      sessionStorage.removeItem("focusforge_planner_open_drawer");
    }
    if (shouldOpenAdd === "true") {
      sessionStorage.removeItem("focusforge_planner_open_add");
      handleOpenAddFromNotch();
    }

    return () => {
      window.removeEventListener("focusforge:open_planner_date", handleOpenDate);
      window.removeEventListener("focusforge:open_planner_add", handleOpenAddFromNotch);
    };
  }, []);
  
  // Form State inside Drawer
  const [showAddBlock, setShowAddBlock] = useState(false);
  const [newStart, setNewStart] = useState("");
  const [newEnd, setNewEnd] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [newIsBreak, setNewIsBreak] = useState(false);
  const [newPriority, setNewPriority] = useState<"low" | "medium" | "high">("medium");
  const [newReminderEnabled, setNewReminderEnabled] = useState(false);
  const [newReminderTime, setNewReminderTime] = useState("09:00");

  // Drag and Drop
  const handleDragStart = (e: React.DragEvent, blockId: string) => {
    e.dataTransfer.setData("blockId", blockId);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent, targetDate: string) => {
    e.preventDefault();
    const blockId = e.dataTransfer.getData("blockId");
    if (blockId) {
      updateTimeBlock(blockId, { date: targetDate });
    }
  };

  // Auto-refresh "Today" at midnight
  useEffect(() => {
    const interval = setInterval(() => {
      const now = formatLocalDate(new Date());
      if (now !== realToday) {
        setRealToday(now);
      }
    }, 60000); // Check every minute
    return () => clearInterval(interval);
  }, [realToday]);

  // Calendar Math
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOfMonth = new Date(year, month, 1).getDay(); // 0 (Sun) - 6 (Sat)
  
  // Adjust so Monday is first day of week (0 = Mon, 6 = Sun)
  const firstDayOffset = firstDayOfMonth === 0 ? 6 : firstDayOfMonth - 1; 

  const calendarDays = useMemo(() => {
    const days = [];
    
    // Previous Month padding
    const prevMonthDays = new Date(year, month, 0).getDate();
    for (let i = firstDayOffset - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthDays - i);
      const dateStr = formatLocalDate(d);
      days.push({ dayNum: prevMonthDays - i, isCurrentMonth: false, dateStr });
    }
    
    // Current Month
    for (let i = 1; i <= daysInMonth; i++) {
      const d = new Date(year, month, i);
      const dateStr = formatLocalDate(d);
      days.push({ dayNum: i, isCurrentMonth: true, dateStr });
    }
    
    // Next Month padding (fill up to exact weeks: 35 or 42 cells depending on need)
    const totalCellsNeeded = days.length > 35 ? 42 : 35;
    const remaining = totalCellsNeeded - days.length;
    for (let i = 1; i <= remaining; i++) {
      const d = new Date(year, month + 1, i);
      const dateStr = formatLocalDate(d);
      days.push({ dayNum: i, isCurrentMonth: false, dateStr });
    }
    
    return days;
  }, [year, month, daysInMonth, firstDayOffset]);

  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  const changeMonth = (offset: number) => {
    const newDate = new Date(year, month + offset, 1);
    const currentSelectedDay = parseLocalDate(selectedDateStr).getDate();
    const maxDaysInNewMonth = new Date(newDate.getFullYear(), newDate.getMonth() + 1, 0).getDate();
    const clampedDay = Math.min(currentSelectedDay, maxDaysInNewMonth);
    const newSelectedDate = new Date(newDate.getFullYear(), newDate.getMonth(), clampedDay);
    
    setCurrentDate(newDate);
    setSelectedDateStr(formatLocalDate(newSelectedDate));
  };

  const jumpToToday = () => {
    const now = new Date();
    const todayStr = formatLocalDate(now);
    setCurrentDate(now);
    setSelectedDateStr(todayStr);
  };

  const handleOpenDrawer = (dateStr: string) => {
    setSelectedDateStr(dateStr);
    setDrawerDateStr(dateStr);
    setShowAddBlock(false);
  };

  const handleAddBlockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim() || !drawerDateStr) return;

    const taskId = Date.now();
    const taskTitle = newLabel.trim();

    // Create synchronized task with reminders
    addTask({
      id: taskId,
      name: taskTitle,
      title: taskTitle,
      targetDate: drawerDateStr,
      date: drawerDateStr,
      time: newStart,
      priority: newPriority,
      reminderEnabled: newReminderEnabled && Boolean(newStart),
      reminderTime: newReminderEnabled && newStart ? (newReminderTime || newStart) : undefined,
      category: newCategory,
    });

    addTimeBlock({
      date: drawerDateStr,
      startTime: newStart,
      endTime: newEnd,
      label: taskTitle,
      category: newCategory,
      isBreak: newIsBreak,
      taskId: taskId,
    });

    setNewLabel("");
    setNewReminderEnabled(false);
    setShowAddBlock(false);
  };

  // Pure task data isolation: Get strictly isolated tasks & timeblocks for a specific date
  const getItemsForDay = useMemo(() => {
    return (dateStr: string) => {
      const tasksOnDate = (state.tasks || []).filter(
        (t) => t.targetDate === dateStr || t.date === dateStr
      );
      const blocksOnDate = (state.timeBlocks || []).filter((b) => b.date === dateStr);

      const combined: Array<{
        id: string | number;
        taskId?: number | string;
        blockId?: string;
        label: string;
        startTime: string;
        endTime: string;
        category: string;
        priority?: string;
        isBreak: boolean;
        completed: boolean;
        sourceType?: string;
      }> = [];

      const seenTaskIds = new Set<string>();
      const seenBlockIds = new Set<string>();

      blocksOnDate.forEach((b) => {
        seenBlockIds.add(String(b.id));
        const linkedTask = b.taskId
          ? (state.tasks || []).find((t) => String(t.id) === String(b.taskId))
          : undefined;
        if (linkedTask) {
          seenTaskIds.add(String(linkedTask.id));
        }
        combined.push({
          id: b.id,
          taskId: b.taskId,
          blockId: b.id,
          label: b.label || linkedTask?.name || linkedTask?.title || "Untitled Task",
          startTime: b.startTime || linkedTask?.time || "",
          endTime: b.endTime || linkedTask?.endTime || "",
          category: b.category || linkedTask?.category || "General",
          priority: linkedTask?.priority || "medium",
          isBreak: Boolean(b.isBreak),
          completed: Boolean(linkedTask?.completed || linkedTask?.status === "completed"),
          sourceType: b.sourceType || linkedTask?.sourceType,
        });
      });

      tasksOnDate.forEach((t) => {
        if (seenTaskIds.has(String(t.id))) return;
        seenTaskIds.add(String(t.id));
        combined.push({
          id: `task-${t.id}`,
          taskId: t.id,
          blockId: undefined,
          label: t.title || t.name || "Untitled Task",
          startTime: t.time || "",
          endTime: t.endTime || "",
          category: t.category || "General",
          priority: t.priority || "medium",
          isBreak: false,
          completed: Boolean(t.completed || t.status === "completed"),
          sourceType: t.sourceType,
        });
      });

      return combined.sort((a, b) => {
        if (!a.startTime && !b.startTime) return 0;
        if (!a.startTime) return 1;
        if (!b.startTime) return -1;
        return a.startTime.localeCompare(b.startTime);
      });
    };
  }, [state.tasks, state.timeBlocks]);

  // Items for selected date (highlight cards)
  const selectedDayItems = useMemo(
    () => getItemsForDay(selectedDateStr),
    [getItemsForDay, selectedDateStr]
  );
  
  // Items for drawer date with exit persistence
  const [lastActiveDrawerDate, setLastActiveDrawerDate] = useState<string | null>(null);
  useEffect(() => {
    if (drawerDateStr) {
      setLastActiveDrawerDate(drawerDateStr);
      if (drawerContentRef.current) {
        drawerContentRef.current.scrollTop = 0;
      }
    }
  }, [drawerDateStr]);
  const activeDrawerDate = drawerDateStr || lastActiveDrawerDate;
  const drawerDayItems = useMemo(
    () => (activeDrawerDate ? getItemsForDay(activeDrawerDate) : []),
    [getItemsForDay, activeDrawerDate]
  );
  const drawerAnim = useAnimateExit({ isOpen: Boolean(drawerDateStr), durationMs: 220 });

  const getBadgeColor = (category: string, isBreak: boolean) => {
    if (isBreak) return 'bg-[var(--text-muted)]';
    if (!category) return 'bg-[var(--secondary)]';
    return 'bg-[var(--secondary)]';
  };

  const jumpToDay = (offsetFromSelected: number) => {
    const d = parseLocalDate(selectedDateStr);
    d.setDate(d.getDate() + offsetFromSelected);
    const dateStr = formatLocalDate(d);
    
    // Also update calendar month view if we jump across a month or year boundary
    if (d.getMonth() !== currentDate.getMonth() || d.getFullYear() !== currentDate.getFullYear()) {
      setCurrentDate(new Date(d.getFullYear(), d.getMonth(), 1));
    }
    setSelectedDateStr(dateStr);
  };

  const formatShortDate = (dateString: string) => {
    const d = parseLocalDate(dateString);
    
    if (dateString === realToday) return t.planner.today;
    
    const dYesterday = parseLocalDate(realToday);
    dYesterday.setDate(dYesterday.getDate() - 1);
    if (dateString === formatLocalDate(dYesterday)) return t.planner.yesterday;
    
    const dTomorrow = parseLocalDate(realToday);
    dTomorrow.setDate(dTomorrow.getDate() + 1);
    if (dateString === formatLocalDate(dTomorrow)) return t.planner.tomorrow;

    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  // Calculate prev, current, next for the carousel
  const prevDate = parseLocalDate(selectedDateStr);
  prevDate.setDate(prevDate.getDate() - 1);
  const prevDateStr = formatLocalDate(prevDate);

  const nextDate = parseLocalDate(selectedDateStr);
  nextDate.setDate(nextDate.getDate() + 1);
  const nextDateStr = formatLocalDate(nextDate);

  return (
    <div className="planner-premium motion-page relative w-full min-h-[calc(100dvh-80px)]">
      
      <div className="motion-stagger relative z-10 w-full max-w-[1440px] mx-auto px-4 sm:px-6 md:px-8 py-4 sm:py-6 md:py-8 pb-20 h-full flex flex-col">
        
        {/* HEADER */}
        <div className="relative z-50 mb-6 sm:mb-8">
          <h1 className="text-base md:text-lg font-semibold tracking-tight text-foreground">
            {t.planner.title}
          </h1>
          <p className="text-xs sm:text-sm mt-0.5 text-muted-foreground font-normal">
            {t.planner.subtitle}
          </p>
        </div>

        {/* QUICK DAY NAV & TOOLBAR */}
        <div className="planner-toolbar relative z-50 flex flex-col sm:flex-row items-center justify-between gap-3 p-2 w-full mb-6 sm:mb-8">
          
          {/* Quick Day Navigation (Carousel) */}
          <div className="planner-day-tabs flex items-center p-1 relative overflow-hidden w-full max-w-[320px] h-[36px] justify-between touch-manipulation">
            <button 
              type="button"
              onClick={() => jumpToDay(-1)} 
              className="absolute left-1 px-3 py-1.5 rounded-full text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors z-10 w-[95px] text-center touch-manipulation cursor-pointer"
            >
              {formatShortDate(prevDateStr)}
            </button>
            
            <div className="absolute left-1/2 -translate-x-1/2 z-20 transition-all duration-300">
              <button 
                type="button"
                className="px-3.5 py-1.5 rounded-full text-xs font-bold text-[var(--on-primary)] bg-[var(--primary)] hover:bg-[var(--primary-hover)] transition-colors whitespace-nowrap touch-manipulation w-[100px] text-center cursor-pointer shadow-none"
              >
                {formatShortDate(selectedDateStr)}
              </button>
            </div>

            <button 
              type="button"
              onClick={() => jumpToDay(1)} 
              className="absolute right-1 px-3 py-1.5 rounded-full text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors z-10 w-[95px] text-center touch-manipulation cursor-pointer"
            >
              {formatShortDate(nextDateStr)}
            </button>
          </div>
          
          {/* Month Nav + Mini Calendar Picker */}
          <div className="flex items-center justify-center sm:justify-end gap-2 w-full sm:w-auto">
            {/* Previous Month Circular Button */}
            <button 
              type="button"
              onClick={() => changeMonth(-1)} 
              className="w-8 h-8 rounded-full bg-[var(--surface)] hover:bg-[var(--surface-muted)] border border-[var(--border)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] transition-all cursor-pointer shadow-none focus:outline-none focus:ring-2 focus:ring-[var(--secondary)]"
              aria-label="Previous Month"
              title="Previous Month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold tracking-tight text-foreground text-center whitespace-nowrap px-1">
                {monthNames[month]} {year}
              </span>
              
              {/* Custom Popup Calendar Widget */}
              <CalendarWidget 
                currentDate={currentDate} 
                selectedDateStr={selectedDateStr}
                onDateSelect={(date) => {
                  setCurrentDate(date);
                  setSelectedDateStr(formatLocalDate(date));
                }}
                onAddEvent={() => {
                  handleOpenDrawer(selectedDateStr);
                  setShowAddBlock(true);
                }}
              />
            </div>

            {/* Next Month Circular Button */}
            <button 
              type="button"
              onClick={() => changeMonth(1)} 
              className="w-8 h-8 rounded-full bg-[var(--surface)] hover:bg-[var(--surface-muted)] border border-[var(--border)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] transition-all cursor-pointer shadow-none focus:outline-none focus:ring-2 focus:ring-[var(--secondary)]"
              aria-label="Next Month"
              title="Next Month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* MONTHLY GRID */}
        <div className="planner-calendar overflow-hidden flex-1 flex flex-col mb-8">
          
          {/* Days Header */}
          <div className="planner-weekdays grid grid-cols-7 p-2 sm:p-4 gap-1 sm:gap-2">
            {t.planner.weekDays.map(day => (
              <div key={day} className="text-center">
                <div className="inline-block px-1.5 sm:px-4 py-1 sm:py-1.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[9px] sm:text-[10px] font-bold uppercase tracking-wider sm:tracking-widest text-[var(--text-muted)] shadow-none">
                  {day.slice(0, 3)}
                </div>
              </div>
            ))}
          </div>

          {/* Calendar Cells */}
          <div className="grid grid-cols-7 bg-[var(--border)] gap-[1px] flex-1">
            {calendarDays.map((day, i) => {
              const isToday = day.dateStr === realToday;
              const isSelected = day.dateStr === selectedDateStr;
              const itemsForDay = getItemsForDay(day.dateStr);
              
              return (
                <div 
                  key={i} 
                  className={`planner-day-cell relative aspect-square sm:aspect-auto min-h-[50px] xs:min-h-[58px] sm:min-h-[90px] md:min-h-[120px] p-1.5 sm:p-3 transition-all duration-300 group flex flex-col justify-between sm:justify-start ${!day.isCurrentMonth ? 'opacity-35' : ''} ${isSelected ? 'is-selected' : ''}`}
                  onDragOver={handleDragOver}
                  onDrop={(e) => handleDrop(e, day.dateStr)}
                  onClick={() => { setSelectedDateStr(day.dateStr); setDrawerDateStr(day.dateStr); }}
                >
                  {/* Subtle Border Outline */}
                  <div className={`absolute inset-0 border border-transparent group-hover:border-[var(--secondary)] opacity-0 group-hover:opacity-100 pointer-events-none transition-all duration-200 ${isSelected ? 'border-[var(--primary)] opacity-100' : ''}`}></div>
                  
                  {/* Header */}
                  <div className="flex items-center justify-between relative z-10 mb-0.5 sm:mb-3">
                    <div className={`w-5 h-5 sm:w-7 sm:h-7 flex items-center justify-center rounded-full text-[11px] sm:text-xs font-semibold transition-all ${
                      isToday 
                        ? 'is-today-badge bg-[var(--primary-soft)] border border-[var(--secondary)] text-[var(--text)] font-bold shadow-none' 
                        : isSelected 
                        ? 'bg-[var(--primary)] text-[var(--on-primary)] font-bold' 
                        : 'text-[var(--text-muted)] group-hover:text-[var(--text)]'
                    }`}>
                      <span className={isToday ? 'text-[var(--text)] font-bold' : ''}>
                        {day.dayNum}
                      </span>
                    </div>
                    
                    {/* Quick Add Button (Desktop only) */}
                    <button 
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setSelectedDateStr(day.dateStr); setDrawerDateStr(day.dateStr); setShowAddTaskModal(true); }}
                      className="hidden sm:flex opacity-0 group-hover:opacity-100 w-6 h-6 rounded-lg bg-[var(--secondary-soft)] border border-[var(--border)] items-center justify-center text-[var(--secondary-ink)] hover:bg-[var(--primary-soft)] transition-all cursor-pointer shadow-none"
                      title="Add Task"
                    >
                      <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
                    </button>
                  </div>

                  {/* Mobile View: Clean Box-Style Task Dot Indicators */}
                  {itemsForDay.length > 0 && (
                    <div className="sm:hidden flex flex-wrap items-center justify-center gap-1 w-full mt-auto pb-0.5 relative z-10">
                      {itemsForDay.slice(0, 3).map((item) => (
                        <span
                          key={item.id}
                          className={`w-1.5 h-1.5 rounded-full shrink-0 shadow-none ${getBadgeColor(item.category, item.isBreak)}`}
                        />
                      ))}
                      {itemsForDay.length > 3 && (
                        <span className="text-[8px] font-bold text-[var(--secondary-ink)] leading-none">
                          +{itemsForDay.length - 3}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Desktop View: Full Rich Task Badges Container */}
                  <div className="hidden sm:block space-y-1.5 relative z-10">
                    {itemsForDay.slice(0, 4).map(item => (
                      <div 
                        key={item.id}
                        draggable={Boolean(item.blockId)}
                        onDragStart={(e) => { 
                          if (item.blockId) {
                            e.stopPropagation(); 
                            handleDragStart(e, item.blockId); 
                          }
                        }}
                        className={`group/block relative w-full px-2 py-1 rounded-[4px] text-[10px] font-bold truncate transition-all hover:brightness-105 border border-[var(--border)] bg-[var(--surface-muted)] flex items-center gap-1.5 shadow-none ${item.completed ? 'opacity-60 line-through' : ''}`}
                      >
                        <div className={`w-2 h-2 rounded-full flex-shrink-0 ${getBadgeColor(item.category, item.isBreak)}`}></div>
                        <span className="truncate flex-1 text-[var(--text)]" style={{ opacity: item.isBreak ? 0.5 : 1 }}>
                          {item.label}
                        </span>

                        {/* Hover Preview Tooltip */}
                        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 opacity-0 group-hover/block:opacity-100 pointer-events-none transition-all z-50 transform translate-y-[10px] group-hover/block:translate-y-0 w-max max-w-[200px]">
                          <div className="bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] p-3 rounded-xl shadow-none text-left whitespace-normal">
                            <div className="text-xs font-bold text-[var(--text)] mb-1">{item.label}</div>
                            {item.startTime && (
                              <div className="text-[10px] text-[var(--secondary-ink)] flex items-center gap-1 mb-1">
                                <Clock className="w-3 h-3" /> {formatTime12hr(item.startTime)}{item.endTime ? ` - ${formatTime12hr(item.endTime)}` : ""}
                              </div>
                            )}
                            {item.category && <span className="inline-block px-1.5 py-0.5 rounded bg-[var(--secondary-soft)] text-[8px] uppercase tracking-wider text-[var(--text)]">{item.category}</span>}
                          </div>
                        </div>
                      </div>
                    ))}
                    
                    {itemsForDay.length > 4 && (
                      <div className="text-[10px] text-[var(--text-muted)] text-center font-bold pt-1">
                        +{itemsForDay.length - 4} {t.planner.more}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* HIGHLIGHTS SECTION (BOTTOM - VERTICAL PORTRAIT LINE-BY-LINE LIST WITH GLORY AI CHECK ICON) */}
        <div className="fade-in w-full max-w-full sm:max-w-2xl md:max-w-xl lg:max-w-[620px]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-2 h-2 rounded-full bg-[var(--secondary)]"></div>
              <h3 className="text-base sm:text-lg font-bold text-foreground tracking-wide">
                {t.planner.highlightsFor} {parseLocalDate(selectedDateStr).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}
              </h3>
              {selectedDayItems.length > 0 && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--secondary-soft)] text-[var(--secondary-ink)] border border-[var(--border)]">
                  {selectedDayItems.length}
                </span>
              )}
            </div>
          </div>

          {selectedDayItems.length > 0 ? (
            <div className="w-full rounded-2xl bg-[var(--surface)] border border-[var(--border)] divide-y divide-[var(--border)] overflow-hidden shadow-none">
              {selectedDayItems.map((item) => {
                const hasTime = Boolean(item.startTime);
                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      setEditingTask({
                        id: item.id,
                        taskId: item.taskId,
                        blockId: item.blockId,
                        title: item.label,
                        startTime: item.startTime,
                        endTime: item.endTime,
                      });
                      setShowAddTaskModal(true);
                    }}
                    className="flex items-center justify-between gap-3.5 px-4 sm:px-5 py-3.5 hover:bg-[var(--surface-muted)] transition-colors cursor-pointer select-none group"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <GloryCheckIcon
                        checked={item.completed}
                        size={30}
                        onChange={(e) => {
                          e.stopPropagation();
                          handleTogglePlannerItem(item);
                        }}
                      />

                      <div className="min-w-0 flex-1">
                        <h4
                          className={`text-sm sm:text-[15px] font-semibold text-foreground break-words transition-all ${
                            item.isBreak ? "italic opacity-60" : ""
                          } ${item.completed ? "line-through opacity-55" : ""}`}
                          title={item.label}
                        >
                          {item.label || "Untitled Task"}
                        </h4>

                        {hasTime && (
                          <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] mt-0.5">
                            <Clock className="w-3 h-3 text-[var(--secondary-ink)] shrink-0" />
                            <span>
                              {formatTime12hr(item.startTime)}
                              {item.endTime ? ` – ${formatTime12hr(item.endTime)}` : ""}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteConfirmItem({ blockId: item.blockId, taskId: item.taskId, title: item.label });
                        }}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
                        title={state.lang === "bn" ? "মুছে ফেলুন" : "Delete"}
                        aria-label="Delete highlight"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <ChevronRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--text)] transition-colors" />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="w-full bg-[var(--surface)] border border-[var(--border)] border-dashed rounded-2xl py-8 px-4 sm:py-10 flex flex-col items-center justify-center text-center transition-all">
              <PlannerEmptyIllustration className="w-24 h-20 sm:w-28 sm:h-24 mb-3" />
              <p className="text-xs sm:text-sm font-semibold text-[var(--text-muted)] tracking-tight">
                {t.planner.noHighlights || "No highlights for this date."}
              </p>
            </div>
          )}
        </div>

      </div>

      {/* SMOOTH BOTTOM SHEET — Edit details */}
      {mounted && createPortal(
        <AnimatePresence>
          {Boolean(drawerDateStr) && (
            <div className="fixed inset-0 z-[9999] flex flex-col justify-end pointer-events-auto">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.24, ease: "easeOut" }}
                className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-[9998]"
                onClick={() => setDrawerDateStr(null)}
              />

              <motion.div
                ref={drawerContentRef}
                role="dialog"
                aria-modal="true"
                aria-label={t.planner.editDetails}
                initial={prefersReducedMotion ? { opacity: 0 } : { y: "100%" }}
                animate={prefersReducedMotion ? { opacity: 1 } : { y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { y: "100%" }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0.05 }
                    : { type: "spring", stiffness: 360, damping: 34, mass: 0.85 }
                }
                drag="y"
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0, bottom: 0.45 }}
                onDragEnd={(_, info) => {
                  if (info.offset.y > 90 || info.velocity.y > 480) {
                    setDrawerDateStr(null);
                  }
                }}
                className="planner-drawer relative z-[9999] w-full max-w-[520px] mx-auto max-h-[85dvh] flex flex-col rounded-t-[24px] bg-[var(--surface)] border-t border-x border-[var(--border)] overflow-hidden"
                style={{ paddingBottom: "calc(16px + var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))" }}
              >
                {/* Sticky Header Area: Drag handle + Title row + Add/Copy buttons */}
                <div className="shrink-0 px-5 pt-2.5 pb-3.5 border-b border-[var(--border)] bg-[var(--surface)]">
                  <div className="w-10 h-1 rounded-full bg-[var(--border)] mx-auto mb-3 cursor-grab active:cursor-grabbing" aria-hidden="true" />
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h2 className="text-[17px] font-bold text-[var(--text)] leading-none">
                      {t.planner.editDetails}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setDrawerDateStr(null)}
                      className="w-8 h-8 rounded-full flex items-center justify-center transition-colors hover:bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer "
                      aria-label="Close Sheet"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Always-visible compact action buttons */}
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTask(null);
                        setShowAddTaskModal(true);
                      }}
                      className="flex-1 h-10 px-3 rounded-xl font-semibold text-xs sm:text-sm text-white bg-[var(--primary)] hover:opacity-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer "
                    >
                      <Plus className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                      <span>{t.planner.addTask || "Add Task"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCopyTasksModal(true)}
                      className="flex-1 h-10 px-3 rounded-xl font-semibold text-xs sm:text-sm text-[var(--text)] bg-transparent border border-[var(--border)] hover:bg-[var(--surface-muted)] transition-all flex items-center justify-center gap-1.5 cursor-pointer "
                    >
                      <Copy className="w-4 h-4 shrink-0" strokeWidth={2} />
                      <span>{t.planner.copyTasks || "Copy Tasks"}</span>
                    </button>
                  </div>
                </div>

                {/* Independently scrollable task list */}
                <div className="flex-1 overflow-y-auto px-5 py-3.5 overscroll-contain">
                  {drawerDayItems.length > 0 ? (
                    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] divide-y divide-[var(--border)] overflow-hidden">
                      {drawerDayItems.map((item) => {
                        const hasTime = Boolean(item.startTime);
                        return (
                          <div
                            key={item.id}
                            onClick={() => {
                              setEditingTask({
                                id: item.id,
                                taskId: item.taskId,
                                blockId: item.blockId,
                                title: item.label,
                                startTime: item.startTime,
                                endTime: item.endTime,
                              });
                              setShowAddTaskModal(true);
                            }}
                            className="px-3.5 py-3 hover:bg-[var(--surface-muted)] transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <GloryCheckIcon
                                checked={item.completed}
                                size={28}
                                onChange={(e) => {
                                  e.stopPropagation();
                                  handleTogglePlannerItem(item);
                                }}
                              />
                              <div className="space-y-0.5 min-w-0 flex-1">
                                <h4
                                  className={`font-semibold text-sm text-[var(--text)] group-hover:text-[var(--secondary-ink)] transition-colors break-words line-clamp-1 ${
                                    item.completed ? "line-through opacity-60" : ""
                                  }`}
                                  title={item.label}
                                >
                                  {item.label || "Untitled Task"}
                                </h4>
                                {hasTime && (
                                  <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] font-mono">
                                    <Clock className="w-3 h-3 text-[var(--secondary-ink)] shrink-0" />
                                    <span>
                                      {formatTime12hr(item.startTime)}
                                      {item.endTime ? ` – ${formatTime12hr(item.endTime)}` : ""}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteConfirmItem({
                                  blockId: item.blockId,
                                  taskId: item.taskId,
                                  title: item.label,
                                });
                              }}
                              className="text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-muted)] transition-colors p-1.5 rounded-lg cursor-pointer shrink-0"
                              aria-label="Delete task"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                      {state.lang === "bn" ? "এই দিনে এখনো কোনো কাজ নেই" : "No tasks scheduled for this day yet"}
                    </div>
                  )}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* ADD / EDIT TASK MODAL POPUP */}
      <AddTaskModal
        isOpen={showAddTaskModal}
        onClose={() => {
          setShowAddTaskModal(false);
          setEditingTask(null);
        }}
        targetDateStr={drawerDateStr || selectedDateStr || realToday}
        editingTask={editingTask}
      />

      {/* COPY TASKS MODAL POPUP */}
      <CopyTasksModal
        isOpen={showCopyTasksModal}
        onClose={() => setShowCopyTasksModal(false)}
        targetDateStr={drawerDateStr || selectedDateStr || realToday}
      />

      {/* CONFIRM DELETE TASK MODAL */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteConfirmItem)}
        onClose={() => setDeleteConfirmItem(null)}
        onConfirm={handleConfirmDelete}
        title={state.lang === "bn" ? "টাস্কটি মুছে ফেলতে চান?" : "Delete this task?"}
        message={
          state.lang === "bn"
            ? "আপনি কি নিশ্চিত যে এই টাস্কটি মুছে ফেলতে চান? এটি আর ফিরিয়ে আনা যাবে না।"
            : "Are you sure you want to delete this task? This action cannot be undone."
        }
        confirmLabel={state.lang === "bn" ? "মুছুন" : "Delete"}
        cancelLabel={state.lang === "bn" ? "বাতিল" : "Cancel"}
      />
    </div>
  );
}
