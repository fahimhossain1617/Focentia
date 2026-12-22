"use client";

import React from "react";
import { ShieldAlert, ArrowRight } from "lucide-react";

interface SyncPausedBannerProps {
  onUnlockClick: () => void;
  lang?: string;
}

export default function SyncPausedBanner({ onUnlockClick, lang = "en" }: SyncPausedBannerProps) {
  const isBn = lang === "bn";

  return (
    <div className="w-full bg-[var(--warning)]/10 border-b border-[var(--warning)]/20 px-3.5 py-2 flex items-center justify-between gap-3 text-xs text-[var(--warning)]">
      <div className="flex items-center gap-2 min-w-0">
        <ShieldAlert className="w-4 h-4 shrink-0" />
        <span className="truncate font-medium">
          {isBn
            ? "ডিভাইস সিঙ্ক পজ করা আছে — ক্লাউডে ডেটা সুরক্ষিতভাবে সিঙ্ক করতে পিন দিন।"
            : "Device sync is paused — Enter your sync PIN to securely sync across devices."}
        </span>
      </div>
      <button
        type="button"
        onClick={onUnlockClick}
        className="shrink-0 px-2.5 py-1 rounded-lg bg-[var(--warning)]/20 hover:bg-[var(--warning)]/30 text-[var(--warning)] font-semibold transition-colors flex items-center gap-1 cursor-pointer"
      >
        <span>{isBn ? "সিঙ্ক করুন" : "Sync Now"}</span>
        <ArrowRight size={12} />
      </button>
    </div>
  );
}
