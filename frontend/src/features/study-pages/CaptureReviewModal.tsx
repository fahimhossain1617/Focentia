"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { enhanceDocumentToScanBlob } from "./scanEnhancer";

interface CaptureReviewModalProps {
  blobs: Blob[];
  lang: "en" | "bn";
  isSaving?: boolean;
  onRetake: () => void;
  onAdd: (mode: "scan" | "original", scanBlobs: Array<Blob | undefined>) => void;
  onCancel: () => void;
}

/**
 * Part 6 Review Screen:
 * ONE decision — segmented toggle "Scan | Original" (default = Scan) with live preview,
 * plus "Retake" and "Add" buttons.
 */
export default function CaptureReviewModal({
  blobs,
  lang,
  isSaving = false,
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
    page: "learning",
    onBack: onCancel,
  });

  // Original preview URLs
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

  // Lazily enhance current page first, then remaining pages in background
  useEffect(() => {
    let cancelled = false;

    const runEnhance = async (idx: number) => {
      if (cancelled || !blobs[idx]) return;
      setEnhancingIndex(idx);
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
        if (!cancelled) {
          setEnhancingIndex((curr) => (curr === idx ? null : curr));
        }
      }
    };

    if (!scanBlobs[activeIndex]) {
      void runEnhance(activeIndex);
    }

    return () => {
      cancelled = true;
    };
  }, [activeIndex, blobs, scanBlobs]);

  if (typeof document === "undefined" || blobs.length === 0) return null;

  const previewUrl =
    mode === "scan"
      ? scanUrls[activeIndex] || originalUrls[activeIndex]
      : originalUrls[activeIndex];
  const isCurrentEnhancing = mode === "scan" && !scanBlobs[activeIndex] && enhancingIndex === activeIndex;

  return createPortal(
    <div
      className="fixed inset-0 z-[10002] flex flex-col bg-[#F8FAFC] dark:bg-[#06080E] text-slate-900 dark:text-white"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? "ছবি প্রিভিউ" : "Capture review"}
    >
      {/* Top Bar: Scan | Original toggle centered */}
      <div
        className="flex items-center justify-between px-4 pb-3 shrink-0"
        style={{ paddingTop: "var(--page-safe-top)" }}
      >
        <div className="w-12 text-xs font-medium text-muted-foreground tabular-nums">
          {blobs.length > 1 ? `${activeIndex + 1} / ${blobs.length}` : ""}
        </div>

        {/* Single decision toggle: Scan | Original */}
        <div
          role="tablist"
          className="inline-flex items-center h-[36px] rounded-[18px] p-[3px] bg-slate-200/90 dark:bg-white/[0.1]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "scan"}
            onClick={() => setMode("scan")}
            className={`h-[30px] px-4 rounded-[15px] text-xs font-semibold transition-colors cursor-pointer ${
              mode === "scan"
                ? "bg-[#223A5E] text-white dark:bg-blue-600 dark:text-white"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            {isBn ? "স্ক্যান" : "Scan"}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "original"}
            onClick={() => setMode("original")}
            className={`h-[30px] px-4 rounded-[15px] text-xs font-semibold transition-colors cursor-pointer ${
              mode === "original"
                ? "bg-[#223A5E] text-white dark:bg-blue-600 dark:text-white"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            {isBn ? "আসল" : "Original"}
          </button>
        </div>

        <div className="w-12" />
      </div>

      {/* Live Preview */}
      <div className="relative flex-1 w-full overflow-hidden flex items-center justify-center px-4 py-2">
        {previewUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewUrl}
            alt="Preview"
            className="max-w-full max-h-full object-contain rounded-lg shadow-sm"
          />
        )}

        {isCurrentEnhancing && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/20 backdrop-blur-[1px]">
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-black/75 text-white text-xs font-medium">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{isBn ? "স্ক্যান তৈরি হচ্ছে..." : "Enhancing scan..."}</span>
            </div>
          </div>
        )}

        {blobs.length > 1 && activeIndex > 0 && (
          <button
            type="button"
            onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
            aria-label="Previous"
            className="absolute left-3 p-2 rounded-full bg-black/50 text-white hover:bg-black/70 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}
        {blobs.length > 1 && activeIndex < blobs.length - 1 && (
          <button
            type="button"
            onClick={() => setActiveIndex((i) => Math.min(blobs.length - 1, i + 1))}
            aria-label="Next"
            className="absolute right-3 p-2 rounded-full bg-black/50 text-white hover:bg-black/70 cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom Action Bar: Retake & Add */}
      <div className="flex items-center gap-3 px-4 pt-3 pb-[max(1.25rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] shrink-0 border-t border-slate-200/80 dark:border-white/[0.08]">
        <button
          type="button"
          disabled={isSaving}
          onClick={onRetake}
          className="flex-1 h-12 rounded-xl text-sm font-semibold border border-slate-300 dark:border-white/15 text-slate-800 dark:text-slate-100 hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50 cursor-pointer"
        >
          {isBn ? "আবার তুলুন" : "Retake"}
        </button>
        <button
          type="button"
          disabled={isSaving}
          onClick={() => onAdd(mode, scanBlobs)}
          className="flex-1 h-12 rounded-xl text-sm font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 text-white disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>{isBn ? "যোগ করুন" : "Add"}</span>
        </button>
      </div>
    </div>,
    document.body
  );
}
