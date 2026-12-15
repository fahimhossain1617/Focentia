import katex from "katex";
import "katex/dist/katex.min.css";
import type { StudyTypedBlock } from "./types";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripOuterDelimiters(latex: string): string {
  let s = latex.trim();
  if (s.startsWith("$$") && s.endsWith("$$") && s.length > 4) s = s.slice(2, -2).trim();
  else if (s.startsWith("$") && s.endsWith("$") && s.length > 2) s = s.slice(1, -1).trim();
  else if (s.startsWith("\\[") && s.endsWith("\\]") && s.length > 4) s = s.slice(2, -2).trim();
  else if (s.startsWith("\\(") && s.endsWith("\\)") && s.length > 4) s = s.slice(2, -2).trim();
  return s;
}

/**
 * Renders a standalone LaTeX equation via locally bundled KaTeX (no CDN).
 * Strips any stray "$" delimiters so raw "$" is never visible.
 */
export function renderEquationHtml(rawLatex: string): string {
  const clean = stripOuterDelimiters(rawLatex || "");
  if (!clean) return "";
  try {
    return katex.renderToString(clean, {
      displayMode: true,
      throwOnError: false,
      strict: "ignore",
      output: "htmlAndMathml",
    });
  } catch {
    return `<code>${escapeHtml(clean)}</code>`;
  }
}

/**
 * Renders prose text that may contain inline math (\( ... \), $...$, or $$...$$)
 * into clean HTML where every equation is typeset by KaTeX and zero "$" delimiters remain.
 */
export function renderRichProseHtml(rawText: string): string {
  if (!rawText) return "";

  // Match $$...$$, \[...\], \(...\), or $...$ (non-greedy)
  const tokenRegex = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)([^$\n]+?)(?<!\s)\$)/g;
  let lastIndex = 0;
  let out = "";
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(rawText)) !== null) {
    if (match.index > lastIndex) {
      out += escapeHtml(rawText.slice(lastIndex, match.index)).replace(/\n/g, "<br/>");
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

  if (lastIndex < rawText.length) {
    out += escapeHtml(rawText.slice(lastIndex)).replace(/\n/g, "<br/>");
  }

  return out;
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
      type: isPureDisplayMath ? "equation" : "paragraph",
      text: isPureDisplayMath ? stripOuterDelimiters(line) : line,
    };
  });
}

/**
 * Renders ordered StudyTypedBlock[] to clean A4 notebook HTML (used for PDF export).
 */
export function renderTypedBlocksToHtmlFragment(
  blocks: StudyTypedBlock[],
  lang: "en" | "bn"
): string {
  return blocks
    .map((block) => {
      switch (block.type) {
        case "heading":
          return `<h2 class="tp-heading">${renderRichProseHtml(block.text || "")}</h2>`;
        case "bullet":
          return `<div class="tp-bullet"><span class="tp-dot">•</span><div class="tp-body">${renderRichProseHtml(block.text || "")}</div></div>`;
        case "numbered":
          return `<div class="tp-numbered"><span class="tp-num">${escapeHtml(block.numberLabel || "1.")}</span><div class="tp-body">${renderRichProseHtml(block.text || "")}</div></div>`;
        case "equation":
          return `<div class="tp-equation">${renderEquationHtml(block.text || "")}</div>`;
        case "figure": {
          const caption = block.label
            ? `<figcaption class="tp-caption">${escapeHtml(block.label)}</figcaption>`
            : "";
          if (block.aiRedrawApproved && block.aiRedrawSvg) {
            return `<figure class="tp-figure"><div class="tp-svg">${block.aiRedrawSvg}</div>${caption}</figure>`;
          }
          if (block.croppedDataUrl) {
            return `<figure class="tp-figure"><img src="${block.croppedDataUrl}" alt="${escapeHtml(block.label || "Figure")}" />${caption}</figure>`;
          }
          return "";
        }
        case "unreadable":
          return `<div class="tp-unreadable">${escapeHtml(
            lang === "bn" ? `[অস্পষ্ট: ${block.text || "..."}]` : `[Unreadable: ${block.text || "..."}]`
          )}</div>`;
        case "paragraph":
        default:
          return `<p class="tp-para">${renderRichProseHtml(block.text || "")}</p>`;
      }
    })
    .filter(Boolean)
    .join("\n");
}
