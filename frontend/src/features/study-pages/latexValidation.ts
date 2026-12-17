import katex from "katex";
import type { StructuredBlock, StructuredPage, StructuredRun } from "./types";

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

  return page.blocks
    .map((b: StructuredBlock) => {
      if (b.type === "figure") return b.caption ? `[Figure: ${b.caption}]` : "[Figure]";
      if (b.type === "crop") return "[Handwritten region]";
      if (b.type === "math") return (b.latex || "").trim();
      if (b.type === "table") {
        return (b.rows || [])
          .map((row) => row.map((cell) => runsToText(cell)).join(" | "))
          .join("\n");
      }
      const body = runsToText(b.runs);
      return b.label ? `${b.label} ${body}`.trim() : body;
    })
    .filter(Boolean)
    .join("\n\n");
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
