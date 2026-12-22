"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import "katex/dist/katex.min.css";
import {
  cleanBlocksForDisplay,
  renderTypedBlockToHtml,
  TYPED_PAGE_DOCUMENT_CSS,
} from "./typedPageRenderer";
import { STRUCTURED_PAGE_CSS } from "./structuredPageRenderer";
import {
  A4_HEIGHT_PX,
  A4_INNER_HEIGHT_PX,
  A4_INNER_WIDTH_PX,
  A4_TEMPLATE_CSS,
  A4_WIDTH_PX,
  buildA4FitSteps,
  computeDeterministicA4Plan,
  isShortStructuredPage,
  paginateA4Blocks,
  renderStructuredA4InnerHtml,
  type A4FitConfig,
} from "./a4PageLayout";
import type { StructuredBlock, StructuredPage, StudyTypedBlock } from "./types";

interface TypedPageSheetProps {
  /** Structured page (takes precedence when present). */
  structuredPage?: StructuredPage;
  /** Legacy blocks array (backward compatibility for older notes). */
  blocks?: StudyTypedBlock[];
  lang: "en" | "bn";
  /** "thumbnail" renders a scaled top preview of Page 1; "full" renders real fixed 794x1123 A4 page(s). */
  variant?: "thumbnail" | "full";
  /** Optional unused legacy prop kept for caller compatibility. */
  fontScaleMultiplier?: number;
}

export const A4_LOGICAL_WIDTH = A4_WIDTH_PX;
export const A4_LOGICAL_HEIGHT = A4_HEIGHT_PX;

let stylesInjected = false;
function ensureTypedPageStyles() {
  if (stylesInjected || typeof document === "undefined") return;
  const combinedCss = `${TYPED_PAGE_DOCUMENT_CSS}\n${STRUCTURED_PAGE_CSS}\n${A4_TEMPLATE_CSS}`;
  const existing = document.getElementById("focentia-typed-page-css");
  if (existing) {
    existing.textContent = combinedCss;
    stylesInjected = true;
    return;
  }
  const styleEl = document.createElement("style");
  styleEl.id = "focentia-typed-page-css";
  styleEl.textContent = combinedCss;
  document.head.appendChild(styleEl);
  stylesInjected = true;
}

interface A4SolvedState {
  fit: A4FitConfig;
  pages: Array<{ html: string; index: number }>;
}

/**
 * Fixed Real A4 Page Sheet (794 x 1123 px at 96 DPI), scaled as a whole to container width.
 * Screen, Share, Print, and PDF export all share `a4PageLayout.ts`.
 *
 * - Waits for `document.fonts.ready` before final fit measurement.
 * - Body auto-fits from 14px (14.5px short) down to an 11px floor, then tightens gaps,
 *   then enables 2 columns for short list items.
 * - If still overflowing at the 11px floor, continues onto Page 2+ (never drops/cuts/summarizes).
 */
export default function TypedPageSheet({
  structuredPage,
  blocks = [],
  lang,
  variant = "full",
}: TypedPageSheetProps) {
  const isThumb = variant === "thumbnail";
  const hostRef = useRef<HTMLDivElement>(null);
  const measureHostRef = useRef<HTMLDivElement>(null);

  const [hostWidth, setHostWidth] = useState<number>(isThumb ? 170 : 360);
  const [fontsTick, setFontsTick] = useState<number>(0);

  const hasStructured = Boolean(
    structuredPage &&
      ((Array.isArray(structuredPage.blocks) && structuredPage.blocks.length > 0) ||
        Boolean(structuredPage.title) ||
        Boolean(structuredPage.subtitle))
  );

  // Legacy HTML fallback for old notes created before structured JSON
  const legacyHtml = useMemo(() => {
    if (hasStructured) return "";
    return cleanBlocksForDisplay(blocks)
      .map((b) => renderTypedBlockToHtml(b, lang))
      .filter(Boolean)
      .join("\n");
  }, [hasStructured, blocks, lang]);

  // Initial deterministic plan (renders cleanly immediately before font measurement settles)
  const initialSolved = useMemo<A4SolvedState>(() => {
    if (!hasStructured || !structuredPage) {
      return {
        fit: { bodyPx: 13.5, lineHeight: 1.5, gapScale: 1, twoColumnShortItems: false },
        pages: [{ html: legacyHtml, index: 0 }],
      };
    }
    const plan = computeDeterministicA4Plan(structuredPage);
    return {
      fit: plan.fit,
      pages: plan.pages.map((slice, idx) => ({
        index: idx,
        html: renderStructuredA4InnerHtml({
          page: structuredPage,
          blocksSlice: slice.blocks,
          includeHeader: slice.includeHeader,
          twoColumnShortItems: plan.fit.twoColumnShortItems,
          questionStartIndex: slice.questionStartIndex,
        }).html,
      })),
    };
  }, [hasStructured, structuredPage, legacyHtml]);

  const [solved, setSolved] = useState<A4SolvedState>(initialSolved);

  useEffect(() => {
    setSolved(initialSolved);
  }, [initialSolved]);

  useEffect(() => {
    ensureTypedPageStyles();
  }, []);

  // Wait for bundled Noto Sans Bengali / fonts to load so measurements match final glyph heights
  useEffect(() => {
    if (typeof document === "undefined" || !document.fonts) return;
    let active = true;
    void document.fonts.ready.then(() => {
      if (active) setFontsTick((t) => t + 1);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setHostWidth(w);
    };
    update();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, []);

  // Real DOM auto-fit measurement on hidden 794px-wide mirror (skips heavy loop for thumbnails)
  useLayoutEffect(() => {
    if (isThumb || !hasStructured || !structuredPage) return;
    const mirror = measureHostRef.current;
    if (!mirror) return;
    ensureTypedPageStyles();

    const measureHtmlHeight = (html: string, fit: A4FitConfig): number => {
      mirror.style.setProperty("--a4-body-px", `${fit.bodyPx}px`);
      mirror.style.setProperty("--a4-lh", String(fit.lineHeight));
      mirror.style.setProperty("--a4-gap-scale", String(fit.gapScale));
      mirror.innerHTML = html;
      return mirror.scrollHeight;
    };

    const steps = buildA4FitSteps(isShortStructuredPage(structuredPage));

    for (const step of steps) {
      const rendered = renderStructuredA4InnerHtml({
        page: structuredPage,
        includeHeader: true,
        twoColumnShortItems: step.twoColumnShortItems,
      });
      const h = measureHtmlHeight(rendered.html, step);
      if (h <= A4_INNER_HEIGHT_PX + 1) {
        setSolved({
          fit: step,
          pages: [{ html: rendered.html, index: 0 }],
        });
        return;
      }
    }

    // Still overflows at 11px floor -> paginate cleanly across Page 2+ (zero cut/dropped content!)
    const floorFit = steps[steps.length - 1];
    const slices = paginateA4Blocks(
      structuredPage,
      (blocksSlice: StructuredBlock[], includeHeader: boolean) => {
        const rendered = renderStructuredA4InnerHtml({
          page: structuredPage,
          blocksSlice,
          includeHeader,
          twoColumnShortItems: floorFit.twoColumnShortItems,
        });
        return measureHtmlHeight(rendered.html, floorFit);
      },
      A4_INNER_HEIGHT_PX
    );

    setSolved({
      fit: floorFit,
      pages: slices.map((slice, idx) => ({
        index: idx,
        html: renderStructuredA4InnerHtml({
          page: structuredPage,
          blocksSlice: slice.blocks,
          includeHeader: slice.includeHeader,
          twoColumnShortItems: floorFit.twoColumnShortItems,
          questionStartIndex: slice.questionStartIndex,
        }).html,
      })),
    });
  }, [isThumb, hasStructured, structuredPage, fontsTick]);

  const docLang = structuredPage?.pageLanguage === "bn" || lang === "bn" ? "bn" : "en";
  const scale = Math.max(0.12, Math.min(1.5, hostWidth / A4_WIDTH_PX));
  const sheetCssVars = {
    "--a4-body-px": `${solved.fit.bodyPx}px`,
    "--a4-lh": String(solved.fit.lineHeight),
    "--a4-gap-scale": String(solved.fit.gapScale),
  } as CSSProperties;

  // Compact top preview of Page 1 for document cards (Task G)
  if (isThumb) {
    const firstHtml = solved.pages[0]?.html || "";
    return (
      <div
        ref={hostRef}
        className="relative w-full h-full bg-white overflow-hidden pointer-events-none select-none"
      >
        <div
          className={hasStructured ? "a4-sheet" : "a4-sheet tp-a4-content"}
          data-lang={docLang}
          style={{
            ...sheetCssVars,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
          dangerouslySetInnerHTML={{ __html: firstHtml }}
        />
      </div>
    );
  }

  const scaledPageHeight = Math.ceil(A4_HEIGHT_PX * scale);
  const totalPages = solved.pages.length;

  return (
    <div ref={hostRef} className="w-full flex flex-col items-center gap-4 select-text">
      {/* Offscreen 714px-wide measurement mirror matching exact A4 inner box */}
      {hasStructured && (
        <div
          aria-hidden="true"
          style={{
            position: "fixed",
            left: "-99999px",
            top: 0,
            width: `${A4_INNER_WIDTH_PX}px`,
            visibility: "hidden",
            pointerEvents: "none",
          }}
        >
          <div
            ref={measureHostRef}
            data-lang={docLang}
            className="a4-sheet"
            style={{
              width: `${A4_INNER_WIDTH_PX}px`,
              height: "auto",
              minHeight: 0,
              padding: 0,
              overflow: "visible",
            }}
          />
        </div>
      )}

      {/* Render fixed 794 x 1123 px A4 page(s), scaled cleanly as a whole to container width */}
      {solved.pages.map((p) => (
        <div
          key={p.index}
          className="relative w-full rounded-lg border border-[var(--border)] bg-white shadow-sm overflow-hidden"
          style={{
            height: `${scaledPageHeight}px`,
          }}
        >
          <div
            className={hasStructured ? "a4-sheet" : "a4-sheet tp-a4-content"}
            data-lang={docLang}
            style={{
              ...sheetCssVars,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
            }}
          >
            <div dangerouslySetInnerHTML={{ __html: p.html }} />
            {totalPages > 1 && (
              <div className="a4-page-footer">
                {p.index + 1} / {totalPages}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
