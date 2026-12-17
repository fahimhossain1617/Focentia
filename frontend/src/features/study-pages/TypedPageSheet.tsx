"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import "katex/dist/katex.min.css";
import {
  cleanBlocksForDisplay,
  renderTypedBlockToHtml,
  TYPED_PAGE_DOCUMENT_CSS,
} from "./typedPageRenderer";
import {
  computeAdaptiveFontScale,
  MAX_TYPED_FONT_SCALE,
  MIN_TYPED_FONT_SCALE,
} from "./typedFontFit";
import type { StudyTypedBlock } from "./types";

interface TypedPageSheetProps {
  blocks: StudyTypedBlock[];
  lang: "en" | "bn";
  /** "thumbnail" renders a scaled miniature A4 sheet; "full" renders an adaptive-sized A4 sheet scaled to container width. */
  variant?: "thumbnail" | "full";
  /** Optional external multiplier for the single --tp-font-scale CSS variable (default 1). */
  fontScaleMultiplier?: number;
}

export const A4_LOGICAL_WIDTH = 794;
export const A4_LOGICAL_HEIGHT = 1123;
const A4_PAD_Y = 44;
const A4_PAD_X = 48;
const A4_USABLE_HEIGHT = A4_LOGICAL_HEIGHT - A4_PAD_Y * 2; // 1035px

type DensityMode = "normal" | "compact" | "tight";

interface LayoutPlan {
  density: DensityMode;
  fontScale: number;
  logicalHeight: number;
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
 * Adaptive-Typography A4 (794 logical px wide) typeset academic notebook sheet.
 * 1. Measures rendered blocks at logical A4 width (794px).
 * 2. Uses binary search on `--tp-font-scale` between MIN_TYPED_FONT_SCALE and MAX_TYPED_FONT_SCALE
 *    so short pages become comfortably larger and dense pages fit cleanly without tiny text.
 * 3. If very long content still overflows at MIN_TYPED_FONT_SCALE, lets the page grow taller
 *    naturally instead of shrinking text further or clipping.
 * 4. Scales KaTeX math and figures proportionally via `--tp-font-scale` with zero horizontal scrolling.
 */
export default function TypedPageSheet({
  blocks,
  lang,
  variant = "full",
  fontScaleMultiplier = 1,
}: TypedPageSheetProps) {
  const isThumb = variant === "thumbnail";
  const hostRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(isThumb ? 175 : 360);
  const [scale, setScale] = useState(isThumb ? 0.22 : 0.45);

  const cleanedBlocks = useMemo(() => cleanBlocksForDisplay(blocks), [blocks]);
  const blockHtmls = useMemo(
    () => cleanedBlocks.map((b) => renderTypedBlockToHtml(b, lang)).filter(Boolean),
    [cleanedBlocks, lang]
  );

  const [layoutPlan, setLayoutPlan] = useState<LayoutPlan>(() => ({
    density: "normal",
    fontScale: 1,
    logicalHeight: A4_LOGICAL_HEIGHT,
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
        setContainerWidth(w);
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

  // Binary-search adaptive font-size fitting recalculated on content or width change
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el || blockHtmls.length === 0) {
      setLayoutPlan({
        density: "normal",
        fontScale: 1,
        logicalHeight: A4_LOGICAL_HEIGHT,
      });
      return;
    }

    ensureTypedPageStyles();

    const measureAt = (density: DensityMode, fontScale: number): number => {
      el.setAttribute("data-density", density);
      el.style.setProperty("--tp-font-scale", String(fontScale));
      return el.scrollHeight;
    };

    // Fit within A4 usable height using binary search on fontScale [MIN..MAX]
    // First try normal spacing; if dense, allow compact density before letting page grow taller
    const normalFit = computeAdaptiveFontScale({
      targetHeight: A4_USABLE_HEIGHT,
      measureHeight: (s) => measureAt("normal", s),
      minScale: MIN_TYPED_FONT_SCALE,
      maxScale: MAX_TYPED_FONT_SCALE,
    });

    if (!normalFit.overflowsAtMin) {
      setLayoutPlan({
        density: "normal",
        fontScale: normalFit.fontScale,
        logicalHeight: A4_LOGICAL_HEIGHT,
      });
      return;
    }

    const compactFit = computeAdaptiveFontScale({
      targetHeight: A4_USABLE_HEIGHT,
      measureHeight: (s) => measureAt("compact", s),
      minScale: MIN_TYPED_FONT_SCALE,
      maxScale: 1.0,
    });

    if (!compactFit.overflowsAtMin) {
      setLayoutPlan({
        density: "compact",
        fontScale: compactFit.fontScale,
        logicalHeight: A4_LOGICAL_HEIGHT,
      });
      return;
    }

    // Very long page: keep readable minimum scale and grow height naturally (no shrinking below floor)
    const tightHeight = measureAt("tight", MIN_TYPED_FONT_SCALE);
    const neededLogicalHeight = Math.max(
      A4_LOGICAL_HEIGHT,
      Math.ceil(tightHeight + A4_PAD_Y * 2)
    );
    setLayoutPlan({
      density: "tight",
      fontScale: MIN_TYPED_FONT_SCALE,
      logicalHeight: neededLogicalHeight,
    });
  }, [blockHtmls, containerWidth]);

  const effectiveFontScale = Number((layoutPlan.fontScale * fontScaleMultiplier).toFixed(3));
  const contentStyle = {
    "--tp-font-scale": String(effectiveFontScale),
  } as CSSProperties;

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
            style={contentStyle}
          >
            {blockHtmls.map((html, idx) => (
              <div key={idx} dangerouslySetInnerHTML={{ __html: html }} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const scaledSheetHeight = Math.round(layoutPlan.logicalHeight * scale);

  return (
    <div ref={hostRef} className="w-full flex flex-col items-center select-text">
      {measureBox}
      <div
        className="relative w-full rounded-xl border border-slate-200/90 dark:border-white/15 bg-white shadow-sm overflow-hidden"
        style={{
          height: `${scaledSheetHeight}px`,
        }}
      >
        <div
          style={{
            width: `${A4_LOGICAL_WIDTH}px`,
            minHeight: `${A4_LOGICAL_HEIGHT}px`,
            height: `${layoutPlan.logicalHeight}px`,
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
            style={contentStyle}
          >
            {blockHtmls.map((html, idx) => (
              <div key={idx} dangerouslySetInnerHTML={{ __html: html }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
