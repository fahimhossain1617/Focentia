"use client";

import React from "react";
import { AlertCircle, RotateCcw, Settings, X } from "lucide-react";
import type { VoiceErrorKind, VoiceState } from "@/hooks/useVoiceInput";

export interface VoiceStatusStripProps {
  voiceState: VoiceState;
  error: string | null;
  errorKind: VoiceErrorKind | null;
  canRetry: boolean;
  isBn?: boolean;
  onRetry: () => void;
  onDismissError: () => void;
  onOpenSettings?: () => void;
  className?: string;
}

/**
 * Shared inline error/retry strip for voice input.
 * Transcribing state is rendered as a spinner inside the mic/stop button itself.
 */
export default function VoiceStatusStrip({
  voiceState,
  error,
  errorKind,
  canRetry,
  isBn = false,
  onRetry,
  onDismissError,
  onOpenSettings,
  className = "",
}: VoiceStatusStripProps) {
  if (voiceState === "ERROR" && error) {
    return (
      <div
        className={`flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-[13px] text-[var(--text)] ${className}`}
        role="alert"
      >
        <AlertCircle size={15} className="text-[var(--danger)] shrink-0" />
        <span className="flex-1 min-w-[140px] leading-snug">{error}</span>
        {canRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-[13px] font-semibold cursor-pointer shrink-0"
          >
            <RotateCcw size={13} />
            <span>{isBn ? "আবার চেষ্টা" : "Retry"}</span>
          </button>
        )}
        {errorKind === "permission" && onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-[13px] font-medium cursor-pointer shrink-0"
          >
            <Settings size={13} />
            <span>{isBn ? "সেটিংস" : "Allow"}</span>
          </button>
        )}
        <button
          type="button"
          onClick={onDismissError}
          aria-label={isBn ? "বন্ধ করুন" : "Dismiss"}
          className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer shrink-0"
        >
          <X size={14} />
        </button>
      </div>
    );
  }

  return null;
}
