"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Plus, Sparkles, X } from "lucide-react";
import Spinner from "../../components/ui/Spinner";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { enhanceDocumentToScanBlob } from "./scanEnhancer";

interface CaptureReviewModalProps {
  blobs: Blob[];
  lang: "en" | "bn";
  isSaving?: boolean;
  onAddMore?: () => void;
  onRetake: () => void;
  onAdd: (
    mode: "scan" | "original",
    scanBlobs: Array<Blob | undefined>,
    options?: { convertToTyped?: boolean }
  ) => void;
  onCancel: () => void;
}

/**
 * Clean Scan Review Screen (Section 8):
 * - Two compact softly-rounded pill buttons: "Clean scan" and "Original" (100% reversible,
 *   always keeps untouched original and derives Clean scan from it).
 * - "AI typed version" shortcut right next to the mode pills so captured page(s) go straight
 *   into structured AI conversion without visiting the 3-dot menu.
 * - Multi-page strip + "+ Add pages" flow so users can append extra pages into the same batch.
 */
export default function CaptureReviewModal({
  blobs,
  lang,
  isSaving = false,
  onAddMore,
  onRetake,
  onAdd,
  onCancel,
}: CaptureReviewModalProps) {
  const isBn = lang === "bn";
  const [mode, setMode] = useState<"scan" | "original">("scan");
  const [activeIndex, setActiveIndex] = useState(0);
  const [scanBlobs, setScanBlobs] = useState<Array<Blob | undefined>>(() =>
    blobs.map(() => undefined)
  );
  const [enhancingIndex, setEnhancingIndex] = useState<number | null>(null);
  const [showEnhanceProgress, setShowEnhanceProgress] = useState(false);
  const prevLengthRef = useRef(blobs.length);
  const thumbRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Sync scanBlobs array and jump to newly appended page when user adds more pages
  useEffect(() => {
    const prevLen = prevLengthRef.current;
    if (blobs.length !== prevLen) {
      setScanBlobs((prev) => blobs.map((_, idx) => prev[idx]));
      if (blobs.length > prevLen) {
        setActiveIndex(prevLen);
      } else if (activeIndex >= blobs.length) {
        setActiveIndex(Math.max(0, blobs.length - 1));
      }
      prevLengthRef.current = blobs.length;
    }
  }, [blobs, activeIndex]);

  useEffect(() => {
    const el = thumbRefs.current[activeIndex];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }, [activeIndex, blobs.length]);

  // Hide bottom nav while full-screen review is active
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.dataset.ffFullscreenReader = "true";
    return () => {
      delete document.documentElement.dataset.ffFullscreenReader;
    };
  }, []);

  useSubViewBack({
    active: true,
    subViewName: "study-pages-capture-review",
    page: "pdf",
    onBack: onCancel,
  });

  // Original preview URLs (untouched original photo always preserved)
  const originalUrls = useMemo(() => blobs.map((b) => URL.createObjectURL(b)), [blobs]);
  useEffect(() => {
    return () => {
      originalUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [originalUrls]);

  // Enhanced scan preview URLs
  const scanUrls = useMemo(
    () => scanBlobs.map((b) => (b ? URL.createObjectURL(b) : null)),
    [scanBlobs]
  );
  useEffect(() => {
    return () => {
      scanUrls.forEach((u) => {
        if (u) URL.revokeObjectURL(u);
      });
    };
  }, [scanUrls]);

  // Lazily enhance current page first (show subtle progress ONLY if it takes >400ms)
  useEffect(() => {
    let cancelled = false;
    let progressTimer: ReturnType<typeof setTimeout> | null = null;

    const runEnhance = async (idx: number) => {
      if (cancelled || !blobs[idx]) return;
      setEnhancingIndex(idx);
      setShowEnhanceProgress(false);
      progressTimer = setTimeout(() => {
        if (!cancelled) setShowEnhanceProgress(true);
      }, 400);
      try {
        const enhanced = await enhanceDocumentToScanBlob(blobs[idx], 0, null);
        if (!cancelled) {
          setScanBlobs((prev) => {
            if (prev[idx]) return prev;
            const next = [...prev];
            next[idx] = enhanced;
            return next;
          });
        }
      } catch {
        // Fallback to original if canvas enhancement fails
      } finally {
        if (progressTimer) clearTimeout(progressTimer);
        if (!cancelled) {
          setShowEnhanceProgress(false);
          setEnhancingIndex((curr) => (curr === idx ? null : curr));
        }
      }
    };

    if (!scanBlobs[activeIndex]) {
      void runEnhance(activeIndex);
    }

    return () => {
      cancelled = true;
      if (progressTimer) clearTimeout(progressTimer);
    };
  }, [activeIndex, blobs, scanBlobs]);

  if (typeof document === "undefined" || blobs.length === 0) return null;

  const previewUrl =
    mode === "scan"
      ? scanUrls[activeIndex] || originalUrls[activeIndex]
      : originalUrls[activeIndex];
  const isCurrentEnhancing =
    mode === "scan" && !scanBlobs[activeIndex] && enhancingIndex === activeIndex && showEnhanceProgress;

  return createPortal(
    <div
      className="fixed inset-0 z-[10002] flex flex-col bg-[var(--background)] text-[var(--text)]"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? "স্ক্যান প্রিভিউ" : "Scan review"}
    >
      {/* Top Bar */}
      <div
        className="flex items-center justify-between px-4 pb-2.5 shrink-0"
        style={{ paddingTop: "var(--page-safe-top)" }}
      >
        <button
          type="button"
          onClick={onCancel}
          aria-label={isBn ? "বন্ধ করুন" : "Close"}
          className="inline-flex items-center justify-center w-9 h-9 rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <span className="text-xs font-semibold text-[var(--text-muted)] tabular-nums">
          {blobs.length > 1
            ? isBn
              ? `পৃষ্ঠা ${activeIndex + 1} / ${blobs.length}`
              : `Page ${activeIndex + 1} of ${blobs.length}`
            : isBn
            ? "স্ক্যান রিভিউ"
            : "Scan review"}
        </span>

        {onAddMore ? (
          <button
            type="button"
            disabled={isSaving}
            onClick={onAddMore}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-[11px] font-semibold border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)] disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={2.2} />
            <span>{isBn ? "পৃষ্ঠা যোগ" : "Add pages"}</span>
          </button>
        ) : (
          <div className="w-9" />
        )}
      </div>

      {/* Live Preview */}
      <div className="relative flex-1 w-full overflow-hidden flex items-center justify-center px-4 py-2">
        {previewUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl}
            alt="Preview"
            className="max-w-full max-h-full object-contain rounded-xl border border-[var(--border)] bg-white"
          />
        )}

        {isCurrentEnhancing && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/15 backdrop-blur-[1px]">
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-xs font-medium">
              <Spinner size={20} tone="current" />
              <span>{isBn ? "পরিষ্কার স্ক্যান তৈরি হচ্ছে..." : "Cleaning scan..."}</span>
            </div>
          </div>
        )}

        {blobs.length > 1 && activeIndex > 0 && (
          <button
            type="button"
            onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
            aria-label={isBn ? "আগের পৃষ্ঠা" : "Previous"}
            className="ff-glass-icon-btn absolute left-3 w-10 h-10 z-20"
          >
            <ChevronLeft className="w-5 h-5" strokeWidth={2.2} />
          </button>
        )}
        {blobs.length > 1 && activeIndex < blobs.length - 1 && (
          <button
            type="button"
            onClick={() => setActiveIndex((i) => Math.min(blobs.length - 1, i + 1))}
            aria-label={isBn ? "পরের পৃষ্ঠা" : "Next"}
            className="ff-glass-icon-btn absolute right-3 w-10 h-10 z-20"
          >
            <ChevronRight className="w-5 h-5" strokeWidth={2.2} />
          </button>
        )}
      </div>

      {/* Compact Mode Pills ("Clean scan" / "Original") + "AI typed version" shortcut */}
      <div className="px-4 pt-2 pb-2.5 flex items-center justify-center gap-2 flex-wrap shrink-0">
        <button
          type="button"
          onClick={() => setMode("scan")}
          aria-pressed={mode === "scan"}
          className={`h-9 px-3.5 rounded-[14px] text-xs font-semibold border transition-colors cursor-pointer ${
            mode === "scan"
              ? "bg-[var(--secondary)] text-[var(--on-secondary)] border-[var(--secondary)]"
              : "bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:border-[var(--secondary)]"
          }`}
        >
          {isBn ? "পরিষ্কার স্ক্যান" : "Clean scan"}
        </button>

        <button
          type="button"
          onClick={() => setMode("original")}
          aria-pressed={mode === "original"}
          className={`h-9 px-3.5 rounded-[14px] text-xs font-semibold border transition-colors cursor-pointer ${
            mode === "original"
              ? "bg-[var(--secondary)] text-[var(--on-secondary)] border-[var(--secondary)]"
              : "bg-[var(--surface)] text-[var(--text)] border-[var(--border)] hover:border-[var(--secondary)]"
          }`}
        >
          {isBn ? "আসল" : "Original"}
        </button>

        <button
          type="button"
          disabled={isSaving}
          onClick={() => onAdd(mode, scanBlobs, { convertToTyped: true })}
          className="h-9 px-3.5 rounded-[14px] text-xs font-semibold border border-[var(--secondary)]/35 bg-[var(--secondary-soft)] text-[var(--secondary-ink)] hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{isBn ? "AI টাইপড ভার্সন" : "AI typed version"}</span>
        </button>
      </div>

      {/* Multi-page thumbnail strip (inline-flex inside overflow-x-auto so page 1..N never clip on left edge) */}
      {(blobs.length > 1 || Boolean(onAddMore)) && (
        <div className="px-4 pb-2 overflow-x-auto shrink-0 custom-scrollbar">
          <div className="inline-flex min-w-full items-center justify-center gap-2 py-1">
            {blobs.map((_, idx) => {
              const thumbSrc =
                mode === "scan"
                  ? scanUrls[idx] || originalUrls[idx]
                  : originalUrls[idx];
              return (
                <button
                  key={idx}
                  ref={(el) => {
                    thumbRefs.current[idx] = el;
                  }}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={isBn ? `পৃষ্ঠা ${idx + 1}` : `Page ${idx + 1}`}
                  className={`relative w-10 aspect-[210/297] rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer transition-colors ${
                    idx === activeIndex
                      ? "border-[var(--primary)] ring-2 ring-[var(--primary-soft)]"
                      : "border-[var(--border)] opacity-70 hover:opacity-100"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={thumbSrc} alt="" className="w-full h-full object-cover" />
                  <span className="absolute bottom-0.5 right-0.5 w-4 h-4 rounded-full bg-[var(--primary)] text-[var(--on-primary)] text-[9px] font-bold flex items-center justify-center">
                    {idx + 1}
                  </span>
                </button>
              );
            })}
            {onAddMore && (
              <button
                type="button"
                disabled={isSaving}
                onClick={onAddMore}
                aria-label={isBn ? "আরও পৃষ্ঠা যোগ করুন" : "Add more pages"}
                title={isBn ? "আরও পৃষ্ঠা যোগ করুন" : "Add more pages"}
                className="w-10 aspect-[210/297] rounded-lg border-2 border-dashed border-[var(--border)] hover:border-[var(--secondary)] bg-[var(--surface)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] shrink-0 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-4 h-4" strokeWidth={2.1} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Bottom Action Bar: Retake & Add */}
      <div className="flex items-center gap-3 px-4 pt-2.5 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] shrink-0 border-t border-[var(--border)]">
        <button
          type="button"
          disabled={isSaving}
          onClick={onRetake}
          className="flex-1 h-11 rounded-[14px] text-sm font-semibold border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)] disabled:opacity-50 cursor-pointer"
        >
          {isBn ? "আবার তুলুন" : "Retake"}
        </button>
        <button
          type="button"
          disabled={isSaving}
          onClick={() => onAdd(mode, scanBlobs)}
          className="flex-1 h-11 rounded-[14px] text-sm font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          {isSaving && <Spinner size={20} tone="current" />}
          <span>
            {blobs.length > 1
              ? isBn
                ? `${blobs.length}টি পৃষ্ঠা যোগ করুন`
                : `Add ${blobs.length} pages`
              : isBn
              ? "যোগ করুন"
              : "Add"}
          </span>
        </button>
      </div>
    </div>,
    document.body
  );
}
