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
  // Also normalize double-escaped delimiters like \\( ... \\)
  s = s.replace(/^\\\\([([[])/, "\\$1").replace(/\\\\([)\]])$/, "\\$1");
  if (s.startsWith("$$") && s.endsWith("$$") && s.length > 4) s = s.slice(2, -2).trim();
  else if (s.startsWith("$") && s.endsWith("$") && s.length > 2) s = s.slice(1, -1).trim();
  else if (s.startsWith("\\[") && s.endsWith("\\]") && s.length > 4) s = s.slice(2, -2).trim();
  else if (s.startsWith("\\(") && s.endsWith("\\)") && s.length > 4) s = s.slice(2, -2).trim();
  return s;
}

const EXISTING_MATH_TOKEN_REGEX =
  /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)[^$\n]+?(?<!\s)\$)/g;

function cleanProseBeforeMath(input: string): string {
  if (!input) return "";
  let s = input;
  // Normalize double-escaped math delimiters \\( ... \\) -> \( ... \)
  s = s.replace(/\\{2,}\(/g, "\\(").replace(/\\{2,}\)/g, "\\)");
  s = s.replace(/\\{2,}\[/g, "\\[").replace(/\\{2,}\]/g, "\\]");
  // Clean "Qn. 1 \\\\\\" or "Q. \\\\" garbage
  s = s.replace(/\b(Qn?\.?\s*\d*)\s*\\+\s*/gi, "$1 ");
  // Remove stray repeated backslashes (2+) not followed by a valid LaTeX command
  s = s.replace(/\\{2,}(?=[\s0-9()[\]{},.;:!?-]|$)/g, " ");
  // Collapse multiple backslashes before a letter into a single backslash (e.g. \\\\sin -> \sin)
  s = s.replace(/\\{2,}(?=[a-zA-Z])/g, "\\");
  // Remove isolated single backslashes surrounded by spaces
  s = s.replace(/\s+\\\s+/g, " ");
  return s;
}

function applyOnlyOutsideMath(input: string, transform: (plain: string) => string): string {
  const parts = input.split(EXISTING_MATH_TOKEN_REGEX);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? part : transform(part)))
    .join("");
}

/**
 * Defensive normalizer: catches stray raw math expressions outside \(...\) delimiters
 * (such as `x^2`, `\sin^2 x`, `f(x) = x^2 + \sin^2 x + x^4`, `f(-x) = -f(x)`, `\frac{a}{b}`)
 * and wraps them in \(...\) so raw `^` or `\sin` is NEVER shown to the user.
 * Each pass splits by existing math delimiters first so nested `\(...\( ... \)...\)` NEVER occurs.
 */
export function normalizeRawMathInProse(input: string): string {
  if (!input) return "";

  let out = cleanProseBeforeMath(input);

  // Pass 1: Full equations like "f(x) = x^2 + \sin^2 x + x^4" or "f(-x) = -f(x)" or "f(x) = \cos x"
  out = applyOnlyOutsideMath(out, (plain) =>
    plain.replace(
      /(?<![\\A-Za-z0-9])([a-zA-Z]\s*\([^()\n]{1,12}\)\s*=\s*[-+\\a-zA-Z0-9^_{}()²³⁴⁵\s]+?)(?=(?:\s+(?:etc\.?|and|or|where|if|for|when|is|are|in|we)\b|[.,;:]\s|[.,;:]$|\n|$))/g,
      (m) => `\\(${m.trim()}\\)`
    )
  );

  // Pass 2: Stray LaTeX commands like \sin^2 x, \cos x, \frac{a}{b}, \sqrt{x}, \Rightarrow
  out = applyOnlyOutsideMath(out, (plain) =>
    plain.replace(
      /(\\(?:sin|cos|tan|cot|sec|csc|log|ln|lim|sum|int|prod|sqrt|frac|alpha|beta|gamma|theta|pi|infty|pm|mp|times|cdot|leq|geq|neq|approx|Rightarrow|rightarrow|implies)(?:\^\{?[^}\s]+\}?|_\{?[^}\s]+\}?)*(?:\{[^}]*\})*(?:\s+[a-zA-Z](?:\^\{?[a-zA-Z0-9+-]+\}?)?)?)/g,
      (m) => `\\(${m.trim()}\\)`
    )
  );

  // Pass 3: Stray superscript/subscript expressions like x^2, (-x)^4, a_n, 2^{n+1}
  out = applyOnlyOutsideMath(out, (plain) =>
    plain.replace(
      /(?<![\\A-Za-z0-9])((?:\([^()\s]+\)|[a-zA-Z0-9]+)(?:\^(?:\{[^}]+\}|[a-zA-Z0-9+-]+)|_(?:\{[^}]+\}|[a-zA-Z0-9+-]+))+)(?![A-Za-z0-9])/g,
      (m) => `\\(${m}\\)`
    )
  );

  return out;
}

function repairLatex(raw: string): string {
  let s = stripOuterDelimiters(raw);
  // Strip any leaked inner \( \) \[ \] delimiters that would break KaTeX
  s = s.replace(/\\[()[\]]/g, "");
  // Convert Unicode superscripts to LaTeX
  s = s
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/⁴/g, "^4")
    .replace(/⁵/g, "^5");
  // Convert plain "sin^2 x" / "cos x" / "sin(-x)" without backslash to \sin / \cos
  s = s.replace(/(?<!\\)\b(sin|cos|tan|cot|sec|csc|log|ln|lim)\b/g, "\\$1");
  // Remove trailing stray backslashes
  s = s.replace(/\\+\s*$/, "");
  // Strip stray "---(1)" inside math
  s = s.replace(/\s*[-–—]{2,}\s*\(\d+\)\s*$/, "");
  return s.trim();
}

/**
 * Validates and renders LaTeX via KaTeX with throwOnError: true.
 * If invalid, attempts auto-repair; if still invalid, falls back to clean plain text
 * (NEVER displays red KaTeX error spans or raw \( \) delimiters).
 */
function renderKatexSafe(rawLatex: string, displayMode: boolean): string {
  const firstTry = repairLatex(rawLatex);
  if (!firstTry) return "";

  try {
    return katex.renderToString(firstTry, {
      displayMode,
      throwOnError: true,
      strict: "ignore",
      output: "htmlAndMathml",
    });
  } catch {
    // Second attempt: strip unbalanced braces and retry
    const cleaned = firstTry
      .replace(/\\{2,}(?=[a-zA-Z])/g, "\\")
      .replace(/[^\S\r\n]{2,}/g, " ")
      .trim();
    try {
      return katex.renderToString(cleaned, {
        displayMode,
        throwOnError: true,
        strict: "ignore",
        output: "htmlAndMathml",
      });
    } catch {
      // Clean plain-text fallback (strip raw LaTeX backslashes so user never sees broken syntax)
      const readable = cleaned
        .replace(/\\(sin|cos|tan|cot|sec|csc|log|ln|lim|boxed|text|mathrm|mathbf|left|right)\b/g, "$1")
        .replace(/\\+/g, "")
        .replace(/[{}]/g, "");
      return `<span class="tp-math-fallback">${escapeHtml(readable)}</span>`;
    }
  }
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
  const clean = repairLatex(rawLatex || "");
  if (!clean) return "";

  const expr = options?.boxed && !clean.includes("\\boxed{") ? `\\boxed{${clean}}` : clean;
  const katexHtml = renderKatexSafe(expr, options?.displayMode ?? true);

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
 * Zero raw "$", "^", "\", or "\(" text remains visible.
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
      const plain = normalized.slice(lastIndex, match.index).replace(/\\[()[\]]/g, "");
      out += renderPlainSegmentHtml(plain);
    }

    const token = match[0];
    const isDisplay = token.startsWith("$$") || token.startsWith("\\[");
    const expr = stripOuterDelimiters(token);
    out += renderKatexSafe(expr, isDisplay);

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < normalized.length) {
    const tail = normalized.slice(lastIndex).replace(/\\[()[\]]/g, "");
    out += renderPlainSegmentHtml(tail);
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
 * Client-side defensive post-processor: cleans any legacy/duplicate blocks
 * (stray backslashes, orphaned "(1)" lines, duplicate adjacent blocks)
 * before rendering or paginating.
 */
export function cleanBlocksForDisplay(blocks: StudyTypedBlock[]): StudyTypedBlock[] {
  if (!blocks || blocks.length === 0) return [];
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/\\[()[\]]/g, "")
      .replace(/\\(?:text|mathrm|mathbf|left|right|quad|qquad|boxed)\b/g, "")
      .replace(/[^a-z0-9\u0980-\u09ff=+-]/g, "");

  const isNearDup = (a: string, b: string) => {
    const sa = norm(a);
    const sb = norm(b);
    if (!sa || !sb) return false;
    if (sa === sb) return true;
    if (sa.length >= 14 && sb.length >= 14) {
      const shorter = sa.length <= sb.length ? sa : sb;
      const longer = sa.length <= sb.length ? sb : sa;
      if (longer.includes(shorter) && shorter.length / longer.length >= 0.72) return true;
      // Character 4-gram Jaccard similarity catches near-duplicates with minor mid-string differences (e.g. "---(1)")
      const grams = (s: string) => {
        const set = new Set<string>();
        for (let i = 0; i <= s.length - 4; i++) set.add(s.slice(i, i + 4));
        return set;
      };
      const ga = grams(sa);
      const gb = grams(sb);
      let inter = 0;
      ga.forEach((g) => {
        if (gb.has(g)) inter++;
      });
      const union = ga.size + gb.size - inter;
      if (union > 0 && inter / union >= 0.72) return true;
    }
    return false;
  };

  const sigOf = (b: StudyTypedBlock) =>
    b.type === "solution_steps"
      ? (b.steps || []).map((s) => `${s.text || ""} ${s.latex || ""}`).join(" ")
      : b.type === "table"
      ? `${(b.headers || []).join(" ")} ${(b.rows || []).flat().join(" ")}`
      : `${b.term || ""} ${b.text || b.label || ""}`;

  const out: StudyTypedBlock[] = [];
  const seen: string[] = [];

  for (const blk of blocks) {
    if (blk.type === "figure") {
      out.push(blk);
      continue;
    }
    const sig = sigOf(blk);
    if (seen.some((prev) => isNearDup(prev, sig))) continue;

    if (blk.type === "solution_steps" && blk.steps) {
      const cleanedSteps: StudySolutionStep[] = [];
      for (const rawStep of blk.steps) {
        const st: StudySolutionStep = { ...rawStep };
        // Attach lone "(1)" line to adjacent equation
        if (st.text && !st.latex && /^\(\d+\)$/.test(st.text.trim())) {
          const prev = cleanedSteps[cleanedSteps.length - 1];
          if (prev && prev.latex && !prev.eqNumber) {
            prev.eqNumber = st.text.trim();
          }
          continue;
        }
        if (st.latex) {
          const m = st.latex.match(/(?:\s*[-–—]{1,4}\s*|\s{2,})\((\d+)\)\s*$/);
          if (m) {
            if (!st.eqNumber) st.eqNumber = `(${m[1]})`;
            st.latex = st.latex.slice(0, m.index).trim();
          }
        }
        const prev = cleanedSteps[cleanedSteps.length - 1];
        const curSig = `${st.text || ""} ${st.latex || ""}`;
        const prevSig = prev ? `${prev.text || ""} ${prev.latex || ""}` : "";
        if (prev && isNearDup(prevSig, curSig)) continue;
        cleanedSteps.push(st);
      }
      if (cleanedSteps.length === 0) continue;
      out.push({ ...blk, steps: cleanedSteps });
      seen.push(sigOf({ ...blk, steps: cleanedSteps }));
      continue;
    }

    out.push(blk);
    if (norm(sig).length >= 8) seen.push(sig);
  }

  return out;
}

/**
 * Renders ordered StudyTypedBlock[] to clean A4 notebook HTML (used for both Reader & PDF export).
 */
export function renderTypedBlocksToHtmlFragment(
  blocks: StudyTypedBlock[],
  lang: "en" | "bn"
): string {
  return cleanBlocksForDisplay(blocks)
    .map((block) => renderTypedBlockToHtml(block, lang))
    .filter(Boolean)
    .join("\n");
}

/**
 * Shared publication-grade A4 typography CSS used identically in the A4 Reader,
 * scaled A4 thumbnails, share page, and exported A4 PDF HTML.
 */
export const TYPED_PAGE_DOCUMENT_CSS = `
  .tp-a4-content {
    --tp-base-font-size: 21px;
    --tp-font-scale: 1;
    --tp-gap: 0.68em;
    --tp-line-height: 1.58;
    color: #111827;
    font-family: var(--font-bengali, "Noto Sans Bengali"), "Noto Sans Bengali", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: calc(var(--tp-base-font-size, 21px) * var(--tp-font-scale, 1));
    line-height: var(--tp-line-height);
    word-break: break-word;
    overflow-wrap: break-word;
    max-width: 100%;
    overflow-x: hidden;
  }
  .tp-a4-content[data-density="compact"] {
    --tp-gap: 0.52em;
    --tp-line-height: 1.5;
  }
  .tp-a4-content[data-density="tight"] {
    --tp-gap: 0.42em;
    --tp-line-height: 1.44;
  }
  .tp-a4-content > * + * {
    margin-top: var(--tp-gap);
  }
  .tp-title-wrap {
    border-left: 4px solid #223A5E;
    background: #F1F5FB;
    padding: 0.48em 0.8em;
    border-radius: 0 8px 8px 0;
    margin-bottom: 0.6em;
  }
  .tp-a4-content[data-density="compact"] .tp-title-wrap,
  .tp-a4-content[data-density="tight"] .tp-title-wrap {
    padding: 0.36em 0.7em;
    margin-bottom: 0.44em;
  }
  .tp-title {
    margin: 0;
    font-size: 1.42em;
    font-weight: 800;
    color: #162B4D;
    letter-spacing: -0.015em;
    line-height: 1.24;
  }
  .tp-heading {
    margin: 0.85em 0 0.25em 0;
    font-size: 1.18em;
    font-weight: 700;
    color: #1E3A5F;
    border-bottom: 1.5px solid #E2E8F0;
    padding-bottom: 0.18em;
    line-height: 1.3;
  }
  .tp-subheading {
    margin: 0.65em 0 0.2em 0;
    font-size: 1.06em;
    font-weight: 700;
    color: #1F2937;
    line-height: 1.34;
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
    padding: 0.45em 0.75em;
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
    padding: 0.32em 0.75em;
    border-left: 2px solid #CBD5E1;
  }
  .tp-example-label {
    font-weight: 700;
    font-size: 0.94em;
    color: #223A5E;
    margin-bottom: 0.15em;
  }
  .tp-example-body {
    padding-left: 0.45em;
  }
  .tp-example-line {
    margin: 0.14em 0;
    color: #1F2937;
  }
  .tp-question {
    display: flex;
    align-items: flex-start;
    gap: 0.5em;
    padding: 0.45em 0.75em;
    background: #F8FAFC;
    border: 1px solid #E2E8F0;
    border-radius: 8px;
  }
  .tp-q-badge {
    flex-shrink: 0;
    font-weight: 700;
    font-size: 0.92em;
    color: #1E3A5F;
    padding-top: 0.08em;
  }
  .tp-q-body {
    flex: 1;
    min-width: 0;
    font-weight: 500;
    color: #111827;
  }
  .tp-solution {
    padding: 0.15em 0 0.15em 0.5em;
  }
  .tp-solution > * + * {
    margin-top: calc(var(--tp-gap) * 0.65);
  }
  .tp-step-prose {
    margin: 0;
    color: #1F2937;
  }
  .tp-step-eq {
    margin: 0.25em 0;
    max-width: 100%;
    overflow: hidden;
  }
  .tp-equation {
    margin: 0.35em 0;
    text-align: center;
    max-width: 100%;
    overflow: hidden;
  }
  .tp-eq-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.7em;
    width: 100%;
  }
  .tp-eq-main {
    flex: 1;
    min-width: 0;
    text-align: center;
    overflow: hidden;
  }
  .tp-eq-num {
    flex-shrink: 0;
    font-size: 0.88em;
    font-weight: 600;
    color: #475569;
    white-space: nowrap;
  }
  .tp-math-fallback {
    font-family: "Cambria Math", "STIX Two Math", Georgia, serif;
    font-style: italic;
    color: #111827;
  }
  .tp-bullet, .tp-numbered {
    display: flex;
    align-items: flex-start;
    gap: 0.5em;
    padding-left: 0.35em;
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
    max-width: 100%;
    overflow: hidden;
    margin: 0.5em 0;
  }
  .tp-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.92em;
    table-layout: fixed;
  }
  .tp-table th, .tp-table td {
    border: 1px solid #CBD5E1;
    padding: 0.32em 0.55em;
    text-align: left;
    word-break: break-word;
  }
  .tp-table th {
    background: #F1F5F9;
    font-weight: 700;
    color: #1E3A5F;
  }
  .tp-note {
    padding: 0.45em 0.75em;
    border-left: 3px solid #64748B;
    background: #F8FAFC;
    font-size: 0.94em;
    color: #334155;
    border-radius: 0 6px 6px 0;
  }
  .tp-figure {
    margin: 0.55em 0;
    padding: 0.5em;
    border: 1px solid #E2E8F0;
    border-radius: 10px;
    background: #FFFFFF;
    text-align: center;
    page-break-inside: avoid;
    max-width: 100%;
  }
  .tp-figure img {
    width: auto;
    max-width: 100%;
    max-height: 17em;
    height: auto;
    object-fit: contain;
    display: block;
    margin: 0 auto;
    border-radius: 6px;
  }
  .tp-figure .tp-svg svg {
    max-width: 100%;
    height: auto;
    display: block;
    margin: 0 auto;
  }
  .tp-caption {
    margin-top: 0.38em;
    font-size: 0.82em;
    color: #64748B;
  }
  .tp-unreadable {
    display: inline-block;
    padding: 0.14em 0.5em;
    border-radius: 6px;
    background: #FEF3C7;
    border: 1px solid #FDE68A;
    color: #92400E;
    font-size: 0.86em;
    font-style: italic;
  }
  .tp-a4-content .katex-display {
    margin: 0.25em 0;
    max-width: 100%;
    overflow: hidden;
  }
  .tp-a4-content .katex-display > .katex {
    max-width: 100%;
    white-space: normal;
  }
  .tp-a4-content .katex {
    font-size: 1.04em;
  }
`;
