"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "katex/dist/katex.min.css";
import {
  cleanBlocksForDisplay,
  renderTypedBlockToHtml,
  TYPED_PAGE_DOCUMENT_CSS,
} from "./typedPageRenderer";
import type { StudyTypedBlock } from "./types";

interface TypedPageSheetProps {
  blocks: StudyTypedBlock[];
  lang: "en" | "bn";
  /** "thumbnail" renders a true 1:1 scaled miniature A4 sheet; "full" renders auto-fit A4 sheet(s) scaled to container width. */
  variant?: "thumbnail" | "full";
}

export const A4_LOGICAL_WIDTH = 794;
export const A4_LOGICAL_HEIGHT = 1123;
const A4_PAD_Y = 42;
const A4_PAD_X = 48;
const A4_USABLE_HEIGHT = A4_LOGICAL_HEIGHT - A4_PAD_Y * 2; // 1039px
const MIN_FONT_SCALE = 0.85;

type DensityMode = "normal" | "compact" | "tight";

interface LayoutPlan {
  density: DensityMode;
  fontScale: number;
  pageSlices: number[][]; // indices into cleanedBlocks
}

let stylesInjected = false;
function ensureTypedPageStyles() {
  if (stylesInjected || typeof document === "undefined") return;
  const existing = document.getElementById("focentia-typed-page-css");
  if (existing) {
    existing.textContent = TYPED_PAGE_DOCUMENT_CSS;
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
 * Auto-Fit A4 (794 x 1123 logical px) typeset academic notebook sheet.
 * 1. Measures rendered blocks at logical A4 width (794px).
 * 2. Fit-first: relaxes density (normal -> compact -> tight), then scales font down to 85% floor.
 * 3. Only if still overflowing, paginates cleanly at block boundaries into multiple A4 sheets.
 * 4. Scales the logical A4 sheet(s) via CSS transform to fit the viewport width identically
 *    across thumbnails, reader, share page, and PDF.
 */
export default function TypedPageSheet({
  blocks,
  lang,
  variant = "full",
}: TypedPageSheetProps) {
  const isThumb = variant === "thumbnail";
  const hostRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(isThumb ? 0.22 : 0.45);

  const cleanedBlocks = useMemo(() => cleanBlocksForDisplay(blocks), [blocks]);
  const blockHtmls = useMemo(
    () => cleanedBlocks.map((b) => renderTypedBlockToHtml(b, lang)).filter(Boolean),
    [cleanedBlocks, lang]
  );

  const [layoutPlan, setLayoutPlan] = useState<LayoutPlan>(() => ({
    density: "normal",
    fontScale: 1,
    pageSlices: [blockHtmls.map((_, i) => i)],
  }));

  useEffect(() => {
    ensureTypedPageStyles();
  }, []);

  // Track container width to compute crisp logical-A4 -> viewport scale
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const updateScale = () => {
      const w = el.clientWidth;
      if (w > 0) {
        setScale(Math.min(1, w / A4_LOGICAL_WIDTH));
      }
    };
    updateScale();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(updateScale);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, []);

  // Fit-first, paginate-second DOM measurement
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el || blockHtmls.length === 0) {
      setLayoutPlan({
        density: "normal",
        fontScale: 1,
        pageSlices: [blockHtmls.map((_, i) => i)],
      });
      return;
    }

    ensureTypedPageStyles();

    const applyAndMeasure = (density: DensityMode, fontScale: number): number => {
      el.setAttribute("data-density", density);
      el.style.fontSize = `${(14.5 * fontScale).toFixed(2)}px`;
      // Auto-fit single-line title font size if it overflows horizontally
      const titles = el.querySelectorAll<HTMLElement>(".tp-title");
      titles.forEach((t) => {
        let size = Math.round(20 * fontScale);
        t.style.fontSize = `${size}px`;
        while (t.scrollWidth > t.clientWidth + 1 && size > 13) {
          size -= 1;
          t.style.fontSize = `${size}px`;
        }
      });
      return el.scrollHeight;
    };

    const allIndices = blockHtmls.map((_, i) => i);

    // 1. Try normal spacing at 100% font
    if (applyAndMeasure("normal", 1) <= A4_USABLE_HEIGHT) {
      setLayoutPlan({ density: "normal", fontScale: 1, pageSlices: [allIndices] });
      return;
    }

    // 2. Try compact spacing at 100% font
    if (applyAndMeasure("compact", 1) <= A4_USABLE_HEIGHT) {
      setLayoutPlan({ density: "compact", fontScale: 1, pageSlices: [allIndices] });
      return;
    }

    // 3. Try tight spacing at 100% font
    const tightHeight = applyAndMeasure("tight", 1);
    if (tightHeight <= A4_USABLE_HEIGHT) {
      setLayoutPlan({ density: "tight", fontScale: 1, pageSlices: [allIndices] });
      return;
    }

    // 4. Scale font down smoothly down to 85% minimum readable floor
    const candidateScale = Math.max(
      MIN_FONT_SCALE,
      Math.min(0.98, Math.sqrt(A4_USABLE_HEIGHT / tightHeight))
    );
    if (applyAndMeasure("tight", candidateScale) <= A4_USABLE_HEIGHT) {
      setLayoutPlan({ density: "tight", fontScale: candidateScale, pageSlices: [allIndices] });
      return;
    }

    // Try exact floor 0.85
    if (applyAndMeasure("tight", MIN_FONT_SCALE) <= A4_USABLE_HEIGHT) {
      setLayoutPlan({ density: "tight", fontScale: MIN_FONT_SCALE, pageSlices: [allIndices] });
      return;
    }

    // 5. Still overflows at tight + 85%: paginate cleanly at block boundaries
    const children = Array.from(el.children) as HTMLElement[];
    const slices: number[][] = [];
    let currentSlice: number[] = [];
    let accHeight = 0;
    const gapPx = 6;

    for (let i = 0; i < children.length; i++) {
      const h = children[i].getBoundingClientRect().height || 36;
      if (currentSlice.length > 0 && accHeight + gapPx + h > A4_USABLE_HEIGHT) {
        slices.push(currentSlice);
        currentSlice = [i];
        accHeight = h;
      } else {
        currentSlice.push(i);
        accHeight += (currentSlice.length > 1 ? gapPx : 0) + h;
      }
    }
    if (currentSlice.length > 0) {
      slices.push(currentSlice);
    }

    setLayoutPlan({
      density: "tight",
      fontScale: MIN_FONT_SCALE,
      pageSlices: slices.length > 0 ? slices : [allIndices],
    });
  }, [blockHtmls]);

  // Hidden offscreen measurement container at exact logical A4 inner width
  const measureBox = (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        left: "-99999px",
        top: 0,
        width: `${A4_LOGICAL_WIDTH - A4_PAD_X * 2}px`,
        visibility: "hidden",
        pointerEvents: "none",
      }}
    >
      <div ref={measureRef} className="tp-a4-content">
        {blockHtmls.map((html, idx) => (
          <div key={idx} dangerouslySetInnerHTML={{ __html: html }} />
        ))}
      </div>
    </div>
  );

  if (isThumb) {
    const firstSlice = layoutPlan.pageSlices[0] || [];
    return (
      <div
        ref={hostRef}
        className="relative w-full h-full bg-white overflow-hidden pointer-events-none select-none"
      >
        {measureBox}
        <div
          style={{
            width: `${A4_LOGICAL_WIDTH}px`,
            height: `${A4_LOGICAL_HEIGHT}px`,
            padding: `${A4_PAD_Y}px ${A4_PAD_X}px`,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            background: "#FFFFFF",
            overflow: "hidden",
          }}
        >
          <div
            className="tp-a4-content"
            data-density={layoutPlan.density}
            style={{ fontSize: `${(14.5 * layoutPlan.fontScale).toFixed(2)}px` }}
          >
            {firstSlice.map((idx) => (
              <div key={idx} dangerouslySetInnerHTML={{ __html: blockHtmls[idx] }} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const scaledSheetHeight = Math.round(A4_LOGICAL_HEIGHT * scale);

  return (
    <div ref={hostRef} className="w-full flex flex-col items-center gap-4 select-text">
      {measureBox}
      {layoutPlan.pageSlices.map((slice, pageIdx) => (
        <div
          key={pageIdx}
          className="relative w-full rounded-xl border border-slate-200/90 dark:border-white/15 bg-white shadow-sm overflow-hidden"
          style={{
            height: `${scaledSheetHeight}px`,
          }}
        >
          <div
            style={{
              width: `${A4_LOGICAL_WIDTH}px`,
              height: `${A4_LOGICAL_HEIGHT}px`,
              padding: `${A4_PAD_Y}px ${A4_PAD_X}px`,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
              background: "#FFFFFF",
              overflow: "hidden",
            }}
          >
            <div
              className="tp-a4-content"
              data-density={layoutPlan.density}
              style={{ fontSize: `${(14.5 * layoutPlan.fontScale).toFixed(2)}px` }}
            >
              {slice.map((idx) => (
                <div key={idx} dangerouslySetInnerHTML={{ __html: blockHtmls[idx] }} />
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
