"use client";

import React from "react";
import { createPortal } from "react-dom";
import { toBanglaDigits } from "../../lib/performance/dateRanges";
import Spinner from "./Spinner";
import styles from "./multi-file-loading.module.css";

export interface MultiFileLoadingOverlayProps {
  visible: boolean;
  current: number;
  total: number;
  lang: "en" | "bn";
  label?: string;
}

/**
 * Shared centered spinner overlay for multi-file image/scan imports.
 * Uses theme-specific Light/Dark tokens with a soft dimmed backdrop and no large box or emoji.
 * Blocks background interactions while active.
 */
export default function MultiFileLoadingOverlay({
  visible,
  current,
  total,
  lang,
  label,
}: MultiFileLoadingOverlayProps) {
  if (!visible || typeof document === "undefined") return null;

  const isBn = lang === "bn";
  const safeTotal = Math.max(1, total);
  const safeCurrent = Math.max(1, Math.min(safeTotal, current || 1));

  const resolvedLabel =
    label ??
    (isBn
      ? `যোগ করা হচ্ছে ${toBanglaDigits(safeCurrent)} / ${toBanglaDigits(safeTotal)}`
      : `Adding ${safeCurrent} of ${safeTotal}`);

  return createPortal(
    <div
      className={styles.backdrop}
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={resolvedLabel}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Spinner size={48} label={resolvedLabel} />
      <p className={styles.label}>{resolvedLabel}</p>
    </div>,
    document.body
  );
}
