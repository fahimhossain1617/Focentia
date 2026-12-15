"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft } from "lucide-react";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import TypedPageSheet from "./TypedPageSheet";
import { legacyTextToTypedBlocks } from "./typedPageRenderer";
import type { StudyPageRecord } from "./types";

interface FullscreenPageReaderProps {
  pages: StudyPageRecord[];
  initialIndex: number;
  lang: "en" | "bn";
  onChangePageVersion?: (pageId: string, version: "original" | "typed") => void;
  onClose: () => void;
}

function formatAddedShort(iso: string, lang: "en" | "bn"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", {
    day: "numeric",
    month: "short",
  });
}

export default function FullscreenPageReader({
  pages,
  initialIndex,
  lang,
  onChangePageVersion,
  onClose,
}: FullscreenPageReaderProps) {
  const isBn = lang === "bn";
  const [index, setIndex] = useState(() =>
    Math.max(0, Math.min(pages.length - 1, initialIndex))
  );
  const [localVersionOverrides, setLocalVersionOverrides] = useState<
    Record<string, "original" | "typed">
  >({});
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });

  // Touch gesture tracking: swipe, pinch-to-zoom, double-tap, pan
  const touchRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    pinchStartDist: number;
    pinchStartScale: number;
    isPinching: boolean;
    moved: boolean;
  }>({
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    pinchStartDist: 0,
    pinchStartScale: 1,
    isPinching: false,
    moved: false,
  });
  const lastTapRef = useRef<number>(0);

  // Hide BottomNav & "+" button while fullscreen reader is open
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.dataset.ffFullscreenReader = "true";
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      delete document.documentElement.dataset.ffFullscreenReader;
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // LIFO Back Navigation: closes ONLY the reader and returns to same grid position
  const { triggerBack } = useSubViewBack({
    active: true,
    subViewName: "study-pages-reader",
    page: "learning",
    onBack: onClose,
  });

  // Reset zoom when changing pages
  useEffect(() => {
    setScale(1);
    setTranslate({ x: 0, y: 0 });
  }, [index]);

  const goPrev = useCallback(() => {
    setIndex((i) => Math.max(0, i - 1));
  }, []);

  const goNext = useCallback(() => {
    setIndex((i) => Math.min(pages.length - 1, i + 1));
  }, [pages.length]);

  // Keyboard navigation on desktop/web
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") goPrev();
      else if (e.key === "ArrowRight") goNext();
      else if (e.key === "Escape") triggerBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goPrev, goNext, triggerBack]);

  // Object URLs for current/adjacent pages
  const urlMap = useMemo(() => {
    const map = new Map<string, { url: string; rotation: number }>();
    for (const p of pages) {
      const useScan = p.displayMode === "scan" && Boolean(p.scanBlob);
      const blob = useScan && p.scanBlob ? p.scanBlob : p.imageBlob;
      map.set(p.id, {
        url: URL.createObjectURL(blob),
        rotation: useScan ? 0 : p.rotation || 0,
      });
    }
    return map;
  }, [pages]);

  useEffect(() => {
    return () => {
      urlMap.forEach((v) => URL.revokeObjectURL(v.url));
    };
  }, [urlMap]);

  const currentPage = pages[index];
  if (!currentPage || typeof document === "undefined") return null;

  const media = urlMap.get(currentPage.id);
  const addedLabel = formatAddedShort(currentPage.addedAt || currentPage.createdAt, lang);
  const currentTypedBlocks =
    currentPage.typedBlocks && currentPage.typedBlocks.length > 0
      ? currentPage.typedBlocks
      : currentPage.typedText?.trim()
      ? legacyTextToTypedBlocks(currentPage.typedText)
      : [];
  const hasTyped = currentTypedBlocks.length > 0;
  const activeVersion: "original" | "typed" = hasTyped
    ? localVersionOverrides[currentPage.id] || currentPage.activeVersion || "typed"
    : "original";

  const handleToggleVersion = (next: "original" | "typed") => {
    setLocalVersionOverrides((prev) => ({ ...prev, [currentPage.id]: next }));
    onChangePageVersion?.(currentPage.id, next);
  };

  const getTouchDist = (t1: React.Touch, t2: React.Touch) => {
    const dx = t1.clientX - t2.clientX;
    const dy = t1.clientY - t2.clientY;
    return Math.hypot(dx, dy);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      touchRef.current.isPinching = true;
      touchRef.current.pinchStartDist = getTouchDist(e.touches[0], e.touches[1]);
      touchRef.current.pinchStartScale = scale;
      return;
    }
    if (e.touches.length === 1) {
      const t = e.touches[0];
      touchRef.current.isPinching = false;
      touchRef.current.startX = t.clientX;
      touchRef.current.startY = t.clientY;
      touchRef.current.lastX = t.clientX;
      touchRef.current.lastY = t.clientY;
      touchRef.current.moved = false;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && touchRef.current.isPinching) {
      const dist = getTouchDist(e.touches[0], e.touches[1]);
      if (touchRef.current.pinchStartDist > 0) {
        const nextScale = Math.max(
          1,
          Math.min(4, touchRef.current.pinchStartScale * (dist / touchRef.current.pinchStartDist))
        );
        setScale(nextScale);
        if (nextScale <= 1.02) {
          setTranslate({ x: 0, y: 0 });
        }
      }
      return;
    }

    if (e.touches.length === 1) {
      const t = e.touches[0];
      const dx = t.clientX - touchRef.current.lastX;
      const dy = t.clientY - touchRef.current.lastY;
      if (
        Math.abs(t.clientX - touchRef.current.startX) > 8 ||
        Math.abs(t.clientY - touchRef.current.startY) > 8
      ) {
        touchRef.current.moved = true;
      }
      touchRef.current.lastX = t.clientX;
      touchRef.current.lastY = t.clientY;

      if (scale > 1.05) {
        setTranslate((prev) => ({
          x: Math.max(-320, Math.min(320, prev.x + dx)),
          y: Math.max(-420, Math.min(420, prev.y + dy)),
        }));
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchRef.current.isPinching) {
      if (e.touches.length < 2) {
        touchRef.current.isPinching = false;
        if (scale < 1.05) {
          setScale(1);
          setTranslate({ x: 0, y: 0 });
        }
      }
      return;
    }

    const totalDx = touchRef.current.lastX - touchRef.current.startX;
    const totalDy = touchRef.current.lastY - touchRef.current.startY;

    // Horizontal page swipe when not zoomed in
    if (scale <= 1.05 && Math.abs(totalDx) > 52 && Math.abs(totalDx) > Math.abs(totalDy) * 1.2) {
      if (totalDx < 0) goNext();
      else goPrev();
      return;
    }

    // Double-tap to zoom (1x <-> 2.25x)
    if (!touchRef.current.moved) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
        if (scale > 1.1) {
          setScale(1);
          setTranslate({ x: 0, y: 0 });
        } else {
          setScale(2.25);
          setTranslate({ x: 0, y: 0 });
        }
      } else {
        lastTapRef.current = now;
      }
    }
  };

  const handleDoubleClick = () => {
    if (scale > 1.1) {
      setScale(1);
      setTranslate({ x: 0, y: 0 });
    } else {
      setScale(2.25);
      setTranslate({ x: 0, y: 0 });
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10002] flex flex-col select-none bg-[#F8FAFC] dark:bg-[#06080E] text-slate-900 dark:text-white"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? "পৃষ্ঠা রিডার" : "Page reader"}
    >
      {/* Top Bar: Back arrow top-left, "3 / 8" + tiny muted date top-center, Original|Typed switch (only if typed exists) */}
      <div
        className="relative flex items-center justify-center px-4 pb-2.5 shrink-0"
        style={{ paddingTop: "var(--page-safe-top)" }}
      >
        <button
          type="button"
          onClick={triggerBack}
          aria-label={isBn ? "ফিরে যান" : "Back"}
          className="absolute left-3 inline-flex items-center justify-center w-10 h-10 rounded-full text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" strokeWidth={2} />
        </button>

        <div className="flex items-baseline gap-2">
          <span className="text-sm font-semibold tabular-nums">
            {index + 1} / {pages.length}
          </span>
          {addedLabel && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {addedLabel}
            </span>
          )}
        </div>

        {hasTyped && (
          <div
            role="tablist"
            className="absolute right-3 inline-flex items-center h-[30px] rounded-[15px] p-[2px] bg-slate-200/90 dark:bg-white/[0.12]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeVersion === "original"}
              onClick={() => handleToggleVersion("original")}
              className={`h-[26px] px-2.5 rounded-[13px] text-[11px] font-semibold transition-colors cursor-pointer ${
                activeVersion === "original"
                  ? "bg-[#223A5E] text-white dark:bg-blue-600 dark:text-white"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              {isBn ? "আসল" : "Original"}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeVersion === "typed"}
              onClick={() => handleToggleVersion("typed")}
              className={`h-[26px] px-2.5 rounded-[13px] text-[11px] font-semibold transition-colors cursor-pointer ${
                activeVersion === "typed"
                  ? "bg-[#223A5E] text-white dark:bg-blue-600 dark:text-white"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              {isBn ? "টাইপড" : "Typed"}
            </button>
          </div>
        )}
      </div>

      {/* Edge-to-edge swipeable & zoomable page viewport */}
      {hasTyped && activeVersion === "typed" ? (
        <div
          className="flex-1 w-full overflow-y-auto px-3 sm:px-6 pb-[max(1rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))]"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div className="max-w-[794px] mx-auto my-2">
            <TypedPageSheet blocks={currentTypedBlocks} lang={lang} variant="full" />
          </div>
        </div>
      ) : (
        <div
          className="flex-1 w-full overflow-hidden flex items-center justify-center touch-none pb-[max(0.75rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))]"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onDoubleClick={handleDoubleClick}
        >
          {media && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={currentPage.id}
              src={media.url}
              alt={isBn ? `পৃষ্ঠা ${index + 1}` : `Page ${index + 1}`}
              draggable={false}
              className="max-w-full max-h-full object-contain transition-transform duration-100 ease-out"
              style={{
                transform: `translate3d(${translate.x}px, ${translate.y}px, 0) scale(${scale}) rotate(${media.rotation}deg)`,
              }}
            />
          )}
        </div>
      )}
    </div>,
    document.body
  );
}
