"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Highlighter,
  Maximize2,
  Minimize2,
  Minus,
  MoreVertical,
  PenTool,
  Pencil,
  Redo2,
  Type as TypeIcon,
  Undo2,
  X,
} from "lucide-react";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import { getEffectiveScanRotation } from "./scanEnhancer";
import AnimatedOverflowMenu from "./AnimatedOverflowMenu";
import PageParticleLoader from "./PageParticleLoader";
import TypedPageSheet from "./TypedPageSheet";
import PageAnnotationLayer, { type ActiveAnnotateTool } from "./PageAnnotationLayer";
import { legacyTextToTypedBlocks } from "./typedPageRenderer";
import type { PageAnnotation, StudyPageRecord } from "./types";

interface FullscreenPageReaderProps {
  pages: StudyPageRecord[];
  initialIndex: number;
  initialAnnotateOpen?: boolean;
  convertingPageIds?: string[];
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
  initialAnnotateOpen = false,
  convertingPageIds = [],
  lang,
  onChangePageVersion,
  onSaveAnnotations,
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

  // Single 3-dot menu in top bar (Original/Typed, Edit, Full screen)
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // True immersive fullscreen (hides top bar + bottom nav, shows floating Minimize icon)
  const [isImmersiveFullscreen, setIsImmersiveFullscreen] = useState(false);

  // Vertical right-side annotation toolbar (with smooth slide-in/out exit state)
  const [isAnnotateOpen, setIsAnnotateOpen] = useState(initialAnnotateOpen);
  const [shouldRenderToolbar, setShouldRenderToolbar] = useState(initialAnnotateOpen);
  const [toolbarVisible, setToolbarVisible] = useState(initialAnnotateOpen);
  const [activeTool, setActiveTool] = useState<ActiveAnnotateTool>("highlighter");
  const [highlighterColor, setHighlighterColor] = useState(HIGHLIGHTER_COLORS[0]);
  const [penColor, setPenColor] = useState(PEN_COLORS[1]);

  // Reader open/close smooth fade + gentle scale transition (~240ms)
  const [readerVisible, setReaderVisible] = useState(false);
  const [isClosingReader, setIsClosingReader] = useState(false);
  // Lazy neighbor preloading: neighbors mount silently AFTER the tapped page is visible
  const [neighborsReady, setNeighborsReady] = useState(false);

  // Native horizontal scroll container (positioned synchronously before paint)
  const scrollerRef = useRef<HTMLDivElement>(null);
  const hasPositionedInitialRef = useRef(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setReaderVisible(true);
      const raf2 = requestAnimationFrame(() => setNeighborsReady(true));
      return () => cancelAnimationFrame(raf2);
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (isAnnotateOpen) {
      setShouldRenderToolbar(true);
      const raf = requestAnimationFrame(() => setToolbarVisible(true));
      return () => cancelAnimationFrame(raf);
    }
    setToolbarVisible(false);
    const timer = setTimeout(() => setShouldRenderToolbar(false), 230);
    return () => clearTimeout(timer);
  }, [isAnnotateOpen]);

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

  // Pinch-to-zoom & double-tap tracking (horizontal page switching uses native smooth scroll)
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

  // Hide BottomNav while reader is open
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

  // Position synchronously to initialIndex BEFORE first paint so pages 1..N-1 never flash or slide past
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || hasPositionedInitialRef.current) return;
    hasPositionedInitialRef.current = true;
    const clamped = Math.max(0, Math.min(pages.length - 1, initialIndex));
    const w = el.clientWidth || window.innerWidth;
    el.scrollLeft = clamped * w;
  }, [initialIndex, pages.length]);

  // Close 3-dot menu on outside click
  useEffect(() => {
    if (!isMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [isMenuOpen]);

  // LIFO Back Navigation:
  // 1) Exit immersive fullscreen first (returns to normal reader view)
  const { triggerBack: exitFullscreenBack } = useSubViewBack({
    active: isImmersiveFullscreen,
    subViewName: "study-pages-immersive-fullscreen",
    page: "pdf",
    onBack: () => setIsImmersiveFullscreen(false),
  });

  const handleAnimatedClose = useCallback(() => {
    if (isClosingReader) return;
    setIsClosingReader(true);
    setReaderVisible(false);
    setTimeout(() => onClose(), 190);
  }, [isClosingReader, onClose]);

  // 2) Close reader back to page grid
  const { triggerBack: closeReaderBack } = useSubViewBack({
    active: true,
    subViewName: "study-pages-reader",
    page: "pdf",
    onBack: handleAnimatedClose,
  });

  useEffect(() => {
    setScale(1);
    setTranslate({ x: 0, y: 0 });
  }, [index]);

  const scrollToPage = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(pages.length - 1, targetIdx));
      const el = scrollerRef.current;
      if (el) {
        const w = el.clientWidth || window.innerWidth;
        el.scrollTo({ left: clamped * w, behavior: "smooth" });
      }
      setIndex(clamped);
    },
    [pages.length]
  );

  const goPrev = useCallback(() => scrollToPage(index - 1), [index, scrollToPage]);
  const goNext = useCallback(() => scrollToPage(index + 1), [index, scrollToPage]);

  const handleScrollerScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const w = el.clientWidth;
    if (w <= 0) return;
    const nextIdx = Math.max(0, Math.min(pages.length - 1, Math.round(el.scrollLeft / w)));
    if (nextIdx !== index) {
      setIndex(nextIdx);
    }
  }, [index, pages.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isAnnotateOpen) return;
      if (e.key === "ArrowLeft") goPrev();
      else if (e.key === "ArrowRight") goNext();
      else if (e.key === "Escape") {
        if (isMenuOpen) setIsMenuOpen(false);
        else if (isImmersiveFullscreen) exitFullscreenBack();
        else closeReaderBack();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goPrev, goNext, isAnnotateOpen, isMenuOpen, isImmersiveFullscreen, exitFullscreenBack, closeReaderBack]);

  // Lazy object URLs: allocate ONLY for current page (and adjacent neighbors once ready).
  // Far-away pages are freed automatically to protect memory on large (30+ page) notes.
  const urlMap = useMemo(() => {
    const map = new Map<string, { url: string; rotation: number }>();
    const start = neighborsReady ? Math.max(0, index - 1) : index;
    const end = neighborsReady ? Math.min(pages.length - 1, index + 1) : index;
    for (let i = start; i <= end; i++) {
      const p = pages[i];
      if (!p) continue;
      const useScan = p.displayMode === "scan" && Boolean(p.scanBlob);
      const blob = useScan && p.scanBlob ? p.scanBlob : p.imageBlob;
      map.set(p.id, {
        url: URL.createObjectURL(blob),
        rotation: useScan ? getEffectiveScanRotation(p) : p.rotation || 0,
      });
    }
    return map;
  }, [pages, index, neighborsReady]);

  useEffect(() => {
    return () => {
      urlMap.forEach((v) => URL.revokeObjectURL(v.url));
    };
  }, [urlMap]);

  const currentPage = pages[index];
  if (!currentPage || typeof document === "undefined") return null;

  const addedLabel = formatAddedShort(currentPage.addedAt || currentPage.createdAt, lang);
  const getPageBlocks = (p: StudyPageRecord) =>
    p.typedBlocks && p.typedBlocks.length > 0
      ? p.typedBlocks
      : p.typedText?.trim()
      ? legacyTextToTypedBlocks(p.typedText)
      : [];

  const currentBlocks = getPageBlocks(currentPage);
  const hasStructuredCurrent = Boolean(
    currentPage.structuredPage && currentPage.structuredPage.blocks.length > 0
  );
  const hasTyped = hasStructuredCurrent || currentBlocks.length > 0;
  const activeVersion: "original" | "typed" = hasTyped
    ? localVersionOverrides[currentPage.id] || currentPage.activeVersion || "typed"
    : "original";

  const currentAnnotations = localAnnotations[currentPage.id] ?? currentPage.annotations ?? [];
  const canUndo = (undoStacks[currentPage.id]?.length || 0) > 0;
  const canRedo = (redoStacks[currentPage.id]?.length || 0) > 0;

  const handleAnnotationsChange = (pageId: string, next: PageAnnotation[]) => {
    const prevList = localAnnotations[pageId] ?? pages.find((p) => p.id === pageId)?.annotations ?? [];
    setUndoStacks((prev) => ({
      ...prev,
      [pageId]: [...(prev[pageId] || []).slice(-29), prevList],
    }));
    setRedoStacks((prev) => ({ ...prev, [pageId]: [] }));
    setLocalAnnotations((prev) => ({ ...prev, [pageId]: next }));
    onSaveAnnotations?.(pageId, next);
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
  const lockHorizontalScroll = scale > 1.05 || isAnnotateOpen;

  return createPortal(
    <div
      className="fixed inset-0 z-[10002] flex flex-col select-none bg-[var(--background)] text-[var(--text)]"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? "পৃষ্ঠা রিডার" : "Page reader"}
      style={{
        opacity: readerVisible ? 1 : 0,
        transform: readerVisible ? "scale(1)" : "scale(0.965)",
        transition: readerVisible
          ? "opacity 240ms cubic-bezier(0.22, 1, 0.36, 1), transform 240ms cubic-bezier(0.22, 1, 0.36, 1)"
          : "opacity 180ms ease-in, transform 180ms ease-in",
      }}
    >
      {/* ── TOP BAR (hidden in immersive fullscreen mode) ───────────────────── */}
      {!isImmersiveFullscreen && (
        <div
          className="relative z-40 flex items-center justify-between px-3 sm:px-4 pb-2.5 shrink-0 border-b border-[var(--border)]"
          style={{ paddingTop: "var(--page-safe-top)" }}
        >
          <button
            type="button"
            onClick={closeReaderBack}
            aria-label={isBn ? "ফিরে যান" : "Back"}
            className="ff-glass-icon-btn w-10 h-10"
          >
            <ArrowLeft className="w-5 h-5" strokeWidth={2} />
          </button>

          {/* Center page indicator */}
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold tabular-nums text-foreground">
              {index + 1} / {pages.length}
            </span>
            {addedLabel && (
              <span className="text-[11px] text-muted-foreground">{addedLabel}</span>
            )}
          </div>

          {/* Quick Original/Typed switch icon + Single 3-dot menu */}
          <div className="flex items-center gap-1.5">
            {hasTyped && (
              <button
                type="button"
                onClick={() =>
                  handleToggleVersion(activeVersion === "typed" ? "original" : "typed")
                }
                aria-label={
                  activeVersion === "typed"
                    ? isBn
                      ? "আসল পৃষ্ঠা দেখুন"
                      : "Switch to Original"
                    : isBn
                    ? "টাইপড পৃষ্ঠা দেখুন"
                    : "Switch to Typed"
                }
                title={
                  activeVersion === "typed"
                    ? isBn
                      ? "আসল"
                      : "Original"
                    : isBn
                    ? "টাইপড"
                    : "Typed"
                }
                className="inline-flex items-center justify-center w-9 h-9 rounded-full text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
              >
                {activeVersion === "typed" ? (
                  <Undo2 className="w-4 h-4" strokeWidth={2.1} />
                ) : (
                  <Redo2 className="w-4 h-4" strokeWidth={2.1} />
                )}
              </button>
            )}
            <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsMenuOpen((v) => !v)}
              aria-label={isBn ? "অপশন" : "Options"}
              aria-expanded={isMenuOpen}
              className="ff-glass-icon-btn w-10 h-10"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            <AnimatedOverflowMenu
              open={isMenuOpen}
              className={hasTyped ? "w-[116px] space-y-1.5" : "w-14 space-y-1"}
            >
              {/* Original / Typed compact vertical toggle */}
              {hasTyped && (
                <div className="px-0.5 pt-0.5 pb-1 border-b border-[var(--border)]">
                  <div
                    role="tablist"
                    className="flex flex-col gap-1 rounded-xl p-1 bg-[var(--primary-soft)]"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeVersion === "original"}
                      onClick={() => {
                        handleToggleVersion("original");
                        setIsMenuOpen(false);
                      }}
                      className={`h-7 rounded-[9px] text-[11px] font-semibold transition-colors cursor-pointer ${
                        activeVersion === "original"
                          ? "bg-[var(--primary)] text-[var(--on-primary)]"
                          : "text-[var(--text)]"
                      }`}
                    >
                      {isBn ? "আসল" : "Original"}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeVersion === "typed"}
                      onClick={() => {
                        handleToggleVersion("typed");
                        setIsMenuOpen(false);
                      }}
                      className={`h-7 rounded-[9px] text-[11px] font-semibold transition-colors cursor-pointer ${
                        activeVersion === "typed"
                          ? "bg-[var(--primary)] text-[var(--on-primary)]"
                          : "text-[var(--text)]"
                      }`}
                    >
                      {isBn ? "টাইপড" : "Typed"}
                    </button>
                  </div>
                </div>
              )}

              {/* Portrait vertical stack: Pencil (Draw/Highlight) on top + Fullscreen Expand below */}
              <div className="flex flex-col items-stretch gap-1 px-0.5 py-0.5">
                <button
                  type="button"
                  role="menuitem"
                  aria-label={isBn ? "আঁকুন" : "Draw"}
                  aria-pressed={isAnnotateOpen}
                  title={isBn ? "আঁকুন" : "Draw"}
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsAnnotateOpen((v) => !v);
                  }}
                  className={`w-full inline-flex items-center justify-center h-10 rounded-xl transition-colors cursor-pointer ${
                    isAnnotateOpen
                      ? "bg-[var(--primary-soft)] text-[var(--secondary-ink)]"
                      : "text-[var(--text)] hover:bg-[var(--surface-muted)]"
                  }`}
                >
                  <Pencil className="w-[18px] h-[18px]" strokeWidth={2} />
                </button>

                <button
                  type="button"
                  role="menuitem"
                  aria-label={isBn ? "ফুলস্ক্রিন" : "Full screen"}
                  title={isBn ? "ফুলস্ক্রিন" : "Full screen"}
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsImmersiveFullscreen(true);
                  }}
                  className="w-full inline-flex items-center justify-center h-10 rounded-xl text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
                >
                  <Maximize2 className="w-[18px] h-[18px]" strokeWidth={2} />
                </button>
              </div>
            </AnimatedOverflowMenu>
          </div>
          </div>
        </div>
      )}

      {/* ── HORIZONTAL PAGE VIEWPORT (Direct open, lazy neighbor loading) ── */}
      <div className="relative flex-1 w-full overflow-hidden">
        <div
          ref={scrollerRef}
          onScroll={handleScrollerScroll}
          className={`flex w-full h-full ${
            lockHorizontalScroll
              ? "overflow-x-hidden"
              : "overflow-x-auto snap-x snap-mandatory"
          } [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          {pages.map((page, pIdx) => {
            const isCurrent = pIdx === index;
            const shouldMount =
              isCurrent || (neighborsReady && Math.abs(pIdx - index) === 1);

            if (!shouldMount) {
              return (
                <div
                  key={page.id}
                  className="w-full h-full shrink-0 snap-center overflow-hidden"
                  aria-hidden="true"
                />
              );
            }

            const media = urlMap.get(page.id);
            const blocks = getPageBlocks(page);
            const pageHasStructured = Boolean(
              page.structuredPage && page.structuredPage.blocks.length > 0
            );
            const pageHasTyped = pageHasStructured || blocks.length > 0;
            const pageVersion: "original" | "typed" = pageHasTyped
              ? localVersionOverrides[page.id] || page.activeVersion || "typed"
              : "original";
            const pageAnns = localAnnotations[page.id] ?? page.annotations ?? [];
            const isPageConverting = convertingPageIds.includes(page.id);

            return (
              <div
                key={page.id}
                className="w-full h-full shrink-0 snap-center overflow-hidden"
              >
                {pageHasTyped && pageVersion === "typed" ? (
                  <div
                    className={`w-full h-full overflow-auto scroll-smooth flex flex-col items-center ${
                      isImmersiveFullscreen
                        ? "px-2 sm:px-6 pt-[max(0.75rem,var(--page-safe-top))] pb-[max(1rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))]"
                        : "px-3 sm:px-6 py-3 pb-[max(1.5rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))]"
                    }`}
                    onTouchStart={isCurrent ? handleTouchStart : undefined}
                    onTouchMove={isCurrent ? handleTouchMove : undefined}
                    onTouchEnd={isCurrent ? handleTouchEnd : undefined}
                    onDoubleClick={() => {
                      if (!isCurrent) return;
                      if (scale > 1.1) {
                        setScale(1);
                        setTranslate({ x: 0, y: 0 });
                      } else {
                        setScale(2);
                      }
                    }}
                  >
                    <div
                      className="relative w-full max-w-[794px] my-auto mx-auto rounded-lg overflow-hidden transition-transform duration-100 ease-out"
                      style={
                        isCurrent && (scale > 1.01 || translate.x !== 0 || translate.y !== 0)
                          ? {
                              transform: `translate3d(${translate.x}px, ${translate.y}px, 0) scale(${scale})`,
                              transformOrigin: "center top",
                            }
                          : undefined
                      }
                    >
                      <TypedPageSheet
                        structuredPage={page.structuredPage}
                        blocks={blocks}
                        lang={lang}
                        variant="full"
                      />
                      <PageParticleLoader active={isPageConverting} pageSeed={page.id} />
                      <PageAnnotationLayer
                        annotations={pageAnns}
                        interactive={isCurrent && isAnnotateOpen}
                        activeTool={activeTool}
                        color={activeDrawColor}
                        lang={lang}
                        onChange={(next) => handleAnnotationsChange(page.id, next)}
                      />
                    </div>
                  </div>
                ) : (
                  <div
                    className={`w-full h-full overflow-hidden flex items-center justify-center ${
                      isImmersiveFullscreen
                        ? "px-1 pt-[var(--page-safe-top)] pb-[var(--safe-area-bottom,env(safe-area-inset-bottom,0px))]"
                        : "px-2 py-2 pb-[max(0.75rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))]"
                    }`}
                    onTouchStart={isCurrent ? handleTouchStart : undefined}
                    onTouchMove={isCurrent ? handleTouchMove : undefined}
                    onTouchEnd={isCurrent ? handleTouchEnd : undefined}
                  >
                    {media && (
                      <div
                        className={`relative inline-flex max-w-full max-h-full items-center justify-center rounded-lg overflow-hidden transition-transform duration-150 ease-out ${
                          isPageConverting ? "min-w-[260px] min-h-[367px]" : ""
                        }`}
                        style={
                          isCurrent
                            ? {
                                transform: `translate3d(${translate.x}px, ${translate.y}px, 0) scale(${scale})`,
                              }
                            : undefined
                        }
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={media.url}
                          alt={isBn ? `পৃষ্ঠা ${pIdx + 1}` : `Page ${pIdx + 1}`}
                          draggable={false}
                          className={`max-w-full ${
                            isImmersiveFullscreen ? "max-h-[96vh]" : "max-h-[84vh]"
                          } object-contain rounded-lg shadow-xs bg-white transition-opacity duration-250 ${
                            isPageConverting ? "opacity-0" : "opacity-100"
                          }`}
                          style={{
                            transform: media.rotation ? `rotate(${media.rotation}deg)` : undefined,
                          }}
                        />
                        <PageParticleLoader active={isPageConverting} pageSeed={page.id} />
                        <PageAnnotationLayer
                          annotations={pageAnns}
                          interactive={isCurrent && isAnnotateOpen}
                          activeTool={activeTool}
                          color={activeDrawColor}
                          lang={lang}
                          onChange={(next) => handleAnnotationsChange(page.id, next)}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* ── FLOATING MINIMIZE ICON IN IMMERSIVE FULLSCREEN MODE ──────────── */}
        {isImmersiveFullscreen && (
          <button
            type="button"
            onClick={exitFullscreenBack}
            aria-label={isBn ? "মিনিমাইজ" : "Exit full screen"}
            title={isBn ? "মিনিমাইজ" : "Exit full screen"}
            style={{ top: "calc(var(--page-safe-top) + 8px)" }}
            className="fixed right-3 z-40 ff-glass-icon-btn w-9 h-9"
          >
            <Minimize2 className="w-4 h-4" strokeWidth={2.2} />
          </button>
        )}

        {/* Subtle desktop/tablet prev/next page buttons */}
        {pages.length > 1 && !isAnnotateOpen && (
          <>
            {index > 0 && (
              <button
                type="button"
                onClick={goPrev}
                aria-label={isBn ? "আগের পৃষ্ঠা" : "Previous page"}
                className="hidden sm:inline-flex items-center justify-center absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer shadow-xs"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            {index < pages.length - 1 && (
              <button
                type="button"
                onClick={goNext}
                aria-label={isBn ? "পরের পৃষ্ঠা" : "Next page"}
                className="hidden sm:inline-flex items-center justify-center absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer shadow-xs"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </>
        )}

        {/* ── VERTICAL RIGHT-SIDE ANNOTATION TOOLBAR (smooth slide-in/out ~220ms) ── */}
        {shouldRenderToolbar && (
          <aside
            aria-label={isBn ? "অ্যানোটেশন টুলস" : "Annotation tools"}
            className="absolute top-3 right-2.5 z-30 flex flex-col items-center gap-1.5 py-2 px-1.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-lg"
            style={{
              opacity: toolbarVisible ? 1 : 0,
              transform: toolbarVisible ? "translateX(0)" : "translateX(20px)",
              transition: "opacity 220ms cubic-bezier(0.22, 1, 0.36, 1), transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
              pointerEvents: toolbarVisible ? "auto" : "none",
            }}
          >
            <button
              type="button"
              onClick={() => setActiveTool("highlighter")}
              title={isBn ? "হাইলাইটার" : "Highlighter"}
              className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                activeTool === "highlighter"
                  ? "bg-[var(--primary)] text-[var(--on-primary)]"
                  : "text-[var(--text)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              <Highlighter className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTool("pen")}
              title={isBn ? "কলম" : "Pen"}
              className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                activeTool === "pen"
                  ? "bg-[var(--primary)] text-[var(--on-primary)]"
                  : "text-[var(--text)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              <PenTool className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTool("underline")}
              title={isBn ? "আন্ডারলাইন / লাইন" : "Underline / Line"}
              className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                activeTool === "underline"
                  ? "bg-[var(--primary)] text-[var(--on-primary)]"
                  : "text-[var(--text)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              <Minus className="w-4 h-4" strokeWidth={2.5} />
            </button>

            <button
              type="button"
              onClick={() => setActiveTool("eraser")}
              title={isBn ? "ইরেজার" : "Eraser"}
              className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                activeTool === "eraser"
                  ? "bg-[var(--primary)] text-[var(--on-primary)]"
                  : "text-[var(--text)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              <Eraser className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTool("text")}
              title={isBn ? "টেক্সট নোট" : "Text note"}
              className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                activeTool === "text"
                  ? "bg-[var(--primary)] text-[var(--on-primary)]"
                  : "text-[var(--text)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              <TypeIcon className="w-4 h-4" />
            </button>

            {activeTool !== "eraser" && (
              <div className="flex flex-col items-center gap-1.5 py-1.5 my-0.5 border-y border-[var(--border)]">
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
                        isPicked ? "scale-115 ring-2 ring-[var(--secondary)] ring-offset-1" : "opacity-80 hover:opacity-100"
                      }`}
                      style={{ backgroundColor: swatch }}
                    />
                  );
                })}
              </div>
            )}

            <button
              type="button"
              disabled={!canUndo}
              onClick={handleUndo}
              title={isBn ? "আনডু" : "Undo"}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--text)] hover:bg-[var(--surface-muted)] disabled:opacity-30 cursor-pointer"
            >
              <Undo2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              disabled={!canRedo}
              onClick={handleRedo}
              title={isBn ? "রিডু" : "Redo"}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--text)] hover:bg-[var(--surface-muted)] disabled:opacity-30 cursor-pointer"
            >
              <Redo2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setIsAnnotateOpen(false)}
              title={isBn ? "বন্ধ করুন" : "Close"}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </aside>
        )}
      </div>
    </div>,
    document.body
  );
}
