import { GoogleGenAI, Type, type Schema } from "@google/genai";

export type OcrProviderName =
  | "gemini"
  | "openai"
  | "anthropic"
  | "groq"
  | "openrouter"
  | "openai-compatible";

export type OcrBlockType =
  | "heading"
  | "paragraph"
  | "bullet"
  | "numbered"
  | "equation"
  | "figure"
  | "unreadable";

export interface OcrNormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrTypedBlock {
  id: string;
  type: OcrBlockType;
  text?: string;
  numberLabel?: string;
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

interface ResolvedOcrConfig {
  apiKey: string;
  provider: OcrProviderName;
  model: string;
  baseUrl?: string;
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

  const model = (process.env.OCR_MODEL || "").trim() || defaultModelForProvider(provider);
  const baseUrl = (process.env.OCR_BASE_URL || "").trim() || undefined;

  return { apiKey, provider, model, baseUrl };
}

const BLOCK_ITEM_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    type: {
      type: Type.STRING,
      enum: ["heading", "paragraph", "bullet", "numbered", "equation", "figure", "unreadable"],
    },
    text: { type: Type.STRING },
    numberLabel: { type: Type.STRING },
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
    "You are an expert academic OCR engine transcribing a handwritten or printed study notebook page into structured JSON blocks.",
    "The page may contain Bangla (বাংলা), English, mixed Bangla+English, mathematics, equations, and hand-drawn diagrams/figures.",
    `Language hint: ${langHint}.`,
    "",
    "CRITICAL COMPLETENESS RULES:",
    "1. Transcribe EVERY SINGLE LINE from the very top edge to the very bottom edge of the page in exact visual reading order.",
    "2. NEVER stop early, NEVER summarize, and NEVER skip intermediate math derivation steps (e.g. every '=>' step, final 'Ans', question numbers, etc.).",
    "3. NEVER invent or hallucinate text. If a word, symbol, or line is truly illegible or cut off, emit a block with type='unreadable' and a brief note in 'text'.",
    "4. Preserve Bangla conjuncts accurately in standard Unicode Bengali script (e.g., ক্ষ, ন্ত্র, স্ত্রী, কর্ম).",
    "5. Block types:",
    "   - 'heading': title or section heading.",
    "   - 'paragraph': normal prose line or sentence. If a prose line contains inline math symbols or formulas, wrap ONLY the math expression in \\(...\\) (e.g. 'If \\(g\\) is differentiable at \\(x\\)').",
    "   - 'bullet': bulleted item (omit the bullet symbol itself).",
    "   - 'numbered': numbered item or question (put the label like '1.', 'Q.1', '(1)' in 'numberLabel' and the body in 'text').",
    "   - 'equation': standalone mathematical equation or derivation step. Put PURE LaTeX in 'text' WITHOUT any '$' or '$$' delimiters (e.g. '\\Rightarrow \\frac{1}{2\\sqrt{3x^2 - \\sin^2(4x)}} (6x - 4\\sin(8x))').",
    "   - 'figure': hand-drawn geometry diagram, graph, circuit, or figure. Put a short caption in 'label' and its normalized bounding box (0.0 to 1.0 relative to full image width/height) in 'box: { x, y, width, height }'.",
    "   - 'unreadable': illegible portion with a short explanation in 'text'.",
    "6. Output strictly valid JSON matching the schema: { \"blocks\": [ ... ] }.",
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

const VALID_BLOCK_TYPES = new Set<OcrBlockType>([
  "heading",
  "paragraph",
  "bullet",
  "numbered",
  "equation",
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
        label: typeof obj.label === "string" ? obj.label.trim().slice(0, 140) : undefined,
        box: { x, y, width: w, height: h },
      });
      return;
    }

    const rawText = typeof obj.text === "string" ? obj.text.trim() : "";
    if (!rawText && type !== "unreadable") return;

    const text = type === "equation" ? stripOuterMathDelimiters(rawText) : rawText;
    const numberLabel =
      type === "numbered" && typeof obj.numberLabel === "string"
        ? obj.numberLabel.trim().slice(0, 20)
        : undefined;

    out.push({
      id: `${idPrefix}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      text: text || (type === "unreadable" ? "Unclear handwriting" : ""),
      numberLabel,
    });
  });
  return out;
}

function blocksToPlainText(blocks: OcrTypedBlock[]): string {
  return blocks
    .map((b) => {
      if (b.type === "figure") return `[Figure: ${b.label || "Diagram"}]`;
      if (b.type === "unreadable") return `[Unreadable: ${b.text || "..."}]`;
      if (b.type === "bullet") return `• ${b.text || ""}`;
      if (b.type === "numbered") return `${b.numberLabel || "1."} ${b.text || ""}`;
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
    const response = await ai.models.generateContent({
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
    });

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
    const status = Number((err as { status?: number })?.status || 0);
    const msg = (err as { message?: string })?.message || "OCR provider request failed";
    console.error("[StudyPagesOCR]", {
      pass: passLabel,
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
        "Too many requests. Try again in a minute.",
        503,
        "HIGH_DEMAND"
      );
    }
    if (status === 401 || status === 403 || /api.?key|permission|unauthenticated/i.test(msg)) {
      throw normalizeHttpError(401, msg);
    }
    throw new OcrAdapterError(
      "Could not process page image right now. Please try again.",
      502,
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
  return `${b.type}:${(b.text || b.label || "").replace(/\s+/g, "").toLowerCase()}`;
}

export async function extractStudyPageText(params: {
  imageBase64: string;
  mimeType: string;
  langHint?: "bn" | "en" | "auto";
}): Promise<OcrExtractResult> {
  const cfg = resolveOcrConfig();
  const langHint = params.langHint || "auto";
  const pass1Prompt = buildPass1Prompt(langHint);

  // Pass 1 with 1 automatic retry on transient failure
  let pass1Blocks: OcrTypedBlock[] = [];
  let lastErr: unknown = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const raw1 =
        cfg.provider === "gemini"
          ? await callGeminiStructured({
              cfg,
              imageBase64: params.imageBase64,
              mimeType: params.mimeType,
              prompt: pass1Prompt,
              responseSchema: PASS1_RESPONSE_SCHEMA,
              maxOutputTokens: 8192,
              passLabel: `pass1_attempt${attempt}`,
            })
          : await callNonGeminiVision(cfg, params.imageBase64, params.mimeType, pass1Prompt, 8192);

      const parsed1 = parseJsonSafe(raw1);
      if (parsed1 && Array.isArray(parsed1.blocks)) {
        pass1Blocks = sanitizeBlocks(parsed1.blocks, "p1");
        if (pass1Blocks.length > 0) {
          lastErr = null;
          break;
        }
      }
      lastErr = new OcrAdapterError("Empty or malformed OCR JSON response.", 502, "OCR_PARSE_ERROR");
    } catch (err) {
      lastErr = err;
      if (
        err instanceof OcrAdapterError &&
        (err.code === "RATE_LIMITED" || err.code === "OCR_AUTH_FAILED" || err.code === "OCR_NOT_CONFIGURED")
      ) {
        throw err;
      }
    }
  }

  if (pass1Blocks.length === 0 && lastErr) {
    throw lastErr;
  }

  // Pass 2: Completeness check to catch any missed lines/steps/figures
  let pass2Added = 0;
  try {
    const pass2Prompt = buildPass2Prompt(pass1Blocks);
    const raw2 =
      cfg.provider === "gemini"
        ? await callGeminiStructured({
            cfg,
            imageBase64: params.imageBase64,
            mimeType: params.mimeType,
            prompt: pass2Prompt,
            responseSchema: PASS2_RESPONSE_SCHEMA,
            maxOutputTokens: 4096,
            passLabel: "pass2_completeness",
          })
        : await callNonGeminiVision(cfg, params.imageBase64, params.mimeType, pass2Prompt, 4096);

    const parsed2 = parseJsonSafe(raw2);
    if (parsed2 && Array.isArray(parsed2.missingBlocks)) {
      const missing = sanitizeBlocks(parsed2.missingBlocks, "p2");
      const seen = new Set(pass1Blocks.map(normalizeForDedup));
      for (const blk of missing) {
        const key = normalizeForDedup(blk);
        if (!seen.has(key)) {
          seen.add(key);
          pass1Blocks.push(blk);
          pass2Added += 1;
        }
      }
    }
  } catch (err) {
    // Pass 2 is best-effort completeness audit; never fail a valid Pass 1 result
    console.warn("[StudyPagesOCR] pass2 skipped due to error:", (err as Error)?.message || "unknown");
  }

  return {
    blocks: pass1Blocks,
    text: blocksToPlainText(pass1Blocks),
    diagrams: blocksToDiagrams(pass1Blocks),
    provider: cfg.provider,
    model: cfg.model,
    pass2Added,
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
  const cfg = resolveOcrConfig();
  const prompt = buildDiagramRedrawPrompt();

  const raw =
    cfg.provider === "gemini"
      ? await callGeminiStructured({
          cfg,
          imageBase64: params.imageBase64,
          mimeType: params.mimeType,
          prompt,
          maxOutputTokens: 4096,
          passLabel: "redraw_diagram",
        })
      : await callNonGeminiVision(cfg, params.imageBase64, params.mimeType, prompt, 4096);

  const svg = sanitizeSvg(raw);
  return {
    svg,
    provider: cfg.provider,
    model: cfg.model,
  };
}
