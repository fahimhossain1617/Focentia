"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Lock } from "lucide-react";
import Spinner from "../../components/ui/Spinner";
import GloryMarkdown from "../../components/ui/GloryMarkdown";
import { ShareLinkError, type SharedStudyBundle } from "./studyShareCrypto";
import {
  decryptAnyShareBundle,
  isSharedChatBundle,
  type SharedChatBundle,
} from "../../lib/ai/chatShare";
import TypedPageSheet from "./TypedPageSheet";

interface SharedStudyNoteViewerProps {
  routeId?: string;
}

export default function SharedStudyNoteViewer({ routeId }: SharedStudyNoteViewerProps) {
  const [bundle, setBundle] = useState<SharedStudyBundle | null>(null);
  const [chatBundle, setChatBundle] = useState<SharedChatBundle | null>(null);
  const [error, setError] = useState<{ title: string; subtitle: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [index, setIndex] = useState(0);
  const [versionOverrides, setVersionOverrides] = useState<Record<number, "original" | "typed">>({});
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });

  const scrollerRef = useRef<HTMLDivElement>(null);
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
          setError({
            title: "This link is invalid or expired",
            subtitle: "এই লিঙ্কটি সঠিক নয় বা মেয়াদোত্তীর্ণ।",
          });
          return;
        }
        if (!keyFragment) {
          setError({
            title: "This link is incomplete",
            subtitle: "এই লিঙ্কটি সঠিক নয় বা মেয়াদোত্তীর্ণ।",
          });
          return;
        }

        const res = await fetch(`/api/study-pages/share/${encodeURIComponent(shareId)}`);
        if (res.status === 404) {
          setError({
            title: "This note is private",
            subtitle: "এই নোটটি ব্যক্তিগত বা শেয়ার বন্ধ করা হয়েছে।",
          });
          return;
        }
        if (res.status === 410) {
          setError({
            title: "This link has expired",
            subtitle: "এই লিঙ্কটির মেয়াদ শেষ হয়ে গেছে।",
          });
          return;
        }
        if (!res.ok) {
          setError({
            title: "Could not open this note",
            subtitle: "নোটটি এখন খোলা যাচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করুন।",
          });
          return;
        }

        const buf = new Uint8Array(await res.arrayBuffer());
        const decrypted = await decryptAnyShareBundle(buf, keyFragment);
        if (!cancelled) {
          if (isSharedChatBundle(decrypted)) {
            setChatBundle(decrypted);
          } else {
            const study = decrypted as SharedStudyBundle;
            if (!study || study.v !== 1 || !Array.isArray(study.pages)) {
              throw new ShareLinkError("CORRUPTED_DATA", "Shared content is invalid.");
            }
            setBundle(study);
          }
        }
      } catch (err: unknown) {
        if (!cancelled) {
          if (err instanceof ShareLinkError) {
            setError({
              title: "This link is invalid or expired",
              subtitle: "এই লিঙ্কটি সঠিক নয় বা মেয়াদোত্তীর্ণ।",
            });
          } else {
            setError({
              title: "This link is invalid or expired",
              subtitle: "এই লিঙ্কটি সঠিক নয় বা মেয়াদোত্তীর্ণ।",
            });
          }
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

  const scrollToPage = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(Math.max(0, totalPages - 1), targetIdx));
      const el = scrollerRef.current;
      if (el) {
        const w = el.clientWidth || window.innerWidth;
        el.scrollTo({ left: clamped * w, behavior: "smooth" });
      }
      setIndex(clamped);
    },
    [totalPages]
  );

  const goPrev = useCallback(() => scrollToPage(index - 1), [index, scrollToPage]);
  const goNext = useCallback(() => scrollToPage(index + 1), [index, scrollToPage]);

  const handleScrollerScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || totalPages === 0) return;
    const w = el.clientWidth;
    if (w <= 0) return;
    const nextIdx = Math.max(0, Math.min(totalPages - 1, Math.round(el.scrollLeft / w)));
    if (nextIdx !== index) setIndex(nextIdx);
  }, [index, totalPages]);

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
    if (!touchRef.current.moved) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
        if (scale > 1.1) {
          setScale(1);
          setTranslate({ x: 0, y: 0 });
        } else {
          setScale(2.2);
          setTranslate({ x: 0, y: 0 });
        }
      } else {
        lastTapRef.current = now;
      }
    }
  };

  if (chatBundle) {
    return (
      <div className="min-h-dvh h-dvh w-full flex flex-col bg-[var(--background)] text-[var(--text)] overflow-hidden">
        <header
          className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--border)] bg-[var(--surface)] shrink-0"
          style={{ paddingTop: "max(0.625rem, var(--page-safe-top, 0px))" }}
        >
          <a
            href="/download"
            className="flex items-center gap-2 min-w-0 shrink-0 outline-none"
          >
            <div
              className="slot relative w-7 h-7 rounded-full shrink-0 select-none"
              style={{ width: "28px", height: "28px", minWidth: "28px", minHeight: "28px" }}
            >
              <span className="tile" />
              <svg className="mk" viewBox="360 320 520 630">
                <use href="#ff-mark" />
              </svg>
            </div>
            <span className="font-bold text-[17px] tracking-tight text-[var(--text)] whitespace-nowrap">
              Focentia
            </span>
          </a>

          <a
            href="/download"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] shrink-0 transition-colors"
          >
            <Download size={14} />
            <span>Get Focentia</span>
          </a>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-5">
          <div className="max-w-2xl mx-auto space-y-4 pb-10">
            <div className="border-b border-[var(--border)] pb-3">
              <h1 className="text-base font-semibold text-[var(--text)]">
                {chatBundle.title || `${chatBundle.assistantName || "Glory"} Chat`}
              </h1>
              <p className="text-xs text-[var(--text-muted)] mt-0.5 flex items-center gap-1.5">
                <Lock size={12} />
                <span>Read-only shared snapshot · End-to-end encrypted</span>
              </p>
            </div>

            {chatBundle.messages.map((msg, i) => (
              <div
                key={i}
                className={msg.role === "user" ? "flex justify-end" : "flex justify-start"}
              >
                {msg.role === "user" ? (
                  <div className="max-w-[85%] rounded-2xl px-4 py-2.5 text-sm bg-[var(--primary)] text-[var(--on-primary)] whitespace-pre-wrap break-words">
                    {msg.content}
                  </div>
                ) : (
                  <div className="w-full text-sm text-[var(--text)] leading-relaxed">
                    <GloryMarkdown content={msg.content} />
                  </div>
                )}
              </div>
            ))}
          </div>
        </main>
      </div>
    );
  }

  const currentPage = bundle?.pages[index];
  const hasTyped = Boolean(
    (currentPage?.structuredPage && currentPage.structuredPage.blocks.length > 0) ||
      (currentPage?.typedBlocks && currentPage.typedBlocks.length > 0)
  );
  const activeVersion: "original" | "typed" = hasTyped
    ? versionOverrides[index] || currentPage?.activeVersion || "typed"
    : "original";

  return (
    <div className="min-h-dvh h-dvh w-full flex flex-col bg-[var(--background)] text-[var(--text)] select-none overflow-hidden">
      {/* ── TOP NAVBAR: Exact Focentia Brand Style (left) + Compact Get Focentia (right) ── */}
      <header
        className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--border)] bg-[var(--surface)] shrink-0"
        style={{ paddingTop: "max(0.625rem, var(--page-safe-top, 0px))" }}
      >
        {/* Left: Focentia logo & exact app navbar brand typography */}
        <a
          href="/download"
          className="flex items-center gap-2 min-w-0 shrink-0 outline-none"
        >
          <div
            className="slot relative w-7 h-7 rounded-full shrink-0 select-none"
            style={{ width: "28px", height: "28px", minWidth: "28px", minHeight: "28px" }}
          >
            <span className="tile" />
            <svg className="mk" viewBox="360 320 520 630">
              <use href="#ff-mark" />
            </svg>
          </div>
          <span className="font-bold text-[17px] tracking-tight text-[var(--text)] whitespace-nowrap">
            Focentia
          </span>
        </a>

        {/* Right: optional Original/Typed pill + compact Get Focentia button */}
        <div className="flex items-center gap-2 shrink-0">
          {hasTyped && (
            <div className="inline-flex items-center h-[28px] rounded-[14px] p-[2px] bg-[var(--primary-soft)]">
              <button
                type="button"
                onClick={() => setVersionOverrides((p) => ({ ...p, [index]: "original" }))}
                className={`h-[24px] px-2.5 rounded-[12px] text-[11px] font-semibold cursor-pointer ${
                  activeVersion === "original"
                    ? "bg-[var(--primary)] text-[var(--on-primary)]"
                    : "text-[var(--text)]"
                }`}
              >
                Original
              </button>
              <button
                type="button"
                onClick={() => setVersionOverrides((p) => ({ ...p, [index]: "typed" }))}
                className={`h-[24px] px-2.5 rounded-[12px] text-[11px] font-semibold cursor-pointer ${
                  activeVersion === "typed"
                    ? "bg-[var(--primary)] text-[var(--on-primary)]"
                    : "text-[var(--text)]"
                }`}
              >
                Typed
              </button>
            </div>
          )}

          <a
            href="/download"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] shrink-0 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Get Focentia</span>
          </a>
        </div>
      </header>

      {/* Subtle note title & page count bar when decrypted */}
      {bundle && (
        <div className="flex items-center justify-between gap-3 px-4 py-1.5 border-b border-[var(--border)] bg-[var(--surface-muted)] shrink-0">
          <h1 className="text-xs sm:text-sm font-semibold text-[var(--text)] truncate">
            {bundle.title}
          </h1>
          <span className="text-xs font-semibold tabular-nums text-[var(--text-muted)] shrink-0">
            {index + 1} / {bundle.pages.length}
          </span>
        </div>
      )}

      {/* Main Reader Viewport */}
      <main className="relative flex-1 w-full overflow-hidden flex items-center justify-center">
        {loading ? (
          <div className="max-w-sm w-full mx-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center space-y-3 shadow-sm">
            <div className="flex items-center justify-center gap-2">
              <img
                src="/icons/icon-192x192.png"
                alt="Focentia"
                className="w-8 h-8 rounded-lg"
              />
              <span className="font-bold text-base tracking-tight text-[var(--text)]">
                Focentia
              </span>
            </div>
            <div className="flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
              <Spinner size={20} />
              <span>Opening encrypted note safely in your browser…</span>
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              End-to-end encrypted • Only people with this link can view it
            </p>
          </div>
        ) : error ? (
          <div className="max-w-sm w-full mx-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center space-y-3 shadow-sm">
            <div className="w-12 h-12 rounded-2xl bg-[var(--secondary-soft)] flex items-center justify-center mx-auto">
              <Lock className="w-5 h-5 text-[var(--secondary-ink)]" />
            </div>
            <p className="text-sm font-semibold text-[var(--text)]">{error.title}</p>
            <p className="text-xs text-[var(--text-muted)]">{error.subtitle}</p>
            <a
              href="/download"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Get Focentia for Android</span>
            </a>
          </div>
        ) : bundle && bundle.pages.length > 0 ? (
          <>
            <div
              ref={scrollerRef}
              onScroll={handleScrollerScroll}
              className={`flex w-full h-full ${
                scale > 1.05
                  ? "overflow-x-hidden"
                  : "overflow-x-auto snap-x snap-mandatory scroll-smooth"
              } [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}
              style={{ WebkitOverflowScrolling: "touch" }}
            >
              {bundle.pages.map((page, pIdx) => {
                const pageHasTyped = Boolean(
                  (page.structuredPage && page.structuredPage.blocks.length > 0) ||
                    (page.typedBlocks && page.typedBlocks.length > 0)
                );
                const pageVer: "original" | "typed" = pageHasTyped
                  ? versionOverrides[pIdx] || page.activeVersion || "typed"
                  : "original";
                const isCurrent = pIdx === index;

                return (
                  <div key={pIdx} className="w-full h-full shrink-0 snap-center overflow-hidden">
                    {pageHasTyped && pageVer === "typed" ? (
                      <div
                        className="w-full h-full overflow-y-auto scroll-smooth px-3 sm:px-6 py-4 pb-[max(1.5rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))]"
                        onTouchStart={isCurrent ? handleTouchStart : undefined}
                        onTouchMove={isCurrent ? handleTouchMove : undefined}
                        onTouchEnd={isCurrent ? handleTouchEnd : undefined}
                      >
                        <div className="max-w-[794px] mx-auto">
                          <TypedPageSheet
                            structuredPage={page.structuredPage}
                            blocks={page.typedBlocks}
                            lang="en"
                            variant="full"
                          />
                        </div>
                      </div>
                    ) : (
                      <div
                        className="w-full h-full flex items-center justify-center p-2.5 pb-[max(1rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))]"
                        onTouchStart={isCurrent ? handleTouchStart : undefined}
                        onTouchMove={isCurrent ? handleTouchMove : undefined}
                        onTouchEnd={isCurrent ? handleTouchEnd : undefined}
                        onDoubleClick={() => {
                          if (scale > 1.1) {
                            setScale(1);
                            setTranslate({ x: 0, y: 0 });
                          } else {
                            setScale(2.2);
                          }
                        }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={page.imageDataUrl}
                          alt={`Page ${pIdx + 1}`}
                          draggable={false}
                          className="max-w-full max-h-full object-contain rounded-lg shadow-xs bg-white transition-transform duration-100"
                          style={
                            isCurrent
                              ? {
                                  transform: `translate3d(${translate.x}px, ${translate.y}px, 0) scale(${scale})`,
                                }
                              : undefined
                          }
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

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
            {index < bundle.pages.length - 1 && (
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
    </div>
  );
}
