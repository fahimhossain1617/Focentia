"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import "katex/dist/katex.min.css";
import {
  cleanBlocksForDisplay,
  renderTypedBlockToHtml,
  TYPED_PAGE_DOCUMENT_CSS,
} from "./typedPageRenderer";
import {
  renderBareLatexToHtml,
  renderStructuredPageToHtml,
  STRUCTURED_PAGE_CSS,
} from "./structuredPageRenderer";
import {
  computeLayoutTokens,
  computeWideEquationFit,
  solveTypedPageFit,
  splitLatexAtTopLevelOperators,
  type TypedFitResult,
} from "./typedLayoutFit";
import type { StructuredPage, StudyTypedBlock } from "./types";

interface TypedPageSheetProps {
  /** New v3 structured page (Appendix B). Takes precedence when present. */
  structuredPage?: StructuredPage;
  /** Legacy blocks array (backward compatibility for older notes). */
  blocks?: StudyTypedBlock[];
  lang: "en" | "bn";
  /** "thumbnail" renders a scaled miniature A4 card; "full" renders the standard A4-ratio card. */
  variant?: "thumbnail" | "full";
  /** Optional external multiplier for the single --tp-font-scale CSS variable (default 1). */
  fontScaleMultiplier?: number;
}

export const A4_LOGICAL_WIDTH = 794;
export const A4_LOGICAL_HEIGHT = 1123;
const THUMB_REFERENCE_WIDTH = 360;

let stylesInjected = false;
function ensureTypedPageStyles() {
  if (stylesInjected || typeof document === "undefined") return;
  const combinedCss = `${TYPED_PAGE_DOCUMENT_CSS}\n${STRUCTURED_PAGE_CSS}`;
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

/**
 * Standard, organized A4-ratio typed page card (Problem 4).
 *
 * For v3 `structuredPage`:
 * - All tokens are relative to card width W (margins 6.5% X / 6% Y, base font 4.4% W, line-height 1.5).
 * - Content starts at top margin (NEVER vertically centered, NEVER enlarged for short pages).
 * - Deterministic 3%-step fit down to 3.3% W minimum (line-height 1.5 -> 1.4, gaps 1.0 -> 0.85).
 * - If still overflowing at minimum: card grows taller (NEVER clips, NEVER scrolls inside the card).
 * - Wide equations scale down to at most 80%, or wrap at top-level (=, +, -) indented by 1.2em.
 */
export default function TypedPageSheet({
  structuredPage,
  blocks = [],
  lang,
  variant = "full",
  fontScaleMultiplier = 1,
}: TypedPageSheetProps) {
  const isThumb = variant === "thumbnail";
  const hostRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);

  const [cardWidth, setCardWidth] = useState<number>(isThumb ? 170 : 360);

  const hasStructured = Boolean(
    structuredPage && Array.isArray(structuredPage.blocks) && structuredPage.blocks.length > 0
  );

  // Structured HTML (v3)
  const structuredRendered = useMemo(() => {
    if (!hasStructured || !structuredPage) return null;
    return renderStructuredPageToHtml(structuredPage);
  }, [hasStructured, structuredPage]);

  // Legacy HTML fallback
  const legacyHtml = useMemo(() => {
    if (hasStructured) return "";
    return cleanBlocksForDisplay(blocks)
      .map((b) => renderTypedBlockToHtml(b, lang))
      .filter(Boolean)
      .join("\n");
  }, [hasStructured, blocks, lang]);

  // Reference layout width: for thumbnails we lay out at 360px and CSS-scale to thumbnail width
  // so miniature cards match the full reader proportions 1:1.
  const layoutWidth = isThumb ? THUMB_REFERENCE_WIDTH : Math.max(240, Math.min(720, cardWidth));
  const tokens = useMemo(() => computeLayoutTokens(layoutWidth), [layoutWidth]);

  const [fitResult, setFitResult] = useState<TypedFitResult>(() => ({
    fontScale: 1,
    fontSizePx: tokens.baseFontPx,
    lineHeight: 1.5,
    gapScale: 1,
    fitsInCard: true,
    shouldGrowCard: false,
    measuredHeight: 0,
  }));

  useEffect(() => {
    ensureTypedPageStyles();
  }, []);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setCardWidth(w);
    };
    update();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, []);

  // Deterministic fit solver on hidden measurement mirror
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    ensureTypedPageStyles();

    const result = solveTypedPageFit(layoutWidth, (step) => {
      el.style.setProperty("--sp-base", `${step.fontSizePx}px`);
      el.style.setProperty("--sp-lh", String(step.lineHeight));
      el.style.setProperty("--sp-gap-scale", String(step.gapScale));
      el.style.setProperty("--sp-page-h", `${tokens.cardMinHeight}px`);
      el.style.fontSize = `${step.fontSizePx}px`;
      el.style.lineHeight = String(step.lineHeight);
      return el.scrollHeight;
    });
    setFitResult(result);
  }, [layoutWidth, tokens.cardMinHeight, structuredRendered?.html, legacyHtml]);

  // Wide equation measurement & 80% scale / continuation-line break (Section 4.3 item 5)
  useLayoutEffect(() => {
    const container = contentRef.current;
    if (!container || !hasStructured || !structuredPage) return;

    const innerWidth = tokens.innerWidth;
    const eqBlocks = container.querySelectorAll<HTMLElement>('[data-latex-eq="1"]');
    const mathBlocks = structuredPage.blocks.filter((b) => b.type === "math");

    eqBlocks.forEach((eqEl, idx) => {
      const inner = eqEl.querySelector<HTMLElement>(".sp-math-inner");
      if (!inner) return;
      inner.style.transform = "";
      inner.style.width = "";
      const naturalW = inner.scrollWidth;
      const decision = computeWideEquationFit(naturalW, innerWidth);
      if (decision.scale < 1 && !decision.shouldBreak) {
        inner.style.transform = `scale(${decision.scale})`;
      } else if (decision.shouldBreak) {
        const rawLatex = mathBlocks[idx]?.latex || "";
        const pieces = splitLatexAtTopLevelOperators(rawLatex);
        if (pieces.length > 1) {
          inner.innerHTML = pieces
            .map((part, pIdx) => {
              const rendered = renderBareLatexToHtml(part, true);
              const indent = pIdx > 0 ? ' style="padding-left: 1.2em;"' : "";
              return `<div${indent}>${rendered}</div>`;
            })
            .join("");
          // Re-check width after wrapping and scale gently if still wider
          const wrappedW = inner.scrollWidth;
          if (wrappedW > innerWidth) {
            const s = Math.max(0.8, innerWidth / wrappedW);
            inner.style.transform = `scale(${s.toFixed(3)})`;
          }
        } else {
          inner.style.transform = `scale(${Math.max(0.75, innerWidth / Math.max(1, naturalW)).toFixed(3)})`;
        }
      }
    });
  }, [hasStructured, structuredPage, fitResult, tokens.innerWidth]);

  const docLang =
    structuredPage?.pageLanguage === "bn" || lang === "bn" ? "bn" : "en";

  const docCssVars = {
    "--sp-base": `${fitResult.fontSizePx}px`,
    "--sp-lh": String(fitResult.lineHeight),
    "--sp-lh-bn": String(Number((fitResult.lineHeight + 0.15).toFixed(3))),
    "--sp-gap-scale": String(fitResult.gapScale),
    "--sp-page-h": `${tokens.cardMinHeight}px`,
  } as React.CSSProperties;

  const htmlToRender = hasStructured ? structuredRendered?.html || "" : legacyHtml;

  const measureBox = (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        left: "-99999px",
        top: 0,
        width: `${tokens.innerWidth}px`,
        visibility: "hidden",
        pointerEvents: "none",
      }}
    >
      <div
        ref={measureRef}
        data-lang={docLang}
        className={hasStructured ? "sp-doc" : "tp-a4-content"}
        dangerouslySetInnerHTML={{ __html: htmlToRender }}
      />
    </div>
  );

  if (isThumb) {
    const thumbScale = cardWidth / THUMB_REFERENCE_WIDTH;
    return (
      <div
        ref={hostRef}
        className="relative w-full h-full bg-white overflow-hidden pointer-events-none select-none"
      >
        {measureBox}
        <div
          style={{
            width: `${THUMB_REFERENCE_WIDTH}px`,
            minHeight: `${tokens.cardMinHeight}px`,
            padding: `${tokens.marginY}px ${tokens.marginX}px`,
            transform: `scale(${thumbScale})`,
            transformOrigin: "top left",
            background: "#FFFFFF",
          }}
        >
          <div
            data-lang={docLang}
            className={hasStructured ? "sp-doc" : "tp-a4-content"}
            style={docCssVars}
            dangerouslySetInnerHTML={{ __html: htmlToRender }}
          />
        </div>
      </div>
    );
  }

  return (
    <div ref={hostRef} className="w-full flex flex-col items-center select-text">
      {measureBox}
      <div
        className="relative w-full rounded-xl border border-[var(--border)] bg-white shadow-sm"
        style={{
          minHeight: `${Math.round(tokens.cardMinHeight)}px`,
          padding: `${Math.round(tokens.marginY)}px ${Math.round(tokens.marginX)}px`,
          // NEVER clip and NEVER scroll inside the card when content grows past A4 height
          overflow: "visible",
        }}
      >
        <div
          ref={contentRef}
          data-lang={docLang}
          className={hasStructured ? "sp-doc" : "tp-a4-content"}
          style={docCssVars}
          dangerouslySetInnerHTML={{ __html: htmlToRender }}
        />
      </div>
    </div>
  );
}
