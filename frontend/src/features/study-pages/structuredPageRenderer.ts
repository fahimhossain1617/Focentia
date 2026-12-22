import katex from "katex";
import { sanitizeRecoveredLatex } from "./latexValidation";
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
  const trimmed = sanitizeRecoveredLatex(latex || "");
  if (!trimmed) return "";
  return katex.renderToString(trimmed, {
    displayMode,
    throwOnError: false,
    strict: "ignore",
    trust: false,
    output: "htmlAndMathml",
  });
}

function stripLeakedMarkdownInPlainText(text: string): string {
  return text
    .replace(/^\s{0,3}#{1,4}\s+/gm, "")
    .replace(/\*\*([^*\n]+?)\*\*/g, "$1")
    .replace(/__([^_\n]+?)__/g, "$1")
    .replace(/`([^`\n]+?)`/g, "$1");
}

function renderInlinePlainText(text: string): string {
  // Safely convert accidental **bold** into <strong> instead of displaying raw Markdown symbols
  const boldParts = text.split(/(\*\*[^*\n]+?\*\*)/g);
  return boldParts
    .map((part) => {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        const inner = escapeHtml(part.slice(2, -2)).replace(/\n/g, "<br/>");
        return `<strong class="sp-bold">${inner}</strong>`;
      }
      const cleaned = stripLeakedMarkdownInPlainText(part);
      return escapeHtml(cleaned).replace(/\n/g, "<br/>");
    })
    .join("");
}

/**
 * Renders inline runs (text + math) in exact reading order, with bold & highlight marks.
 * Applies lang="bn" on Bengali spans so HarfBuzz/browser shaping handles conjuncts cleanly.
 */
export function renderStructuredRunsToHtml(runs?: StructuredRun[]): string {
  if (!Array.isArray(runs) || runs.length === 0) return "";
  let out = "";
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    let chunk = "";
    let rawForSpacing = "";
    if (run.kind === "math") {
      const html = renderBareLatexToHtml(run.value, false);
      chunk = `<span class="sp-inline-math">${html}</span>`;
      rawForSpacing = run.value || "";
    } else {
      const text = run.value || "";
      if (!text) continue;
      rawForSpacing = text;
      const body = renderInlinePlainText(text);
      const isBn = BENGALI_CHAR_REGEX.test(text);
      let inner = isBn ? `<span lang="bn" class="sp-bn">${body}</span>` : `<span class="sp-text">${body}</span>`;
      if (run.bold) {
        inner = `<strong class="sp-bold">${inner}</strong>`;
      }
      if (run.highlight === "amber") {
        inner = `<mark class="sp-mark-amber">${inner}</mark>`;
      } else if (run.highlight === "blue") {
        inner = `<mark class="sp-mark-blue">${inner}</mark>`;
      }
      chunk = inner;
    }

    if (out && rawForSpacing && !/^[\s.,;:!?)\]।,-]/u.test(rawForSpacing) && !/\s$/.test(runs[i - 1]?.value || "")) {
      out += " ";
    }
    out += chunk;
  }
  return out;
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

function getBlockLayoutMeta(block: StructuredBlock, prevBlock?: StructuredBlock, nextBlock?: StructuredBlock): {
  classes: string;
  styleAttr: string;
} {
  const cls: string[] = [];

  // Alignment (default: math & caption -> center, everything else -> left)
  const effectiveAlign =
    block.alignment === "center" || block.alignment === "right" || block.alignment === "left"
      ? block.alignment
      : block.type === "math" || block.type === "equation" || block.type === "caption"
      ? "center"
      : "left";
  cls.push(`sp-align-${effectiveAlign}`);

  // Emphasis
  if (block.emphasis?.bold) cls.push("sp-em-bold");
  if (block.emphasis?.underline) cls.push("sp-em-underline");

  // Spacing before/after tokens
  if (block.spacingBefore) cls.push(`sp-mt-${block.spacingBefore}`);
  if (block.spacingAfter) cls.push(`sp-mb-${block.spacingAfter}`);

  // List group boundaries (slightly larger spacing before/after whole list)
  const isListType = (t?: string) => t === "listItem" || t === "numbered" || t === "bullet";
  if (isListType(block.type)) {
    if (!isListType(prevBlock?.type)) cls.push("sp-list-first");
    else cls.push("sp-list-cont");
    if (!isListType(nextBlock?.type)) cls.push("sp-list-last");
  }

  // Indent level for nested items / indented blocks
  const indent =
    typeof block.indentLevel === "number" && Number.isFinite(block.indentLevel)
      ? Math.max(0, Math.min(4, Math.floor(block.indentLevel)))
      : 0;
  const styleAttr = indent > 0 ? ` style="--sp-indent:${indent};"` : "";

  return { classes: cls.join(" "), styleAttr };
}

export function renderSingleStructuredBlockHtml(
  block: StructuredBlock,
  prevBlock?: StructuredBlock,
  nextBlock?: StructuredBlock
): string {
  const hlClass = getBlockHighlightClass(block);
  const layout = getBlockLayoutMeta(block, prevBlock, nextBlock);
  const extraCls = layout.classes;
  const styleAttr = layout.styleAttr;

  switch (block.type) {
    case "title":
    case "heading":
    case "subheading": {
      const level =
        block.type === "title"
          ? 1
          : block.type === "subheading"
          ? 3
          : block.level === 1 || block.level === 2 || block.level === 3
          ? block.level
          : 2;
      const labelHtml = block.label
        ? `<span class="sp-label">${escapeHtml(block.label)}</span> `
        : "";
      const body = renderStructuredRunsToHtml(block.runs);
      if (level === 1) {
        return `<header class="sp-block sp-title-wrap ${extraCls}"${styleAttr}><h1 class="sp-title">${labelHtml}${body}</h1><div class="sp-title-rule" aria-hidden="true"></div></header>`;
      }
      if (level === 2) {
        return `<h2 class="sp-block sp-h2 ${extraCls}"${styleAttr}>${labelHtml}${body}</h2>`;
      }
      return `<h3 class="sp-block sp-h3 ${extraCls}"${styleAttr}>${labelHtml}${body}</h3>`;
    }

    case "definition":
    case "keyPoint": {
      const termHtml = block.term
        ? `<strong class="sp-keypoint-term">${escapeHtml(block.term)}:</strong> `
        : block.label
        ? `<strong class="sp-keypoint-term">${escapeHtml(block.label)}</strong> `
        : "";
      const body = renderStructuredRunsToHtml(block.runs);
      return `<div class="sp-block sp-keypoint-box ${extraCls}"${styleAttr}>${termHtml}${body}</div>`;
    }

    case "math":
    case "equation": {
      const latex = (block.latex || "").trim();
      const katexHtml = renderBareLatexToHtml(latex, true);
      const isContinuation =
        (prevBlock?.type === "math" || prevBlock?.type === "equation") &&
        latex.startsWith("=");
      const classes = [
        "sp-block",
        "sp-math-block",
        isContinuation ? "sp-math-cont" : "",
        block.boxed ? "sp-math-boxed" : "",
        hlClass,
        extraCls,
      ]
        .filter(Boolean)
        .join(" ");
      const labelHtml = block.label
        ? `<span class="sp-eq-label">${escapeHtml(block.label)}</span>`
        : "";
      return `<div class="${classes}"${styleAttr} data-latex-eq="1"><div class="sp-math-inner">${katexHtml}</div>${labelHtml}</div>`;
    }

    case "listItem":
    case "numbered":
    case "bullet": {
      const rawMarker =
        block.listMarker ||
        block.label ||
        (typeof block.listNumber === "number" ? `${block.listNumber}.` : "•");
      const labelHtml = `<span class="sp-list-marker">${escapeHtml(rawMarker)}</span>`;
      const body = renderStructuredRunsToHtml(block.runs);
      return `<div class="sp-block sp-list-item ${hlClass} ${extraCls}"${styleAttr}>${labelHtml}<div class="sp-list-body">${body}</div></div>`;
    }

    case "caption": {
      const body = renderStructuredRunsToHtml(block.runs);
      return `<p class="sp-block sp-caption ${extraCls}"${styleAttr}>${body}</p>`;
    }

    case "answerLine": {
      const labelHtml = block.label
        ? `<span class="sp-label">${escapeHtml(block.label)}</span> `
        : "";
      const body = renderStructuredRunsToHtml(block.runs);
      return `<p class="sp-block sp-answer-line ${hlClass} ${extraCls}"${styleAttr}>${labelHtml}${body}</p>`;
    }

    case "label": {
      const labelHtml = block.label
        ? `<span class="sp-label">${escapeHtml(block.label)}</span> `
        : "";
      const body = renderStructuredRunsToHtml(block.runs);
      return `<p class="sp-block sp-label-line ${hlClass} ${extraCls}"${styleAttr}>${labelHtml}${body}</p>`;
    }

    case "note": {
      const labelHtml = block.label
        ? `<strong class="sp-keypoint-term">${escapeHtml(block.label)}</strong> `
        : "";
      const body = renderStructuredRunsToHtml(block.runs);
      return `<div class="sp-block sp-keypoint-box sp-note ${extraCls}"${styleAttr}>${labelHtml}${body}</div>`;
    }

    case "callout": {
      const labelHtml = block.label
        ? `<strong class="sp-keypoint-term">${escapeHtml(block.label)}</strong> `
        : block.term
        ? `<strong class="sp-keypoint-term">${escapeHtml(block.term)}:</strong> `
        : "";
      const body = renderStructuredRunsToHtml(block.runs);
      return `<div class="sp-block sp-keypoint-box ${extraCls}"${styleAttr}>${labelHtml}${body}</div>`;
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
      return `<div class="sp-block sp-table-wrap ${hlClass} ${extraCls}"${styleAttr}><table class="sp-table"><tbody>${trs}</tbody></table></div>`;
    }

    case "figure":
    case "diagram":
    case "crop": {
      if (!block.croppedDataUrl) {
        return `<div class="sp-block sp-figure-placeholder"></div>`;
      }
      const captionHtml =
        (block.type === "figure" || block.type === "diagram") && block.caption
          ? `<figcaption class="sp-caption sp-align-center">${
              BENGALI_CHAR_REGEX.test(block.caption)
                ? `<span lang="bn" class="sp-bn">${escapeHtml(block.caption)}</span>`
                : escapeHtml(block.caption)
            }</figcaption>`
          : "";
      const maxWStyle =
        block.cropNaturalWidth && block.cropNaturalWidth > 0
          ? ` style="max-width: min(100%, ${block.cropNaturalWidth}px);"`
          : "";
      return `<figure class="sp-block sp-figure ${extraCls}"${styleAttr}><img src="${block.croppedDataUrl}" alt="${escapeHtml(
        block.caption || (block.type === "crop" ? "Handwritten annotation" : "Figure")
      )}"${maxWStyle} />${captionHtml}</figure>`;
    }

    case "paragraph":
    default: {
      const labelHtml = block.label
        ? `<span class="sp-label">${escapeHtml(block.label)}</span> `
        : "";
      const body = renderStructuredRunsToHtml(block.runs);
      return `<p class="sp-block sp-para ${hlClass} ${extraCls}"${styleAttr}>${labelHtml}${body}</p>`;
    }
  }
}

function tryRenderAlignedMathGroup(group: StructuredBlock[]): string | null {
  if (group.length < 2) return null;
  const rows: string[] = [];
  for (const b of group) {
    const clean = sanitizeRecoveredLatex(b.latex || "");
    if (!clean) return null;
    const eqIdx = clean.indexOf("=");
    if (eqIdx === -1) {
      rows.push(`& ${clean}`);
    } else {
      rows.push(`${clean.slice(0, eqIdx)}&=${clean.slice(eqIdx + 1)}`);
    }
  }
  const alignedTex = `\\begin{aligned}${rows.join(" \\\\ ")}\\end{aligned}`;
  try {
    const katexHtml = katex.renderToString(alignedTex, {
      displayMode: true,
      throwOnError: true,
      strict: "ignore",
      trust: false,
      output: "htmlAndMathml",
    });
    const lastLabel = group[group.length - 1]?.label;
    const anyBoxed = group.some((g) => g.boxed);
    const labelHtml = lastLabel ? `<span class="sp-eq-label">${escapeHtml(lastLabel)}</span>` : "";
    const cls = ["sp-block", "sp-math-block", anyBoxed ? "sp-math-boxed" : ""].filter(Boolean).join(" ");
    return `<div class="${cls}" data-latex-eq="1"><div class="sp-math-inner">${katexHtml}</div>${labelHtml}</div>`;
  } catch {
    return null;
  }
}

function isContinuationMathBlock(cur: StructuredBlock, next: StructuredBlock): boolean {
  const isMath = (b: StructuredBlock) => b.type === "math" || b.type === "equation";
  if (!isMath(cur) || !isMath(next)) return false;
  const curTex = (cur.latex || "").trim();
  const nextTex = (next.latex || "").trim();
  return (
    curTex.includes("=") &&
    (/^(=|\\implies|\\Rightarrow|\\therefore|\\approx|\\equiv)/.test(nextTex) ||
      (nextTex.includes("=") && !next.label))
  );
}

/**
 * Renders an entire StructuredPage to HTML.
 * Guarantees 1-to-1 duplicate protection: every block in `page.blocks` is rendered ONCE.
 * Supports multi-line math alignment on '=' and side-by-side placement for short margin notes.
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

    // Group consecutive multi-step math blocks and align on '='
    if ((block.type === "math" || block.type === "equation") && nextBlock && isContinuationMathBlock(block, nextBlock)) {
      const group: StructuredBlock[] = [block];
      let j = i + 1;
      while (j < page.blocks.length && isContinuationMathBlock(group[group.length - 1], page.blocks[j])) {
        group.push(page.blocks[j]);
        j++;
      }
      const alignedHtml = tryRenderAlignedMathGroup(group);
      if (alignedHtml) {
        parts.push(alignedHtml);
        renderedCount += group.length;
        i = j - 1;
        continue;
      }
    }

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

    parts.push(renderSingleStructuredBlockHtml(block, prevBlock, nextBlock));
    renderedCount += 1;
  }

  return {
    html: parts.join("\n"),
    renderedBlockCount: renderedCount,
  };
}

/**
 * Shared CSS for StructuredPage (used on screen with card-relative CSS vars AND in print/PDF export).
 * Exact visual tokens from the study-PDF specification:
 * - Paper always #FFFFFF, body text #111827 (13.5px @ 360px, 1.6 EN / 1.75 BN line-height)
 * - Title 19-20px bold #223A5E with short accent rule below
 * - Heading 16-17px bold #223A5E with small left accent bar (break-after: avoid)
 * - Subheading 14-15px semibold #4A6C9B (break-after: avoid)
 * - Highlight: blue #D2E0F2, amber #FCEBB6
 * - Key point box: #E5EDF8, left bar #4A6C9B, rounded
 * - Table: 12-13px, header #D2E0F2, thin #DCE5F0 borders
 */
export const STRUCTURED_PAGE_CSS = `
  .sp-doc {
    --sp-base: 13.5px;
    --sp-lh: 1.6;
    --sp-lh-bn: 1.75;
    --sp-gap-scale: 1;
    --sp-page-h: 509px;
    color: #111827;
    background: #FFFFFF;
    font-family: var(--font-geist-sans, "Inter"), var(--font-bengali, "Noto Sans Bengali"), "Noto Sans Bengali", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: var(--sp-base);
    line-height: var(--sp-lh);
    text-align: left;
    overflow-wrap: break-word;
    word-break: normal;
  }
  .sp-doc[data-lang="bn"] {
    line-height: var(--sp-lh-bn);
  }
  .sp-bn {
    font-family: var(--font-bengali, "Noto Sans Bengali"), "Noto Sans Bengali", "Hind Siliguri", sans-serif;
    letter-spacing: 0 !important;
    text-transform: none !important;
    font-feature-settings: "liga" 1, "clig" 1;
    font-variant-ligatures: common-ligatures contextual;
    line-height: 1.75;
    word-break: normal;
    overflow-wrap: break-word;
  }
  .sp-text {
    overflow-wrap: break-word;
  }
  .sp-bold {
    font-weight: 700;
    color: #111827;
  }
  .sp-mark-blue {
    background: #D2E0F2;
    color: #111827;
    padding: 0.04em 0.22em;
    border-radius: 3px;
    -webkit-box-decoration-break: clone;
    box-decoration-break: clone;
  }
  .sp-mark-amber {
    background: #FCEBB6;
    color: #111827;
    padding: 0.04em 0.22em;
    border-radius: 3px;
    -webkit-box-decoration-break: clone;
    box-decoration-break: clone;
  }
  .sp-doc > * + * {
    margin-top: calc(0.42em * var(--sp-gap-scale));
  }
  .sp-block {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .sp-title-wrap {
    margin-bottom: calc(1.04em * var(--sp-gap-scale));
    break-after: avoid;
    page-break-after: avoid;
  }
  .sp-title {
    margin: 0;
    font-size: 1.44em;
    font-weight: 700;
    color: #223A5E;
    line-height: 1.28;
    letter-spacing: -0.015em;
  }
  .sp-title-rule {
    width: 2.8em;
    height: 2.5px;
    border-radius: 2px;
    background: #223A5E;
    margin-top: 0.35em;
  }
  .sp-title-wrap.sp-align-center .sp-title-rule {
    margin-left: auto;
    margin-right: auto;
  }
  .sp-title-wrap.sp-align-right .sp-title-rule {
    margin-left: auto;
  }
  .sp-h2 {
    margin: calc(1.04em * var(--sp-gap-scale)) 0 calc(0.35em * var(--sp-gap-scale)) 0;
    font-size: 1.22em;
    font-weight: 700;
    color: #223A5E;
    border-left: 3px solid #223A5E;
    padding-left: 0.55em;
    line-height: 1.32;
    break-after: avoid;
    page-break-after: avoid;
  }
  .sp-h3 {
    margin: calc(0.75em * var(--sp-gap-scale)) 0 calc(0.28em * var(--sp-gap-scale)) 0;
    font-size: 1.07em;
    font-weight: 600;
    color: #4A6C9B;
    line-height: 1.35;
    break-after: avoid;
    page-break-after: avoid;
  }
  .sp-label {
    font-weight: 700;
    color: #223A5E;
  }
  .sp-para {
    margin: 0;
    color: #111827;
  }
  .sp-keypoint-box {
    margin: calc(0.82em * var(--sp-gap-scale)) 0;
    padding: 0.58em 0.8em;
    background: #E5EDF8;
    border-left: 3px solid #4A6C9B;
    border-radius: 6px;
    color: #111827;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sp-keypoint-term {
    font-weight: 700;
    color: #223A5E;
  }
  .sp-align-left {
    text-align: left;
  }
  .sp-align-center {
    text-align: center;
  }
  .sp-align-right {
    text-align: right;
  }
  .sp-em-bold {
    font-weight: 700;
  }
  .sp-em-underline {
    text-decoration: underline;
    text-underline-offset: 0.16em;
  }
  .sp-mt-small {
    margin-top: calc(0.32em * var(--sp-gap-scale)) !important;
  }
  .sp-mt-medium {
    margin-top: calc(0.68em * var(--sp-gap-scale)) !important;
  }
  .sp-mt-large {
    margin-top: calc(1.04em * var(--sp-gap-scale)) !important;
  }
  .sp-mb-small {
    margin-bottom: calc(0.32em * var(--sp-gap-scale)) !important;
  }
  .sp-mb-medium {
    margin-bottom: calc(0.68em * var(--sp-gap-scale)) !important;
  }
  .sp-mb-large {
    margin-bottom: calc(1.04em * var(--sp-gap-scale)) !important;
  }
  .sp-answer-line,
  .sp-label-line {
    margin: 0;
    color: #111827;
  }
  .sp-list-item {
    display: flex;
    align-items: flex-start;
    gap: 0.45em;
    margin-left: calc(var(--sp-indent, 0) * 1.25em);
    max-width: 100%;
    box-sizing: border-box;
    text-align: left;
  }
  .sp-list-item.sp-list-first {
    margin-top: calc(0.62em * var(--sp-gap-scale));
  }
  .sp-list-item.sp-list-cont {
    margin-top: calc(0.34em * var(--sp-gap-scale));
  }
  .sp-list-item.sp-list-last {
    margin-bottom: calc(0.62em * var(--sp-gap-scale));
  }
  .sp-list-marker {
    flex: 0 0 auto;
    min-width: 1.45em;
    font-weight: 700;
    color: #223A5E;
    text-align: left;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .sp-list-body {
    flex: 1 1 0%;
    min-width: 0;
    overflow-wrap: break-word;
    word-break: normal;
  }
  .sp-math-block {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.6em;
    margin-top: calc(0.75em * var(--sp-gap-scale));
    margin-bottom: calc(0.75em * var(--sp-gap-scale));
    font-size: 1.04em;
    max-width: 100%;
    overflow: visible;
  }
  .sp-math-block.sp-align-left {
    justify-content: flex-start;
  }
  .sp-math-block.sp-align-right {
    justify-content: flex-end;
  }
  .sp-math-block.sp-align-center {
    justify-content: center;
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
    border: 1.5px solid #223A5E;
    border-radius: 6px;
    background: #E5EDF8;
  }
  .sp-eq-label {
    flex-shrink: 0;
    font-size: 0.88em;
    font-weight: 600;
    color: #4A6C9B;
  }
  .sp-note {
    font-size: 0.94em;
  }
  .sp-callout {
    border-radius: 6px;
    padding: 0.55em 0.78em;
    color: #111827;
    background: #E5EDF8;
    border-left: 3px solid #4A6C9B;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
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
    margin: calc(0.75em * var(--sp-gap-scale)) 0;
  }
  .sp-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.91em;
  }
  .sp-table th, .sp-table td {
    border: 1px solid #DCE5F0;
    padding: 0.38em 0.58em;
    text-align: left;
    color: #111827;
  }
  .sp-table th {
    background: #D2E0F2;
    color: #223A5E;
    font-weight: 700;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sp-figure {
    margin: calc(0.75em * var(--sp-gap-scale)) auto;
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
    border: 1px solid #DCE5F0;
    border-radius: 6px;
  }
  .sp-caption {
    margin-top: 0.35em;
    font-size: 0.84em;
    color: #52627A;
  }
`;
