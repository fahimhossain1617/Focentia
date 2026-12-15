"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft } from "lucide-react";
import { useSubViewBack } from "../../hooks/useSubViewBack";
import type { SavedTopicAttachment } from "./topicAttachmentService";

interface TopicAttachmentViewerProps {
  images: SavedTopicAttachment[];
  initialIndex: number;
  lang: "en" | "bn";
  onClose: () => void;
}

/**
 * Fullscreen swipe viewer for Weak / Important topic image attachments (Part 10).
 * Back button / gesture returns directly to the log.
 */
export default function TopicAttachmentViewer({
  images,
  initialIndex,
  lang,
  onClose,
}: TopicAttachmentViewerProps) {
  const isBn = lang === "bn";
  const [index, setIndex] = useState(() =>
    Math.max(0, Math.min(images.length - 1, initialIndex))
  );
  const [scale, setScale] = useState(1);
  const touchRef = useRef({ startX: 0, startY: 0, lastX: 0, lastY: 0 });
  const lastTapRef = useRef(0);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.dataset.ffFullscreenReader = "true";
    return () => {
      delete document.documentElement.dataset.ffFullscreenReader;
    };
  }, []);

  const { triggerBack } = useSubViewBack({
    active: true,
    subViewName: "topic-attachment-viewer",
    page: "learning",
    onBack: onClose,
  });

  useEffect(() => {
    setScale(1);
  }, [index]);

  const goPrev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);
  const goNext = useCallback(
    () => setIndex((i) => Math.min(images.length - 1, i + 1)),
    [images.length]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") goPrev();
      else if (e.key === "ArrowRight") goNext();
      else if (e.key === "Escape") triggerBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goPrev, goNext, triggerBack]);

  const urls = useMemo(() => images.map((img) => URL.createObjectURL(img.blob)), [images]);
  useEffect(() => {
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [urls]);

  const current = images[index];
  if (!current || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[10002] flex flex-col bg-[#F8FAFC] dark:bg-[#06080E] text-slate-900 dark:text-white select-none"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? "সংযুক্তি ভিউয়ার" : "Attachment viewer"}
    >
      <div
        className="relative flex items-center justify-center px-4 pb-2.5 shrink-0"
        style={{ paddingTop: "var(--page-safe-top)" }}
      >
        <button
          type="button"
          onClick={triggerBack}
          aria-label={isBn ? "ফিরে যান" : "Back"}
          className="absolute left-3 inline-flex items-center justify-center w-11 h-11 rounded-full text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <span className="text-sm font-semibold tabular-nums">
          {index + 1} / {images.length}
        </span>
      </div>

      <div
        className="flex-1 w-full overflow-hidden flex items-center justify-center touch-none pb-[max(0.75rem,var(--safe-area-bottom,env(safe-area-inset-bottom,0px)))]"
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (!t) return;
          touchRef.current = { startX: t.clientX, startY: t.clientY, lastX: t.clientX, lastY: t.clientY };
        }}
        onTouchMove={(e) => {
          const t = e.touches[0];
          if (!t) return;
          touchRef.current.lastX = t.clientX;
          touchRef.current.lastY = t.clientY;
        }}
        onTouchEnd={() => {
          const dx = touchRef.current.lastX - touchRef.current.startX;
          const dy = touchRef.current.lastY - touchRef.current.startY;
          if (scale <= 1.05 && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            if (dx < 0) goNext();
            else goPrev();
            return;
          }
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
            const now = Date.now();
            if (now - lastTapRef.current < 280) {
              lastTapRef.current = 0;
              setScale((s) => (s > 1.1 ? 1 : 2.25));
            } else {
              lastTapRef.current = now;
            }
          }
        }}
        onDoubleClick={() => setScale((s) => (s > 1.1 ? 1 : 2.25))}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={urls[index]}
          alt={current.fileName}
          draggable={false}
          className="max-w-full max-h-full object-contain transition-transform duration-150"
          style={{ transform: `scale(${scale})` }}
        />
      </div>
    </div>,
    document.body
  );
}
