"use client";

import React from "react";
import { ArrowDownToLine } from "lucide-react";
import { useUpdate } from "../../hooks/useUpdate";
import { useTranslation } from "../../hooks/useTranslation";

interface UpdateNavButtonProps {
  /** Compact icon-only mode for mobile header, dashboard header, or collapsed sidebar */
  compact?: boolean;
  className?: string;
}

export default function UpdateNavButton({
  compact = true,
  className = "",
}: UpdateNavButtonProps) {
  const { shouldShowNavButton, manifest, openAndStartFromNavbar } = useUpdate();
  const { lang } = useTranslation();
  const isBn = lang === "bn";

  if (!shouldShowNavButton || !manifest) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={openAndStartFromNavbar}
      aria-label={isBn ? "আপডেট উপলব্ধ" : "Update available"}
      title={isBn ? `আপডেট উপলব্ধ (v${manifest.version})` : `Update available (v${manifest.version})`}
      className={`relative inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl cursor-pointer bg-transparent border-none shadow-none outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] transition-colors active:scale-95 text-[#5B8DEF] dark:text-[#3B82F6] hover:bg-slate-200/50 dark:hover:bg-white/[0.08] ${
        compact ? "px-2" : "px-3 gap-2"
      } ${className}`}
    >
      <ArrowDownToLine className="w-[19px] h-[19px] shrink-0" strokeWidth={2.1} />
      {!compact && (
        <span className="text-xs font-semibold whitespace-nowrap">{isBn ? "আপডেট" : "Update"}</span>
      )}
      <span
        aria-hidden="true"
        className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-[#5B8DEF] dark:bg-[#3B82F6] ring-1.5 ring-white dark:ring-[#0A0E1A]"
      />
    </button>
  );
}
