"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Highlighter,
  Minus,
  PenTool,
  Pencil,
  Redo2,
  Type as TypeIcon,
  Undo2,
  X,
} from "lucide-react";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { getEffectiveScanRotation } from "./scanEnhancer";
import TypedPageSheet from "./TypedPageSheet";
import PageAnnotationLayer, { type ActiveAnnotateTool } from "./PageAnnotationLayer";
import { legacyTextToTypedBlocks } from "./typedPageRenderer";
import type { PageAnnotation, StudyPageRecord } from "./types";

interface FullscreenPageReaderProps {
  pages: StudyPageRecord[];
  initialIndex: number;
  lang: "en" | "bn";
  onChangePageVersion?: (pageId: string, version: "original" | "typed") => void;
  onSaveAnnotations?: (pageId: string, annotations: PageAnnotation[]) => void;
  onClose: () => void;
}

const HIGHLIGHTER_COLORS = ["#FACC15", "#4ADE80", "#60A5FA", "#F472B6"];
const PEN_COLORS = ["#1E293B", "#2563EB", "#DC2626"];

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
  onSaveAnnotations,
  onClose,
}: FullscreenPageReaderProps) {
  const isBn = lang === "bn";
  const [index, setIndex] = useState(() =>
    Math.max(0, Math.min(pages.length - 1, initialIndex))
  );
  const [direction, setDirection] = useState<1 | -1>(1);
  const [localVersionOverrides, setLocalVersionOverrides] = useState<
    Record<string, "original" | "typed">
  >({});
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });

  // Vertical right-side annotation toolbar (Read mode only)
  const [isAnnotateOpen, setIsAnnotateOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<ActiveAnnotateTool>("highlighter");
  const [highlighterColor, setHighlighterColor] = useState(HIGHLIGHTER_COLORS[0]);
  const [penColor, setPenColor] = useState(PEN_COLORS[1]);

  // Local annotations state + undo/redo stacks per page
  const [localAnnotations, setLocalAnnotations] = useState<Record<string, PageAnnotation[]>>(
    () => {
      const map: Record<string, PageAnnotation[]> = {};
      for (const p of pages) {
        if (p.annotations && p.annotations.length > 0) {
          map[p.id] = p.annotations;
        }
      }
      return map;
    }
  );
  const [undoStacks, setUndoStacks] = useState<Record<string, PageAnnotation[][]>>({});
  const [redoStacks, setRedoStacks] = useState<Record<string, PageAnnotation[][]>>({});

  // Touch gesture tracking for smooth book swipe + pinch-to-zoom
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

  // Hide BottomNav while fullscreen reader is open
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

  // LIFO Back Navigation
  const { triggerBack } = useSubViewBack({
    active: true,
    subViewName: "study-pages-reader",
    page: "pdf",
    onBack: onClose,
  });

  useEffect(() => {
    setScale(1);
    setTranslate({ x: 0, y: 0 });
  }, [index]);

  const goPrev = useCallback(() => {
    setDirection(-1);
    setIndex((i) => Math.max(0, i - 1));
  }, []);

  const goNext = useCallback(() => {
    setDirection(1);
    setIndex((i) => Math.min(pages.length - 1, i + 1));
  }, [pages.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isAnnotateOpen) return;
      if (e.key === "ArrowLeft") goPrev();
      else if (e.key === "ArrowRight") goNext();
      else if (e.key === "Escape") triggerBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goPrev, goNext, triggerBack, isAnnotateOpen]);

  // Pre-create object URLs for smooth flicker-free transitions
  const urlMap = useMemo(() => {
    const map = new Map<string, { url: string; rotation: number }>();
    for (const p of pages) {
      const useScan = p.displayMode === "scan" && Boolean(p.scanBlob);
      const blob = useScan && p.scanBlob ? p.scanBlob : p.imageBlob;
      map.set(p.id, {
        url: URL.createObjectURL(blob),
        rotation: useScan ? getEffectiveScanRotation(p) : p.rotation || 0,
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

  const currentAnnotations = localAnnotations[currentPage.id] ?? currentPage.annotations ?? [];
  const canUndo = (undoStacks[currentPage.id]?.length || 0) > 0;
  const canRedo = (redoStacks[currentPage.id]?.length || 0) > 0;

  const handleAnnotationsChange = (next: PageAnnotation[]) => {
    const pid = currentPage.id;
    setUndoStacks((prev) => ({
      ...prev,
      [pid]: [...(prev[pid] || []).slice(-29), currentAnnotations],
    }));
    setRedoStacks((prev) => ({ ...prev, [pid]: [] }));
    setLocalAnnotations((prev) => ({ ...prev, [pid]: next }));
    onSaveAnnotations?.(pid, next);
  };

  const handleUndo = () => {
    const pid = currentPage.id;
    const stack = undoStacks[pid] || [];
    if (stack.length === 0) return;
    const previous = stack[stack.length - 1];
    setUndoStacks((prev) => ({ ...prev, [pid]: stack.slice(0, -1) }));
    setRedoStacks((prev) => ({
      ...prev,
      [pid]: [...(prev[pid] || []), currentAnnotations],
    }));
    setLocalAnnotations((prev) => ({ ...prev, [pid]: previous }));
    onSaveAnnotations?.(pid, previous);
  };

  const handleRedo = () => {
    const pid = currentPage.id;
    const stack = redoStacks[pid] || [];
    if (stack.length === 0) return;
    const next = stack[stack.length - 1];
    setRedoStacks((prev) => ({ ...prev, [pid]: stack.slice(0, -1) }));
    setUndoStacks((prev) => ({
      ...prev,
      [pid]: [...(prev[pid] || []), currentAnnotations],
    }));
    setLocalAnnotations((prev) => ({ ...prev, [pid]: next }));
    onSaveAnnotations?.(pid, next);
  };

  const handleToggleVersion = (next: "original" | "typed") => {
    setLocalVersionOverrides((prev) => ({ ...prev, [currentPage.id]: next }));
    onChangePageVersion?.(currentPage.id, next);
  };

  const getTouchDist = (t1: React.Touch, t2: React.Touch) =>
    Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isAnnotateOpen) return;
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
    if (isAnnotateOpen) return;
    if (e.touches.length === 2 && touchRef.current.isPinching) {
      const dist = getTouchDist(e.touches[0], e.touches[1]);
      if (touchRef.current.pinchStartDist > 0) {
        const nextScale = Math.max(
          1,
          Math.min(4, touchRef.current.pinchStartScale * (dist / touchRef.current.pinchStartDist))
        );
        setScale(nextScale);
        if (nextScale <= 1.02) setTranslate({ x: 0, y: 0 });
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
    if (isAnnotateOpen) return;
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

    if (scale <= 1.05 && Math.abs(totalDx) > 48 && Math.abs(totalDx) > Math.abs(totalDy) * 1.15) {
      if (totalDx < 0) goNext();
      else goPrev();
      return;
    }

    if (!touchRef.current.moved) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
        if (scale > 1.1) {
          setScale(1);
          setTranslate({ x: 0, y: 0 });
        } else {
          setScale(2.1);
          setTranslate({ x: 0, y: 0 });
        }
      } else {
        lastTapRef.current = now;
      }
    }
  };

  const activeDrawColor = activeTool === "highlighter" ? highlighterColor : penColor;
  const activePalette =
    activeTool === "highlighter" ? HIGHLIGHTER_COLORS : PEN_COLORS;

  return createPortal(
    <div
      className="fixed inset-0 z-[10002] flex flex-col select-none bg-[var(--color-background)] text-foreground"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? "পৃষ্ঠা রিডার" : "Page reader"}
    >
      {/* ── TOP BAR ────────────────────────────────────────────────────────── */}
      <div
        className="relative flex items-center justify-between px-3 sm:px-4 pb-2.5 shrink-0 border-b border-[var(--color-border)]/70"
        style={{ paddingTop: "var(--page-safe-top)" }}
      >
        <button
          type="button"
          onClick={triggerBack}
          aria-label={isBn ? "ফিরে যান" : "Back"}
          className="inline-flex items-center justify-center w-9 h-9 rounded-full text-foreground/80 hover:bg-black/5 dark:hover:bg-white/10 active:scale-95 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" strokeWidth={2} />
        </button>

        {/* Center page indicator */}
        <div className="flex items-baseline gap-2">
          <span className="text-sm font-semibold tabular-nums">
            {index + 1} / {pages.length}
          </span>
          {addedLabel && (
            <span className="text-[11px] text-muted-foreground">{addedLabel}</span>
          )}
        </div>

        {/* Right: Original | Typed toggle (if typed) + Pencil annotate icon */}
        <div className="flex items-center gap-1.5">
          {hasTyped && (
            <div
              role="tablist"
              className="inline-flex items-center h-[30px] rounded-[15px] p-[2px] bg-slate-200/85 dark:bg-white/[0.1]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeVersion === "original"}
                onClick={() => handleToggleVersion("original")}
                className={`h-[26px] px-2.5 rounded-[13px] text-[11px] font-semibold transition-colors cursor-pointer ${
                  activeVersion === "original"
                    ? "bg-[#223A5E] text-white dark:bg-blue-600"
                    : "text-muted-foreground"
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
                    ? "bg-[#223A5E] text-white dark:bg-blue-600"
                    : "text-muted-foreground"
                }`}
              >
                {isBn ? "টাইপড" : "Typed"}
              </button>
            </div>
          )}

          {/* Small pencil icon at top right (opens vertical right-side toolbar) */}
          <button
            type="button"
            onClick={() => setIsAnnotateOpen((v) => !v)}
            aria-label={isBn ? "অ্যানোটেশন টুলবার" : "Annotate page"}
            aria-pressed={isAnnotateOpen}
            className={`inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors cursor-pointer ${
              isAnnotateOpen
                ? "bg-[#223A5E] text-white dark:bg-blue-600"
                : "text-foreground/80 hover:bg-black/5 dark:hover:bg-white/10"
            }`}
          >
            <Pencil className="w-4 h-4" strokeWidth={2.1} />
          </button>
        </div>
      </div>

      {/* ── SILKY BOOK-LIKE PAGE VIEWPORT ──────────────────────────────────── */}
      <div className="relative flex-1 w-full overflow-hidden">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            key={`${currentPage.id}_${activeVersion}`}
            custom={direction}
            initial={{ opacity: 0.35, x: direction * 36, scale: 0.99 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0.35, x: -direction * 36, scale: 0.99 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="w-full h-full"
          >
            {hasTyped && activeVersion === "typed" ? (
              <div
                className="w-full h-full overflow-y-auto px-3 sm:px-6 py-3 pb-[max(1.5rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))]"
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
              >
                <div className="relative max-w-[794px] mx-auto">
                  <TypedPageSheet blocks={currentTypedBlocks} lang={lang} variant="full" />
                  <PageAnnotationLayer
                    annotations={currentAnnotations}
                    interactive={isAnnotateOpen}
                    activeTool={activeTool}
                    color={activeDrawColor}
                    lang={lang}
                    onChange={handleAnnotationsChange}
                  />
                </div>
              </div>
            ) : (
              <div
                className="w-full h-full overflow-hidden flex items-center justify-center px-2 py-2 pb-[max(0.75rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))]"
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
              >
                {media && (
                  <div
                    className="relative inline-flex max-w-full max-h-full items-center justify-center transition-transform duration-150 ease-out"
                    style={{
                      transform: `translate3d(${translate.x}px, ${translate.y}px, 0) scale(${scale})`,
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={media.url}
                      alt={isBn ? `পৃষ্ঠা ${index + 1}` : `Page ${index + 1}`}
                      draggable={false}
                      className="max-w-full max-h-[82vh] object-contain rounded-lg shadow-xs bg-white"
                      style={{
                        transform: media.rotation ? `rotate(${media.rotation}deg)` : undefined,
                      }}
                    />
                    <PageAnnotationLayer
                      annotations={currentAnnotations}
                      interactive={isAnnotateOpen}
                      activeTool={activeTool}
                      color={activeDrawColor}
                      lang={lang}
                      onChange={handleAnnotationsChange}
                    />
                  </div>
                )}
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        {/* Subtle desktop/tablet prev/next page buttons (never block reading) */}
        {pages.length > 1 && !isAnnotateOpen && (
          <>
            {index > 0 && (
              <button
                type="button"
                onClick={goPrev}
                aria-label={isBn ? "আগের পৃষ্ঠা" : "Previous page"}
                className="hidden sm:inline-flex items-center justify-center absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[var(--color-surface)]/90 border border-[var(--color-border)] text-foreground hover:bg-[var(--color-surface)] cursor-pointer shadow-xs"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            {index < pages.length - 1 && (
              <button
                type="button"
                onClick={goNext}
                aria-label={isBn ? "পরের পৃষ্ঠা" : "Next page"}
                className="hidden sm:inline-flex items-center justify-center absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[var(--color-surface)]/90 border border-[var(--color-border)] text-foreground hover:bg-[var(--color-surface)] cursor-pointer shadow-xs"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </>
        )}

        {/* ── VERTICAL RIGHT-SIDE ANNOTATION TOOLBAR (SLIDES DOWN ALONG RIGHT EDGE) ── */}
        <AnimatePresence>
          {isAnnotateOpen && (
            <motion.aside
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -14, scale: 0.96 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              aria-label={isBn ? "অ্যানোটেশন টুলস" : "Annotation tools"}
              className="absolute top-3 right-2.5 z-30 flex flex-col items-center gap-1.5 py-2 px-1.5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 backdrop-blur-md shadow-lg"
            >
              {/* Highlighter */}
              <button
                type="button"
                onClick={() => setActiveTool("highlighter")}
                title={isBn ? "হাইলাইটার" : "Highlighter"}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                  activeTool === "highlighter"
                    ? "bg-[#223A5E] text-white dark:bg-blue-600"
                    : "text-foreground/80 hover:bg-black/5 dark:hover:bg-white/10"
                }`}
              >
                <Highlighter className="w-4 h-4" />
              </button>

              {/* Pen */}
              <button
                type="button"
                onClick={() => setActiveTool("pen")}
                title={isBn ? "কলম" : "Pen"}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                  activeTool === "pen"
                    ? "bg-[#223A5E] text-white dark:bg-blue-600"
                    : "text-foreground/80 hover:bg-black/5 dark:hover:bg-white/10"
                }`}
              >
                <PenTool className="w-4 h-4" />
              </button>

              {/* Underline / Line draw */}
              <button
                type="button"
                onClick={() => setActiveTool("underline")}
                title={isBn ? "আন্ডারলাইন / লাইন" : "Underline / Line"}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                  activeTool === "underline"
                    ? "bg-[#223A5E] text-white dark:bg-blue-600"
                    : "text-foreground/80 hover:bg-black/5 dark:hover:bg-white/10"
                }`}
              >
                <Minus className="w-4 h-4" strokeWidth={2.5} />
              </button>

              {/* Eraser */}
              <button
                type="button"
                onClick={() => setActiveTool("eraser")}
                title={isBn ? "ইরেজার" : "Eraser"}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                  activeTool === "eraser"
                    ? "bg-[#223A5E] text-white dark:bg-blue-600"
                    : "text-foreground/80 hover:bg-black/5 dark:hover:bg-white/10"
                }`}
              >
                <Eraser className="w-4 h-4" />
              </button>

              {/* Text / typed note */}
              <button
                type="button"
                onClick={() => setActiveTool("text")}
                title={isBn ? "টেক্সট নোট" : "Text note"}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                  activeTool === "text"
                    ? "bg-[#223A5E] text-white dark:bg-blue-600"
                    : "text-foreground/80 hover:bg-black/5 dark:hover:bg-white/10"
                }`}
              >
                <TypeIcon className="w-4 h-4" />
              </button>

              {/* Compact vertical color swatch dots (for Highlighter / Pen / Underline / Text) */}
              {activeTool !== "eraser" && (
                <div className="flex flex-col items-center gap-1.5 py-1.5 my-0.5 border-y border-[var(--color-border)]">
                  {activePalette.map((swatch) => {
                    const isPicked = activeDrawColor === swatch;
                    return (
                      <button
                        key={swatch}
                        type="button"
                        onClick={() => {
                          if (activeTool === "highlighter") setHighlighterColor(swatch);
                          else setPenColor(swatch);
                        }}
                        aria-label={`Color ${swatch}`}
                        className={`w-5 h-5 rounded-full transition-transform cursor-pointer ${
                          isPicked ? "scale-115 ring-2 ring-blue-500 ring-offset-1" : "opacity-80 hover:opacity-100"
                        }`}
                        style={{ backgroundColor: swatch }}
                      />
                    );
                  })}
                </div>
              )}

              {/* Undo */}
              <button
                type="button"
                disabled={!canUndo}
                onClick={handleUndo}
                title={isBn ? "আনডু" : "Undo"}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-foreground/80 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer"
              >
                <Undo2 className="w-4 h-4" />
              </button>

              {/* Redo */}
              <button
                type="button"
                disabled={!canRedo}
                onClick={handleRedo}
                title={isBn ? "রিডু" : "Redo"}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-foreground/80 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer"
              >
                <Redo2 className="w-4 h-4" />
              </button>

              {/* Close toolbar */}
              <button
                type="button"
                onClick={() => setIsAnnotateOpen(false)}
                title={isBn ? "বন্ধ করুন" : "Close"}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
    </div>,
    document.body
  );
}
