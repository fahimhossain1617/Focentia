import katex from "katex";
import type { StructuredBlock, StructuredPage, StructuredRun } from "./types";

/**
 * Recovers LaTeX commands corrupted by JSON backslash unescaping (\t -> TAB, \r -> CR,
 * \f -> FF, \b -> BS) or previously stored mangled fragments such as "extsin", "extcos",
 * "ightarrow", or "rac{". Safe for KaTeX math strings (never used on plain prose).
 */
export function sanitizeRecoveredLatex(raw: string): string {
  if (!raw) return "";
  let s = raw
    // Control chars decoded from accidental single backslashes inside JSON strings
    .replace(/\u0008/g, "\\b")
    .replace(/\u0009/g, "\\t")
    .replace(/\u000C/g, "\\f")
    .replace(/\u000D/g, "\\r")
    .replace(
      /\u000A(?=(?:eq|u|ot|abla|approx|subset|subseteq|supseteq|in|mid|parallel)\b)/g,
      "\\n"
    );

  // Convert \text{sin} / \text{cos} etc. inside math to proper KaTeX trig/log commands
  s = s.replace(
    /\\text\s*\{\s*(sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|log|ln|lim|arcsin|arccos|arctan)\s*\}/g,
    "\\$1"
  );

  // Recover already-saved corrupted tokens missing their leading backslash
  s = s
    .replace(
      /(^|[^\\a-zA-Z])ext\s*(sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|log|ln|lim)\b/g,
      "$1\\$2"
    )
    .replace(/(^|[^\\a-zA-Z])ext\s*\{([^{}]*)\}/g, "$1\\mathrm{$2}")
    .replace(/(^|[^\\a-zA-Z])ightarrow\b/g, "$1\\rightarrow")
    .replace(/(^|[^\\a-zA-Z])ightleftharpoons\b/g, "$1\\rightleftharpoons")
    .replace(/(^|[^\\a-zA-Z])ight\b(?=\s*[)\]}.|])/g, "$1\\right")
    .replace(/(^|[^\\a-zA-Z])rac(?=\s*\{)/g, "$1\\frac")
    .replace(/(^|[^\\a-zA-Z])heta\b/g, "$1\\theta")
    .replace(/(^|[^\\a-zA-Z])imes\b/g, "$1\\times")
    .replace(/(^|[^\\a-zA-Z])ho\b/g, "$1\\rho")
    .replace(/\\ightarrow\b/g, "\\rightarrow")
    .replace(/\\ext\s*\{(sin|cos|tan|cot|sec|csc|log|ln|lim)\}/g, "\\$1");

  return s.trim();
}

export interface PageValidationIssue {
  blockIndex: number;
  runIndex?: number;
  kind: "math_block" | "math_run" | "text_leak";
  value: string;
  error: string;
  bbox?: [number, number, number, number];
}

/**
 * Leak signatures that must NEVER appear in plain non-math text runs.
 * Checks for raw LaTeX commands, broken aligned/frac/left/right/boxed fragments, and \\\\.
 * NEVER mutates input; strictly read-only detection.
 */
const LEAK_SIGNATURES: Array<{ name: string; pattern: RegExp }> = [
  { name: "latex_command", pattern: /\\[a-zA-Z]{2,}/ },
  { name: "beginaligned", pattern: /beginaligned/i },
  { name: "endaligned", pattern: /endaligned/i },
  { name: "frac_digits", pattern: /\bfrac\d/i },
  { name: "stray_6pt", pattern: /6pt\]/i },
  { name: "stray_left_bracket", pattern: /left\[/i },
  { name: "stray_right_bracket", pattern: /right\]/i },
  { name: "stray_boxed", pattern: /\bboxed[a-zA-Z({]/i },
  { name: "double_backslash", pattern: /\\\\/ },
];

export function detectLeakSignatures(text: string): string[] {
  if (!text) return [];
  const hits: string[] = [];
  for (const sig of LEAK_SIGNATURES) {
    if (sig.pattern.test(text)) {
      hits.push(sig.name);
    }
  }
  return hits;
}

/**
 * Checks whether a bare LaTeX string contains forbidden environments or delimiters.
 * Returns a human-readable reason if forbidden, or null if clean.
 */
export function hasForbiddenLatex(latex: string): string | null {
  const s = (latex || "").trim();
  if (!s) return "Empty LaTeX expression";
  if (/\\begin\s*\{/.test(s) || /\\end\s*\{/.test(s)) {
    return "Forbidden LaTeX environment (\\begin...\\end)";
  }
  if (/\\\\/.test(s)) {
    return "Forbidden LaTeX line break (\\\\)";
  }
  if (/\\boxed\b/.test(s)) {
    return "Forbidden \\boxed command (use boxed: true instead)";
  }
  if (/\\text(?:bf|it|rm|sf|tt)?\s*\{/.test(s)) {
    return "Forbidden \\text command inside math";
  }
  if (/\\color\b/.test(s) || /\\tag\b/.test(s) || /\\label\b/.test(s)) {
    return "Forbidden \\color, \\tag, or \\label command";
  }
  if (/^\$\$?|\$\$?$/.test(s) || /^\\[([\]]|\\[)\]]$/.test(s)) {
    return "Forbidden math delimiter around bare LaTeX";
  }
  return null;
}

/**
 * Validates a bare LaTeX string using KaTeX with throwOnError: true.
 * Never mutates the input string (only .trim()).
 */
export function validateLatexWithKatex(
  latex: string,
  displayMode: boolean
): { ok: true } | { ok: false; error: string } {
  const trimmed = (latex || "").trim();
  const forbidden = hasForbiddenLatex(trimmed);
  if (forbidden) {
    return { ok: false, error: forbidden };
  }
  try {
    katex.renderToString(trimmed, {
      displayMode,
      throwOnError: true,
      strict: "ignore",
      trust: false,
    });
    return { ok: true };
  } catch (err: unknown) {
    return {
      ok: false,
      error: (err as Error)?.message || "KaTeX parse error",
    };
  }
}

/**
 * Validates every math block, inline math run, and non-math text run in a StructuredPage.
 */
export function validateStructuredPage(page: StructuredPage): PageValidationIssue[] {
  const issues: PageValidationIssue[] = [];
  if (!page || !Array.isArray(page.blocks)) return issues;

  page.blocks.forEach((block, blockIndex) => {
    if (block.type === "math") {
      const latex = (block.latex || "").trim();
      const check = validateLatexWithKatex(latex, true);
      if (!check.ok) {
        issues.push({
          blockIndex,
          kind: "math_block",
          value: latex,
          error: check.error,
          bbox: block.bbox,
        });
      }
      return;
    }

    const inspectRuns = (runs?: StructuredRun[]) => {
      if (!Array.isArray(runs)) return;
      runs.forEach((run, runIndex) => {
        const val = (run.value || "").trim();
        if (run.kind === "math") {
          const check = validateLatexWithKatex(val, false);
          if (!check.ok) {
            issues.push({
              blockIndex,
              runIndex,
              kind: "math_run",
              value: val,
              error: check.error,
              bbox: block.bbox,
            });
          }
        } else if (run.kind === "text") {
          const leaks = detectLeakSignatures(val);
          if (leaks.length > 0) {
            issues.push({
              blockIndex,
              runIndex,
              kind: "text_leak",
              value: val,
              error: `Leak signature in plain text: ${leaks.join(", ")}`,
              bbox: block.bbox,
            });
          }
        }
      });
    };

    if (block.runs) {
      inspectRuns(block.runs);
    }

    if (block.type === "table" && Array.isArray(block.rows)) {
      for (const row of block.rows) {
        if (!Array.isArray(row)) continue;
        for (const cell of row) {
          inspectRuns(cell);
        }
      }
    }

    if (block.type === "question" && Array.isArray(block.options)) {
      for (const opt of block.options) {
        if (opt?.runs) inspectRuns(opt.runs);
      }
    }
  });

  return issues;
}

/**
 * Converts a StructuredPage to readable plain text (for search/fallback/summaries).
 * Preserves Unicode NFC and ZWJ/ZWNJ (U+200C, U+200D) untouched.
 */
export function structuredPageToPlainText(page: StructuredPage): string {
  if (!page || !Array.isArray(page.blocks)) return "";
  const runsToText = (runs?: StructuredRun[]) =>
    (runs || [])
      .map((r) => (r.value || "").trim())
      .filter(Boolean)
      .join(" ");

  const parts: string[] = [];
  if (page.title?.trim()) parts.push(page.title.trim());
  if (page.subtitle?.trim()) parts.push(page.subtitle.trim());
  page.blocks.forEach((b: StructuredBlock) => {
    if (b.type === "figure") {
      parts.push(b.caption ? `[Figure: ${b.caption}]` : "[Figure]");
      return;
    }
    if (b.type === "crop") {
      parts.push("[Handwritten region]");
      return;
    }
    if (b.type === "math") {
      const m = (b.latex || "").trim();
      if (m) parts.push(m);
      return;
    }
    if (b.type === "table") {
      const tbl = (b.rows || [])
        .map((row) => row.map((cell) => runsToText(cell)).join(" | "))
        .join("\n");
      if (tbl) parts.push(tbl);
      return;
    }
    if (b.type === "question") {
      const stem = runsToText(b.runs);
      const num = (b.number || b.label || "").replace(/[.)।]+$/, "").trim();
      const head = [num ? `${num}.` : "", stem, b.sourceTag || ""].filter(Boolean).join(" ").trim();
      const opts = (b.options || [])
        .map((o) => `(${o.label}) ${runsToText(o.runs) || o.text || ""}`.trim())
        .join("  ");
      const q = [head, opts].filter(Boolean).join("\n");
      if (q) parts.push(q);
      return;
    }
    const body = runsToText(b.runs);
    const line = b.label ? `${b.label} ${body}`.trim() : body;
    if (line) parts.push(line);
  });
  return parts.filter(Boolean).join("\n\n");
}

/**
 * Dev-only stage debugger for tracing exact strings through the OCR -> Dexie -> E2EE -> Render path.
 * Active only when NEXT_PUBLIC_OCR_DEBUG="1" or process.env.OCR_DEBUG_PIPELINE="1" in non-production.
 */
export function debugLogOcrStage(stage: string, payload: unknown): void {
  const enabled =
    (typeof process !== "undefined" &&
      process.env?.NODE_ENV !== "production" &&
      (process.env?.OCR_DEBUG_PIPELINE === "1" ||
        process.env?.NEXT_PUBLIC_OCR_DEBUG === "1")) ||
    (typeof window !== "undefined" &&
      (window as unknown as { __FOCENTIA_OCR_DEBUG__?: boolean }).__FOCENTIA_OCR_DEBUG__ === true);
  if (!enabled) return;
  console.debug(`[FocentiaOCRDebug:${stage}]`, payload);
}
