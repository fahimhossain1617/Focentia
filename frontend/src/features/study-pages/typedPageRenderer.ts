import katex from "katex";
import type { StudySolutionStep, StudyTypedBlock } from "./types";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function stripOuterDelimiters(latex: string): string {
  let s = (latex || "").trim();
  if (s.startsWith("$$") && s.endsWith("$$") && s.length > 4) s = s.slice(2, -2).trim();
  else if (s.startsWith("$") && s.endsWith("$") && s.length > 2) s = s.slice(1, -1).trim();
  else if (s.startsWith("\\[") && s.endsWith("\\]") && s.length > 4) s = s.slice(2, -2).trim();
  else if (s.startsWith("\\(") && s.endsWith("\\)") && s.length > 4) s = s.slice(2, -2).trim();
  return s;
}

/**
 * Defensive normalizer: catches stray raw math expressions outside \(...\) delimiters
 * (such as `x^2`, `\sin^2 x`, `f(x) = x^2 + \sin^2 x + x^4`, `f(-x) = -f(x)`, `\frac{a}{b}`)
 * and wraps them in \(...\) so raw `^` or `\sin` is NEVER shown to the user.
 */
export function normalizeRawMathInProse(input: string): string {
  if (!input) return "";

  // Split by existing math delimiters so we never double-wrap already-delimited math
  const existingMathRegex =
    /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)[^$\n]+?(?<!\s)\$)/g;
  const parts = input.split(existingMathRegex);

  return parts
    .map((part, idx) => {
      // Odd indices are already-matched math tokens
      if (idx % 2 === 1) return part;

      let out = part;

      // 1. Full equations like "f(x) = x^2 + \sin^2 x + x^4" or "f(-x) = -f(x)" or "f(x) = \cos x"
      out = out.replace(
        /(?<![\\A-Za-z0-9])([a-zA-Z]\s*\([^()\n]{1,12}\)\s*=\s*[-+\\a-zA-Z0-9^_{}()\s]+?)(?=(?:\s+(?:etc\.?|and|or|where|if|for|when|is|are)\b|[.,;:]\s|[.,;:]$|\n|$))/g,
        (m) => `\\(${m.trim()}\\)`
      );

      // 2. Stray LaTeX commands like \sin^2 x, \cos x, \frac{a}{b}, \sqrt{x}, \Rightarrow
      out = out.replace(
        /(?<!\\\()(\\(?:sin|cos|tan|cot|sec|csc|log|ln|lim|sum|int|prod|sqrt|frac|alpha|beta|gamma|theta|pi|infty|pm|mp|times|cdot|leq|geq|neq|approx|Rightarrow|rightarrow|implies)(?:\^\{?[^}\s]+\}?|_\{?[^}\s]+\}?)*(?:\{[^}]*\})*(?:\s+[a-zA-Z](?:\^\{?[a-zA-Z0-9+-]+\}?)?)?)/g,
        (m) => `\\(${m.trim()}\\)`
      );

      // 3. Stray superscript/subscript expressions like x^2, (-x)^4, a_n, 2^{n+1}
      out = out.replace(
        /(?<![\\A-Za-z0-9])((?:\([^()\s]+\)|[a-zA-Z0-9]+)(?:\^(?:\{[^}]+\}|[a-zA-Z0-9+-]+)|_(?:\{[^}]+\}|[a-zA-Z0-9+-]+))+)(?![A-Za-z0-9])/g,
        (m) => `\\(${m}\\)`
      );

      return out;
    })
    .join("");
}

/**
 * Renders inline bold (**term**) and line breaks on already-escaped plain text.
 */
function renderPlainSegmentHtml(segment: string): string {
  const escaped = escapeHtml(segment);
  const withBold = escaped.replace(
    /\*\*([^*\n]+?)\*\*/g,
    '<strong class="tp-keyterm">$1</strong>'
  );
  return withBold.replace(/\n/g, "<br/>");
}

/**
 * Renders a standalone LaTeX equation via KaTeX.
 * Supports optional `\boxed{...}` wrapping and equation numbering `(1)`.
 */
export function renderEquationHtml(
  rawLatex: string,
  options?: { eqNumber?: string; boxed?: boolean; displayMode?: boolean }
): string {
  const clean = stripOuterDelimiters(rawLatex || "");
  if (!clean) return "";

  const expr = options?.boxed && !clean.includes("\\boxed{") ? `\\boxed{${clean}}` : clean;
  let katexHtml = "";
  try {
    katexHtml = katex.renderToString(expr, {
      displayMode: options?.displayMode ?? true,
      throwOnError: false,
      strict: "ignore",
      output: "htmlAndMathml",
    });
  } catch {
    katexHtml = `<code>${escapeHtml(clean)}</code>`;
  }

  if (options?.eqNumber) {
    return `<div class="tp-eq-row"><div class="tp-eq-main">${katexHtml}</div><span class="tp-eq-num">${escapeHtml(
      options.eqNumber
    )}</span></div>`;
  }
  return katexHtml;
}

/**
 * Renders prose text that may contain inline math (\( ... \), $...$, $$...$$),
 * raw math tokens (auto-normalized), and **bold** key terms.
 * Zero raw "$" or "^" or "\sin" text remains visible.
 */
export function renderRichProseHtml(rawText: string): string {
  if (!rawText) return "";

  const normalized = normalizeRawMathInProse(rawText);
  const tokenRegex =
    /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)([^$\n]+?)(?<!\s)\$)/g;
  let lastIndex = 0;
  let out = "";
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(normalized)) !== null) {
    if (match.index > lastIndex) {
      out += renderPlainSegmentHtml(normalized.slice(lastIndex, match.index));
    }

    const token = match[0];
    const isDisplay = token.startsWith("$$") || token.startsWith("\\[");
    const expr = stripOuterDelimiters(token);
    try {
      out += katex.renderToString(expr, {
        displayMode: isDisplay,
        throwOnError: false,
        strict: "ignore",
        output: "htmlAndMathml",
      });
    } catch {
      out += escapeHtml(expr);
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < normalized.length) {
    out += renderPlainSegmentHtml(normalized.slice(lastIndex));
  }

  return out;
}

/**
 * Formats an equation line for KaTeX `aligned` environment by placing `&` before the first `=`
 * if it does not already contain an alignment marker `&`.
 */
function alignOnEquals(latex: string): string {
  const clean = stripOuterDelimiters(latex);
  if (clean.includes("&")) return clean;
  const eqIdx = clean.indexOf("=");
  if (eqIdx === -1) return `& ${clean}`;
  return `${clean.slice(0, eqIdx)}&=${clean.slice(eqIdx + 1)}`;
}

/**
 * Renders a `solution_steps` block:
 * - Prose lines render cleanly as neat step captions
 * - Consecutive equation lines align cleanly on `=` using KaTeX `\begin{aligned}...\end{aligned}`
 * - Boxed final results render inside `\boxed{...}`
 * - Equation numbers like `(1)` render neatly aligned on the right
 */
export function renderSolutionStepsHtml(steps: StudySolutionStep[]): string {
  if (!steps || steps.length === 0) return "";

  const chunks: string[] = [];
  let eqBuffer: StudySolutionStep[] = [];

  const flushEqBuffer = () => {
    if (eqBuffer.length === 0) return;

    // If any step in the buffer has an eqNumber or there is only 1 equation, render cleanly per-row
    // If multiple consecutive equations without individual eqNumbers, align on '=' in one aligned block
    const hasInlineNumbers = eqBuffer.some((s) => Boolean(s.eqNumber));
    if (eqBuffer.length === 1 || hasInlineNumbers) {
      for (const st of eqBuffer) {
        if (!st.latex) continue;
        chunks.push(
          `<div class="tp-step-eq">${renderEquationHtml(st.latex, {
            eqNumber: st.eqNumber,
            boxed: st.boxed,
            displayMode: true,
          })}</div>`
        );
      }
    } else {
      const alignedLines = eqBuffer
        .filter((s) => Boolean(s.latex))
        .map((st) => {
          const clean = stripOuterDelimiters(st.latex || "");
          if (st.boxed && !clean.includes("\\boxed{")) {
            // Keep alignment before '=' and box the RHS or entire expression
            const eqIdx = clean.indexOf("=");
            if (eqIdx === 0) {
              return `&= \\boxed{${clean.slice(1).trim()}}`;
            }
            if (eqIdx > 0) {
              return `${clean.slice(0, eqIdx)}&= \\boxed{${clean.slice(eqIdx + 1).trim()}}`;
            }
            return `&\\boxed{${clean}}`;
          }
          return alignOnEquals(clean);
        });

      const alignedLatex = `\\begin{aligned}\n${alignedLines.join(" \\\\[6pt]\n")}\n\\end{aligned}`;
      chunks.push(
        `<div class="tp-step-eq">${renderEquationHtml(alignedLatex, {
          displayMode: true,
        })}</div>`
      );
    }

    eqBuffer = [];
  };

  for (const step of steps) {
    if (step.text && step.latex) {
      flushEqBuffer();
      chunks.push(`<p class="tp-step-prose">${renderRichProseHtml(step.text)}</p>`);
      eqBuffer.push({ latex: step.latex, eqNumber: step.eqNumber, boxed: step.boxed });
    } else if (step.text) {
      flushEqBuffer();
      chunks.push(`<p class="tp-step-prose">${renderRichProseHtml(step.text)}</p>`);
    } else if (step.latex) {
      eqBuffer.push(step);
    }
  }
  flushEqBuffer();

  return `<div class="tp-solution">${chunks.join("\n")}</div>`;
}

/**
 * Converts legacy plain typedText into structured StudyTypedBlock[] if a page
 * only has legacy text and no structured blocks yet.
 */
export function legacyTextToTypedBlocks(typedText: string): StudyTypedBlock[] {
  const lines = (typedText || "")
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
  return lines.map((line, idx) => {
    const isPureDisplayMath =
      (line.startsWith("$$") && line.endsWith("$$")) ||
      (line.startsWith("\\[") && line.endsWith("\\]"));
    return {
      id: `legacy_${idx}`,
      type: isPureDisplayMath ? "equation" : idx === 0 && line.length < 60 ? "title" : "paragraph",
      text: isPureDisplayMath ? stripOuterDelimiters(line) : line,
    };
  });
}

/**
 * Renders a single StudyTypedBlock to semantic academic HTML.
 */
export function renderTypedBlockToHtml(block: StudyTypedBlock, lang: "en" | "bn"): string {
  switch (block.type) {
    case "title":
      return `<header class="tp-title-wrap"><h1 class="tp-title">${renderRichProseHtml(
        block.text || ""
      )}</h1></header>`;

    case "heading":
      return `<h2 class="tp-heading">${renderRichProseHtml(block.text || "")}</h2>`;

    case "subheading":
      return `<h3 class="tp-subheading">${renderRichProseHtml(block.text || "")}</h3>`;

    case "definition": {
      const termHtml = block.term
        ? `<span class="tp-def-term">${renderRichProseHtml(block.term)}:</span> `
        : "";
      return `<div class="tp-definition">${termHtml}<span class="tp-def-body">${renderRichProseHtml(
        block.text || ""
      )}</span></div>`;
    }

    case "example": {
      const label = block.term?.trim() || "Ex:";
      const lines = (block.text || "")
        .split(/\n+/)
        .map((l) => l.trim())
        .filter(Boolean);
      const itemsHtml =
        lines.length > 0
          ? lines.map((l) => `<div class="tp-example-line">${renderRichProseHtml(l)}</div>`).join("")
          : "";
      return `<div class="tp-example"><div class="tp-example-label">${escapeHtml(
        label
      )}</div><div class="tp-example-body">${itemsHtml}</div></div>`;
    }

    case "question": {
      const qLabel = block.numberLabel?.trim() || "Q.";
      return `<div class="tp-question"><span class="tp-q-badge">${escapeHtml(
        qLabel
      )}</span><div class="tp-q-body">${renderRichProseHtml(block.text || "")}</div></div>`;
    }

    case "solution_steps":
      return renderSolutionStepsHtml(block.steps || []);

    case "bullet":
      return `<div class="tp-bullet"><span class="tp-dot">•</span><div class="tp-body">${renderRichProseHtml(
        block.text || ""
      )}</div></div>`;

    case "numbered":
      return `<div class="tp-numbered"><span class="tp-num">${escapeHtml(
        block.numberLabel || "1."
      )}</span><div class="tp-body">${renderRichProseHtml(block.text || "")}</div></div>`;

    case "equation":
      return `<div class="tp-equation">${renderEquationHtml(block.text || "", {
        eqNumber: block.eqNumber,
        boxed: block.boxed,
        displayMode: true,
      })}</div>`;

    case "table": {
      const headerHtml =
        block.headers && block.headers.length > 0
          ? `<thead><tr>${block.headers
              .map((h) => `<th>${renderRichProseHtml(h)}</th>`)
              .join("")}</tr></thead>`
          : "";
      const bodyHtml =
        block.rows && block.rows.length > 0
          ? `<tbody>${block.rows
              .map(
                (row) =>
                  `<tr>${row.map((c) => `<td>${renderRichProseHtml(c)}</td>`).join("")}</tr>`
              )
              .join("")}</tbody>`
          : "";
      return `<div class="tp-table-wrap"><table class="tp-table">${headerHtml}${bodyHtml}</table></div>`;
    }

    case "note":
      return `<div class="tp-note">${renderRichProseHtml(block.text || "")}</div>`;

    case "figure": {
      const caption = block.label
        ? `<figcaption class="tp-caption">${escapeHtml(block.label)}</figcaption>`
        : "";
      if (block.croppedDataUrl) {
        return `<figure class="tp-figure"><img src="${block.croppedDataUrl}" alt="${escapeHtml(
          block.label || "Figure"
        )}" />${caption}</figure>`;
      }
      if (block.aiRedrawApproved && block.aiRedrawSvg) {
        return `<figure class="tp-figure"><div class="tp-svg">${block.aiRedrawSvg}</div>${caption}</figure>`;
      }
      return "";
    }

    case "unreadable":
      return `<div class="tp-unreadable">${escapeHtml(
        lang === "bn" ? `[অস্পষ্ট: ${block.text || "..."}]` : `[unclear: ${block.text || "..."}]`
      )}</div>`;

    case "paragraph":
    default:
      return `<p class="tp-para">${renderRichProseHtml(block.text || "")}</p>`;
  }
}

/**
 * Renders ordered StudyTypedBlock[] to clean A4 notebook HTML (used for both Reader & PDF export).
 */
export function renderTypedBlocksToHtmlFragment(
  blocks: StudyTypedBlock[],
  lang: "en" | "bn"
): string {
  return blocks
    .map((block) => renderTypedBlockToHtml(block, lang))
    .filter(Boolean)
    .join("\n");
}

/**
 * Shared publication-grade A4 typography CSS used identically in the A4 Reader,
 * scaled A4 thumbnails, and exported A4 PDF HTML.
 */
export const TYPED_PAGE_DOCUMENT_CSS = `
  .tp-a4-content {
    color: #111827;
    font-family: var(--font-bengali, "Noto Sans Bengali"), "Noto Sans Bengali", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 14.5px;
    line-height: 1.72;
    word-break: break-word;
    overflow-wrap: break-word;
  }
  .tp-a4-content > * + * {
    margin-top: 11px;
  }
  .tp-title-wrap {
    border-left: 4px solid #223A5E;
    background: #F1F5FB;
    padding: 10px 14px;
    border-radius: 0 8px 8px 0;
    margin-bottom: 16px;
  }
  .tp-title {
    margin: 0;
    font-size: 21px;
    font-weight: 800;
    color: #162B4D;
    letter-spacing: -0.015em;
    line-height: 1.3;
  }
  .tp-heading {
    margin: 18px 0 6px 0;
    font-size: 16.5px;
    font-weight: 700;
    color: #1E3A5F;
    border-bottom: 1.5px solid #E2E8F0;
    padding-bottom: 4px;
    line-height: 1.35;
  }
  .tp-subheading {
    margin: 14px 0 4px 0;
    font-size: 15px;
    font-weight: 700;
    color: #1F2937;
    line-height: 1.4;
  }
  .tp-keyterm {
    font-weight: 700;
    color: #1A365D;
  }
  .tp-para {
    margin: 0;
    color: #1F2937;
  }
  .tp-definition {
    padding: 8px 12px;
    border-left: 3px solid #3B82F6;
    background: #F8FAFC;
    border-radius: 0 6px 6px 0;
    color: #1F2937;
  }
  .tp-def-term {
    font-weight: 700;
    color: #1A365D;
  }
  .tp-example {
    padding: 6px 12px;
    margin-top: 8px;
    border-left: 2px solid #CBD5E1;
  }
  .tp-example-label {
    font-weight: 700;
    font-size: 13.5px;
    color: #223A5E;
    margin-bottom: 4px;
  }
  .tp-example-body {
    padding-left: 8px;
  }
  .tp-example-line {
    margin: 3px 0;
    color: #1F2937;
  }
  .tp-question {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin-top: 16px;
    padding: 8px 12px;
    background: #F8FAFC;
    border: 1px solid #E2E8F0;
    border-radius: 8px;
  }
  .tp-q-badge {
    flex-shrink: 0;
    font-weight: 700;
    font-size: 13px;
    color: #1E3A5F;
    padding-top: 1px;
  }
  .tp-q-body {
    flex: 1;
    min-width: 0;
    font-weight: 500;
    color: #111827;
  }
  .tp-solution {
    padding: 4px 0 4px 6px;
  }
  .tp-solution > * + * {
    margin-top: 8px;
  }
  .tp-step-prose {
    margin: 0;
    color: #1F2937;
  }
  .tp-step-eq {
    margin: 6px 0;
    overflow-x: auto;
  }
  .tp-equation {
    margin: 10px 0;
    text-align: center;
    overflow-x: auto;
  }
  .tp-eq-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .tp-eq-main {
    flex: 1;
    min-width: 0;
    text-align: center;
    overflow-x: auto;
  }
  .tp-eq-num {
    flex-shrink: 0;
    font-size: 13px;
    font-weight: 600;
    color: #475569;
  }
  .tp-bullet, .tp-numbered {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding-left: 6px;
  }
  .tp-dot, .tp-num {
    flex-shrink: 0;
    font-weight: 700;
    color: #1E3A5F;
  }
  .tp-body {
    flex: 1;
    min-width: 0;
  }
  .tp-table-wrap {
    overflow-x: auto;
    margin: 10px 0;
  }
  .tp-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13.5px;
  }
  .tp-table th, .tp-table td {
    border: 1px solid #CBD5E1;
    padding: 6px 10px;
    text-align: left;
  }
  .tp-table th {
    background: #F1F5F9;
    font-weight: 700;
    color: #1E3A5F;
  }
  .tp-note {
    padding: 8px 12px;
    border-left: 3px solid #64748B;
    background: #F8FAFC;
    font-size: 13.5px;
    color: #334155;
    border-radius: 0 6px 6px 0;
  }
  .tp-figure {
    margin: 12px 0;
    padding: 10px;
    border: 1px solid #E2E8F0;
    border-radius: 10px;
    background: #FFFFFF;
    text-align: center;
    page-break-inside: avoid;
  }
  .tp-figure img {
    max-width: 100%;
    max-height: 300px;
    height: auto;
    display: block;
    margin: 0 auto;
    border-radius: 6px;
  }
  .tp-caption {
    margin-top: 6px;
    font-size: 12px;
    color: #64748B;
  }
  .tp-unreadable {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 6px;
    background: #FEF3C7;
    border: 1px solid #FDE68A;
    color: #92400E;
    font-size: 12.5px;
    font-style: italic;
  }
  .tp-a4-content .katex-display {
    margin: 0.35em 0;
  }
  .tp-a4-content .katex {
    font-size: 1.04em;
  }
`;
