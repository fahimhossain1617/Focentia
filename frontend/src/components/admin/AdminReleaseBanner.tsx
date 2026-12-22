"use client";

import React from "react";
import { Sparkles, X, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useAdminAuth } from "../../context/AdminAuthContext";

export function AdminReleaseBanner() {
  const { releaseNotice, dismissReleaseNotice } = useAdminAuth();

  if (!releaseNotice || !releaseNotice.isNew) return null;

  return (
    <div className="w-full bg-[var(--secondary-soft)] border-b border-[var(--border)] px-4 py-2 flex items-center justify-between text-xs text-[var(--text)] transition-colors">
      <div className="flex items-center gap-2 min-w-0">
        <Sparkles size={15} className="text-[var(--secondary-ink)] shrink-0" />
        <span className="font-semibold px-1.5 py-0.5 rounded bg-[var(--primary)] text-[var(--on-primary)] text-[10px] uppercase tracking-wider shrink-0">
          v{releaseNotice.version}
        </span>
        <span className="truncate">{releaseNotice.summary}</span>
        <Link
          href="/admin/release"
          className="hidden sm:inline-flex items-center gap-1 font-semibold text-[var(--secondary-ink)] hover:underline shrink-0 ml-1"
        >
          View Release
          <ChevronRight size={13} />
        </Link>
      </div>
      <button
        type="button"
        onClick={() => dismissReleaseNotice()}
        className="p-1 rounded-lg text-[var(--secondary-ink)] hover:bg-[var(--primary-soft)] transition-colors shrink-0 ml-2 cursor-pointer"
        aria-label="Dismiss release notice"
      >
        <X size={14} />
      </button>
    </div>
  );
}
