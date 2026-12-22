"use client";

import React from "react";
import { Cloud, CloudCheck, CloudOff, RefreshCw, Lock, AlertCircle, HardDrive } from "lucide-react";
import { type SyncStatus } from "../../lib/sync";

interface SyncStatusIndicatorProps {
  status: SyncStatus;
  isSyncing?: boolean;
  onTriggerSync?: () => void;
  lang?: string;
  className?: string;
}

export default function SyncStatusIndicator({
  status,
  isSyncing = false,
  onTriggerSync,
  lang = "en",
  className = "",
}: SyncStatusIndicatorProps) {
  const isBn = lang === "bn";

  const getStatusConfig = () => {
    switch (status) {
      case "syncing":
        return {
          icon: <RefreshCw size={12} className="animate-spin text-[var(--secondary-ink)]" />,
          label: isBn ? "সিঙ্ক হচ্ছে..." : "Syncing...",
          color: "text-[var(--secondary-ink)] bg-[var(--secondary-soft)] border-[var(--border)]",
        };
      case "synced":
        return {
          icon: <CloudCheck size={12} className="text-[var(--success)]" />,
          label: isBn ? "সিঙ্ক হয়েছে" : "Synced",
          color: "text-[var(--success)] bg-[var(--success)]/10 border-[var(--success)]/20",
        };
      case "offline":
        return {
          icon: <CloudOff size={12} className="text-[var(--warning)]" />,
          label: isBn ? "অফলাইন" : "Offline",
          color: "text-[var(--warning)] bg-[var(--warning)]/10 border-[var(--warning)]/20",
        };
      case "locked":
        return {
          icon: <Lock size={12} className="text-[var(--secondary-ink)]" />,
          label: isBn ? "লক করা" : "Locked",
          color: "text-[var(--secondary-ink)] bg-[var(--secondary-soft)] border-[var(--border)]",
        };
      case "sync_failed":
        return {
          icon: <AlertCircle size={12} className="text-[var(--danger)]" />,
          label: isBn ? "সিঙ্ক ব্যর্থ" : "Sync Failed",
          color: "text-[var(--danger)] bg-[var(--danger)]/10 border-[var(--danger)]/20",
        };
      case "saved_locally":
      default:
        return {
          icon: <HardDrive size={12} className="text-[var(--text-muted)]" />,
          label: isBn ? "ডিভাইসে সংরক্ষিত" : "Saved Locally",
          color: "text-[var(--text-muted)] bg-[var(--surface)] border-[var(--border)]",
        };
    }
  };

  const config = getStatusConfig();

  const handleClick = () => {
    if (status === "locked" && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("focusforge:request_vault_setup"));
      window.dispatchEvent(new CustomEvent("focusforge:request_vault_unlock"));
    }
    if (onTriggerSync) {
      onTriggerSync();
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={isSyncing || status === "offline"}
      title={isBn ? "সিঙ্ক স্ট্যাটাস (ক্লিক করে সিঙ্ক বা আনলক করুন)" : "Sync Status (Click to sync or unlock)"}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-all cursor-pointer select-none disabled:cursor-default ${config.color} ${className}`}
    >
      {config.icon}
      <span className="hidden sm:inline">{config.label}</span>
    </button>
  );
}
