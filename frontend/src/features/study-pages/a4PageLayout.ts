import { renderBareLatexToHtml, renderStructuredRunsToHtml } from "./structuredPageRenderer";
import type {
  StructuredBlock,
  StructuredPage,
  StructuredQuestionOption,
  StructuredRun,
} from "./types";

/**
 * Fixed A4 geometry at 96 DPI (PDF Spec Section 6 — Single Source of Truth for
 * Screen, Share, Print, and PDF Export).
 */
export const A4_WIDTH_PX = 794;
export const A4_HEIGHT_PX = 1123;
export const A4_MARGIN_X_PX = 40;
export const A4_MARGIN_Y_PX = 36;
export const A4_INNER_WIDTH_PX = A4_WIDTH_PX - A4_MARGIN_X_PX * 2; // 714px
export const A4_INNER_HEIGHT_PX = A4_HEIGHT_PX - A4_MARGIN_Y_PX * 2; // 1051px

export const A4_MIN_BODY_PX = 11;
export const A4_DEFAULT_BODY_PX = 14;
export const A4_SHORT_BODY_PX = 14.5;

const BENGALI_CHAR_REGEX = /[\u0980-\u09FF]/;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getRunsPlainText(runs?: StructuredRun[]): string {
  if (!Array.isArray(runs)) return "";
  return runs.map((r) => r.value || "").join(" ").trim();
}

function stripDuplicateLeadingNumberText(text: string): string {
  return text.replace(/^\s*(?:[0-9০-৯]{1,3}\s*[.)।:-]\s*)+/u, "").trim();
}

function getOptionPlainText(opt: StructuredQuestionOption): string {
  if (opt.runs && opt.runs.length > 0) return getRunsPlainText(opt.runs);
  return (opt.text || "").trim();
}

function shouldUseSingleColumnOptions(options: StructuredQuestionOption[]): boolean {
  return options.some((opt) => getOptionPlainText(opt).length > 36);
}

function normalizePageHeader(page: StructuredPage): {
  title?: string;
  subtitle?: string;
  bodyBlocks: StructuredBlock[];
} {
  let title = page.title?.trim() ? page.title.trim().normalize("NFC") : undefined;
  let subtitle = page.subtitle?.trim() ? page.subtitle.trim().normalize("NFC") : undefined;
  const bodyBlocks: StructuredBlock[] = [];

  for (let i = 0; i < (page.blocks || []).length; i++) {
    const b = page.blocks[i];
    if (b.type === "title" && !title && bodyBlocks.length === 0) {
      const t = getRunsPlainText(b.runs).normalize("NFC");
      if (t) {
        title = t;
        continue;
      }
    }
    if (b.type === "subtitle" && !subtitle && bodyBlocks.length === 0) {
      const s = getRunsPlainText(b.runs).normalize("NFC");
      if (s) {
        subtitle = s;
        continue;
      }
    }
    // Skip exact duplicate of top-level title/subtitle
    if (b.type === "title" && title && getRunsPlainText(b.runs).normalize("NFC") === title) {
      continue;
    }
    if (b.type === "subtitle" && subtitle && getRunsPlainText(b.runs).normalize("NFC") === subtitle) {
      continue;
    }
    bodyBlocks.push(b);
  }

  return { title, subtitle, bodyBlocks };
}

/**
 * Pure check for short pages (e.g. a 5-line note) so they render cleanly at 14–15px
 * without stretching or giant headings.
 */
export function isShortStructuredPage(page: StructuredPage): boolean {
  const { bodyBlocks } = normalizePageHeader(page);
  const hasTableOrQuestions = bodyBlocks.some(
    (b) => b.type === "table" || b.type === "question"
  );
  if (hasTableOrQuestions) return false;
  return bodyBlocks.length <= 6;
}

export interface A4FitConfig {
  bodyPx: number;
  lineHeight: number;
  gapScale: number;
  twoColumnShortItems: boolean;
}

/**
 * Ordered auto-fit cascade matching PDF spec page 8 rule 5:
 * 1. Short content: starts at 14.5px (never giant, no need to fill page).
 * 2. Body size 14px down to floor 11px (0.5px steps).
 * 3. Tighten gaps (1.0 -> 0.84 -> 0.70) and line-height (1.46 -> 1.38 -> 1.30).
 * 4. Enable two columns for short list/note items if still overflowing at floor.
 */
export function buildA4FitSteps(isShortPage: boolean): A4FitConfig[] {
  if (isShortPage) {
    return [
      { bodyPx: A4_SHORT_BODY_PX, lineHeight: 1.56, gapScale: 1.0, twoColumnShortItems: false },
      { bodyPx: 14, lineHeight: 1.5, gapScale: 0.95, twoColumnShortItems: false },
      { bodyPx: 13, lineHeight: 1.46, gapScale: 0.9, twoColumnShortItems: false },
      { bodyPx: 12, lineHeight: 1.42, gapScale: 0.84, twoColumnShortItems: false },
      { bodyPx: A4_MIN_BODY_PX, lineHeight: 1.36, gapScale: 0.76, twoColumnShortItems: false },
    ];
  }

  return [
    { bodyPx: 14, lineHeight: 1.5, gapScale: 1.0, twoColumnShortItems: false },
    { bodyPx: 13.5, lineHeight: 1.48, gapScale: 0.96, twoColumnShortItems: false },
    { bodyPx: 13, lineHeight: 1.46, gapScale: 0.92, twoColumnShortItems: false },
    { bodyPx: 12.5, lineHeight: 1.44, gapScale: 0.88, twoColumnShortItems: false },
    { bodyPx: 12, lineHeight: 1.42, gapScale: 0.84, twoColumnShortItems: false },
    { bodyPx: 11.5, lineHeight: 1.4, gapScale: 0.8, twoColumnShortItems: false },
    { bodyPx: A4_MIN_BODY_PX, lineHeight: 1.38, gapScale: 0.76, twoColumnShortItems: false },
    { bodyPx: A4_MIN_BODY_PX, lineHeight: 1.34, gapScale: 0.68, twoColumnShortItems: false },
    { bodyPx: A4_MIN_BODY_PX, lineHeight: 1.3, gapScale: 0.6, twoColumnShortItems: true },
  ];
}

function renderQuestionHtml(block: StructuredBlock, fallbackIdx: number): string {
  const rawNum = (block.number || block.label || "").replace(/[.)।:]+$/u, "").trim();
  const numDisplay = rawNum || String(fallbackIdx + 1);

  // Guard against double numbering even on older/cached JSON records
  const runs = Array.isArray(block.runs) ? block.runs : [];
  const cleanedRuns: StructuredRun[] =
    runs.length > 0 && runs[0].kind === "text"
      ? [
          { ...runs[0], value: stripDuplicateLeadingNumberText(runs[0].value) },
          ...runs.slice(1),
        ].filter((r) => r.value.trim().length > 0)
      : runs;

  const stemHtml = renderStructuredRunsToHtml(cleanedRuns);
  const tagHtml = block.sourceTag?.trim()
    ? ` <span class="a4-q-tag">${escapeHtml(block.sourceTag.trim())}</span>`
    : "";

  const answerNorm = (block.answer || "").trim().replace(/[().,।:]/g, "").toLowerCase();
  const options = Array.isArray(block.options) ? block.options : [];
  const singleCol = shouldUseSingleColumnOptions(options);

  const optsHtml =
    options.length > 0
      ? `<div class="a4-q-options${singleCol ? " a4-q-options-1col" : ""}">${options
          .map((opt) => {
            const label = (opt.label || "").replace(/[().,।:]/g, "").trim();
            const isMarked =
              opt.isAnswer === true ||
              (Boolean(answerNorm) && label.toLowerCase() === answerNorm);
            const optBody =
              opt.runs && opt.runs.length > 0
                ? renderStructuredRunsToHtml(opt.runs)
                : escapeHtml((opt.text || "").normalize("NFC"));
            return `<div class="a4-q-opt${isMarked ? " a4-q-opt-answer" : ""}"><span class="a4-q-opt-label">(${escapeHtml(
              label
            )})</span> <span class="a4-q-opt-text">${optBody}</span></div>`;
          })
          .join("")}</div>`
      : "";

  return `<article class="a4-q-item"><div class="a4-q-stem"><span class="a4-q-num">${escapeHtml(
    numDisplay
  )}.</span> <span class="a4-q-text">${stemHtml}</span>${tagHtml}</div>${optsHtml}</article>`;
}

function renderSingleA4BlockHtml(block: StructuredBlock, questionCounter: { count: number }): string {
  switch (block.type) {
    case "title": {
      const body = renderStructuredRunsToHtml(block.runs);
      return `<div class="a4-doc-title" role="heading" aria-level="1">${body}</div>`;
    }
    case "subtitle": {
      const body = renderStructuredRunsToHtml(block.runs);
      return `<div class="a4-doc-subtitle">${body}</div>`;
    }
    case "heading": {
      const labelHtml = block.label ? `<span class="a4-label">${escapeHtml(block.label)}</span> ` : "";
      const body = renderStructuredRunsToHtml(block.runs);
      if (block.level === 1) {
        return `<div class="a4-doc-title" role="heading" aria-level="1">${labelHtml}${body}</div>`;
      }
      if (block.level === 3) {
        return `<div class="a4-subhead" role="heading" aria-level="3">${labelHtml}${body}</div>`;
      }
      return `<div class="a4-section-bar" role="heading" aria-level="2">${labelHtml}${body}</div>`;
    }
    case "subheading": {
      const body = renderStructuredRunsToHtml(block.runs);
      return `<div class="a4-subhead" role="heading" aria-level="3">${body}</div>`;
    }
    case "question": {
      const idx = questionCounter.count++;
      return renderQuestionHtml(block, idx);
    }
    case "table": {
      const rows = Array.isArray(block.rows) ? block.rows : [];
      if (rows.length === 0) return "";
      const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
      const isWide = maxCols >= 8;
      const theadRow = rows[0];
      const bodyRows = rows.slice(1);
      const renderRow = (row: StructuredRun[][], tag: "th" | "td") => {
        const padded =
          row.length < maxCols
            ? [...row, ...Array.from({ length: maxCols - row.length }, () => [] as StructuredRun[])]
            : row;
        return `<tr>${padded
          .map((cell, cIdx) => {
            const cls = cIdx === 0 ? "a4-cell-first" : "a4-cell-num";
            return `<${tag} class="${cls}">${renderStructuredRunsToHtml(cell)}</${tag}>`;
          })
          .join("")}</tr>`;
      };
      return `<div class="a4-table-wrap"><table class="a4-table${isWide ? " a4-table-wide" : ""}"><thead>${renderRow(
        theadRow,
        "th"
      )}</thead><tbody>${bodyRows.map((r) => renderRow(r, "td")).join("")}</tbody></table></div>`;
    }
    case "listItem":
    case "numbered":
    case "bullet": {
      const marker =
        block.listMarker ||
        block.label ||
        (typeof block.listNumber === "number" ? `${block.listNumber}.` : "•");
      const body = renderStructuredRunsToHtml(block.runs);
      const indent =
        typeof block.indentLevel === "number" && Number.isFinite(block.indentLevel)
          ? Math.max(0, Math.min(4, Math.floor(block.indentLevel)))
          : 0;
      const style = indent > 0 ? ` style="margin-left:${indent * 1.15}em;"` : "";
      return `<div class="a4-list-item"${style}><span class="a4-list-marker">${escapeHtml(
        marker
      )}</span><div class="a4-list-body">${body}</div></div>`;
    }
    case "definition":
    case "keyPoint":
    case "note":
    case "callout": {
      const termHtml = block.term
        ? `<strong class="a4-box-term">${escapeHtml(block.term)}:</strong> `
        : block.label
        ? `<strong class="a4-box-term">${escapeHtml(block.label)}</strong> `
        : "";
      const body = renderStructuredRunsToHtml(block.runs);
      return `<div class="a4-info-box">${termHtml}${body}</div>`;
    }
    case "math":
    case "equation": {
      const latex = (block.latex || "").trim();
      if (!latex) return "";
      const html = renderBareLatexToHtml(latex, true);
      const labelHtml = block.label ? `<span class="a4-eq-label">${escapeHtml(block.label)}</span>` : "";
      return `<div class="a4-math-block${block.boxed ? " a4-math-boxed" : ""}"><div class="a4-math-inner">${html}</div>${labelHtml}</div>`;
    }
    case "figure":
    case "diagram":
    case "crop": {
      if (!block.croppedDataUrl) return "";
      const caption = block.caption?.trim()
        ? `<figcaption class="a4-caption">${
            BENGALI_CHAR_REGEX.test(block.caption)
              ? `<span lang="bn">${escapeHtml(block.caption)}</span>`
              : escapeHtml(block.caption)
          }</figcaption>`
        : "";
      return `<figure class="a4-figure"><img src="${block.croppedDataUrl}" alt="${escapeHtml(
        block.caption || "Figure"
      )}" />${caption}</figure>`;
    }
    case "caption": {
      const body = renderStructuredRunsToHtml(block.runs);
      return `<p class="a4-caption">${body}</p>`;
    }
    case "answerLine":
    case "label":
    case "paragraph":
    default: {
      const labelHtml = block.label ? `<strong class="a4-label">${escapeHtml(block.label)}</strong> ` : "";
      const body = renderStructuredRunsToHtml(block.runs);
      return `<p class="a4-para">${labelHtml}${body}</p>`;
    }
  }
}

/**
 * Renders a StructuredPage (or a slice of its blocks for continuation Page 2+) into
 * canonical fixed-A4 HTML. Consecutive `question` blocks are grouped into a crisp
 * 2-column layout with a thin center divider rule.
 */
export function renderStructuredA4InnerHtml(params: {
  page: StructuredPage;
  blocksSlice?: StructuredBlock[];
  includeHeader?: boolean;
  twoColumnShortItems?: boolean;
  questionStartIndex?: number;
}): { html: string; questionCount: number } {
  const {
    page,
    blocksSlice,
    includeHeader = true,
    twoColumnShortItems = false,
    questionStartIndex = 0,
  } = params;

  const { title, subtitle, bodyBlocks } = normalizePageHeader(page);
  const blocks = blocksSlice ?? bodyBlocks;
  const parts: string[] = [];

  if (includeHeader && (title || subtitle)) {
    const titleHtml = title
      ? `<div class="a4-doc-title" role="heading" aria-level="1">${
          BENGALI_CHAR_REGEX.test(title)
            ? `<span lang="bn">${escapeHtml(title)}</span>`
            : escapeHtml(title)
        }</div>`
      : "";
    const subHtml = subtitle
      ? `<div class="a4-doc-subtitle">${
          BENGALI_CHAR_REGEX.test(subtitle)
            ? `<span lang="bn">${escapeHtml(subtitle)}</span>`
            : escapeHtml(subtitle)
        }</div>`
      : "";
    parts.push(`<header class="a4-header">${titleHtml}${subHtml}<div class="a4-header-rule"></div></header>`);
  }

  const qCounter = { count: questionStartIndex };
  let i = 0;
  while (i < blocks.length) {
    const block = blocks[i];

    // Group consecutive MCQ questions into a 2-column grid with center divider
    if (block.type === "question") {
      const qGroup: StructuredBlock[] = [];
      while (i < blocks.length && blocks[i].type === "question") {
        qGroup.push(blocks[i]);
        i++;
      }
      const colsHtml = qGroup.map((q) => renderQuestionHtml(q, qCounter.count++)).join("");
      parts.push(`<div class="a4-q-columns">${colsHtml}</div>`);
      continue;
    }

    // Group consecutive short list/note items into 2 columns when auto-fit asks for it
    if (
      twoColumnShortItems &&
      (block.type === "listItem" || block.type === "bullet" || block.type === "numbered")
    ) {
      const listGroup: StructuredBlock[] = [];
      while (
        i < blocks.length &&
        (blocks[i].type === "listItem" ||
          blocks[i].type === "bullet" ||
          blocks[i].type === "numbered")
      ) {
        listGroup.push(blocks[i]);
        i++;
      }
      if (listGroup.length >= 4) {
        const itemsHtml = listGroup
          .map((item) => renderSingleA4BlockHtml(item, qCounter))
          .join("");
        parts.push(`<div class="a4-list-2col">${itemsHtml}</div>`);
        continue;
      }
      for (const item of listGroup) {
        parts.push(renderSingleA4BlockHtml(item, qCounter));
      }
      continue;
    }

    parts.push(renderSingleA4BlockHtml(block, qCounter));
    i++;
  }

  return {
    html: parts.join("\n"),
    questionCount: qCounter.count - questionStartIndex,
  };
}

/**
 * Splits a StructuredPage into sequential A4 page slices when content still overflows
 * at the 11px floor. Uses a deterministic estimator function (real DOM measurement on
 * client; structural height estimate in SSR/tests) — NEVER cuts or drops any block!
 */
export function paginateA4Blocks(
  page: StructuredPage,
  measureSliceHeight: (blocks: StructuredBlock[], includeHeader: boolean) => number,
  maxInnerHeight = A4_INNER_HEIGHT_PX
): Array<{ blocks: StructuredBlock[]; includeHeader: boolean; questionStartIndex: number }> {
  const { bodyBlocks } = normalizePageHeader(page);
  if (bodyBlocks.length === 0) {
    return [{ blocks: [], includeHeader: true, questionStartIndex: 0 }];
  }

  const slices: Array<{ blocks: StructuredBlock[]; includeHeader: boolean; questionStartIndex: number }> = [];
  let cursor = 0;
  let qIndex = 0;

  while (cursor < bodyBlocks.length) {
    const includeHeader = slices.length === 0;
    const current: StructuredBlock[] = [];

    while (cursor < bodyBlocks.length) {
      const candidate = bodyBlocks[cursor];
      const trial = [...current, candidate];
      const h = measureSliceHeight(trial, includeHeader);
      if (current.length > 0 && h > maxInnerHeight + 1) {
        break;
      }
      current.push(candidate);
      cursor++;
    }

    slices.push({
      blocks: current,
      includeHeader,
      questionStartIndex: qIndex,
    });
    qIndex += current.filter((b) => b.type === "question").length;
  }

  return slices;
}

/**
 * Pure structural height estimator (used for PDF/Print fallback and Node tests when no DOM exists).
 */
export function estimateA4BlockHeightPx(block: StructuredBlock, fit: A4FitConfig): number {
  const fs = fit.bodyPx;
  const lh = fit.lineHeight;
  switch (block.type) {
    case "heading":
      return fs * 1.9 + 10 * fit.gapScale;
    case "subheading":
      return fs * 1.5 + 6 * fit.gapScale;
    case "table": {
      const rowCount = Math.max(1, block.rows?.length || 1);
      return rowCount * (fs * 1.45 + 7) + 12 * fit.gapScale;
    }
    case "question": {
      const stemLen = getRunsPlainText(block.runs).length;
      const stemLines = Math.max(1, Math.ceil(stemLen / 46));
      const opts = block.options || [];
      const singleCol = shouldUseSingleColumnOptions(opts);
      const optRows = singleCol ? opts.length : Math.ceil(opts.length / 2);
      const optLineFactor = singleCol ? 1.15 : 1.25;
      // Rendered in 2 columns, so per-question contribution to page height is ~half
      return (stemLines * fs * lh + optRows * fs * lh * optLineFactor + 10 * fit.gapScale) * 0.54;
    }
    case "figure":
    case "diagram":
    case "crop":
      return 190;
    case "math":
    case "equation":
      return fs * 2.2 + 8 * fit.gapScale;
    default: {
      const len = getRunsPlainText(block.runs).length;
      const lines = Math.max(1, Math.ceil(len / 78));
      return lines * fs * lh + 6 * fit.gapScale;
    }
  }
}

/**
 * Deterministic fit + pagination helper runnable without DOM (used identically by Print/PDF & tests).
 */
export function computeDeterministicA4Plan(page: StructuredPage): {
  fit: A4FitConfig;
  pages: Array<{ blocks: StructuredBlock[]; includeHeader: boolean; questionStartIndex: number }>;
} {
  const short = isShortStructuredPage(page);
  const steps = buildA4FitSteps(short);
  const { title, subtitle, bodyBlocks } = normalizePageHeader(page);
  const headerH = title || subtitle ? (title ? 34 : 0) + (subtitle ? 22 : 0) + 16 : 0;

  const estimateHeight = (blocks: StructuredBlock[], fit: A4FitConfig, includeHeader: boolean) => {
    let total = includeHeader ? headerH : 0;
    let i = 0;
    while (i < blocks.length) {
      if (blocks[i].type === "question") {
        let qColSum = 0;
        while (i < blocks.length && blocks[i].type === "question") {
          qColSum += estimateA4BlockHeightPx(blocks[i], fit) / 0.54;
          i++;
        }
        // Two-column balance factor
        total += Math.ceil(qColSum * 0.56) + 8 * fit.gapScale;
        continue;
      }
      total += estimateA4BlockHeightPx(blocks[i], fit);
      i++;
    }
    return total;
  };

  for (const step of steps) {
    if (estimateHeight(bodyBlocks, step, true) <= A4_INNER_HEIGHT_PX) {
      return {
        fit: step,
        pages: [{ blocks: bodyBlocks, includeHeader: true, questionStartIndex: 0 }],
      };
    }
  }

  const floorFit = steps[steps.length - 1];
  const pages = paginateA4Blocks(
    page,
    (slice, incHeader) => estimateHeight(slice, floorFit, incHeader),
    A4_INNER_HEIGHT_PX
  );
  return { fit: floorFit, pages };
}

/**
 * Shared Fixed A4 Template CSS (794 x 1123 px).
 * Uses explicit !important on typography so globals.css (h1 44px, h2 32px, h3 24px)
 * can NEVER enlarge headings or distort the A4 sheet.
 * Strictly navy-blue theme tokens (#223A5E, #4A6C9B, #D2E0F2, #E5EDF8, #DCE5F0).
 */
export const A4_TEMPLATE_CSS = `
  .a4-sheet {
    --a4-body-px: 13px;
    --a4-lh: 1.46;
    --a4-gap-scale: 1;
    position: relative;
    width: 794px !important;
    height: 1123px !important;
    padding: 36px 40px !important;
    box-sizing: border-box !important;
    background: #FFFFFF !important;
    color: #111827 !important;
    font-family: var(--font-bengali, "Noto Sans Bengali"), "Noto Sans Bengali", var(--font-geist-sans, "Inter"), system-ui, sans-serif !important;
    font-size: var(--a4-body-px) !important;
    line-height: var(--a4-lh) !important;
    letter-spacing: 0 !important;
    text-align: left !important;
    overflow: hidden !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }

  .a4-sheet,
  .a4-sheet * {
    box-sizing: border-box;
    letter-spacing: 0 !important;
  }

  .a4-sheet [lang="bn"],
  .a4-sheet .sp-bn {
    font-family: var(--font-bengali, "Noto Sans Bengali"), "Noto Sans Bengali", system-ui, sans-serif !important;
    font-feature-settings: "liga" 1, "clig" 1;
    font-variant-ligatures: common-ligatures contextual;
  }

  .a4-header {
    margin-bottom: calc(12px * var(--a4-gap-scale)) !important;
  }

  .a4-doc-title {
    margin: 0 !important;
    font-size: calc(var(--a4-body-px) * 1.45) !important;
    font-weight: 700 !important;
    line-height: 1.28 !important;
    color: #223A5E !important;
  }

  .a4-doc-subtitle {
    margin: 3px 0 0 0 !important;
    font-size: calc(var(--a4-body-px) * 0.96) !important;
    font-weight: 500 !important;
    line-height: 1.35 !important;
    color: #4A6C9B !important;
  }

  .a4-header-rule {
    width: 100%;
    height: 2px;
    background: #223A5E;
    margin-top: calc(7px * var(--a4-gap-scale));
    border-radius: 1px;
  }

  .a4-section-bar {
    display: block !important;
    width: 100% !important;
    margin: calc(11px * var(--a4-gap-scale)) 0 calc(7px * var(--a4-gap-scale)) 0 !important;
    padding: 4px 10px !important;
    background: #E5EDF8 !important;
    border-left: 3px solid #223A5E !important;
    border-radius: 3px !important;
    font-size: calc(var(--a4-body-px) * 1.06) !important;
    font-weight: 700 !important;
    line-height: 1.3 !important;
    color: #223A5E !important;
    break-after: avoid;
    page-break-after: avoid;
  }

  .a4-subhead {
    margin: calc(8px * var(--a4-gap-scale)) 0 calc(3px * var(--a4-gap-scale)) 0 !important;
    font-size: calc(var(--a4-body-px) * 0.98) !important;
    font-weight: 700 !important;
    line-height: 1.32 !important;
    color: #4A6C9B !important;
    break-after: avoid;
  }

  .a4-para {
    margin: 0 0 calc(6px * var(--a4-gap-scale)) 0 !important;
    font-size: var(--a4-body-px) !important;
    line-height: var(--a4-lh) !important;
    color: #111827 !important;
  }

  .a4-label {
    font-weight: 700;
    color: #223A5E;
  }

  .a4-info-box {
    display: block;
    width: fit-content;
    max-width: 100%;
    margin: calc(6px * var(--a4-gap-scale)) 0 !important;
    padding: 5px 10px !important;
    background: #E5EDF8 !important;
    border-left: 3px solid #4A6C9B !important;
    border-radius: 4px !important;
    font-size: calc(var(--a4-body-px) * 0.94) !important;
    line-height: 1.4 !important;
    color: #111827 !important;
    break-inside: avoid;
  }

  .a4-box-term {
    font-weight: 700;
    color: #223A5E;
  }

  .a4-table-wrap {
    width: 100% !important;
    margin: calc(8px * var(--a4-gap-scale)) 0 calc(10px * var(--a4-gap-scale)) 0 !important;
    overflow: visible !important;
    break-inside: avoid;
    page-break-inside: avoid;
  }

  .a4-table {
    width: 100% !important;
    border-collapse: collapse !important;
    table-layout: auto !important;
    font-size: calc(var(--a4-body-px) * 0.88) !important;
    line-height: 1.28 !important;
  }

  .a4-table-wide {
    font-size: max(9.5px, calc(var(--a4-body-px) * 0.82)) !important;
  }

  .a4-table th,
  .a4-table td {
    border: 1px solid #DCE5F0 !important;
    padding: 3.5px 4px !important;
    color: #111827 !important;
    vertical-align: middle !important;
    word-break: normal !important;
  }

  .a4-table th {
    background: #D2E0F2 !important;
    color: #223A5E !important;
    font-weight: 700 !important;
  }

  .a4-table .a4-cell-first {
    text-align: left !important;
    font-weight: 600;
    white-space: nowrap;
    padding-left: 6px !important;
    padding-right: 6px !important;
  }

  .a4-table .a4-cell-num {
    text-align: center !important;
    font-variant-numeric: tabular-nums;
  }

  .a4-q-columns {
    column-count: 2 !important;
    column-gap: 20px !important;
    column-rule: 1px solid #DCE5F0 !important;
    margin-top: calc(6px * var(--a4-gap-scale)) !important;
  }

  .a4-q-item {
    break-inside: avoid !important;
    page-break-inside: avoid !important;
    -webkit-column-break-inside: avoid !important;
    margin-bottom: calc(9px * var(--a4-gap-scale)) !important;
    padding-bottom: calc(4px * var(--a4-gap-scale)) !important;
  }

  .a4-q-stem {
    font-size: var(--a4-body-px) !important;
    font-weight: 600 !important;
    line-height: 1.38 !important;
    color: #111827 !important;
    margin-bottom: 3px !important;
  }

  .a4-q-num {
    font-weight: 700 !important;
    color: #223A5E !important;
    font-variant-numeric: tabular-nums;
  }

  .a4-q-tag {
    font-weight: 500 !important;
    font-size: calc(var(--a4-body-px) * 0.82) !important;
    color: #4A6C9B !important;
    white-space: nowrap;
  }

  .a4-q-options {
    display: grid !important;
    grid-template-columns: 1fr 1fr !important;
    column-gap: 8px !important;
    row-gap: 2px !important;
    padding-left: 2px !important;
  }

  .a4-q-options-1col {
    grid-template-columns: 1fr !important;
  }

  .a4-q-opt {
    font-size: calc(var(--a4-body-px) * 0.92) !important;
    line-height: 1.34 !important;
    color: #111827 !important;
    padding: 1px 4px !important;
    border-radius: 3px !important;
  }

  .a4-q-opt-label {
    font-weight: 600;
    color: #223A5E;
  }

  .a4-q-opt-answer {
    background: #D2E0F2 !important;
    color: #111827 !important;
    font-weight: 700 !important;
  }

  .a4-q-opt-answer .a4-q-opt-label {
    font-weight: 700 !important;
    color: #223A5E !important;
  }

  .a4-list-2col {
    column-count: 2 !important;
    column-gap: 18px !important;
    column-rule: 1px solid #DCE5F0 !important;
  }

  .a4-list-item {
    display: flex;
    align-items: flex-start;
    gap: 5px;
    margin-bottom: calc(4px * var(--a4-gap-scale));
    break-inside: avoid;
    font-size: var(--a4-body-px) !important;
    line-height: var(--a4-lh) !important;
  }

  .a4-list-marker {
    flex: 0 0 auto;
    font-weight: 700;
    color: #223A5E;
    min-width: 1.25em;
  }

  .a4-list-body {
    flex: 1 1 0%;
    min-width: 0;
  }

  .a4-math-block {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin: calc(6px * var(--a4-gap-scale)) 0;
    break-inside: avoid;
  }

  .a4-math-boxed {
    display: inline-flex;
    padding: 4px 10px;
    border: 1.5px solid #223A5E;
    border-radius: 5px;
    background: #E5EDF8;
  }

  .a4-figure {
    margin: calc(8px * var(--a4-gap-scale)) auto;
    text-align: center;
    break-inside: avoid;
  }

  .a4-figure img {
    max-width: 100%;
    max-height: 360px;
    object-fit: contain;
    border: 1px solid #DCE5F0;
    border-radius: 4px;
    display: block;
    margin: 0 auto;
  }

  .a4-caption {
    margin-top: 3px;
    font-size: calc(var(--a4-body-px) * 0.85) !important;
    color: #52627A !important;
    text-align: center;
  }

  .a4-page-footer {
    position: absolute;
    bottom: 14px;
    right: 40px;
    font-size: 9.5px;
    color: #94A3B8;
    font-variant-numeric: tabular-nums;
  }

  .a4-sheet .sp-bold {
    font-weight: 700;
    color: #111827;
  }

  .a4-sheet .sp-mark-blue {
    background: #D2E0F2;
    color: #111827;
    padding: 0 3px;
    border-radius: 2px;
  }

  .a4-sheet .sp-mark-amber {
    background: #FCEBB6;
    color: #111827;
    padding: 0 3px;
    border-radius: 2px;
  }
`;
