import { GoogleGenAI, MediaResolution, Type, type Schema } from "@google/genai";
import {
  buildLatexRepairUserPrompt,
  OCR_DEFAULT_GEMINI_MODEL,
  PAGE_TRANSCRIPTION_PROMPT_VERSION,
  PAGE_TRANSCRIPTION_SYSTEM_INSTRUCTION,
  PAGE_TRANSCRIPTION_USER_TEXT,
} from "./prompts/pageTranscription";
import {
  debugLogOcrStage,
  sanitizeRecoveredLatex,
  structuredPageToPlainText,
  validateLatexWithKatex,
  validateStructuredPage,
} from "../../features/study-pages/latexValidation";
import type {
  BlockHighlightColor,
  InlineHighlightColor,
  StructuredAlignment,
  StructuredBlock,
  StructuredBlockType,
  StructuredEmphasis,
  StructuredPage,
  StructuredQuestionOption,
  StructuredRun,
  StructuredSpacing,
} from "../../features/study-pages/types";

export type OcrProviderName =
  | "gemini"
  | "openai"
  | "anthropic"
  | "groq"
  | "openrouter"
  | "openai-compatible";

export interface OcrExtractResult {
  page: StructuredPage;
  text: string;
  provider: OcrProviderName;
  model: string;
  promptVersion: string;
  repairedCount: number;
  fallbackCropCount: number;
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

interface ResolvedOcrConfig {
  apiKey: string;
  provider: OcrProviderName;
  model: string;
  baseUrl?: string;
}

const REQUEST_TIMEOUT_MS = 24_000;
const MAX_RETRY_ATTEMPTS = 1;
const MAX_BLOCK_REPAIR_RETRIES = 1;
const MAX_TOTAL_REPAIRS_PER_PAGE = 2;
const OCR_MAX_OUTPUT_TOKENS = 24_576;
const DEPRECATED_MODELS = new Set(["gemini-2.5-flash", "gemini-2.5-flash-lite"]);
const GEMINI_FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
];

let envValidatedOnce = false;

/**
 * Validates OCR environment variables at server startup so missing OCR_API_KEY
 * is surfaced immediately in logs instead of failing mysteriously on first attempt.
 */
export function validateOcrEnvOnStartup(runtimeName: string): { ok: boolean; model: string } {
  const apiKey = (process.env.OCR_API_KEY || "").trim();
  const model = (process.env.OCR_MODEL || "").trim() || OCR_DEFAULT_GEMINI_MODEL;
  if (!envValidatedOnce) {
    envValidatedOnce = true;
    if (!apiKey) {
      console.warn(
        `[StudyPagesOCR:${runtimeName}] WARNING: OCR_API_KEY is missing in environment variables. Study Pages AI conversion will return 503 until configured.`
      );
    } else {
      console.info(
        `[StudyPagesOCR:${runtimeName}] Startup check OK (model=${model}, promptVersion=${PAGE_TRANSCRIPTION_PROMPT_VERSION}).`
      );
    }
  }
  return { ok: Boolean(apiKey), model };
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
      return OCR_DEFAULT_GEMINI_MODEL;
    case "anthropic":
      return "claude-3-5-sonnet-latest";
    case "groq":
      return "meta-llama/llama-4-scout-17b-16e-instruct";
    case "openrouter":
      return `google/${OCR_DEFAULT_GEMINI_MODEL}`;
    case "openai":
    case "openai-compatible":
    default:
      return "gpt-4o-mini";
  }
}

function resolveOcrConfig(): ResolvedOcrConfig {
  // Strictly uses OCR_API_KEY only — NEVER falls back to GEMINI_API_KEY or Glory AI.
  const apiKey = (process.env.OCR_API_KEY || "").trim();
  if (!apiKey) {
    throw new OcrAdapterError(
      "Study Pages OCR service is not configured yet (OCR_API_KEY is missing on the server).",
      503,
      "OCR_NOT_CONFIGURED"
    );
  }

  const rawProvider = (process.env.OCR_PROVIDER || "").trim().toLowerCase();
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
    : rawProvider
    ? detectProviderFromKey(apiKey)
    : "gemini";

  const rawModel = (process.env.OCR_MODEL || "").trim();
  const model =
    rawModel && !DEPRECATED_MODELS.has(rawModel)
      ? rawModel
      : defaultModelForProvider(provider);
  const baseUrl = (process.env.OCR_BASE_URL || "").trim() || undefined;

  return { apiKey, provider, model, baseUrl };
}

export function getGeminiModelCandidates(primaryModel: string): string[] {
  const ordered = [primaryModel, ...GEMINI_FALLBACK_MODELS];
  const candidates = ordered.filter(
    (m) => Boolean(m) && !DEPRECATED_MODELS.has(m)
  );
  return Array.from(new Set(candidates));
}

// ── Appendix B Gemini Structured Output Schema ────────────────────────────────

const RUN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    kind: { type: Type.STRING, enum: ["text", "math"] },
    value: { type: Type.STRING },
    bold: { type: Type.BOOLEAN },
    highlight: { type: Type.STRING, enum: ["none", "blue", "amber"] },
  },
  required: ["kind", "value"],
};

const OPTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    label: { type: Type.STRING },
    runs: {
      type: Type.ARRAY,
      items: RUN_SCHEMA,
    },
    isAnswer: { type: Type.BOOLEAN },
  },
  required: ["label", "runs"],
};

const BLOCK_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    type: {
      type: Type.STRING,
      enum: [
        "title",
        "subtitle",
        "heading",
        "subheading",
        "paragraph",
        "listItem",
        "numbered",
        "bullet",
        "question",
        "definition",
        "keyPoint",
        "math",
        "equation",
        "answerLine",
        "label",
        "caption",
        "note",
        "callout",
        "table",
        "figure",
        "diagram",
        "crop",
      ],
    },
    level: { type: Type.INTEGER },
    term: { type: Type.STRING },
    alignment: { type: Type.STRING, enum: ["left", "center", "right"] },
    indentLevel: { type: Type.INTEGER },
    listMarker: { type: Type.STRING },
    listNumber: { type: Type.INTEGER },
    number: { type: Type.STRING },
    sourceTag: { type: Type.STRING },
    answer: { type: Type.STRING },
    options: {
      type: Type.ARRAY,
      items: OPTION_SCHEMA,
    },
    emphasis: {
      type: Type.OBJECT,
      properties: {
        bold: { type: Type.BOOLEAN },
        underline: { type: Type.BOOLEAN },
      },
    },
    spacingBefore: { type: Type.STRING, enum: ["small", "medium", "large"] },
    spacingAfter: { type: Type.STRING, enum: ["small", "medium", "large"] },
    label: { type: Type.STRING },
    runs: {
      type: Type.ARRAY,
      items: RUN_SCHEMA,
    },
    latex: { type: Type.STRING },
    boxed: { type: Type.BOOLEAN },
    highlight: {
      type: Type.STRING,
      enum: ["none", "yellow", "pink", "blue", "green", "orange", "purple"],
    },
    rows: {
      type: Type.ARRAY,
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.ARRAY,
          items: RUN_SCHEMA,
        },
      },
    },
    bbox: {
      type: Type.ARRAY,
      items: { type: Type.NUMBER },
    },
    caption: { type: Type.STRING },
  },
  required: ["type"],
};

export const PAGE_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    pageLanguage: { type: Type.STRING, enum: ["bn", "en", "mixed"] },
    title: { type: Type.STRING },
    subtitle: { type: Type.STRING },
    blocks: {
      type: Type.ARRAY,
      items: BLOCK_SCHEMA,
    },
  },
  required: ["pageLanguage", "blocks"],
};

const REPAIR_LATEX_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    latex: { type: Type.STRING },
  },
  required: ["latex"],
};

// ── Pure Schema Normalization (ZERO regex over latex or value!) ───────────────

const VALID_TYPES = new Set<StructuredBlockType>([
  "title",
  "subtitle",
  "heading",
  "subheading",
  "paragraph",
  "listItem",
  "numbered",
  "bullet",
  "question",
  "definition",
  "keyPoint",
  "math",
  "equation",
  "answerLine",
  "label",
  "caption",
  "note",
  "callout",
  "table",
  "figure",
  "diagram",
  "crop",
]);

/**
 * Normalizes Bengali prose strictly to Unicode NFC and collapses impossible duplicate
 * vowel signs emitted by OCR (e.g. "আা" -> "আ", "কাা" -> "কা") without altering valid words.
 */
export function normalizeBengaliOcrText(raw: string): string {
  if (!raw) return "";
  return raw
    .normalize("NFC")
    // Independent vowel আ followed by redundant aa-kar া
    .replace(/\u0986\u09BE+/g, "\u0986")
    // Duplicate identical vowel signs (াা, িি, ীী, ুু, ূূ, েে, etc.)
    .replace(/([\u09BE-\u09CC])\1+/g, "$1");
}

/**
 * Strips duplicate leading question/list numbering from the first text run
 * so cases like "1." + "০১. মহানবি..." render cleanly as "1. মহানবি...".
 */
function stripDuplicateLeadingNumber(runs: StructuredRun[], hasExplicitNumber: boolean): StructuredRun[] {
  if (!hasExplicitNumber || runs.length === 0) return runs;
  const first = runs[0];
  if (!first || first.kind !== "text") return runs;
  const cleaned = first.value.replace(/^\s*(?:[0-9০-৯]{1,3}\s*[.)।:-]\s*)+/u, "");
  if (cleaned === first.value) return runs;
  if (!cleaned.trim()) {
    return runs.slice(1);
  }
  return [{ ...first, value: cleaned }, ...runs.slice(1)];
}

function normalizeAnswerLabel(raw: string | undefined): string {
  return (raw || "").trim().replace(/[().,।:]/g, "").toLowerCase();
}

const VALID_ALIGNMENTS = new Set<StructuredAlignment>(["left", "center", "right"]);
const VALID_SPACINGS = new Set<StructuredSpacing>(["small", "medium", "large"]);

const VALID_HIGHLIGHTS = new Set<BlockHighlightColor>([
  "none",
  "yellow",
  "pink",
  "blue",
  "green",
  "orange",
  "purple",
]);

function normalizeBbox(raw: unknown): [number, number, number, number] | undefined {
  if (!Array.isArray(raw) || raw.length !== 4) return undefined;
  const nums = raw.map((v) => Number(v));
  if (nums.some((n) => !Number.isFinite(n))) return undefined;
  const ymin = Math.max(0, Math.min(1000, Math.round(nums[0])));
  const xmin = Math.max(0, Math.min(1000, Math.round(nums[1])));
  const ymax = Math.max(ymin + 1, Math.min(1000, Math.round(nums[2])));
  const xmax = Math.max(xmin + 1, Math.min(1000, Math.round(nums[3])));
  return [ymin, xmin, ymax, xmax];
}

function normalizeRuns(raw: unknown): StructuredRun[] {
  if (!Array.isArray(raw)) return [];
  const out: StructuredRun[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    let kind: "text" | "math" = o.kind === "math" ? "math" : "text";
    if (typeof o.value !== "string") continue;
    // If model tagged plain Bengali text/digits (with no LaTeX commands/braces/caret) as math, keep it as text
    if (kind === "math" && /[\u0980-\u09FF]/.test(o.value) && !/[\\^_{}]/.test(o.value)) {
      kind = "text";
    }
    // STRICT RULE: Preserve Unicode Bengali NFC in prose; recover any JSON-unescaped TeX control chars in math runs.
    const value =
      kind === "math"
        ? sanitizeRecoveredLatex(o.value)
        : normalizeBengaliOcrText(o.value);
    if (!value.trim()) continue;
    const bold = o.bold === true ? true : undefined;
    const rawHl = typeof o.highlight === "string" ? o.highlight.toLowerCase() : "";
    const highlight: InlineHighlightColor | undefined =
      rawHl === "blue" || rawHl === "amber" ? rawHl : undefined;
    out.push({
      kind,
      value,
      ...(bold ? { bold } : {}),
      ...(highlight ? { highlight } : {}),
    });
  }
  return out;
}

export function normalizeStructuredPage(raw: unknown): StructuredPage | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.blocks)) return null;

  const pageLanguage: "bn" | "en" | "mixed" =
    obj.pageLanguage === "bn" || obj.pageLanguage === "en" || obj.pageLanguage === "mixed"
      ? obj.pageLanguage
      : "mixed";

  let topTitle =
    typeof obj.title === "string" && obj.title.trim()
      ? normalizeBengaliOcrText(obj.title.trim())
      : undefined;
  let topSubtitle =
    typeof obj.subtitle === "string" && obj.subtitle.trim()
      ? normalizeBengaliOcrText(obj.subtitle.trim())
      : undefined;

  const blocks: StructuredBlock[] = [];
  obj.blocks.slice(0, 220).forEach((item, idx) => {
    if (!item || typeof item !== "object") return;
    const b = item as Record<string, unknown>;
    const rawType = typeof b.type === "string" ? (b.type as StructuredBlockType) : "paragraph";
    // Normalize alias types onto canonical renderer types while preserving intent
    let type: StructuredBlockType = VALID_TYPES.has(rawType) ? rawType : "paragraph";
    let inferredLevel: 1 | 2 | 3 | undefined;
    if (type === "title") {
      inferredLevel = 1;
    } else if (type === "subheading") {
      inferredLevel = 3;
    } else if (type === "equation") {
      type = "math";
    } else if (type === "diagram") {
      type = "figure";
    } else if (type === "numbered" || type === "bullet") {
      type = "listItem";
    }
    const term =
      typeof b.term === "string" && b.term.trim()
        ? b.term.trim().normalize("NFC")
        : undefined;

    const highlight: BlockHighlightColor =
      typeof b.highlight === "string" && VALID_HIGHLIGHTS.has(b.highlight as BlockHighlightColor)
        ? (b.highlight as BlockHighlightColor)
        : "none";
    const bbox = normalizeBbox(b.bbox);
    const boxed = typeof b.boxed === "boolean" ? b.boxed : undefined;
    const label =
      typeof b.label === "string" && b.label.trim()
        ? b.label.trim().normalize("NFC")
        : undefined;
    const rawAlignment = typeof b.alignment === "string" ? b.alignment.toLowerCase() : "";
    const alignment: StructuredAlignment | undefined = VALID_ALIGNMENTS.has(
      rawAlignment as StructuredAlignment
    )
      ? (rawAlignment as StructuredAlignment)
      : type === "math" || type === "caption"
      ? "center"
      : "left";

    const rawIndent = Number(b.indentLevel);
    const indentLevel =
      Number.isFinite(rawIndent) && rawIndent >= 0
        ? Math.min(4, Math.floor(rawIndent))
        : undefined;

    const listMarker =
      typeof b.listMarker === "string" && b.listMarker.trim()
        ? b.listMarker.trim().normalize("NFC")
        : undefined;
    const rawListNum = Number(b.listNumber);
    const listNumber =
      Number.isFinite(rawListNum) && rawListNum > 0 ? Math.floor(rawListNum) : undefined;

    let emphasis: StructuredEmphasis | undefined;
    if (b.emphasis && typeof b.emphasis === "object") {
      const em = b.emphasis as Record<string, unknown>;
      const bold = typeof em.bold === "boolean" ? em.bold : undefined;
      const underline = typeof em.underline === "boolean" ? em.underline : undefined;
      if (bold !== undefined || underline !== undefined) {
        emphasis = { bold, underline };
      }
    }

    const rawBefore = typeof b.spacingBefore === "string" ? b.spacingBefore.toLowerCase() : "";
    const spacingBefore: StructuredSpacing | undefined = VALID_SPACINGS.has(
      rawBefore as StructuredSpacing
    )
      ? (rawBefore as StructuredSpacing)
      : undefined;

    const rawAfter = typeof b.spacingAfter === "string" ? b.spacingAfter.toLowerCase() : "";
    const spacingAfter: StructuredSpacing | undefined = VALID_SPACINGS.has(
      rawAfter as StructuredSpacing
    )
      ? (rawAfter as StructuredSpacing)
      : undefined;

    const id = `blk_${idx}_${type}`;

    if (type === "math") {
      const latex = typeof b.latex === "string" ? sanitizeRecoveredLatex(b.latex) : "";
      if (!latex) return;
      blocks.push({
        id,
        type: "math",
        latex,
        boxed,
        highlight,
        label,
        bbox,
        alignment,
        spacingBefore,
        spacingAfter,
      });
      return;
    }

    if (type === "figure" || type === "crop") {
      if (!bbox) return;
      const caption =
        type === "figure" && typeof b.caption === "string" && b.caption.trim()
          ? b.caption.trim().normalize("NFC")
          : undefined;
      blocks.push({
        id,
        type,
        bbox,
        caption,
        highlight,
        alignment: alignment || "center",
        spacingBefore,
        spacingAfter,
      });
      return;
    }

    if (type === "table") {
      const rawRows = Array.isArray(b.rows) ? b.rows : [];
      const rows: StructuredRun[][][] = rawRows
        .filter((r): r is unknown[] => Array.isArray(r))
        .map((r) => r.map((cell) => normalizeRuns(cell)));
      if (rows.length === 0) return;
      // Preserve full column count across every row (never drop columns)
      const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
      const paddedRows = rows.map((r) => {
        if (r.length >= maxCols) return r;
        const pad = Array.from({ length: maxCols - r.length }, () => [] as StructuredRun[]);
        return [...r, ...pad];
      });
      blocks.push({
        id,
        type: "table",
        rows: paddedRows,
        highlight,
        boxed,
        bbox,
        alignment,
        spacingBefore,
        spacingAfter,
      });
      return;
    }

    if (type === "question") {
      const rawNum =
        typeof b.number === "string" && b.number.trim()
          ? normalizeBengaliOcrText(b.number.trim()).replace(/[.)।:]+$/u, "").trim()
          : typeof b.label === "string" && b.label.trim()
          ? normalizeBengaliOcrText(b.label.trim()).replace(/[.)।:]+$/u, "").trim()
          : typeof b.listNumber === "number" && b.listNumber > 0
          ? String(b.listNumber)
          : undefined;
      const sourceTag =
        typeof b.sourceTag === "string" && b.sourceTag.trim()
          ? normalizeBengaliOcrText(b.sourceTag.trim())
          : undefined;
      const answer =
        typeof b.answer === "string" && b.answer.trim()
          ? normalizeBengaliOcrText(b.answer.trim()).replace(/[().,।:]/g, "").trim()
          : undefined;
      const answerNorm = normalizeAnswerLabel(answer);

      const rawOptions = Array.isArray(b.options) ? b.options : [];
      const options: StructuredQuestionOption[] = rawOptions
        .filter((opt): opt is Record<string, unknown> => Boolean(opt && typeof opt === "object"))
        .map((opt, optIdx) => {
          const fallbackLabels = ["a", "b", "c", "d", "e"];
          const rawOptLabel =
            typeof opt.label === "string" && opt.label.trim()
              ? normalizeBengaliOcrText(opt.label.trim()).replace(/[().,।:]/g, "").trim()
              : fallbackLabels[optIdx] || String(optIdx + 1);
          const optRuns = Array.isArray(opt.runs)
            ? normalizeRuns(opt.runs)
            : typeof opt.text === "string" && opt.text.trim()
            ? [{ kind: "text" as const, value: normalizeBengaliOcrText(opt.text.trim()) }]
            : [];
          const isAnswer =
            opt.isAnswer === true ||
            (Boolean(answerNorm) && normalizeAnswerLabel(rawOptLabel) === answerNorm);
          return {
            label: rawOptLabel,
            runs: optRuns,
            ...(isAnswer ? { isAnswer: true } : {}),
          };
        })
        .filter((o) => o.runs.length > 0);

      const stemRuns = stripDuplicateLeadingNumber(normalizeRuns(b.runs), Boolean(rawNum));
      if (stemRuns.length === 0 && options.length === 0) return;

      blocks.push({
        id,
        type: "question",
        number: rawNum,
        sourceTag,
        runs: stemRuns,
        options,
        ...(answer ? { answer } : {}),
        alignment: "left",
        spacingBefore,
        spacingAfter,
      });
      return;
    }

    let runs = normalizeRuns(b.runs);
    if (type === "listItem" && (listMarker || label || typeof listNumber === "number")) {
      runs = stripDuplicateLeadingNumber(runs, true);
    }
    if (runs.length === 0 && !label && !listMarker) {
      // Malformed block fallback: safely skip empty block instead of failing the page
      return;
    }

    // Lift standalone title/subtitle blocks into top-level header slots when empty (no duplicate banner)
    if (type === "title" && !topTitle && blocks.length === 0 && runs.length > 0) {
      topTitle = runs.map((r) => r.value).join(" ").trim();
      return;
    }
    if (type === "subtitle" && !topSubtitle && blocks.length === 0 && runs.length > 0) {
      topSubtitle = runs.map((r) => r.value).join(" ").trim();
      return;
    }

    const levelNum = Number(b.level);
    const level: 1 | 2 | 3 | undefined =
      type === "heading"
        ? inferredLevel ??
          (levelNum === 1 || levelNum === 2 || levelNum === 3 ? levelNum : 2)
        : undefined;

    blocks.push({
      id,
      type,
      level,
      term,
      label: label ?? listMarker,
      listMarker: listMarker ?? (type === "listItem" ? label : undefined),
      listNumber,
      indentLevel,
      alignment,
      emphasis,
      spacingBefore,
      spacingAfter,
      runs,
      boxed,
      highlight,
      bbox,
    });
  });

  return {
    pageLanguage,
    ...(topTitle ? { title: topTitle } : {}),
    ...(topSubtitle ? { subtitle: topSubtitle } : {}),
    blocks,
  };
}

// ── Resilient Gemini Caller with Timeout, Exponential Backoff & Jitter ────────

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isRetryableStatus(status: number, msg: string): boolean {
  if (status === 429 || (status >= 500 && status < 600)) return true;
  return /429|500|502|503|504|rate.?limit|quota|resource.?exhausted|high demand|unavailable|timeout|abort/i.test(
    msg
  );
}

function normalizeHttpError(status: number, fallbackMsg: string): OcrAdapterError {
  if (status === 429) {
    return new OcrAdapterError(
      "Too many requests. Try again in a minute.",
      429,
      "RATE_LIMITED"
    );
  }
  if (status === 401 || status === 403) {
    return new OcrAdapterError(
      "OCR API key authentication failed on the server. Please check OCR_API_KEY.",
      502,
      "OCR_AUTH_FAILED"
    );
  }
  return new OcrAdapterError(
    fallbackMsg,
    status >= 400 && status < 600 ? status : 502,
    "OCR_UPSTREAM_ERROR"
  );
}

async function callGeminiWithRetry(params: {
  cfg: ResolvedOcrConfig;
  imageBase64: string;
  mimeType: string;
  systemInstruction?: string;
  userText: string;
  responseSchema?: Schema;
  responseMimeType?: string;
  maxOutputTokens: number;
  thinkingBudget?: number;
  passLabel: string;
  modelOverride?: string;
}): Promise<{ text: string; finishReason: string; modelUsed: string }> {
  const {
    cfg,
    imageBase64,
    mimeType,
    systemInstruction,
    userText,
    responseSchema,
    responseMimeType,
    maxOutputTokens,
    thinkingBudget,
    passLabel,
    modelOverride,
  } = params;

  const ai = new GoogleGenAI({ apiKey: cfg.apiKey });
  const modelsToTry = modelOverride
    ? [modelOverride]
    : getGeminiModelCandidates(cfg.model);
  let lastError: unknown = null;

  for (const activeModel of modelsToTry) {
    for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
      const startedAt = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      try {
        // Only pass thinkingConfig on models that support it; lite models reject thinkingBudget: 0 with 400
        const useThinking =
          typeof thinkingBudget === "number" &&
          thinkingBudget > 0 &&
          !activeModel.includes("lite");
        const response = await ai.models.generateContent({
          model: activeModel,
          contents: [
            {
              role: "user",
              parts: [
                // Image ALWAYS placed BEFORE the text instruction
                { inlineData: { mimeType, data: imageBase64 } },
                { text: userText },
              ],
            },
          ],
          config: {
            abortSignal: controller.signal,
            temperature: 0,
            maxOutputTokens,
            mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
            ...(systemInstruction ? { systemInstruction } : {}),
            ...(useThinking
              ? { thinkingConfig: { thinkingBudget } }
              : {}),
            ...(responseSchema
              ? {
                  responseMimeType: responseMimeType || "application/json",
                  responseSchema,
                }
              : responseMimeType
              ? { responseMimeType }
              : {}),
          },
        });

        clearTimeout(timer);

        const candidate = response.candidates?.[0];
        const finishReason = candidate?.finishReason || "UNKNOWN";
        const usage = response.usageMetadata;
        const text = (response.text || "").trim();

        console.info("[StudyPagesOCR]", {
          pass: passLabel,
          attempt,
          status: 200,
          model: activeModel,
          promptVersion: PAGE_TRANSCRIPTION_PROMPT_VERSION,
          finishReason,
          promptTokens: usage?.promptTokenCount ?? null,
          outputTokens: usage?.candidatesTokenCount ?? null,
          totalTokens: usage?.totalTokenCount ?? null,
          responseChars: text.length,
          durationMs: Date.now() - startedAt,
        });

        if (!text) {
          throw new OcrAdapterError("Empty response from OCR model.", 502, "OCR_EMPTY_RESPONSE");
        }

        return { text, finishReason, modelUsed: activeModel };
      } catch (err: unknown) {
        clearTimeout(timer);
        lastError = err;
        const status = Number((err as { status?: number })?.status || 0);
        const isAbort =
          (err as { name?: string })?.name === "AbortError" ||
          /abort|timeout/i.test((err as { message?: string })?.message || "");
        const msg = (err as { message?: string })?.message || "OCR provider request failed";

        console.error("[StudyPagesOCR]", {
          pass: passLabel,
          attempt,
          status: isAbort ? 504 : status || 502,
          model: activeModel,
          error: msg.slice(0, 300),
          durationMs: Date.now() - startedAt,
        });

        if (isAbort) {
          lastError = new OcrAdapterError("Conversion timed out. Please try again.", 504, "OCR_TIMEOUT");
        }

        if (status === 401 || status === 403 || /api.?key|permission|unauthenticated/i.test(msg)) {
          throw normalizeHttpError(401, msg);
        }

        // Deprecated/missing/invalid-arg model (404/400): switch immediately to next fallback model
        if (status === 404 || status === 400 || /no longer available|not found/i.test(msg)) {
          break;
        }

        if (attempt < MAX_RETRY_ATTEMPTS && (isRetryableStatus(status, msg) || err instanceof OcrAdapterError)) {
          const baseDelay = 700 * Math.pow(2, attempt - 1);
          const jitter = Math.round(Math.random() * 350);
          await sleep(baseDelay + jitter);
          continue;
        }

        // Retries exhausted for this model: try next fallback model if available
        if (activeModel !== modelsToTry[modelsToTry.length - 1] && isRetryableStatus(status, msg)) {
          break;
        }

        if (status === 429 || /429|rate.?limit|quota|resource.?exhausted/i.test(msg)) {
          throw normalizeHttpError(429, msg);
        }
        if (status === 503 || /503|high demand|unavailable/i.test(msg)) {
          throw new OcrAdapterError(
            "Too many requests. Try again in a minute.",
            503,
            "HIGH_DEMAND"
          );
        }
      }
    }
  }

  throw lastError instanceof OcrAdapterError
    ? lastError
    : new OcrAdapterError("Could not process page image right now.", 502, "OCR_UPSTREAM_ERROR");
}

function parseJsonStrict(raw: string): Record<string, unknown> | null {
  let trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    trimmed = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  }
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// ── Self-Heal Validation Loop (Only runs when KaTeX or leak check fails) ──────

async function selfHealStructuredPage(params: {
  cfg: ResolvedOcrConfig;
  imageBase64: string;
  mimeType: string;
  page: StructuredPage;
}): Promise<{ page: StructuredPage; repairedCount: number; fallbackCropCount: number }> {
  const { cfg, imageBase64, mimeType, page } = params;
  const issues = validateStructuredPage(page);
  if (issues.length === 0) {
    return { page, repairedCount: 0, fallbackCropCount: 0 };
  }

  let repairedCount = 0;
  let fallbackCropCount = 0;
  const blocks: StructuredBlock[] = page.blocks.map((b) => ({
    ...b,
    runs: b.runs ? b.runs.map((r) => ({ ...r })) : undefined,
  }));

  // Track failed blocks to avoid repairing the same block more than once per pass
  const processedBlockIndices = new Set<number>();
  let repairAttemptsMade = 0;

  for (const issue of issues) {
    if (repairAttemptsMade >= MAX_TOTAL_REPAIRS_PER_PAGE) break;
    const block = blocks[issue.blockIndex];
    if (!block) continue;

    if (issue.kind === "math_block" || issue.kind === "math_run") {
      const displayMode = issue.kind === "math_block";
      let currentVal = issue.value;
      let currentErr = issue.error;
      let healed = false;

      for (let retry = 1; retry <= MAX_BLOCK_REPAIR_RETRIES; retry++) {
        repairAttemptsMade += 1;
        try {
          const repairRes = await callGeminiWithRetry({
            cfg,
            imageBase64,
            mimeType,
            userText: buildLatexRepairUserPrompt({
              failedLatex: currentVal,
              katexError: currentErr,
              contextKind: issue.kind,
            }),
            responseSchema: REPAIR_LATEX_SCHEMA,
            maxOutputTokens: 1024,
            thinkingBudget: 0,
            passLabel: `repair_blk${issue.blockIndex}_try${retry}`,
            modelOverride: cfg.model,
          });
          const parsed = parseJsonStrict(repairRes.text);
          const candidate = typeof parsed?.latex === "string" ? parsed.latex.trim() : "";
          const check = validateLatexWithKatex(candidate, displayMode);
          if (check.ok) {
            if (issue.kind === "math_block") {
              block.latex = candidate;
            } else if (typeof issue.runIndex === "number" && block.runs?.[issue.runIndex]) {
              block.runs[issue.runIndex].value = candidate;
            }
            repairedCount += 1;
            healed = true;
            break;
          } else {
            currentVal = candidate || currentVal;
            currentErr = check.error;
          }
        } catch {
          break;
        }
      }

      if (!healed && !processedBlockIndices.has(issue.blockIndex)) {
        processedBlockIndices.add(issue.blockIndex);
        if (block.bbox) {
          blocks[issue.blockIndex] = {
            id: block.id,
            type: "crop",
            bbox: block.bbox,
            highlight: block.highlight,
          };
          fallbackCropCount += 1;
        }
      }
    } else if (issue.kind === "text_leak" && !processedBlockIndices.has(issue.blockIndex)) {
      // Plain text run contains raw LaTeX leak -> try repairing as math or fall back to crop
      let healed = false;
      for (let retry = 1; retry <= MAX_BLOCK_REPAIR_RETRIES; retry++) {
        repairAttemptsMade += 1;
        try {
          const repairRes = await callGeminiWithRetry({
            cfg,
            imageBase64,
            mimeType,
            userText: buildLatexRepairUserPrompt({
              failedLatex: issue.value,
              katexError: issue.error,
              contextKind: "text_leak",
            }),
            responseSchema: REPAIR_LATEX_SCHEMA,
            maxOutputTokens: 1024,
            thinkingBudget: 0,
            passLabel: `repair_leak_blk${issue.blockIndex}_try${retry}`,
            modelOverride: cfg.model,
          });
          const parsed = parseJsonStrict(repairRes.text);
          const candidate = typeof parsed?.latex === "string" ? parsed.latex.trim() : "";
          const check = validateLatexWithKatex(candidate, false);
          if (check.ok && typeof issue.runIndex === "number" && block.runs?.[issue.runIndex]) {
            block.runs[issue.runIndex] = { kind: "math", value: candidate };
            repairedCount += 1;
            healed = true;
            break;
          }
        } catch {
          break;
        }
      }

      if (!healed) {
        processedBlockIndices.add(issue.blockIndex);
        if (block.bbox) {
          blocks[issue.blockIndex] = {
            id: block.id,
            type: "crop",
            bbox: block.bbox,
            highlight: block.highlight,
          };
          fallbackCropCount += 1;
        }
      }
    }
  }

  return {
    page: { ...page, blocks },
    repairedCount,
    fallbackCropCount,
  };
}

function plainTextToFallbackStructuredPage(rawText: string): StructuredPage | null {
  const cleaned = (rawText || "")
    .replace(/^```(?:json|text|markdown)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .replace(/\*\*([^*\n]+?)\*\*/g, "$1")
    .normalize("NFC")
    .trim();
  if (!cleaned) return null;

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);

  if (paragraphs.length === 0) return null;

  const isBn = /[\u0980-\u09FF]/.test(cleaned);
  const isEn = /[A-Za-z]/.test(cleaned);
  const pageLanguage: "bn" | "en" | "mixed" = isBn && isEn ? "mixed" : isBn ? "bn" : "en";

  const blocks: StructuredBlock[] = paragraphs.slice(0, 120).map((para, idx) => ({
    id: `fallback_${idx}`,
    type: idx === 0 && para.length < 70 ? "title" : "paragraph",
    alignment: "left",
    runs: [{ kind: "text", value: para }],
  }));

  return { pageLanguage, blocks };
}

export async function extractStudyPageText(params: {
  imageBase64: string;
  mimeType: string;
  langHint?: "bn" | "en" | "auto";
}): Promise<OcrExtractResult> {
  const cfg = resolveOcrConfig();
  const modelCandidates = getGeminiModelCandidates(cfg.model);

  let normalized: StructuredPage | null = null;
  let usedModel = cfg.model;

  // Attempt structured JSON extraction, retrying once on invalid/empty JSON across fallback models
  for (let attempt = 0; attempt < Math.min(2, modelCandidates.length + 1); attempt++) {
    const modelForAttempt =
      attempt === 0
        ? undefined
        : modelCandidates[Math.min(attempt, modelCandidates.length - 1)];
    const callRes = await callGeminiWithRetry({
      cfg,
      imageBase64: params.imageBase64,
      mimeType: params.mimeType,
      systemInstruction: PAGE_TRANSCRIPTION_SYSTEM_INSTRUCTION,
      userText: PAGE_TRANSCRIPTION_USER_TEXT,
      responseSchema: PAGE_RESPONSE_SCHEMA,
      maxOutputTokens: OCR_MAX_OUTPUT_TOKENS,
      thinkingBudget: attempt === 0 ? 256 : 0,
      passLabel: attempt === 0 ? "transcribe_v5" : "transcribe_v5_json_retry",
      modelOverride: modelForAttempt,
    });

    usedModel = callRes.modelUsed;
    debugLogOcrStage("raw_http_response", callRes.text);

    const parsed = parseJsonStrict(callRes.text);
    debugLogOcrStage("after_json_parse", parsed);

    const candidate = normalizeStructuredPage(parsed);
    if (candidate && candidate.blocks.length > 0 && callRes.finishReason !== "MAX_TOKENS") {
      normalized = candidate;
      break;
    }

    // If truncated by MAX_TOKENS on a very dense page, notify caller so client can split into sections
    if (callRes.finishReason === "MAX_TOKENS" && attempt === 1) {
      throw new OcrAdapterError(
        "Page is very dense and needs sectioned conversion.",
        502,
        "OCR_DENSE_TRUNCATED"
      );
    }
  }

  // Fallback to clean plain paragraphs if structured JSON failed both attempts (never expose raw JSON)
  if (!normalized || normalized.blocks.length === 0) {
    try {
      const plainRes = await callGeminiWithRetry({
        cfg,
        imageBase64: params.imageBase64,
        mimeType: params.mimeType,
        userText:
          "Transcribe all text on this page faithfully in reading order as clean plain paragraphs (no JSON, no Markdown symbols, keep exact Bangla Unicode and English). Fix ONLY clear, unmistakable spelling mistakes from sentence context (e.g. 'westeren' -> 'western', 'untiled' -> 'until', obvious Bangla vowel-sign/conjunct typos); keep correct words, variants, names, numbers, and grammar unchanged.",
        responseMimeType: "text/plain",
        maxOutputTokens: OCR_MAX_OUTPUT_TOKENS,
        thinkingBudget: 0,
        passLabel: "transcribe_plain_fallback",
      });
      usedModel = plainRes.modelUsed;
      normalized = plainTextToFallbackStructuredPage(plainRes.text);
    } catch {
      // ignore and throw OCR_PARSE_ERROR below
    }
  }

  if (!normalized || normalized.blocks.length === 0) {
    throw new OcrAdapterError(
      "Could not extract structured content from this page. Please try again.",
      502,
      "OCR_PARSE_ERROR"
    );
  }

  // Validate with KaTeX + leak detector and self-heal only on failures
  const { page, repairedCount, fallbackCropCount } = await selfHealStructuredPage({
    cfg,
    imageBase64: params.imageBase64,
    mimeType: params.mimeType,
    page: normalized,
  });

  debugLogOcrStage("after_validate_and_heal", {
    repairedCount,
    fallbackCropCount,
    blockCount: page.blocks.length,
    page,
  });

  return {
    page,
    text: structuredPageToPlainText(page),
    provider: cfg.provider,
    model: usedModel,
    promptVersion: PAGE_TRANSCRIPTION_PROMPT_VERSION,
    repairedCount,
    fallbackCropCount,
  };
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
  const cfg = resolveOcrConfig();
  const res = await callGeminiWithRetry({
    cfg,
    imageBase64: params.imageBase64,
    mimeType: params.mimeType,
    userText: buildDiagramRedrawPrompt(),
    maxOutputTokens: 4096,
    passLabel: "redraw_diagram",
  });

  return {
    svg: sanitizeSvg(res.text),
    provider: cfg.provider,
    model: res.modelUsed,
  };
}
