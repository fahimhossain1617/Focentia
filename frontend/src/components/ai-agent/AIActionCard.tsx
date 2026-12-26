"use client";

import React, { useRef, useState } from "react";
import { 
  CheckCircle2, 
  Clock, 
  Calendar, 
  Target, 
  FileText, 
  BookOpen, 
  Lightbulb, 
  Compass, 
  Check, 
  X, 
  AlertTriangle,
  Timer,
  Files,
  BookOpenText,
  Shield,
  Settings,
  Home,
  RefreshCw,
  ArrowUpRight,
} from "lucide-react";
import Spinner from "@/components/ui/Spinner";
import { MindSpaceIcon } from "../icons/MindSpaceIcon";
import { PdfNavIcon } from "../icons/PdfNavIcon";
import type { ActionRequest, ActionItem } from "@/types/aiAgent";

interface AIActionCardProps {
  action: ActionRequest;
  isBn?: boolean;
  onConfirm: (actionId: string, selectedItemIds?: string[], updatedItemsOrAction?: any) => void;
  onCancel: (actionId: string) => void;
  onNavigate?: (route: string) => void;
}

function format12hParts(hhmm: string): { text: string; period: string } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || "").trim());
  if (!m) return null;
  const h24 = parseInt(m[1], 10);
  const mins = m[2];
  if (h24 < 0 || h24 > 23) return null;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { text: `${h12}:${mins}`, period };
}

function formatTimeRangeChip(startTime?: string, endTime?: string): string {
  const s = startTime ? format12hParts(startTime) : null;
  const e = endTime ? format12hParts(endTime) : null;
  if (s && e) {
    return s.period === e.period
      ? `${s.text} - ${e.text} ${e.period}`
      : `${s.text} ${s.period} - ${e.text} ${e.period}`;
  }
  if (s) return `${s.text} ${s.period}`;
  if (e) return `- ${e.text} ${e.period}`;
  return "";
}

export const AIActionCard = React.memo(function AIActionCard({
  action,
  isBn = false,
  onConfirm,
  onCancel,
  onNavigate,
}: AIActionCardProps) {
  // For multi-action planning (skip alreadyAdded items by default so user never creates duplicates)
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    if (action.items && action.items.length > 0) {
      return action.items.filter((i) => !i.alreadyAdded).map((i) => i.id);
    }
    return [];
  });
  const submitGuardRef = useRef(false);

  // Track optional start and end times per item (never invent defaults)
  const [itemTimes, setItemTimes] = useState<Record<string, { start?: string; end?: string }>>(() => {
    const map: Record<string, { start?: string; end?: string }> = {};
    if (action.items && action.items.length > 0) {
      action.items.forEach((item) => {
        const start = (item as any).time || item.payload?.time || "";
        const end = (item as any).endTime || item.payload?.endTime || "";
        if (start || end) {
          map[item.id] = { start: start || undefined, end: end || undefined };
        }
      });
    }
    return map;
  });

  const [openPickerRowId, setOpenPickerRowId] = useState<string | null>(null);

  // Track single task date, optional start time and optional end time
  const [singleTaskDate, setSingleTaskDate] = useState<string>(() => {
    return action.parameters?.targetDate || new Date().toISOString().split("T")[0];
  });

  const [singleTaskTime, setSingleTaskTime] = useState<string>(() => {
    return action.parameters?.time || action.parameters?.startTime || "";
  });

  const [singleTaskEndTime, setSingleTaskEndTime] = useState<string>(() => {
    return action.parameters?.endTime || "";
  });

  const [singlePickerOpen, setSinglePickerOpen] = useState(false);

  const toggleItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const getActionIcon = () => {
    switch (action.type) {
      case "create_focus_session":
      case "open_focus":
        return <Target className="w-4 h-4 text-[var(--secondary-ink)]" />;
      case "open_timer":
        return <Timer className="w-4 h-4 text-[var(--secondary-ink)]" />;
      case "open_planner":
      case "create_task":
      case "create_tasks":
      case "update_task":
      case "complete_task":
      case "delete_task":
      case "copy_tasks_to_date":
        return <Calendar className="w-4 h-4 text-[var(--secondary-ink)]" />;
      case "open_notes":
      case "open_tasks":
      case "open_note":
      case "create_note":
      case "create_notes_tree":
      case "delete_note":
      case "retry_save_note":
        return <Files className="w-4 h-4 text-[var(--secondary-ink)]" />;
      case "open_pdf":
        return <PdfNavIcon className="w-4 h-4 text-[var(--secondary-ink)]" active />;
      case "open_diary":
      case "create_diary_entry":
      case "create_diary_topic":
      case "delete_diary_entry":
        return <BookOpenText className="w-4 h-4 text-[var(--secondary-ink)]" />;
      case "open_mind":
      case "open_problem_solver":
      case "open_idea_space":
      case "create_problem_solver":
      case "create_idea":
      case "create_free_write":
        return <MindSpaceIcon className="w-4 h-4 text-[var(--secondary-ink)]" />;
      case "open_timelog":
      case "open_learning":
      case "open_skill_builder":
      case "create_skill_roadmap":
      case "log_activity":
        return <Clock className="w-4 h-4 text-[var(--secondary-ink)]" />;
      case "open_blocker":
        return <Shield className="w-4 h-4 text-[var(--secondary-ink)]" />;
      case "open_settings":
        return <Settings className="w-4 h-4 text-[var(--secondary-ink)]" />;
      case "open_dashboard":
      case "open_today":
        return <Home className="w-4 h-4 text-[var(--secondary-ink)]" />;
      default:
        return <Compass className="w-4 h-4 text-[var(--secondary-ink)]" />;
    }
  };

  const getActionBadgeLabel = () => {
    if (action.type.startsWith("open_")) {
      return isBn ? "নেভিগেশন" : "Navigation";
    }
    if (action.isDestructive) {
      return isBn ? "স্থায়ীভাবে মুছে ফেলা" : "Permanent Deletion";
    }
    switch (action.type) {
      case "create_focus_session":
        return isBn ? "ফোকাস সেশন" : "Focus Session";
      case "create_task":
      case "create_tasks":
        return isBn ? "প্ল্যানারে যোগ" : "Add to Planner";
      case "complete_task":
        return isBn ? "টাস্ক সম্পন্ন" : "Complete Task";
      case "create_note":
        return isBn ? "নোটস ও ফাইলস" : "Notes & Files";
      case "create_diary_entry":
        return isBn ? "ডায়েরি এন্ট্রি" : "Diary Entry";
      case "create_problem_solver":
        return isBn ? "সমস্যা সমাধান" : "Problem Solver";
      case "create_idea":
        return isBn ? "আইডিয়া বক্স" : "Idea Capture";
      case "create_skill_roadmap":
        return isBn ? "স্কিল রোডম্যাপ" : "Skill Roadmap";
      default:
        return isBn ? "অ্যাকশন প্রস্তাব" : "Proposed Action";
    }
  };

  const getConfirmButtonText = () => {
    if (action.type === "open_focus" || action.type === "open_timer") {
      return isBn ? "ফোকাস খুলুন" : "Open Focus";
    }
    if (action.type === "open_planner") {
      return isBn ? "প্ল্যানার খুলুন" : "Open Planner";
    }
    if (action.type === "open_diary") {
      return isBn ? "ডায়েরি খুলুন" : "Open Diary";
    }
    if (action.type === "open_notes" || action.type === "open_tasks") {
      return isBn ? "নোটস খুলুন" : "Open Notes";
    }
    if (action.type === "open_note") {
      return isBn ? "নোট খুলুন" : "Open Note";
    }
    if (action.type === "open_pdf") {
      return isBn ? "PDF রিডার খুলুন" : "Open PDF Reader";
    }
    if (action.type === "open_blocker") {
      return isBn ? "ব্লকার খুলুন" : "Open Blocker";
    }
    if (action.type === "retry_save_note") {
      return isBn ? "আবার চেষ্টা করুন" : "Retry";
    }
    if (action.type === "open_mind" || action.type === "open_problem_solver" || action.type === "open_idea_space") {
      return isBn ? "মাইন্ড স্পেস খুলুন" : "Open Mind Space";
    }
    if (action.type === "open_learning" || action.type === "open_timelog" || action.type === "open_skill_builder") {
      return isBn ? "টাইম লগ খুলুন" : "Open Time Log";
    }
    if (action.type === "open_dashboard" || action.type === "open_today") {
      return isBn ? "ড্যাশবোর্ড খুলুন" : "Open Dashboard";
    }
    if (action.type.startsWith("open_")) {
      return action.title || (isBn ? "খুলুন" : "Open");
    }
    if (action.type === "create_focus_session") {
      return isBn ? "ফোকাস শুরু করুন" : "Start Focus";
    }
    if (action.type === "create_tasks") {
      return isBn
        ? `যোগ করুন (${selectedIds.length})`
        : `Add Selected (${selectedIds.length})`;
    }
    if (action.type === "create_task") {
      return isBn ? "টাস্ক যোগ করুন" : "Add Task";
    }
    if (action.type === "complete_task") {
      return isBn ? "সম্পন্ন করুন" : "Mark Complete";
    }
    if (action.isDestructive) {
      return isBn ? "মুছে ফেলুন" : "Confirm Delete";
    }
    if (action.type === "create_note") {
      return isBn ? "নোট তৈরি করুন" : "Create Note";
    }
    if (action.type === "create_diary_entry") {
      return isBn ? "ডায়েরি লিখুন" : "Save Entry";
    }
    return isBn ? "নিশ্চিত করুন" : "Confirm";
  };

  const isExecuting = action.status === "executing";
  const isCompleted = action.status === "completed";
  const isCancelled = action.status === "cancelled";
  const isFailed = action.status === "failed";
  const isPending = action.status === "pending" || action.status === "ready" || action.status === "confirmed" || !action.status;

  if (!isPending && submitGuardRef.current) {
    submitGuardRef.current = false;
  }

  // Compact tappable chip mode for `show_action_button` / feature shortcuts
  if (action.isCompactChip && action.type.startsWith("open_")) {
    return (
      <button
        type="button"
        onClick={() => onConfirm(action.id)}
        className="mt-1.5 inline-flex items-center gap-2 px-3.5 py-2 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--text)] text-xs font-semibold transition-all shadow-xs w-fit max-w-full cursor-pointer"
        aria-label={action.title}
      >
        {getActionIcon()}
        <span className="truncate">{action.title}</span>
        <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
      </button>
    );
  }

  // Compact verified Saved Item Card (`open_note` after verified Dexie save)
  if (action.type === "open_note" && isCompleted) {
    return (
      <div
        className="mt-2 rounded-xl px-3.5 py-2.5 border border-[var(--border)] bg-card/90 shadow-xs max-w-md w-full flex items-center justify-between gap-3"
        role="region"
        aria-label={action.title}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[var(--secondary-soft)] flex items-center justify-center shrink-0">
            <Files className="w-4 h-4 text-[var(--secondary-ink)]" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-foreground truncate">{action.title}</div>
            <div className="text-[11px] text-muted-foreground truncate">
              {action.locationLabel || (isBn ? "নোটস ও ফাইলস" : "Notes & Files")}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onConfirm(action.id)}
          className="px-3 py-1.5 rounded-lg bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <span>{isBn ? "খুলুন" : "Open"}</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      className={`mt-2.5 mb-1 rounded-xl p-3.5 border transition-all text-left max-w-md w-full ${
        action.isDestructive
          ? "bg-[var(--danger)]/10 border-[var(--danger)]/30 text-[var(--danger)]"
          : "bg-card/90 border-border text-foreground shadow-sm backdrop-blur-md"
      }`}
      role="region"
      aria-label={action.title}
    >
      {/* Top Header Badge */}
      <div className="flex items-center justify-between gap-2 mb-2 pb-2 border-b border-border/40">
        <div className="flex items-center gap-2 text-xs font-semibold">
          {getActionIcon()}
          <span className="uppercase tracking-wider text-[11px] text-muted-foreground font-mono">
            {getActionBadgeLabel()}
          </span>
        </div>
        {action.isDestructive && (
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--danger)]/15 text-[var(--danger)] flex items-center gap-1">
            <AlertTriangle className="w-3 h-3" />
            {isBn ? "সতর্কতা" : "Caution"}
          </span>
        )}
      </div>

      {/* Action Title & Main Description */}
      <div className="text-sm font-semibold text-foreground mb-1 leading-snug">
        {action.title}
      </div>

      {action.description && (
        <div className="text-xs text-muted-foreground mb-2 whitespace-pre-line leading-relaxed">
          {action.description}
        </div>
      )}

      {/* Focus Timer Details */}
      {action.type === "create_focus_session" && (
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--secondary-ink)] bg-[var(--secondary-soft)] border border-[var(--border)] px-2.5 py-1.5 rounded-lg mb-3 shadow-xs">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>
            {action.parameters.durationMinutes || 25} {isBn ? "মিনিট" : "minutes"} • {action.parameters.goal || "Deep Focus"}
          </span>
        </div>
      )}

      {/* Planner Single Task Details */}
      {action.type === "create_task" && (
        <div className="flex flex-col gap-2.5 text-xs text-muted-foreground mb-3.5">
          {/* Interactive Date Picker */}
          <div className="flex items-center gap-3 bg-muted/40 px-3.5 py-2 rounded-xl border border-border/40 w-fit max-w-full">
            <Calendar className="w-4 h-4 text-[var(--secondary-ink)] shrink-0" />
            <input
              type="date"
              value={singleTaskDate}
              disabled={!isPending}
              onChange={(e) => setSingleTaskDate(e.target.value)}
              className="!w-auto min-w-[130px] bg-transparent text-[12px] font-mono text-foreground focus:outline-none cursor-pointer"
              title={isBn ? "তারিখ নির্বাচন করুন" : "Select date"}
            />
          </div>

          {/* Optional Time Chip / Compact Clock Picker */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              {singleTaskTime || singleTaskEndTime ? (
                <div className="inline-flex items-center gap-1.5 bg-muted/40 px-2.5 py-1 rounded-full border border-border/50 text-[11px] font-medium text-foreground">
                  <button
                    type="button"
                    disabled={!isPending}
                    onClick={() => isPending && setSinglePickerOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-default"
                    title={isBn ? "সময় পরিবর্তন করুন" : "Edit time"}
                  >
                    <Clock className="w-3 h-3 text-[var(--secondary-ink)]" />
                    <span>{formatTimeRangeChip(singleTaskTime, singleTaskEndTime)}</span>
                  </button>
                  {isPending && (
                    <button
                      type="button"
                      onClick={() => {
                        setSingleTaskTime("");
                        setSingleTaskEndTime("");
                        setSinglePickerOpen(false);
                      }}
                      className="text-muted-foreground hover:text-foreground cursor-pointer ml-0.5"
                      aria-label={isBn ? "সময় মুছুন" : "Clear time"}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ) : isPending ? (
                <button
                  type="button"
                  onClick={() => setSinglePickerOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-border/50 bg-muted/30 hover:bg-muted/50 text-[11px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  aria-label={isBn ? "সময় যোগ করুন" : "Add time"}
                  title={isBn ? "সময় যোগ করুন" : "Add time"}
                >
                  <Clock className="w-3.5 h-3.5 text-[var(--secondary-ink)]" />
                  <span>{isBn ? "সময় যোগ করুন" : "Add time"}</span>
                </button>
              ) : null}
            </div>

            {isPending && singlePickerOpen && (
              <div className="flex flex-wrap items-center gap-2 bg-muted/40 px-3 py-2 rounded-xl border border-border/40 text-[11px]">
                <label className="flex items-center gap-1.5">
                  <span className="text-muted-foreground">{isBn ? "শুরু" : "Start"}</span>
                  <input
                    type="time"
                    value={singleTaskTime}
                    onChange={(e) => setSingleTaskTime(e.target.value)}
                    className="bg-background/80 px-1.5 py-0.5 rounded border border-border/50 text-[11px] font-mono text-foreground focus:outline-none"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  <span className="text-muted-foreground">{isBn ? "শেষ" : "End"}</span>
                  <input
                    type="time"
                    value={singleTaskEndTime}
                    onChange={(e) => setSingleTaskEndTime(e.target.value)}
                    className="bg-background/80 px-1.5 py-0.5 rounded border border-border/50 text-[11px] font-mono text-foreground focus:outline-none"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setSinglePickerOpen(false)}
                  className="ml-auto px-2 py-0.5 rounded bg-[var(--primary)] text-[var(--on-primary)] text-[10px] font-semibold cursor-pointer"
                >
                  {isBn ? "ঠিক আছে" : "Done"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Multi-Task Planning List with Checkboxes & Compact Optional Time Pickers (grows naturally) */}
      {action.type === "create_tasks" && action.items && action.items.length > 0 && (
        <div className="space-y-1 my-2 bg-muted/20 p-1.5 rounded-xl border border-border/40">
          {action.items.map((item: ActionItem) => {
            const isChecked = selectedIds.includes(item.id);
            const rowTime = itemTimes[item.id] || {};
            const chipLabel = formatTimeRangeChip(rowTime.start, rowTime.end);
            const isPickerOpen = openPickerRowId === item.id;
            return (
              <div
                key={item.id}
                className={`rounded-lg text-xs transition-colors ${
                  isChecked
                    ? "bg-primary/10 border border-primary/30 text-foreground font-medium"
                    : "bg-background/40 hover:bg-muted/30 text-muted-foreground border border-transparent"
                }`}
              >
                <div className="flex items-center justify-between gap-2 px-2 py-1.5">
                  <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={!isPending}
                      onChange={() => toggleItem(item.id)}
                      className="rounded border-border text-primary w-3.5 h-3.5 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate font-medium leading-snug">{item.title}</span>
                        {item.alreadyAdded && (
                          <span className="shrink-0 text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground border border-border/50">
                            {isBn ? "আগেই যোগ করা আছে" : "Already added"}
                          </span>
                        )}
                      </div>
                      {item.subtitle && (
                        <div className="text-[10px] text-muted-foreground truncate leading-tight">{item.subtitle}</div>
                      )}
                    </div>
                  </label>

                  {/* Compact Clock Chip or Small Clock Icon Button */}
                  <div className="flex items-center shrink-0" onClick={(e) => e.stopPropagation()}>
                    {chipLabel ? (
                      <div className="inline-flex items-center gap-1 bg-background/85 px-2 py-0.5 rounded-full border border-border/50 text-[10.5px] font-medium text-foreground">
                        <button
                          type="button"
                          disabled={!isPending}
                          onClick={() => isPending && setOpenPickerRowId(isPickerOpen ? null : item.id)}
                          className="inline-flex items-center gap-1 cursor-pointer disabled:cursor-default"
                          title={isBn ? "সময় পরিবর্তন করুন" : "Edit time"}
                        >
                          <Clock className="w-3 h-3 text-[var(--secondary-ink)] shrink-0" />
                          <span className="whitespace-nowrap">{chipLabel}</span>
                        </button>
                        {isPending && (
                          <button
                            type="button"
                            onClick={() => {
                              setItemTimes((prev) => {
                                const next = { ...prev };
                                delete next[item.id];
                                return next;
                              });
                              if (isPickerOpen) setOpenPickerRowId(null);
                            }}
                            className="text-muted-foreground hover:text-foreground cursor-pointer"
                            aria-label={isBn ? "সময় মুছুন" : "Clear time"}
                            title={isBn ? "সময় মুছুন" : "Clear time"}
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    ) : isPending ? (
                      <button
                        type="button"
                        onClick={() => setOpenPickerRowId(isPickerOpen ? null : item.id)}
                        className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                          isPickerOpen
                            ? "bg-[var(--primary)] text-[var(--on-primary)]"
                            : "hover:bg-background/80 text-[var(--text-muted)] hover:text-foreground"
                        }`}
                        aria-label={isBn ? "সময় সেট করুন" : "Set time"}
                        title={isBn ? "সময় সেট করুন" : "Set time"}
                      >
                        <Clock className="w-3.5 h-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Compact inline Start/End picker */}
                {isPending && isPickerOpen && (
                  <div
                    className="flex flex-wrap items-center gap-2 px-2.5 pb-2 pt-1 border-t border-border/30 text-[11px]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <label className="flex items-center gap-1">
                      <span className="text-muted-foreground">{isBn ? "শুরু" : "Start"}</span>
                      <input
                        type="time"
                        value={rowTime.start || ""}
                        onChange={(e) => {
                          const val = e.target.value || undefined;
                          setItemTimes((prev) => ({
                            ...prev,
                            [item.id]: { ...prev[item.id], start: val },
                          }));
                        }}
                        className="bg-background/90 px-1.5 py-0.5 rounded border border-border/50 text-[11px] font-mono text-foreground focus:outline-none"
                      />
                    </label>
                    <label className="flex items-center gap-1">
                      <span className="text-muted-foreground">{isBn ? "শেষ" : "End"}</span>
                      <input
                        type="time"
                        value={rowTime.end || ""}
                        onChange={(e) => {
                          const val = e.target.value || undefined;
                          setItemTimes((prev) => ({
                            ...prev,
                            [item.id]: { ...prev[item.id], end: val },
                          }));
                        }}
                        className="bg-background/90 px-1.5 py-0.5 rounded border border-border/50 text-[11px] font-mono text-foreground focus:outline-none"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setItemTimes((prev) => {
                          const next = { ...prev };
                          delete next[item.id];
                          return next;
                        });
                        setOpenPickerRowId(null);
                      }}
                      className="text-[10.5px] text-muted-foreground hover:text-foreground underline cursor-pointer"
                    >
                      {isBn ? "মুছুন" : "Clear"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenPickerRowId(null)}
                      className="ml-auto px-2 py-0.5 rounded bg-[var(--primary)] text-[var(--on-primary)] text-[10.5px] font-semibold cursor-pointer"
                    >
                      {isBn ? "ঠিক আছে" : "Done"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Notes / Diary Content preview */}
      {(action.type === "create_note" || action.type === "create_diary_entry") && action.parameters.content && (
        <div className="text-xs bg-muted/20 p-2.5 rounded-lg border border-border/30 text-muted-foreground italic mb-3 line-clamp-3">
          &ldquo;{action.parameters.content}&rdquo;
        </div>
      )}

      {/* Problem Solver steps preview */}
      {action.type === "create_problem_solver" && Array.isArray(action.parameters.solutionSteps) && (
        <div className="text-xs bg-muted/20 p-2.5 rounded-lg border border-border/30 mb-3 space-y-1">
          <div className="font-semibold text-foreground text-[11px]">
            {isBn ? "পরিকল্পিত ধাপসমূহ:" : "Action Steps:"}
          </div>
          {action.parameters.solutionSteps.map((step: string, idx: number) => (
            <div key={idx} className="text-muted-foreground text-[11px] truncate">
              {idx + 1}. {step}
            </div>
          ))}
        </div>
      )}

      {/* STATUS = COMPLETED (Success state with reliable deep link navigation) */}
      {isCompleted && (
        <div className="pt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)]">
          <div className="flex items-center gap-1.5 text-xs text-[var(--secondary-ink)] font-medium">
            <CheckCircle2 className="w-4 h-4 text-[var(--secondary)]" />
            <span>{action.resultMessage || (isBn ? "সম্পন্ন হয়েছে" : "Completed")}</span>
          </div>
          {(() => {
            const targetNav = action.navigationRoute || (
              action.type.includes("task") || action.type.includes("planner")
                ? "planner"
                : action.type.includes("focus")
                ? "focus"
                : action.type.includes("skill") || action.type.includes("learning")
                ? "learning"
                : action.type.includes("diary")
                ? "diary"
                : action.type.includes("note")
                ? "tasks"
                : action.type.includes("mind") || action.type.includes("idea") || action.type.includes("problem")
                ? "mind"
                : null
            );
            if (!targetNav || !onNavigate) return null;
            return (
              <button
                type="button"
                onClick={() => onNavigate(targetNav)}
                className="px-3 py-1.5 text-xs rounded-lg bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] font-medium transition-colors flex items-center gap-1.5 shadow-none"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>
                  {targetNav === "focus"
                    ? isBn ? "ফোকাস খুলুন" : "Open Focus"
                    : targetNav === "planner"
                    ? isBn ? "প্ল্যানার দেখুন" : "View Planner"
                    : targetNav === "diary"
                    ? isBn ? "ডায়েরি দেখুন" : "View Diary"
                    : targetNav === "mind"
                    ? isBn ? "মাইন্ড হাব খুলুন" : "Open Mind Hub"
                    : targetNav === "tasks"
                    ? isBn ? "নোটস খুলুন" : "Open Notes"
                    : targetNav === "learning"
                    ? isBn ? "টাইম লগ খুলুন" : "Open Time Log"
                    : isBn ? "ফিচার খুলুন" : "Open"}
                </span>
              </button>
            );
          })()}
        </div>
      )}

      {/* STATUS = CANCELLED */}
      {isCancelled && (
        <div className="pt-1 text-xs text-muted-foreground italic flex items-center gap-1.5">
          <X className="w-3.5 h-3.5" />
          <span>{isBn ? "বাতিল করা হয়েছে" : "Cancelled"}</span>
        </div>
      )}

      {/* STATUS = FAILED (including retry_save_note) */}
      {isFailed && (
        <div className="pt-1.5 flex items-center justify-between gap-2 text-xs text-[var(--danger)] border-t border-[var(--danger)]/20">
          <span className="min-w-0 truncate">{action.resultMessage || (isBn ? "সেভ করা যায়নি" : "Save failed")}</span>
          <button
            type="button"
            onClick={() => {
              if (submitGuardRef.current) return;
              submitGuardRef.current = true;
              onConfirm(action.id, selectedIds);
            }}
            className="px-2.5 py-1 rounded-lg bg-[var(--danger)] text-[var(--on-primary)] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer hover:opacity-90"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{isBn ? "আবার চেষ্টা" : "Retry"}</span>
          </button>
        </div>
      )}

      {/* STATUS = PENDING: ACTION BUTTONS (CONFIRM / CANCEL) */}
      {isPending && (
        <div className="flex items-center gap-2 pt-2 border-t border-border/40 mt-1">
          <button
            type="button"
            disabled={isExecuting || (action.type === "create_tasks" && selectedIds.length === 0)}
            onClick={() => {
              if (submitGuardRef.current || isExecuting) return;
              submitGuardRef.current = true;
              if (action.type === "create_tasks" && action.items) {
                const updatedItems = action.items.map((item) => {
                  const rowTime = itemTimes[item.id];
                  const start = rowTime?.start || (item as any).time || item.payload?.time || "";
                  const end = rowTime?.end || (item as any).endTime || item.payload?.endTime || "";
                  return {
                    ...item,
                    time: start || undefined,
                    endTime: end || undefined,
                    payload: {
                      ...(item.payload || {}),
                      time: start || undefined,
                      endTime: end || undefined,
                    },
                  };
                });
                onConfirm(action.id, selectedIds, updatedItems);
              } else if (action.type === "create_task") {
                const updatedAction = {
                  ...action,
                  parameters: {
                    ...action.parameters,
                    targetDate: singleTaskDate,
                    time: singleTaskTime || undefined,
                    startTime: singleTaskTime || undefined,
                    endTime: singleTaskEndTime || undefined,
                  },
                };
                onConfirm(action.id, undefined, updatedAction);
              } else {
                onConfirm(action.id, selectedIds);
              }
            }}
            className={`flex-1 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all shadow-sm ${
              action.isDestructive
                ? "bg-[var(--danger)] hover:opacity-90 text-[var(--on-primary)]"
                : "bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)]"
            } disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer`}
          >
            {isExecuting ? (
              <>
                <Spinner size={16} tone="current" />
                <span>{isBn ? "কাজ হচ্ছে…" : "Working…"}</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>{getConfirmButtonText()}</span>
              </>
            )}
          </button>

          {!action.type.startsWith("open_") && (
            <button
              type="button"
              disabled={isExecuting}
              onClick={() => onCancel(action.id)}
              className="px-3.5 py-2.5 rounded-xl text-xs font-medium border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--text)] transition-all flex items-center justify-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>{isBn ? "এখন নয়" : "Cancel"}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
});

export default AIActionCard;
