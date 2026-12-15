"use client";

import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useAnimateExit } from "@/hooks/useAnimateExit";
import { useSubViewBack } from "@/hooks/useSubViewBack";
import { useTranslation } from "@/hooks/useTranslation";
import { getBlockerStrings } from "./blockerStrings";
import styles from "./blocker.module.css";

interface BlockerSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  subViewName: string;
  maxWidth?: string;
  footer?: React.ReactNode;
  headerExtra?: React.ReactNode;
  children: React.ReactNode;
}

export function BlockerSheet({
  isOpen,
  onClose,
  title,
  subtitle,
  subViewName,
  maxWidth = "sm:max-w-lg",
  footer,
  headerExtra,
  children,
}: BlockerSheetProps) {
  const { lang } = useTranslation();
  const S = getBlockerStrings(lang === "bn" ? "bn" : "en");
  const overlayRef = useRef<HTMLDivElement>(null);
  const { shouldRender, isExiting } = useAnimateExit({ isOpen, durationMs: 180 });

  useSubViewBack({
    active: isOpen,
    subViewName,
    page: "focus",
    onBack: onClose,
  });

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  if (!shouldRender || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-label={title || "Sheet"}
      className={`${
        isExiting ? "motion-exit-fade" : "motion-overlay"
      } ${styles.noPressEffect} fixed inset-0 z-[95] flex items-end sm:items-center justify-center p-0 sm:p-4`}
      style={{ paddingTop: "var(--page-safe-top)" }}
      onClick={(e) => {
        if (e.target === overlayRef.current) onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm pointer-events-none" />

      <div
        className={`${
          isExiting ? "motion-exit-reveal" : "motion-reveal"
        } relative z-10 w-full ${maxWidth} max-h-[90dvh] sm:max-h-[86dvh] flex flex-col rounded-t-2xl sm:rounded-2xl border overflow-hidden`}
        style={{
          background: "var(--color-bg-elevated)",
          borderColor: "var(--color-border-subtle)",
        }}
      >
        {(title || headerExtra) && (
          <div className="shrink-0 px-4 sm:px-5 pt-3.5 pb-3 border-b border-[var(--color-border)]">
            <div className="w-10 h-1 rounded-full bg-[var(--color-border)] mx-auto mb-3 sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                {title && (
                  <h3 className="text-base sm:text-lg font-bold text-[var(--color-foreground)] leading-snug">
                    {title}
                  </h3>
                )}
                {subtitle && (
                  <p className={`text-xs sm:text-sm text-[var(--color-muted-foreground)] mt-0.5 ${styles.banglaBody}`}>
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={S.closeLabel}
                className={`${styles.focusRing} w-12 h-12 min-w-[48px] min-h-[48px] -mr-1 -mt-1 flex items-center justify-center rounded-xl text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer shrink-0`}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {headerExtra && <div className="mt-3">{headerExtra}</div>}
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4">
          {children}
        </div>

        {footer && (
          <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-[var(--color-border)] bg-[var(--color-bg-elevated)] pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
