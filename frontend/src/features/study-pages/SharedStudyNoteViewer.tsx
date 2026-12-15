"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Loader2, Lock } from "lucide-react";
import { decryptShareBundle, type SharedStudyBundle } from "./studyShareCrypto";
import TypedPageSheet from "./TypedPageSheet";

interface SharedStudyNoteViewerProps {
  routeId?: string;
}

export default function SharedStudyNoteViewer({ routeId }: SharedStudyNoteViewerProps) {
  const [bundle, setBundle] = useState<SharedStudyBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [index, setIndex] = useState(0);
  const [versionOverrides, setVersionOverrides] = useState<Record<number, "original" | "typed">>({});
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });

  const touchRef = useRef({
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    pinchStartDist: 0,
    pinchStartScale: 1,
    isPinching: false,
    moved: false,
  });
  const lastTapRef = useRef(0);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const pathMatch =
          typeof window !== "undefined"
            ? window.location.pathname.match(/\/s\/([^/?#]+)/)
            : null;
        const shareId = (pathMatch?.[1] || routeId || "").trim();
        const keyFragment =
          typeof window !== "undefined" ? window.location.hash.replace(/^#/, "").trim() : "";

        if (!shareId || shareId === "_") {
          throw new Error("Invalid share link.");
        }
        if (!keyFragment) {
          throw new Error("This link is missing its decryption key.");
        }

        const res = await fetch(`/api/study-pages/share/${encodeURIComponent(shareId)}`);
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errBody.error || "This shared note is no longer available.");
        }

        const buf = new Uint8Array(await res.arrayBuffer());
        const decrypted = await decryptShareBundle(buf, keyFragment);
        if (!cancelled) {
          setBundle(decrypted);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(
            (err as Error)?.message || "Could not open this shared note. The link may be invalid or expired."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [routeId]);

  useEffect(() => {
    setScale(1);
    setTranslate({ x: 0, y: 0 });
  }, [index]);

  const totalPages = bundle?.pages.length || 0;
  const goPrev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);
  const goNext = useCallback(
    () => setIndex((i) => Math.min(Math.max(0, totalPages - 1), i + 1)),
    [totalPages]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") goPrev();
      else if (e.key === "ArrowRight") goNext();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goPrev, goNext]);

  const getTouchDist = (t1: React.Touch, t2: React.Touch) =>
    Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);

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
        if (nextScale <= 1.02) setTranslate({ x: 0, y: 0 });
      }
      return;
    }
    if (e.touches.length === 1) {
      const t = e.touches[0];
      const dx = t.clientX - touchRef.current.lastX;
      const dy = t.clientY - touchRef.current.lastY;
      if (Math.abs(t.clientX - touchRef.current.startX) > 8 || Math.abs(t.clientY - touchRef.current.startY) > 8) {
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
    if (scale <= 1.05 && Math.abs(totalDx) > 52 && Math.abs(totalDx) > Math.abs(totalDy) * 1.2) {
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
          setScale(2.25);
          setTranslate({ x: 0, y: 0 });
        }
      } else {
        lastTapRef.current = now;
      }
    }
  };

  const currentPage = bundle?.pages[index];
  const hasTyped = Boolean(currentPage?.typedBlocks && currentPage.typedBlocks.length > 0);
  const activeVersion: "original" | "typed" = hasTyped
    ? versionOverrides[index] || currentPage?.activeVersion || "typed"
    : "original";

  return (
    <div className="min-h-dvh h-dvh w-full flex flex-col bg-[#F8FAFC] dark:bg-[#06080E] text-slate-900 dark:text-white select-none overflow-hidden">
      {/* Top Bar */}
      <header
        className="flex items-center justify-between gap-3 px-4 pb-2.5 border-b border-slate-200/80 dark:border-white/10 shrink-0"
        style={{ paddingTop: "var(--page-safe-top)" }}
      >
        <div className="min-w-0 flex-1">
          <h1 className="text-sm sm:text-base font-bold truncate">
            {bundle?.title || "Focentia"}
          </h1>
        </div>

        {bundle && (
          <span className="text-xs sm:text-sm font-semibold tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
            {index + 1} / {bundle.pages.length}
          </span>
        )}

        {hasTyped && (
          <div className="inline-flex items-center h-[30px] rounded-[15px] p-[2px] bg-slate-200/90 dark:bg-white/[0.12] shrink-0">
            <button
              type="button"
              onClick={() => setVersionOverrides((p) => ({ ...p, [index]: "original" }))}
              className={`h-[26px] px-2.5 rounded-[13px] text-[11px] font-semibold cursor-pointer ${
                activeVersion === "original"
                  ? "bg-[#223A5E] text-white dark:bg-blue-600"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              Original
            </button>
            <button
              type="button"
              onClick={() => setVersionOverrides((p) => ({ ...p, [index]: "typed" }))}
              className={`h-[26px] px-2.5 rounded-[13px] text-[11px] font-semibold cursor-pointer ${
                activeVersion === "typed"
                  ? "bg-[#223A5E] text-white dark:bg-blue-600"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              Typed
            </button>
          </div>
        )}
      </header>

      {/* Main Reader Viewport */}
      <main className="relative flex-1 w-full overflow-hidden flex items-center justify-center">
        {loading ? (
          <div className="flex flex-col items-center gap-3 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
            <p className="text-xs">Decrypting note...</p>
          </div>
        ) : error ? (
          <div className="max-w-sm px-6 text-center space-y-3">
            <Lock className="w-8 h-8 mx-auto text-slate-400" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{error}</p>
          </div>
        ) : currentPage ? (
          <>
            {hasTyped && activeVersion === "typed" && currentPage.typedBlocks ? (
              <div
                className="w-full h-full overflow-y-auto px-3 sm:px-6 py-3"
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
              >
                <div className="max-w-[794px] mx-auto">
                  <TypedPageSheet blocks={currentPage.typedBlocks} lang="en" variant="full" />
                </div>
              </div>
            ) : (
              <div
                className="w-full h-full flex items-center justify-center touch-none p-2"
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onDoubleClick={() => {
                  if (scale > 1.1) {
                    setScale(1);
                    setTranslate({ x: 0, y: 0 });
                  } else {
                    setScale(2.25);
                  }
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={currentPage.imageDataUrl}
                  alt={`Page ${index + 1}`}
                  draggable={false}
                  className="max-w-full max-h-full object-contain transition-transform duration-100"
                  style={{
                    transform: `translate3d(${translate.x}px, ${translate.y}px, 0) scale(${scale})`,
                  }}
                />
              </div>
            )}

            {/* Desktop arrow hints */}
            {index > 0 && (
              <button
                type="button"
                onClick={goPrev}
                aria-label="Previous page"
                className="hidden sm:inline-flex items-center justify-center absolute left-4 w-10 h-10 rounded-full bg-black/45 text-white hover:bg-black/65 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            {bundle && index < bundle.pages.length - 1 && (
              <button
                type="button"
                onClick={goNext}
                aria-label="Next page"
                className="hidden sm:inline-flex items-center justify-center absolute right-4 w-10 h-10 rounded-full bg-black/45 text-white hover:bg-black/65 cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </>
        ) : null}
      </main>

      {/* Bottom Marketing Bar: "Made with Focentia" + "Get Focentia" */}
      <footer className="flex items-center justify-between gap-3 px-4 py-3 pb-[max(0.75rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))] border-t border-slate-200/80 dark:border-white/10 bg-white/95 dark:bg-[#0C1222]/95 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-96x96.png" alt="Focentia" className="w-5 h-5 rounded-md shrink-0" />
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300 truncate">
            Made with Focentia
          </span>
        </div>

        <a
          href="/download"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#223A5E] hover:bg-[#2E4E7B] dark:bg-blue-600 dark:hover:bg-blue-500 text-white shrink-0 transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Get Focentia</span>
        </a>
      </footer>
    </div>
  );
}
