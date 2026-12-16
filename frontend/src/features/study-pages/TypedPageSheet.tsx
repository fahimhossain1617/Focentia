"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import "katex/dist/katex.min.css";
import {
  renderTypedBlocksToHtmlFragment,
  TYPED_PAGE_DOCUMENT_CSS,
} from "./typedPageRenderer";
import type { StudyTypedBlock } from "./types";

interface TypedPageSheetProps {
  blocks: StudyTypedBlock[];
  lang: "en" | "bn";
  /** "thumbnail" renders a true 1:1 scaled miniature A4 sheet; "full" renders a full A4 page (never clipped). */
  variant?: "thumbnail" | "full";
}

const A4_LOGICAL_WIDTH = 794;
const A4_LOGICAL_HEIGHT = 1123;

let stylesInjected = false;
function ensureTypedPageStyles() {
  if (stylesInjected || typeof document === "undefined") return;
  if (document.getElementById("focentia-typed-page-css")) {
    stylesInjected = true;
    return;
  }
  const styleEl = document.createElement("style");
  styleEl.id = "focentia-typed-page-css";
  styleEl.textContent = TYPED_PAGE_DOCUMENT_CSS;
  document.head.appendChild(styleEl);
  stylesInjected = true;
}

/**
 * Full A4 (210 x 297 mm) typeset academic notebook sheet rendered with
 * locally bundled KaTeX + Noto Sans Bengali + clean sans typography.
 * Identical ratio and visual layout in thumbnails, fullscreen reader, and exported PDF.
 */
export default function TypedPageSheet({
  blocks,
  lang,
  variant = "full",
}: TypedPageSheetProps) {
  const isThumb = variant === "thumbnail";
  const thumbHostRef = useRef<HTMLDivElement>(null);
  const [thumbScale, setThumbScale] = useState(0.22);

  useEffect(() => {
    ensureTypedPageStyles();
  }, []);

  useEffect(() => {
    if (!isThumb || !thumbHostRef.current) return;
    const el = thumbHostRef.current;
    const updateScale = () => {
      const w = el.clientWidth;
      if (w > 0) {
        setThumbScale(w / A4_LOGICAL_WIDTH);
      }
    };
    updateScale();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(updateScale);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [isThumb]);

  const htmlFragment = useMemo(
    () => renderTypedBlocksToHtmlFragment(blocks, lang),
    [blocks, lang]
  );

  if (isThumb) {
    return (
      <div
        ref={thumbHostRef}
        className="relative w-full h-full bg-white overflow-hidden pointer-events-none select-none"
      >
        <div
          style={{
            width: `${A4_LOGICAL_WIDTH}px`,
            minHeight: `${A4_LOGICAL_HEIGHT}px`,
            padding: "46px 52px",
            transform: `scale(${thumbScale})`,
            transformOrigin: "top left",
            background: "#FFFFFF",
          }}
        >
          <div
            className="tp-a4-content"
            dangerouslySetInnerHTML={{ __html: htmlFragment }}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className="w-full bg-white text-[#111827] rounded-xl border border-slate-200/90 shadow-sm select-text"
      style={{
        aspectRatio: "210 / 297",
        minHeight: "min(76vh, 1080px)",
        height: "auto",
        padding: "clamp(24px, 5vw, 52px) clamp(20px, 5.5vw, 56px)",
      }}
    >
      <div
        className="tp-a4-content"
        dangerouslySetInnerHTML={{ __html: htmlFragment }}
      />
    </div>
  );
}
