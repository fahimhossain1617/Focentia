"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useAppContext } from "../../context/AppContext";
import { useNotificationCenter } from "../../hooks/useNotificationCenter";
import { NotificationOrbAvatar } from "./NotificationOrbAvatar";
import {
  Bell,
  X,
  CheckCheck,
  Trash2,
  Settings,
  Info,
  ExternalLink,
  Clock,
  Check,
} from "lucide-react";
import { AppNotification } from "../../types";
import { localNotificationScheduler } from "../../services/localNotificationScheduler";

interface NotificationCenterProps {
  isOpen: boolean;
  onClose: () => void;
}

// Relative time formatter helper
function formatTimeAgo(timestampStr: string, isBn: boolean): string {
  try {
    const time = new Date(timestampStr).getTime();
    if (isNaN(time)) return "";

    const now = Date.now();
    const diffSec = Math.floor((now - time) / 1000);

    if (diffSec < 45) {
      return isBn ? "এইমাত্র" : "Just now";
    }
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) {
      return isBn ? `${diffMin} মিনিট আগে` : `${diffMin}m ago`;
    }
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) {
      return isBn ? `${diffHour} ঘণ্টা আগে` : `${diffHour}h ago`;
    }
    const diffDays = Math.floor(diffHour / 24);
    if (diffDays === 1) {
      return isBn ? "গতকাল" : "Yesterday";
    }
    if (diffDays < 7) {
      return isBn ? `${diffDays} দিন আগে` : `${diffDays}d ago`;
    }
    const date = new Date(time);
    return date.toLocaleDateString(isBn ? "bn-BD" : "en-US", {
      month: "short",
      day: "numeric",
    });
  } catch {
    return "";
  }
}

// Category app tag formatter
function getAppTag(notif: AppNotification, isBn: boolean): string {
  const cat = notif.category || notif.type;
  switch (cat) {
    case "daily_plan":
      return isBn ? "ফোসেন্টিয়া - আজকের প্ল্যান" : "FOCENTIA - DAILY PLAN";
    case "focus_reminder":
    case "focus":
      return isBn ? "ফোসেন্টিয়া - ফোকাস" : "FOCENTIA - FOCUS";
    case "task_start":
      return isBn ? "ফোসেন্টিয়া - টাস্ক শুরু" : "FOCENTIA - TASK START";
    case "task_pre_reminder":
      return isBn ? "ফোসেন্টিয়া - আসন্ন টাস্ক" : "FOCENTIA - TASK DUE SOON";
    case "task_incomplete":
      return isBn ? "ফোসেন্টিয়া - কাজের খবর" : "FOCENTIA - TASK CHECK-IN";
    case "skill_reminder":
    case "learning":
      return isBn ? "ফোসেন্টিয়া - চর্চা" : "FOCENTIA - PRACTICE";
    case "task_completed":
      return isBn ? "ফোসেন্টিয়া - সম্পন্ন" : "FOCENTIA - COMPLETED";
    case "focus_completed":
      return isBn ? "ফোসেন্টিয়া - ফোকাস সম্পন্ন" : "FOCENTIA - FOCUS DONE";
    case "break_time":
      return isBn ? "ফোসেন্টিয়া - বিরতি" : "FOCENTIA - BREAK";
    case "streak_milestone":
      return isBn ? "ফোসেন্টিয়া - স্ট্রিক" : "FOCENTIA - STREAK";
    default:
      return isBn ? "ফোসেন্টিয়া" : "FOCENTIA";
  }
}

export default function NotificationCenter({ isOpen, onClose }: NotificationCenterProps) {
  const { state, navigateTo } = useAppContext();
  const {
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    dismissNotification,
    clearAll,
    browserPermission,
    requestBrowserPermission,
  } = useNotificationCenter();

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const isLight = state.theme?.mode === "light";
  const isBn = state.lang === "bn";
  const isNative = localNotificationScheduler.isNativeAndroid();
  const panelRef = useRef<HTMLDivElement>(null);

  // Clean up selectedIds that are no longer in notifications
  useEffect(() => {
    if (selectedIds.size > 0) {
      const currentIds = new Set(notifications.map((n) => n.id));
      setSelectedIds((prev) => {
        const next = new Set<string>();
        prev.forEach((id) => {
          if (currentIds.has(id)) next.add(id);
        });
        return next;
      });
    }
  }, [notifications, selectedIds.size]);

  // Split notifications into TODAY and EARLIER
  const { todayList, earlierList } = useMemo(() => {
    const todayStr = new Date().toISOString().split("T")[0];
    const today: AppNotification[] = [];
    const earlier: AppNotification[] = [];

    notifications.forEach((n) => {
      const nDate = n.timestamp ? n.timestamp.split("T")[0] : "";
      if (nDate === todayStr) {
        today.push(n);
      } else {
        earlier.push(n);
      }
    });

    return { todayList: today, earlierList: earlier };
  }, [notifications]);

  // Close on Escape key
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const handleNotificationClick = (notif: AppNotification) => {
    markAsRead(notif.id);
    if (notif.actionRoute) {
      navigateTo(notif.actionRoute);
      onClose();
    }
  };

  const handleOpenSettings = () => {
    onClose();
    navigateTo("settings");
    if (typeof window !== "undefined") {
      window.location.hash = "#settings/account/notifications";
    }
  };

  const handleToggleSelectAll = () => {
    if (selectedIds.size === notifications.length && notifications.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(notifications.map((n) => n.id)));
    }
  };

  const handleToggleSelectItem = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleDeleteSelected = () => {
    selectedIds.forEach((id) => {
      dismissNotification(id);
    });
    setSelectedIds(new Set());
  };

  const isAllSelected = notifications.length > 0 && selectedIds.size === notifications.length;

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop for outside clicks */}
          <div
            onClick={onClose}
            className="fixed inset-0 z-50 bg-black/20 dark:bg-black/40"
            aria-hidden="true"
          />

          {/* Responsive Notification Panel */}
          <motion.div
            ref={panelRef}
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 450, damping: 32 }}
            className="fixed top-4 right-3 left-3 sm:left-auto sm:right-6 sm:w-[540px] md:w-[600px] max-h-[88vh] z-50 flex flex-col rounded-[20px] border shadow-[0_20px_50px_rgba(0,0,0,0.35)] overflow-hidden bg-[var(--surface)] border-[var(--border)] text-[var(--text)]"
            role="dialog"
            aria-modal="true"
            aria-label="Notification Center"
          >
            {/* 1. Header Bar */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b shrink-0 border-[var(--border)] bg-[var(--surface-muted)]">
              <div className="flex items-center gap-2.5">
                <h2 className="text-[15px] font-bold tracking-tight">
                  {isBn ? "নোটিফিকেশন" : "Notifications"}
                </h2>
                {unreadCount > 0 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--secondary-soft)] text-[var(--secondary-ink)]">
                    {unreadCount} {isBn ? "নতুন" : "new"}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {/* Mark All as Read Button */}
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllAsRead}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer text-[var(--secondary-ink)] hover:bg-[var(--secondary-soft)]"
                    title={isBn ? "সব পড়া হয়েছে মার্ক করুন" : "Mark all as read"}
                  >
                    <CheckCheck size={14} />
                    <span className="hidden xs:inline">{isBn ? "পড়া হয়েছে" : "Read all"}</span>
                  </button>
                )}

                {/* Direct Link to Main Settings Page */}
                <button
                  type="button"
                  onClick={handleOpenSettings}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
                  title={isBn ? "নোটিফিকেশন সেটিংস" : "Notification Settings"}
                  aria-label="Notification Settings"
                >
                  <Settings size={16} />
                </button>

                {/* Close Button */}
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer ml-1"
                  aria-label="Close"
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            {/* 2. Bulk Selection / Action Toolbar (when items exist) */}
            {notifications.length > 0 && (
              <div className="px-5 py-2 border-b flex items-center justify-between text-xs shrink-0 select-none border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)]">
                {/* Select All Checkbox */}
                <button
                  type="button"
                  onClick={handleToggleSelectAll}
                  className="flex items-center gap-2 text-xs font-medium hover:text-[var(--text)] transition-colors cursor-pointer bg-transparent border-none p-0"
                >
                  <div
                    className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-all ${
                      isAllSelected
                        ? "bg-[var(--primary)] border-[var(--primary)] text-[var(--on-primary)]"
                        : selectedIds.size > 0
                        ? "bg-[var(--secondary-soft)] border-[var(--secondary)] text-[var(--secondary-ink)]"
                        : "border-[var(--border)] bg-[var(--surface)]"
                    }`}
                  >
                    {isAllSelected && <Check size={11} strokeWidth={3} />}
                    {!isAllSelected && selectedIds.size > 0 && (
                      <span className="w-1.5 h-1.5 rounded-sm bg-[var(--secondary)]" />
                    )}
                  </div>
                  <span>
                    {isBn ? "সব নির্বাচন করুন" : "Select all"}
                    {selectedIds.size > 0 && ` (${selectedIds.size})`}
                  </span>
                </button>

                {/* Bulk Actions: Delete Selected vs Clear All */}
                <div className="flex items-center gap-2">
                  {selectedIds.size > 0 ? (
                    <button
                      type="button"
                      onClick={handleDeleteSelected}
                      className="px-2.5 py-1 text-xs font-semibold text-[var(--danger)] hover:bg-[var(--danger)]/10 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 "
                    >
                      <Trash2 size={13} />
                      <span>{isBn ? `মুছুন (${selectedIds.size})` : `Delete (${selectedIds.size})`}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={clearAll}
                      className="px-2 py-1 text-xs font-semibold text-[var(--danger)] hover:bg-[var(--danger)]/10 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 "
                    >
                      <Trash2 size={13} />
                      <span>{isBn ? "সব মুছুন" : "Clear all"}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* 3. Browser Permission Banner */}
            {browserPermission === "default" && (
              <div className="px-5 py-2.5 border-b flex items-center justify-between gap-3 shrink-0 border-[var(--border)] text-[var(--text)] bg-[var(--secondary-soft)]">
                <div className="flex items-center gap-2 min-w-0">
                  <Info size={14} className="text-[var(--secondary-ink)] shrink-0" />
                  <p className="text-xs">
                    {isNative
                      ? isBn
                        ? "সময়মতো রিমাইন্ডার পেতে নোটিফিকেশন অনুমতি দিন"
                        : "Allow notifications for timely reminders"
                      : isBn
                      ? "সময়মতো রিমাইন্ডার পেতে ব্রাউজার অনুমতি দিন"
                      : "Allow browser notifications for timely reminders"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (isNative) {
                      await localNotificationScheduler.requestPermissions();
                    }
                    await requestBrowserPermission();
                  }}
                  className="px-3 py-1 text-[11px] font-bold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] rounded-lg transition-all shrink-0 cursor-pointer shadow-none"
                >
                  {isBn ? "অনুমতি দিন" : "Enable"}
                </button>
              </div>
            )}

            {/* 4. Panel Notifications Content */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4 focusforge-scrollbar min-h-0">
              {notifications.length === 0 ? (
                /* Empty state */
                <div className="py-16 px-4 flex flex-col items-center justify-center text-center">
                  <div className="w-12 h-12 rounded-2xl flex items-center justify-center mb-3 bg-[var(--secondary-soft)] text-[var(--secondary-ink)]">
                    <Bell size={22} strokeWidth={1.8} />
                  </div>
                  <h3 className="text-sm font-bold mb-1 text-[var(--text)]">
                    {isBn ? "কোনো নোটিফিকেশন নেই" : "No notifications"}
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] max-w-[280px] leading-relaxed">
                    {isBn
                      ? "আপনার আজকের প্ল্যান, টাস্ক ও ফোকাস সেশনের সকল রিমাইন্ডার এখানে সংরক্ষিত থাকবে।"
                      : "Your daily plan, task reminders, and focus updates will safely live here."}
                  </p>
                </div>
              ) : (
                <>
                  {/* TODAY Section */}
                  {todayList.length > 0 && (
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] px-1 mb-2">
                        {isBn ? "আজ" : "TODAY"}
                      </div>
                      <div className="space-y-2">
                        {todayList.map((notif) => (
                          <NotificationItem
                            key={notif.id}
                            notif={notif}
                            isLight={isLight}
                            isBn={isBn}
                            isSelected={selectedIds.has(notif.id)}
                            onToggleSelect={(e) => handleToggleSelectItem(notif.id, e)}
                            onItemClick={handleNotificationClick}
                            onDismiss={(e) => {
                              e.stopPropagation();
                              dismissNotification(notif.id);
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* EARLIER Section */}
                  {earlierList.length > 0 && (
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] px-1 mb-2">
                        {isBn ? "পূর্বে" : "EARLIER"}
                      </div>
                      <div className="space-y-2">
                        {earlierList.map((notif) => (
                          <NotificationItem
                            key={notif.id}
                            notif={notif}
                            isLight={isLight}
                            isBn={isBn}
                            isSelected={selectedIds.has(notif.id)}
                            onToggleSelect={(e) => handleToggleSelectItem(notif.id, e)}
                            onItemClick={handleNotificationClick}
                            onDismiss={(e) => {
                              e.stopPropagation();
                              dismissNotification(notif.id);
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

// Notification Item Matching Design System
function NotificationItem({
  notif,
  isLight,
  isBn,
  isSelected,
  onToggleSelect,
  onItemClick,
  onDismiss,
}: {
  notif: AppNotification;
  isLight: boolean;
  isBn: boolean;
  isSelected: boolean;
  onToggleSelect: (e: React.MouseEvent) => void;
  onItemClick: (n: AppNotification) => void;
  onDismiss: (e: React.MouseEvent) => void;
}) {
  const isUnread = !notif.read;
  const timeAgo = formatTimeAgo(notif.timestamp, isBn);
  const appTag = getAppTag(notif, isBn);

  return (
    <div
      onClick={() => onItemClick(notif)}
      className={`relative flex items-center gap-3 p-3 rounded-[16px] border transition-all cursor-pointer select-none ${
        isSelected
          ? "bg-[var(--secondary-soft)] border-[var(--secondary)] ring-1 ring-[var(--secondary)]"
          : isUnread
          ? "bg-[var(--surface)] border-[var(--border)] shadow-sm hover:border-[var(--secondary)]"
          : "bg-[var(--surface-muted)] border-[var(--border)] opacity-85 hover:opacity-100"
      }`}
    >
      {/* 1. Item Selection Checkbox */}
      <button
        type="button"
        onClick={onToggleSelect}
        className="shrink-0 p-1 -m-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer bg-transparent border-none"
        aria-label="Select notification"
      >
        <div
          className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-all ${
            isSelected
              ? "bg-[var(--primary)] border-[var(--primary)] text-[var(--on-primary)]"
              : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--secondary)]"
          }`}
        >
          {isSelected && <Check size={11} strokeWidth={3} />}
        </div>
      </button>

      {/* 2. App Logo tile */}
      <div className="w-[40px] h-[40px] rounded-[11px] shrink-0 flex items-center justify-center border overflow-hidden transition-colors bg-[var(--secondary-soft)] border-[var(--border)]">
        <img
          src="/icons/icon-192x192.png"
          alt="Focentia"
          className="w-full h-full object-cover scale-110"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = "/logo.png";
          }}
        />
      </div>

      {/* 3. Text Content */}
      <div className="flex-1 min-w-0 pr-1">
        <div className="text-[9.5px] font-bold uppercase tracking-wider mb-0.5 truncate text-[var(--secondary-ink)]">
          {appTag}
        </div>
        <h4
          className={`text-[13px] leading-tight truncate ${
            isUnread ? "font-bold text-[var(--text)]" : "font-medium text-[var(--text-muted)]"
          }`}
        >
          {notif.title}
        </h4>
        <p className="text-[11px] text-[var(--text-muted)] leading-snug line-clamp-1 mt-0.5">
          {notif.message}
        </p>
        <div className="flex items-center gap-2 mt-1 text-[10px] text-[var(--text-muted)]">
          <span className="flex items-center gap-1">
            <Clock size={10} />
            {timeAgo}
          </span>
          {notif.actionRoute && (
            <span className="flex items-center gap-0.5 text-[var(--secondary-ink)] font-semibold">
              <ExternalLink size={9} />
              {isBn ? "দেখুন" : "Open"}
            </span>
          )}
        </div>
      </div>

      {/* 4. Orb Reaction Avatar */}
      <NotificationOrbAvatar mood={notif.orbMood || "attentive"} size={52} className="mr-2 shrink-0" />

      {/* 5. Dismiss / Delete Button */}
      <button
        type="button"
        onClick={onDismiss}
        className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer shrink-0"
        aria-label="Dismiss notification"
        title={isBn ? "মুছুন" : "Dismiss"}
      >
        <X size={13} />
      </button>
    </div>
  );
}
