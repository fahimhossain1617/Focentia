import { GoogleGenAI, Type, type Schema } from "@google/genai";

export type OcrProviderName =
  | "gemini"
  | "openai"
  | "anthropic"
  | "groq"
  | "openrouter"
  | "openai-compatible";

export type OcrBlockType =
  | "title"
  | "heading"
  | "subheading"
  | "paragraph"
  | "definition"
  | "example"
  | "bullet"
  | "numbered"
  | "question"
  | "solution_steps"
  | "equation"
  | "table"
  | "note"
  | "figure"
  | "unreadable";

export interface OcrNormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrSolutionStep {
  text?: string;
  latex?: string;
  eqNumber?: string;
  boxed?: boolean;
}

export interface OcrTypedBlock {
  id: string;
  type: OcrBlockType;
  text?: string;
  term?: string;
  numberLabel?: string;
  eqNumber?: string;
  boxed?: boolean;
  steps?: OcrSolutionStep[];
  headers?: string[];
  rows?: string[][];
  label?: string;
  box?: OcrNormalizedBox;
}

export interface OcrDiagramBox {
  label?: string;
  box: OcrNormalizedBox;
}

export interface OcrExtractResult {
  blocks: OcrTypedBlock[];
  text: string;
  diagrams: OcrDiagramBox[];
  provider: OcrProviderName;
  model: string;
  pass2Added: number;
}

export interface DiagramRedrawResult {
  svg: string;
  provider: OcrProviderName;
  model: string;
}

export class OcrAdapterError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 500, code = "OCR_ERROR") {
    super(message);
    this.name = "OcrAdapterError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface ResolvedOcrConfig {
  apiKey: string;
  provider: OcrProviderName;
  model: string;
  baseUrl?: string;
  source: "primary_ocr" | "gemini_fallback";
}

const OCR_PRIMARY_KEY_VARS = [
  "OCR_API_KEY",
  "STUDY_PAGES_OCR_API_KEY",
  "OCR_GEMINI_API_KEY",
] as const;

const GEMINI_FALLBACK_KEY_VARS = [
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
] as const;

const SERVER_REQUEST_TIMEOUT_MS = 45_000;
const MAX_PROVIDER_ATTEMPTS = 3;

function readFirstEnv(names: readonly string[], env: Record<string, string | undefined> = process.env): string {
  for (const name of names) {
    const val = (env[name] || "").trim();
    if (val) return val;
  }
  return "";
}

function detectProviderFromKey(apiKey: string): OcrProviderName {
  if (apiKey.startsWith("sk-ant-")) return "anthropic";
  if (apiKey.startsWith("gsk_")) return "groq";
  if (apiKey.startsWith("sk-or-")) return "openrouter";
  if (apiKey.startsWith("sk-")) return "openai";
  return "gemini";
}

function defaultModelForProvider(provider: OcrProviderName): string {
  switch (provider) {
    case "gemini":
      return "gemini-2.5-flash";
    case "anthropic":
      return "claude-3-5-sonnet-latest";
    case "groq":
      return "meta-llama/llama-4-scout-17b-16e-instruct";
    case "openrouter":
      return "google/gemini-2.5-flash";
    case "openai":
    case "openai-compatible":
    default:
      return "gpt-4o-mini";
  }
}

/**
 * Resolves ordered OCR provider candidates at request time:
 * 1. Dedicated OCR key (OCR_API_KEY / STUDY_PAGES_OCR_API_KEY / OCR_GEMINI_API_KEY)
 * 2. Automatic Gemini vision fallback (GEMINI_API_KEY / GOOGLE_API_KEY / GOOGLE_GENERATIVE_AI_API_KEY)
 */
export function resolveOcrCandidates(
  env: Record<string, string | undefined> = process.env
): ResolvedOcrConfig[] {
  const candidates: ResolvedOcrConfig[] = [];

  const primaryKey = readFirstEnv(OCR_PRIMARY_KEY_VARS, env);
  if (primaryKey) {
    const rawProvider = (env.OCR_PROVIDER || "").trim().toLowerCase();
    const validProviders: OcrProviderName[] = [
      "gemini",
      "openai",
      "anthropic",
      "groq",
      "openrouter",
      "openai-compatible",
    ];
    const provider: OcrProviderName = validProviders.includes(rawProvider as OcrProviderName)
      ? (rawProvider as OcrProviderName)
      : detectProviderFromKey(primaryKey);

    const model = (env.OCR_MODEL || "").trim() || defaultModelForProvider(provider);
    const baseUrl = (env.OCR_BASE_URL || "").trim() || undefined;
    candidates.push({
      apiKey: primaryKey,
      provider,
      model,
      baseUrl,
      source: "primary_ocr",
    });
  }

  const fallbackKey = readFirstEnv(GEMINI_FALLBACK_KEY_VARS, env);
  if (fallbackKey) {
    const fallbackModel =
      (env.OCR_FALLBACK_MODEL || "").trim() ||
      (env.GEMINI_MODEL || "").trim() ||
      defaultModelForProvider("gemini");
    const isDuplicate = candidates.some(
      (c) => c.provider === "gemini" && c.apiKey === fallbackKey && c.model === fallbackModel
    );
    if (!isDuplicate) {
      candidates.push({
        apiKey: fallbackKey,
        provider: "gemini",
        model: fallbackModel,
        source: "gemini_fallback",
      });
    }
  }

  return candidates;
}

export function isRetryableOcrStatus(status: number): boolean {
  if (status === 400 || status === 401 || status === 403 || status === 413) return false;
  return status === 0 || status === 408 || status === 429 || (status >= 500 && status < 600);
}

export function computeBackoffDelayMs(attempt: number, baseMs = 600, maxMs = 4000, rand = Math.random): number {
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt - 1)));
  const jitter = exp * 0.25 * (rand() * 2 - 1);
  return Math.max(150, Math.round(exp + jitter));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new OcrAdapterError("Conversion timed out. Please try again.", 504, "OCR_TIMEOUT"));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const SOLUTION_STEP_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    text: { type: Type.STRING },
    latex: { type: Type.STRING },
    eqNumber: { type: Type.STRING },
    boxed: { type: Type.BOOLEAN },
  },
};

const BLOCK_ITEM_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    type: {
      type: Type.STRING,
      enum: [
        "title",
        "heading",
        "subheading",
        "paragraph",
        "definition",
        "example",
        "bullet",
        "numbered",
        "question",
        "solution_steps",
        "equation",
        "table",
        "note",
        "figure",
        "unreadable",
      ],
    },
    text: { type: Type.STRING },
    term: { type: Type.STRING },
    numberLabel: { type: Type.STRING },
    eqNumber: { type: Type.STRING },
    boxed: { type: Type.BOOLEAN },
    steps: {
      type: Type.ARRAY,
      items: SOLUTION_STEP_SCHEMA,
    },
    headers: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    rows: {
      type: Type.ARRAY,
      items: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
      },
    },
    label: { type: Type.STRING },
    box: {
      type: Type.OBJECT,
      properties: {
        x: { type: Type.NUMBER },
        y: { type: Type.NUMBER },
        width: { type: Type.NUMBER },
        height: { type: Type.NUMBER },
      },
      required: ["x", "y", "width", "height"],
    },
  },
  required: ["type"],
};

const PASS1_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    blocks: {
      type: Type.ARRAY,
      items: BLOCK_ITEM_SCHEMA,
    },
  },
  required: ["blocks"],
};

const PASS2_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    missingBlocks: {
      type: Type.ARRAY,
      items: BLOCK_ITEM_SCHEMA,
    },
  },
  required: ["missingBlocks"],
};

function buildPass1Prompt(langHint: "bn" | "en" | "auto"): string {
  return [
    "You are a precision academic OCR and LaTeX typesetter converting a handwritten or printed study notebook page into clean structured JSON.",
    "The page may contain Bangla (বাংলা), English, mixed Bangla+English, mathematics, equations, tables, and hand-drawn diagrams/figures.",
    `Language hint: ${langHint}.`,
    "",
    "STRICT VERBATIM & ZERO-DUPLICATION RULES:",
    "1. Transcribe EXACTLY what is written in the image from top to bottom in exact reading order.",
    "2. NEVER invent, NEVER add extra content, NEVER omit lines, and NEVER repeat or duplicate any question, equation, or solution step.",
    "3. Every line or block in the image must appear ONCE AND ONLY ONCE in the output.",
    "4. If handwriting is slightly unclear, infer the most likely intended word/symbol from context without fabricating new topics. If genuinely unreadable, emit type='unreadable' with text='[unclear]'.",
    "5. Preserve Bangla conjuncts accurately in standard Unicode Bengali script (e.g., ক্ষ, ন্ত্র, স্ত্রী, কর্ম).",
    "",
    "STRICT MATH & LATEX RULES:",
    "6. NEVER output extra backslashes or escape garbage (such as '\\\\\\', '\\\\\\\\', or double-escaped '\\('). Use single clean LaTeX commands only (e.g., \\sin, \\cos, \\frac{a}{b}, \\sqrt{x}).",
    "7. Inside prose ('paragraph', 'definition', 'example', 'question', 'bullet', 'numbered', 'note', or 'solution_steps' step.text): wrap EVERY mathematical expression cleanly in \\(...\\), e.g., 'if \\(f(-x) = f(x)\\)' or '\\(f(x) = x^2 + \\sin^2 x + x^4\\)'. NEVER leave raw '^', '_', or '\\sin' outside \\(...\\), and NEVER nest \\(...\\) inside \\(...\\).",
    "8. In 'equation' blocks and 'solution_steps' step.latex: output PURE LaTeX ONLY — NO outer '$', '$$', '\\(', '\\)', '\\[', or '\\]'.",
    "9. EQUATION NUMBERS: If an equation has a reference number on the right (like ①, (1), (2), ---(1)), put '(1)' in the 'eqNumber' field and DO NOT include '---(1)', '--(1)', or '(1)' inside the LaTeX string or as a separate text line.",
    "10. BOXED ANSWERS: If an equation or final expression has a rectangle/box drawn around it, set 'boxed': true on that step or equation (or wrap only the boxed part in \\boxed{...}).",
    "11. Wrap key terms in **bold** (e.g., **Even function**, **Odd function**). Separate definitions ('definition' with 'term' and 'text') and examples ('example' with 'term' like 'Ex:' and each item on its own line separated by \\n).",
    "12. For multi-step math solutions (Given, Replacing x by (-x), derivation steps, final conclusion), use ONE 'solution_steps' block with an ordered 'steps' array. Do NOT repeat the question or solution again after it.",
    "",
    "BLOCK TYPES:",
    "   - 'title': Main page/chapter title (keep concise on one line, e.g. 'Math Function').",
    "   - 'heading': Major section heading.",
    "   - 'subheading': Sub-section heading.",
    "   - 'definition': Key definition with 'term' (e.g. 'Even function') and 'text'.",
    "   - 'example': Worked or quick example with 'term' (e.g. 'Ex:') and 'text' (each item on its own line separated by \\n).",
    "   - 'paragraph': Explanatory prose with \\(...\\) for inline math and **...** for key terms.",
    "   - 'bullet': Natural bulleted list item (omit bullet symbol).",
    "   - 'numbered': Natural numbered item ('numberLabel' + 'text').",
    "   - 'question': Exercise/problem statement ('numberLabel' like 'Q.' or 'Qn. 1' + 'text'). Put ONLY the label in 'numberLabel' (no stray slashes).",
    "   - 'solution_steps': Multi-step mathematical solution ('steps': [{ text?, latex?, eqNumber?, boxed? }]).",
    "   - 'equation': Standalone display equation (pure LaTeX in 'text' without '$', optional 'eqNumber', optional 'boxed').",
    "   - 'table': Structured table ('headers': [...], 'rows': [[...]]).",
    "   - 'note': Remark, tip, or conclusion callout.",
    "   - 'figure': Hand-drawn diagram, geometric construction, chart, or graph ('label' = concise caption if present + normalized 0..1 'box: { x, y, width, height }' relative to the original image). CRITICAL FIGURE BOUNDING BOX RULES: The box MUST tightly contain the ENTIRE figure including ALL labels, vertex letters (A, B, P1, P2, A1...), arrows, dimension lines, ticks, arcs, and angle markers (e.g. 30°). NEVER clip any part of the drawing or its labels, and NEVER include neighbouring prose/text lines above or below the figure or spiral-binding holes along the page edge. Do NOT try to redraw the figure.",
    "   - 'unreadable': Truly illegible section ('text').",
    "Output strictly valid JSON matching the schema: { \"blocks\": [ ... ] }.",
  ].join("\n");
}

function buildPass2Prompt(pass1Blocks: OcrTypedBlock[]): string {
  const summary = pass1Blocks
    .map((b, i) => {
      if (b.type === "figure") return `${i + 1}. [figure] ${b.label || "diagram"}`;
      if (b.type === "numbered") return `${i + 1}. [${b.numberLabel || "num"}] ${b.text || ""}`;
      return `${i + 1}. [${b.type}] ${b.text || ""}`;
    })
    .join("\n");

  return [
    "You are performing a strict completeness audit on a study page transcription.",
    "Compare the image carefully from top to bottom against the existing transcription below:",
    "--- EXISTING TRANSCRIPTION ---",
    summary || "(empty)",
    "--- END EXISTING TRANSCRIPTION ---",
    "",
    "RULES:",
    "1. List ONLY lines, equations, derivation steps, final answers, or figures that are visibly present in the image but MISSING from the existing transcription above.",
    "2. Do NOT repeat any line or equation already present above.",
    "3. Keep the same block types and rules: pure LaTeX without '$' for 'equation' blocks, \\(...\\) for inline math inside prose, normalized 0..1 box for 'figure' blocks, and 'unreadable' instead of guessing.",
    "4. If the existing transcription is already complete and nothing is missing, return { \"missingBlocks\": [] }.",
  ].join("\n");
}

function buildDiagramRedrawPrompt(): string {
  return [
    "You are redrawing a cropped study diagram into a clean, minimalist black-and-white SVG.",
    "Rules:",
    "1. Preserve the visible geometry, arrows, and labels as faithfully as possible.",
    "2. Do NOT invent labels that are not clearly visible.",
    '3. Output ONLY a single valid, self-contained <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">...</svg> with no script tags, no external URLs, and no markdown fences.',
  ].join("\n");
}

function normalizeHttpError(status: number, fallbackMsg: string): OcrAdapterError {
  if (status === 429) {
    return new OcrAdapterError(
      "Service is busy right now. Please try again in a moment.",
      429,
      "RATE_LIMITED"
    );
  }
  if (status === 401 || status === 403) {
    return new OcrAdapterError(
      "Could not connect to the conversion service right now. Please try again later.",
      502,
      "OCR_AUTH_FAILED"
    );
  }
  if (status === 400 || status === 413) {
    return new OcrAdapterError(
      status === 413
        ? "Image is too large. Please try a smaller page photo."
        : "Invalid page image. Please try another photo.",
      status,
      status === 413 ? "IMAGE_TOO_LARGE" : "INVALID_IMAGE"
    );
  }
  return new OcrAdapterError(
    fallbackMsg,
    status >= 400 && status < 600 ? status : 502,
    "OCR_UPSTREAM_ERROR"
  );
}

const VALID_BLOCK_TYPES = new Set<OcrBlockType>([
  "title",
  "heading",
  "subheading",
  "paragraph",
  "definition",
  "example",
  "bullet",
  "numbered",
  "question",
  "solution_steps",
  "equation",
  "table",
  "note",
  "figure",
  "unreadable",
]);

function stripOuterMathDelimiters(latex: string): string {
  let s = latex.trim();
  if (s.startsWith("$$") && s.endsWith("$$") && s.length > 4) {
    s = s.slice(2, -2).trim();
  } else if (s.startsWith("$") && s.endsWith("$") && s.length > 2) {
    s = s.slice(1, -1).trim();
  } else if (s.startsWith("\\[") && s.endsWith("\\]") && s.length > 4) {
    s = s.slice(2, -2).trim();
  } else if (s.startsWith("\\(") && s.endsWith("\\)") && s.length > 4) {
    s = s.slice(2, -2).trim();
  }
  return s;
}

function cleanStrayEscapesInProse(input: string): string {
  if (!input) return "";
  let s = input;
  // Remove runs of 2+ stray backslashes before spaces, letters, digits, or end-of-line
  // (preserves valid LaTeX commands like \sin, \frac, \(, \), \[, \])
  s = s.replace(/\\{2,}(?=[\sA-Za-z0-9()[\]{},.;:!?-]|$)/g, (match, offset, full) => {
    const nextChar = full[offset + match.length] || "";
    // Keep single backslash if it precedes a LaTeX command or delimiter
    if (/^[a-zA-Z()[\]{}]$/.test(nextChar)) {
      return "\\";
    }
    return " ";
  });
  // Clean "Qn. 1 \\\\\" or "Q. \\\\" label garbage
  s = s.replace(/\b(Qn?\.?\s*\d*)\s*\\+\s*/gi, "$1 ");
  // Remove stray isolated backslashes surrounded by spaces
  s = s.replace(/\s+\\\s+/g, " ");
  // Collapse multiple spaces
  s = s.replace(/[ \t]{2,}/g, " ");
  return s.trim();
}

function cleanLabelField(raw: string): string {
  return raw
    .replace(/\\+/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function extractEqNumberFromLatex(
  rawLatex: string,
  existingEqNumber?: string
): { latex: string; eqNumber?: string } {
  let s = stripOuterMathDelimiters(rawLatex || "");
  let eqNum = existingEqNumber ? cleanLabelField(existingEqNumber) : undefined;

  // Strip stray runs of 3+ backslashes (not valid LaTeX linebreaks)
  s = s.replace(/\\{3,}/g, "\\");
  // Convert Unicode superscripts that sometimes leak into LaTeX
  s = s
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/⁴/g, "^4")
    .replace(/⁵/g, "^5");

  // Extract trailing "---(1)", "--(1)", "—(1)", "-(1)", or "\tag{1}"
  const tagMatch = s.match(/\\tag\{([^}]+)\}\s*$/);
  if (tagMatch) {
    if (!eqNum) eqNum = `(${tagMatch[1].replace(/[()]/g, "").trim()})`;
    s = s.slice(0, tagMatch.index).trim();
  }

  const dashNumMatch = s.match(/(?:\s*[-–—]{1,4}\s*|\s{2,})\((\d+|[ivxIVX]+)\)\s*$/);
  if (dashNumMatch) {
    if (!eqNum) eqNum = `(${dashNumMatch[1]})`;
    s = s.slice(0, dashNumMatch.index).trim();
  }

  // Normalize circled digits ①②③ -> (1)(2)(3)
  if (eqNum) {
    const circledMap: Record<string, string> = {
      "①": "(1)",
      "②": "(2)",
      "③": "(3)",
      "④": "(4)",
      "⑤": "(5)",
    };
    if (circledMap[eqNum]) eqNum = circledMap[eqNum];
    else if (/^\d+$/.test(eqNum)) eqNum = `(${eqNum})`;
  }

  return { latex: s.trim(), eqNumber: eqNum };
}

function normalizeSkeleton(str: string): string {
  return str
    .toLowerCase()
    .replace(/\\[()[\]]/g, "")
    .replace(/\\(?:text|mathrm|mathbf|left|right|quad|qquad|boxed)\b/g, "")
    .replace(/[^a-z0-9\u0980-\u09ff=+-]/g, "");
}

function isNearDuplicateText(a: string, b: string): boolean {
  const sa = normalizeSkeleton(a);
  const sb = normalizeSkeleton(b);
  if (!sa || !sb) return false;
  if (sa === sb) return true;
  if (sa.length >= 14 && sb.length >= 14) {
    const shorter = sa.length <= sb.length ? sa : sb;
    const longer = sa.length <= sb.length ? sb : sa;
    if (longer.includes(shorter) && shorter.length / longer.length >= 0.72) {
      return true;
    }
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
    if (union > 0 && inter / union >= 0.72) {
      return true;
    }
  }
  return false;
}

function blockSkeleton(b: OcrTypedBlock): string {
  if (b.type === "solution_steps") {
    return (b.steps || []).map((s) => `${s.text || ""} ${s.latex || ""}`).join(" ");
  }
  if (b.type === "table") {
    return `${(b.headers || []).join(" ")} ${(b.rows || []).flat().join(" ")}`;
  }
  if (b.type === "figure") {
    return `figure:${b.label || ""}`;
  }
  return `${b.term || ""} ${b.text || ""}`;
}

function deduplicateBlocks(blocks: OcrTypedBlock[]): OcrTypedBlock[] {
  const result: OcrTypedBlock[] = [];
  const seenSkeletons: string[] = [];

  for (const blk of blocks) {
    if (blk.type === "figure") {
      result.push(blk);
      continue;
    }

    const skel = blockSkeleton(blk);
    const norm = normalizeSkeleton(skel);
    if (!norm && blk.type !== "unreadable") continue;

    // Check against recent blocks & all previous blocks of substantial length
    const isDup = seenSkeletons.some((prev) => isNearDuplicateText(prev, skel));
    if (isDup) continue;

    // If a standalone paragraph/question is just a repeat of the first line of an adjacent solution_steps, skip it
    if (blk.type === "solution_steps" && blk.steps) {
      const dedupSteps: OcrSolutionStep[] = [];
      for (const st of blk.steps) {
        const prev = dedupSteps[dedupSteps.length - 1];
        const stSig = `${st.text || ""} ${st.latex || ""}`;
        const prevSig = prev ? `${prev.text || ""} ${prev.latex || ""}` : "";
        if (prev && isNearDuplicateText(prevSig, stSig)) continue;
        // Skip lone "(1)" text-only lines if they are orphaned equation numbers
        if (st.text && !st.latex && /^\(\d+\)$/.test(st.text.trim())) {
          // Attach to previous equation step if it has no eqNumber
          if (prev && prev.latex && !prev.eqNumber) {
            prev.eqNumber = st.text.trim();
          }
          continue;
        }
        dedupSteps.push(st);
      }
      if (dedupSteps.length === 0) continue;
      result.push({ ...blk, steps: dedupSteps });
      seenSkeletons.push(blockSkeleton({ ...blk, steps: dedupSteps }));
      continue;
    }

    result.push(blk);
    if (norm.length >= 8) {
      seenSkeletons.push(skel);
    }
  }

  return result;
}

function sanitizeBlocks(rawList: unknown, idPrefix = "blk"): OcrTypedBlock[] {
  if (!Array.isArray(rawList)) return [];
  const out: OcrTypedBlock[] = [];
  rawList.slice(0, 120).forEach((item, idx) => {
    if (!item || typeof item !== "object") return;
    const obj = item as Record<string, unknown>;
    const rawType = typeof obj.type === "string" ? (obj.type.toLowerCase() as OcrBlockType) : "paragraph";
    const type: OcrBlockType = VALID_BLOCK_TYPES.has(rawType) ? rawType : "paragraph";

    if (type === "figure") {
      const boxObj = obj.box as Record<string, unknown> | undefined;
      const x = Math.max(0, Math.min(0.95, Number(boxObj?.x ?? 0.05)));
      const y = Math.max(0, Math.min(0.95, Number(boxObj?.y ?? 0.2)));
      const w = Math.max(0.05, Math.min(1 - x, Number(boxObj?.width ?? 0.8)));
      const h = Math.max(0.05, Math.min(1 - y, Number(boxObj?.height ?? 0.3)));
      out.push({
        id: `${idPrefix}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        type: "figure",
        label: typeof obj.label === "string" ? cleanStrayEscapesInProse(obj.label).slice(0, 140) : undefined,
        box: { x, y, width: w, height: h },
      });
      return;
    }

    if (type === "solution_steps") {
      const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
      const steps: OcrSolutionStep[] = [];
      for (const s of rawSteps.slice(0, 60)) {
        if (!s || typeof s !== "object") continue;
        const so = s as Record<string, unknown>;
        const sText = typeof so.text === "string" ? cleanStrayEscapesInProse(so.text) : undefined;
        const rawEqNum =
          typeof so.eqNumber === "string" && so.eqNumber.trim()
            ? so.eqNumber.trim().slice(0, 16)
            : undefined;
        const latexExtracted =
          typeof so.latex === "string" && so.latex.trim()
            ? extractEqNumberFromLatex(so.latex, rawEqNum)
            : { latex: "", eqNumber: rawEqNum ? cleanLabelField(rawEqNum) : undefined };
        const sLatex = latexExtracted.latex || undefined;
        const sEqNum = latexExtracted.eqNumber;
        const sBoxed = Boolean(so.boxed);
        if (sText || sLatex) {
          steps.push({ text: sText || undefined, latex: sLatex, eqNumber: sEqNum, boxed: sBoxed });
        }
      }
      if (steps.length > 0) {
        out.push({
          id: `${idPrefix}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          type: "solution_steps",
          steps,
        });
      }
      return;
    }

    if (type === "table") {
      const headers = Array.isArray(obj.headers)
        ? obj.headers.map((h) => cleanStrayEscapesInProse(String(h ?? "")))
        : [];
      const rows = Array.isArray(obj.rows)
        ? obj.rows
            .filter((r): r is unknown[] => Array.isArray(r))
            .map((r) => r.map((c) => cleanStrayEscapesInProse(String(c ?? ""))))
        : [];
      if (headers.length > 0 || rows.length > 0) {
        out.push({
          id: `${idPrefix}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          type: "table",
          headers,
          rows,
        });
      }
      return;
    }

    const rawText = typeof obj.text === "string" ? obj.text.trim() : "";
    const term =
      typeof obj.term === "string" && obj.term.trim()
        ? cleanStrayEscapesInProse(obj.term).slice(0, 120)
        : undefined;
    if (!rawText && !term && type !== "unreadable") return;

    let text = rawText;
    let eqNumber: string | undefined;
    if (type === "equation") {
      const rawEq =
        typeof obj.eqNumber === "string" && obj.eqNumber.trim()
          ? obj.eqNumber.trim().slice(0, 16)
          : undefined;
      const extracted = extractEqNumberFromLatex(rawText, rawEq);
      text = extracted.latex;
      eqNumber = extracted.eqNumber;
    } else {
      text = cleanStrayEscapesInProse(rawText);
    }

    const numberLabel =
      (type === "numbered" || type === "question") && typeof obj.numberLabel === "string"
        ? cleanLabelField(obj.numberLabel).slice(0, 24)
        : undefined;
    const boxed = type === "equation" ? Boolean(obj.boxed) : undefined;

    out.push({
      id: `${idPrefix}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      text: text || (type === "unreadable" ? "[unclear]" : ""),
      term,
      numberLabel,
      eqNumber,
      boxed,
    });
  });
  return deduplicateBlocks(out);
}

function blocksToPlainText(blocks: OcrTypedBlock[]): string {
  return blocks
    .map((b) => {
      if (b.type === "figure") return `[Figure: ${b.label || "Diagram"}]`;
      if (b.type === "unreadable") return `[unclear: ${b.text || "..."}]`;
      if (b.type === "bullet") return `• ${b.text || ""}`;
      if (b.type === "numbered" || b.type === "question")
        return `${b.numberLabel || "1."} ${b.text || ""}`;
      if (b.type === "definition" || b.type === "example")
        return `${b.term ? `${b.term}: ` : ""}${b.text || ""}`;
      if (b.type === "solution_steps" && b.steps) {
        return b.steps
          .map((s) => [s.text, s.latex ? `${s.latex}${s.eqNumber ? ` ${s.eqNumber}` : ""}` : ""].filter(Boolean).join("\n"))
          .filter(Boolean)
          .join("\n");
      }
      if (b.type === "table") {
        const hdr = b.headers?.join(" | ") || "";
        const rows = (b.rows || []).map((r) => r.join(" | ")).join("\n");
        return [hdr, rows].filter(Boolean).join("\n");
      }
      return b.text || "";
    })
    .filter(Boolean)
    .join("\n\n");
}

function blocksToDiagrams(blocks: OcrTypedBlock[]): OcrDiagramBox[] {
  return blocks
    .filter((b): b is OcrTypedBlock & { box: OcrNormalizedBox } => b.type === "figure" && Boolean(b.box))
    .map((b) => ({
      label: b.label,
      box: b.box,
    }));
}

async function callGeminiStructured(params: {
  cfg: ResolvedOcrConfig;
  imageBase64: string;
  mimeType: string;
  prompt: string;
  responseSchema?: Schema;
  maxOutputTokens: number;
  passLabel: string;
}): Promise<string> {
  const { cfg, imageBase64, mimeType, prompt, responseSchema, maxOutputTokens, passLabel } = params;
  const startedAt = Date.now();
  try {
    const ai = new GoogleGenAI({ apiKey: cfg.apiKey });
    const response = await withTimeout(
      ai.models.generateContent({
        model: cfg.model,
        contents: [
          {
            role: "user",
            parts: [
              { inlineData: { mimeType, data: imageBase64 } },
              { text: prompt },
            ],
          },
        ],
        config: {
          temperature: 0,
          maxOutputTokens,
          ...(responseSchema
            ? {
                responseMimeType: "application/json",
                responseSchema,
              }
            : {}),
        },
      }),
      SERVER_REQUEST_TIMEOUT_MS
    );

    const candidate = response.candidates?.[0];
    const finishReason = candidate?.finishReason || "UNKNOWN";
    const usage = response.usageMetadata;
    const text = (response.text || "").trim();

    // Server-side diagnostic log (NEVER logs API key or image bytes)
    console.info("[StudyPagesOCR]", {
      pass: passLabel,
      status: 200,
      model: cfg.model,
      finishReason,
      promptTokens: usage?.promptTokenCount ?? null,
      outputTokens: usage?.candidatesTokenCount ?? null,
      totalTokens: usage?.totalTokenCount ?? null,
      responseChars: text.length,
      durationMs: Date.now() - startedAt,
    });

    return text;
  } catch (err: unknown) {
    if (err instanceof OcrAdapterError) throw err;
    const status = Number((err as { status?: number })?.status || 0);
    const msg = (err as { message?: string })?.message || "OCR provider request failed";
    console.error("[StudyPagesOCR]", {
      pass: passLabel,
      source: cfg.source,
      status: status || 502,
      model: cfg.model,
      error: msg.slice(0, 300),
      durationMs: Date.now() - startedAt,
    });

    if (status === 429 || /429|rate.?limit|quota|resource.?exhausted/i.test(msg)) {
      throw normalizeHttpError(429, msg);
    }
    if (status === 503 || /503|high demand|unavailable/i.test(msg)) {
      throw new OcrAdapterError(
        "Service is temporarily busy. Please try again.",
        503,
        "HIGH_DEMAND"
      );
    }
    if (status === 400 || status === 413) {
      throw normalizeHttpError(status, msg);
    }
    if (status === 401 || status === 403 || /api.?key|permission|unauthenticated/i.test(msg)) {
      throw normalizeHttpError(401, msg);
    }
    throw new OcrAdapterError(
      "Could not process page image right now. Please try again.",
      status >= 500 && status < 600 ? status : 502,
      "OCR_UPSTREAM_ERROR"
    );
  }
}

async function callNonGeminiVision(
  cfg: ResolvedOcrConfig,
  imageBase64: string,
  mimeType: string,
  prompt: string,
  maxOutputTokens: number
): Promise<string> {
  if (cfg.provider === "anthropic") {
    const endpoint = cfg.baseUrl || "https://api.anthropic.com/v1/messages";
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": cfg.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0,
        max_tokens: maxOutputTokens,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: { type: "base64", media_type: mimeType, data: imageBase64 },
              },
              { type: "text", text: prompt },
            ],
          },
        ],
      }),
    });
    if (!res.ok) throw normalizeHttpError(res.status, "OCR provider returned an error.");
    const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
    return (data.content?.find((c) => c.type === "text")?.text || "").trim();
  }

  const defaultEndpoints: Record<string, string> = {
    openai: "https://api.openai.com/v1/chat/completions",
    groq: "https://api.groq.com/openai/v1/chat/completions",
    openrouter: "https://openrouter.ai/api/v1/chat/completions",
    "openai-compatible": "https://api.openai.com/v1/chat/completions",
  };
  const endpoint = cfg.baseUrl || defaultEndpoints[cfg.provider];
  const dataUri = `data:${mimeType};base64,${imageBase64}`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0,
      max_tokens: maxOutputTokens,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: dataUri } },
          ],
        },
      ],
    }),
  });
  if (!res.ok) throw normalizeHttpError(res.status, "OCR provider returned an error.");
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return (data.choices?.[0]?.message?.content || "").trim();
}

function parseJsonSafe(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function normalizeForDedup(b: OcrTypedBlock): string {
  const body =
    b.type === "solution_steps"
      ? (b.steps || []).map((s) => `${s.text || ""}${s.latex || ""}`).join("")
      : b.type === "table"
      ? `${(b.headers || []).join("")}${(b.rows || []).flat().join("")}`
      : `${b.term || ""}${b.text || b.label || ""}`;
  return `${b.type}:${body.replace(/\s+/g, "").toLowerCase()}`;
}

async function runWithProviderFallback<T>(
  actionName: string,
  runner: (cfg: ResolvedOcrConfig, attempt: number) => Promise<T>
): Promise<{ result: T; cfg: ResolvedOcrConfig }> {
  const candidates = resolveOcrCandidates();
  if (candidates.length === 0) {
    console.error("[StudyPagesOCR]", {
      action: actionName,
      code: "OCR_NOT_CONFIGURED",
      detail: "Neither OCR_API_KEY (nor aliases) nor GEMINI_API_KEY (nor aliases) is set.",
    });
    throw new OcrAdapterError(
      "Page conversion is temporarily unavailable. Please try again later.",
      503,
      "OCR_NOT_CONFIGURED"
    );
  }

  let lastErr: unknown = null;

  for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
    const cfg = candidates[cIdx];
    for (let attempt = 1; attempt <= MAX_PROVIDER_ATTEMPTS; attempt++) {
      try {
        const result = await runner(cfg, attempt);
        if (cIdx > 0) {
          console.info("[StudyPagesOCR]", {
            action: actionName,
            fallbackUsed: true,
            source: cfg.source,
            provider: cfg.provider,
            model: cfg.model,
          });
        }
        return { result, cfg };
      } catch (err) {
        lastErr = err;
        const status = err instanceof OcrAdapterError ? err.statusCode : 0;
        const code = err instanceof OcrAdapterError ? err.code : "NETWORK_ERROR";

        // Never retry clear client errors (400, 413) and never fall back on invalid client payload
        if (status === 400 || status === 413) {
          throw err;
        }
        // Auth failure on this provider: do not retry same key, break to next fallback candidate
        if (status === 401 || status === 403 || code === "OCR_AUTH_FAILED") {
          console.warn("[StudyPagesOCR]", {
            action: actionName,
            source: cfg.source,
            provider: cfg.provider,
            code,
            detail: "Auth failed on provider candidate, trying fallback if available.",
          });
          break;
        }

        const retryable = isRetryableOcrStatus(status) || code === "OCR_PARSE_ERROR";
        if (retryable && attempt < MAX_PROVIDER_ATTEMPTS) {
          const delayMs = computeBackoffDelayMs(attempt);
          await sleep(delayMs);
          continue;
        }
        break;
      }
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new OcrAdapterError("Could not convert page right now. Please try again.", 502, "OCR_UPSTREAM_ERROR");
}

export async function extractStudyPageText(params: {
  imageBase64: string;
  mimeType: string;
  langHint?: "bn" | "en" | "auto";
}): Promise<OcrExtractResult> {
  const langHint = params.langHint || "auto";
  const pass1Prompt = buildPass1Prompt(langHint);

  const { result: pass1Blocks, cfg } = await runWithProviderFallback(
    "extract_study_page",
    async (candidateCfg, attempt) => {
      const raw1 =
        candidateCfg.provider === "gemini"
          ? await callGeminiStructured({
              cfg: candidateCfg,
              imageBase64: params.imageBase64,
              mimeType: params.mimeType,
              prompt: pass1Prompt,
              responseSchema: PASS1_RESPONSE_SCHEMA,
              maxOutputTokens: 8192,
              passLabel: `pass1_${candidateCfg.source}_attempt${attempt}`,
            })
          : await withTimeout(
              callNonGeminiVision(
                candidateCfg,
                params.imageBase64,
                params.mimeType,
                pass1Prompt,
                8192
              ),
              SERVER_REQUEST_TIMEOUT_MS
            );

      const parsed1 = parseJsonSafe(raw1);
      if (parsed1 && Array.isArray(parsed1.blocks)) {
        const sanitized = sanitizeBlocks(parsed1.blocks, "p1");
        if (sanitized.length > 0) {
          return sanitized;
        }
      }
      throw new OcrAdapterError("Empty or malformed OCR JSON response.", 502, "OCR_PARSE_ERROR");
    }
  );

  return {
    blocks: pass1Blocks,
    text: blocksToPlainText(pass1Blocks),
    diagrams: blocksToDiagrams(pass1Blocks),
    provider: cfg.provider,
    model: cfg.model,
    pass2Added: 0,
  };
}

function sanitizeSvg(raw: string): string {
  const cleaned = raw
    .replace(/^```(?:svg|xml|html)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const match = cleaned.match(/<svg[\s\S]*<\/svg>/i);
  if (!match) {
    throw new OcrAdapterError("AI did not return a valid SVG diagram.", 502, "INVALID_SVG");
  }

  return match[0]
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
    .replace(/javascript:/gi, "");
}

export async function redrawStudyDiagram(params: {
  imageBase64: string;
  mimeType: string;
}): Promise<DiagramRedrawResult> {
  const prompt = buildDiagramRedrawPrompt();

  const { result: svg, cfg } = await runWithProviderFallback(
    "redraw_diagram",
    async (candidateCfg, attempt) => {
      const raw =
        candidateCfg.provider === "gemini"
          ? await callGeminiStructured({
              cfg: candidateCfg,
              imageBase64: params.imageBase64,
              mimeType: params.mimeType,
              prompt,
              maxOutputTokens: 4096,
              passLabel: `redraw_${candidateCfg.source}_attempt${attempt}`,
            })
          : await withTimeout(
              callNonGeminiVision(candidateCfg, params.imageBase64, params.mimeType, prompt, 4096),
              SERVER_REQUEST_TIMEOUT_MS
            );

      return sanitizeSvg(raw);
    }
  );

  return {
    svg,
    provider: cfg.provider,
    model: cfg.model,
  };
}
