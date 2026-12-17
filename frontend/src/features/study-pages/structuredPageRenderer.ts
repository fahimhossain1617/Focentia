import katex from "katex";
import { canPlaceMarginNoteBeside } from "./typedLayoutFit";
import type {
  BlockHighlightColor,
  StructuredBlock,
  StructuredPage,
  StructuredRun,
} from "./types";

const BENGALI_CHAR_REGEX = /[\u0980-\u09FF]/;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Renders bare LaTeX directly with KaTeX.
 * STRICT RULE (Problem 3.4):
 * - NO regex over latex fields; ONLY .trim().
 * - throwOnError: false, strict: "ignore", trust: false.
 * - Never passes math through Markdown.
 */
export function renderBareLatexToHtml(latex: string, displayMode: boolean): string {
  const trimmed = (latex || "").trim();
  if (!trimmed) return "";
  return katex.renderToString(trimmed, {
    displayMode,
    throwOnError: false,
    strict: "ignore",
    trust: false,
    output: "htmlAndMathml",
  });
}

/**
 * Renders inline runs (text + math) in exact reading order.
 * Applies lang="bn" on Bengali spans so HarfBuzz/browser shaping handles conjuncts cleanly.
 */
export function renderStructuredRunsToHtml(runs?: StructuredRun[]): string {
  if (!Array.isArray(runs) || runs.length === 0) return "";
  return runs
    .map((run) => {
      if (run.kind === "math") {
        const html = renderBareLatexToHtml(run.value, false);
        return `<span class="sp-inline-math">${html}</span>`;
      }
      const text = run.value || "";
      if (!text) return "";
      const escaped = escapeHtml(text).replace(/\n/g, "<br/>");
      if (BENGALI_CHAR_REGEX.test(text)) {
        return `<span lang="bn" class="sp-bn">${escaped}</span>`;
      }
      return `<span class="sp-text">${escaped}</span>`;
    })
    .join(" ");
}

function getRunsPlainLength(runs?: StructuredRun[]): number {
  if (!Array.isArray(runs)) return 0;
  return runs.reduce((acc, r) => acc + (r.value || "").trim().length, 0);
}

function getBlockHighlightClass(block: StructuredBlock): string {
  const hl: BlockHighlightColor = block.highlight || "none";
  const isCallout = block.type === "callout" || hl !== "none";
  if (!isCallout || block.type === "heading") return "";
  const colorKey = hl !== "none" ? hl : "neutral";
  const borderClass = block.boxed ? " sp-callout-boxed" : "";
  return `sp-callout sp-hl-${colorKey}${borderClass}`;
}

export function renderSingleStructuredBlockHtml(
  block: StructuredBlock,
  prevBlock?: StructuredBlock
): string {
  const hlClass = getBlockHighlightClass(block);

  switch (block.type) {
    case "heading": {
      const level = block.level === 1 || block.level === 2 || block.level === 3 ? block.level : 2;
      const labelHtml = block.label
        ? `<span class="sp-label">${escapeHtml(block.label)}</span> `
        : "";
      const body = renderStructuredRunsToHtml(block.runs);
      if (level === 1) {
        return `<header class="sp-block sp-h1-wrap"><h1 class="sp-h1">${labelHtml}${body}</h1></header>`;
      }
      if (level === 2) {
        return `<h2 class="sp-block sp-h2">${labelHtml}${body}</h2>`;
      }
      return `<h3 class="sp-block sp-h3">${labelHtml}${body}</h3>`;
    }

    case "math": {
      const latex = (block.latex || "").trim();
      const katexHtml = renderBareLatexToHtml(latex, true);
      const isContinuation =
        prevBlock?.type === "math" && latex.startsWith("=");
      const classes = [
        "sp-block",
        "sp-math-block",
        isContinuation ? "sp-math-cont" : "",
        block.boxed ? "sp-math-boxed" : "",
        hlClass,
      ]
        .filter(Boolean)
        .join(" ");
      const labelHtml = block.label
        ? `<span class="sp-eq-label">${escapeHtml(block.label)}</span>`
        : "";
      return `<div class="${classes}" data-latex-eq="1"><div class="sp-math-inner">${katexHtml}</div>${labelHtml}</div>`;
    }

    case "listItem": {
      const labelHtml = block.label
        ? `<span class="sp-list-label">${escapeHtml(block.label)}</span>`
        : `<span class="sp-list-label">•</span>`;
      const body = renderStructuredRunsToHtml(block.runs);
      return `<div class="sp-block sp-list-item ${hlClass}">${labelHtml}<div class="sp-list-body">${body}</div></div>`;
    }

    case "note": {
      const labelHtml = block.label
        ? `<span class="sp-label">${escapeHtml(block.label)}</span> `
        : "";
      const body = renderStructuredRunsToHtml(block.runs);
      const noteHl = hlClass || "sp-callout sp-hl-neutral";
      return `<div class="sp-block sp-note ${noteHl}">${labelHtml}${body}</div>`;
    }

    case "callout": {
      const labelHtml = block.label
        ? `<span class="sp-label">${escapeHtml(block.label)}</span> `
        : "";
      const body = renderStructuredRunsToHtml(block.runs);
      const calloutCls = hlClass || (block.boxed ? "sp-callout sp-hl-neutral sp-callout-boxed" : "sp-callout sp-hl-yellow");
      return `<div class="sp-block ${calloutCls}">${labelHtml}${body}</div>`;
    }

    case "table": {
      const rows = Array.isArray(block.rows) ? block.rows : [];
      if (rows.length === 0) return "";
      const trs = rows
        .map((row, rIdx) => {
          const tag = rIdx === 0 ? "th" : "td";
          const cells = row
            .map((cellRuns) => `<${tag}>${renderStructuredRunsToHtml(cellRuns)}</${tag}>`)
            .join("");
          return `<tr>${cells}</tr>`;
        })
        .join("");
      return `<div class="sp-block sp-table-wrap ${hlClass}"><table class="sp-table"><tbody>${trs}</tbody></table></div>`;
    }

    case "figure":
    case "crop": {
      if (!block.croppedDataUrl) {
        return `<div class="sp-block sp-figure-placeholder"></div>`;
      }
      const captionHtml =
        block.type === "figure" && block.caption
          ? `<figcaption class="sp-caption">${
              BENGALI_CHAR_REGEX.test(block.caption)
                ? `<span lang="bn" class="sp-bn">${escapeHtml(block.caption)}</span>`
                : escapeHtml(block.caption)
            }</figcaption>`
          : "";
      const maxWStyle =
        block.cropNaturalWidth && block.cropNaturalWidth > 0
          ? ` style="max-width: min(100%, ${block.cropNaturalWidth}px);"`
          : "";
      return `<figure class="sp-block sp-figure"><img src="${block.croppedDataUrl}" alt="${escapeHtml(
        block.caption || (block.type === "crop" ? "Handwritten annotation" : "Figure")
      )}"${maxWStyle} />${captionHtml}</figure>`;
    }

    case "paragraph":
    default: {
      const labelHtml = block.label
        ? `<span class="sp-label">${escapeHtml(block.label)}</span> `
        : "";
      const body = renderStructuredRunsToHtml(block.runs);
      return `<p class="sp-block sp-para ${hlClass}">${labelHtml}${body}</p>`;
    }
  }
}

/**
 * Renders an entire StructuredPage to HTML.
 * Guarantees 1-to-1 duplicate protection: every block in `page.blocks` is rendered ONCE.
 * Supports side-by-side placement for short margin notes (< 40 chars) beside short preceding lines.
 */
export function renderStructuredPageToHtml(page: StructuredPage): {
  html: string;
  renderedBlockCount: number;
} {
  if (!page || !Array.isArray(page.blocks) || page.blocks.length === 0) {
    return { html: "", renderedBlockCount: 0 };
  }

  const parts: string[] = [];
  let renderedCount = 0;

  for (let i = 0; i < page.blocks.length; i++) {
    const block = page.blocks[i];
    const prevBlock = i > 0 ? page.blocks[i - 1] : undefined;
    const nextBlock = i + 1 < page.blocks.length ? page.blocks[i + 1] : undefined;

    // Check side placement: if nextBlock is a short margin note (<40 chars) and current block is a short line
    if (
      nextBlock &&
      nextBlock.type === "note" &&
      (block.type === "paragraph" || block.type === "listItem" || block.type === "math")
    ) {
      const noteLen = getRunsPlainLength(nextBlock.runs);
      const curLen =
        block.type === "math"
          ? (block.latex || "").trim().length
          : getRunsPlainLength(block.runs) + (block.label?.length || 0);
      if (canPlaceMarginNoteBeside(noteLen, curLen)) {
        const leftHtml = renderSingleStructuredBlockHtml(block, prevBlock);
        const rightHtml = renderSingleStructuredBlockHtml(nextBlock, block);
        parts.push(`<div class="sp-side-row"><div class="sp-side-main">${leftHtml}</div><div class="sp-side-note">${rightHtml}</div></div>`);
        renderedCount += 2;
        i++; // consume nextBlock
        continue;
      }
    }

    parts.push(renderSingleStructuredBlockHtml(block, prevBlock));
    renderedCount += 1;
  }

  return {
    html: parts.join("\n"),
    renderedBlockCount: renderedCount,
  };
}

/**
 * Shared CSS for StructuredPage (used on screen with card-relative CSS vars AND in print with physical pt/mm units).
 */
export const STRUCTURED_PAGE_CSS = `
  .sp-doc {
    --sp-base: 16px;
    --sp-lh: 1.5;
    --sp-gap-scale: 1;
    --sp-page-h: 509px;
    color: #111827;
    font-family: "Noto Sans", var(--font-bengali, "Noto Sans Bengali"), "Noto Sans Bengali", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: var(--sp-base);
    line-height: var(--sp-lh);
    text-align: left;
    overflow-wrap: break-word;
    word-break: normal;
  }
  .sp-bn {
    font-family: var(--font-bengali, "Noto Sans Bengali"), "Noto Sans Bengali", "Hind Siliguri", sans-serif;
    letter-spacing: 0 !important;
    text-transform: none !important;
    font-feature-settings: "liga" 1, "clig" 1;
    font-variant-ligatures: common-ligatures contextual;
    word-break: normal;
    overflow-wrap: break-word;
  }
  .sp-text {
    overflow-wrap: anywhere;
  }
  .sp-doc > * + * {
    margin-top: calc(0.55em * var(--sp-gap-scale));
  }
  .sp-block {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .sp-h1-wrap {
    border-left: 3.5px solid #223A5E;
    background: #F1F5FB;
    padding: 0.45em 0.75em;
    border-radius: 0 6px 6px 0;
    margin-bottom: calc(0.6em * var(--sp-gap-scale));
  }
  .sp-h1 {
    margin: 0;
    font-size: 1.5em;
    font-weight: 700;
    color: #111827;
    line-height: 1.28;
  }
  .sp-h2 {
    margin: calc(0.75em * var(--sp-gap-scale)) 0 calc(0.25em * var(--sp-gap-scale)) 0;
    font-size: 1.25em;
    font-weight: 700;
    color: #111827;
    line-height: 1.32;
  }
  .sp-h3 {
    margin: calc(0.6em * var(--sp-gap-scale)) 0 calc(0.2em * var(--sp-gap-scale)) 0;
    font-size: 1.1em;
    font-weight: 700;
    color: #111827;
    line-height: 1.35;
  }
  .sp-label {
    font-weight: 700;
    color: #111827;
  }
  .sp-para {
    margin: 0;
    color: #111827;
  }
  .sp-list-item {
    display: flex;
    align-items: flex-start;
    gap: 0.45em;
    padding-left: 1.4em;
    text-indent: -0.9em;
  }
  .sp-list-label {
    flex-shrink: 0;
    font-weight: 700;
    color: #111827;
    text-indent: 0;
  }
  .sp-list-body {
    flex: 1;
    min-width: 0;
    text-indent: 0;
  }
  .sp-math-block {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.6em;
    margin-top: calc(0.8em * var(--sp-gap-scale));
    margin-bottom: calc(0.8em * var(--sp-gap-scale));
    font-size: 1.08em;
    max-width: 100%;
    overflow: visible;
  }
  .sp-math-block.sp-math-cont {
    margin-top: calc(0.22em * var(--sp-gap-scale));
  }
  .sp-math-inner {
    max-width: 100%;
    text-align: center;
    transform-origin: center center;
  }
  .sp-math-block .katex-display {
    margin: 0 !important;
  }
  .sp-inline-math .katex {
    font-size: 1em;
  }
  .sp-math-boxed {
    display: inline-flex;
    margin-left: auto;
    margin-right: auto;
    padding: 0.35em 0.7em;
    border: 1.5px solid #334155;
    border-radius: 6px;
    background: rgba(241, 245, 249, 0.7);
  }
  .sp-eq-label {
    flex-shrink: 0;
    font-size: 0.88em;
    font-weight: 600;
    color: #374151;
  }
  .sp-note {
    font-size: 0.88em;
  }
  .sp-callout {
    border-radius: 6px;
    padding: 0.5em 0.7em;
    color: #111827;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sp-hl-neutral {
    background: rgba(148, 163, 184, 0.12);
    border-left: 3px solid rgba(100, 116, 139, 0.45);
  }
  .sp-hl-neutral.sp-callout-boxed {
    border: 1px solid rgba(100, 116, 139, 0.45);
  }
  .sp-hl-yellow {
    background: rgba(250, 204, 21, 0.14);
    border-left: 3px solid rgba(202, 138, 4, 0.45);
  }
  .sp-hl-yellow.sp-callout-boxed {
    border: 1px solid rgba(202, 138, 4, 0.45);
  }
  .sp-hl-pink {
    background: rgba(244, 114, 182, 0.12);
    border-left: 3px solid rgba(219, 39, 119, 0.4);
  }
  .sp-hl-pink.sp-callout-boxed {
    border: 1px solid rgba(219, 39, 119, 0.4);
  }
  .sp-hl-blue {
    background: rgba(59, 130, 246, 0.12);
    border-left: 3px solid rgba(37, 99, 235, 0.4);
  }
  .sp-hl-blue.sp-callout-boxed {
    border: 1px solid rgba(37, 99, 235, 0.4);
  }
  .sp-hl-green {
    background: rgba(34, 197, 94, 0.12);
    border-left: 3px solid rgba(22, 163, 74, 0.4);
  }
  .sp-hl-green.sp-callout-boxed {
    border: 1px solid rgba(22, 163, 74, 0.4);
  }
  .sp-hl-orange {
    background: rgba(249, 115, 22, 0.12);
    border-left: 3px solid rgba(234, 88, 12, 0.4);
  }
  .sp-hl-orange.sp-callout-boxed {
    border: 1px solid rgba(234, 88, 12, 0.4);
  }
  .sp-hl-purple {
    background: rgba(168, 85, 247, 0.12);
    border-left: 3px solid rgba(147, 51, 234, 0.4);
  }
  .sp-hl-purple.sp-callout-boxed {
    border: 1px solid rgba(147, 51, 234, 0.4);
  }
  .sp-side-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.7em;
    flex-wrap: wrap;
    break-inside: avoid;
  }
  .sp-side-main {
    flex: 1 1 52%;
    min-width: 0;
  }
  .sp-side-note {
    flex: 0 1 44%;
    min-width: 0;
  }
  .sp-side-note .sp-block {
    margin: 0;
  }
  .sp-table-wrap {
    max-width: 100%;
    overflow-x: auto;
  }
  .sp-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.92em;
  }
  .sp-table th, .sp-table td {
    border: 1px solid #CBD5E1;
    padding: 0.35em 0.55em;
    text-align: left;
    color: #111827;
  }
  .sp-table th {
    background: #F8FAFC;
    font-weight: 700;
  }
  .sp-figure {
    margin: calc(0.65em * var(--sp-gap-scale)) auto;
    text-align: center;
    padding: 0;
    background: #FFFFFF;
  }
  .sp-figure img {
    display: block;
    margin: 0 auto;
    max-width: 100%;
    max-height: calc(var(--sp-page-h) * 0.4);
    width: auto;
    height: auto;
    object-fit: contain;
    border: 1px solid #E5E7EB;
    border-radius: 4px;
  }
  .sp-caption {
    margin-top: 0.35em;
    font-size: 0.82em;
    color: #4B5563;
  }
`;
