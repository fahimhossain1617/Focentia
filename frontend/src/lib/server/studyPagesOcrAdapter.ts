import { GoogleGenAI } from "@google/genai";

export type OcrProviderName =
  | "gemini"
  | "openai"
  | "anthropic"
  | "groq"
  | "openrouter"
  | "openai-compatible";

export interface OcrDiagramBox {
  label?: string;
  box: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export interface OcrExtractResult {
  text: string;
  diagrams: OcrDiagramBox[];
  provider: OcrProviderName;
  model: string;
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
      return "gemini-3.5-flash-lite";
    case "anthropic":
      return "claude-3-5-sonnet-latest";
    case "groq":
      return "meta-llama/llama-4-scout-17b-16e-instruct";
    case "openrouter":
      return "google/gemini-3.5-flash-lite";
    case "openai":
    case "openai-compatible":
    default:
      return "gpt-4o-mini";
  }
}

function resolveOcrConfig(): ResolvedOcrConfig {
  // Strictly uses OCR_API_KEY only — NEVER falls back to GEMINI_API_KEY.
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
  // Default provider is Google Gemini API (for Google AI Studio OCR_API_KEY)
  const provider: OcrProviderName = validProviders.includes(rawProvider as OcrProviderName)
    ? (rawProvider as OcrProviderName)
    : rawProvider
    ? detectProviderFromKey(apiKey)
    : "gemini";

  const model = (process.env.OCR_MODEL || "").trim() || defaultModelForProvider(provider);
  const baseUrl = (process.env.OCR_BASE_URL || "").trim() || undefined;

  return { apiKey, provider, model, baseUrl };
}

function buildOcrPrompt(langHint: "bn" | "en" | "auto"): string {
  const unreadableMarker = langHint === "bn" ? "[অস্পষ্ট]" : "[unreadable]";
  return [
    "You are a precise academic OCR transcriber for handwritten and printed study pages.",
    "The page may contain Bangla (বাংলা), English, mixed Bangla+English, and mathematics.",
    "",
    "STRICT RULES:",
    "1. NEVER invent, guess, or hallucinate missing words or formulas.",
    `2. If any word, symbol, or line is illegible or cut off, write exactly ${unreadableMarker} in its place.`,
    "3. Preserve natural paragraph structure, headings, numbered lists, and bullet points.",
    "4. Preserve Bangla conjuncts accurately in standard Unicode Bengali script (e.g., ক্ষ, ন্ত্র, স্ত্রী, কর্ম).",
    "5. For mathematical equations, write clean readable inline math ($...$) or block math ($$...$$) only when clearly present.",
    "6. If the page contains any drawn figures, geometry diagrams, graphs, circuits, or tables-as-drawings, report their approximate normalized bounding boxes (0.0 to 1.0 relative to full image width/height) in the `diagrams` array.",
    "",
    "Respond ONLY with valid JSON matching this exact schema (no markdown fences):",
    '{ "text": "transcribed page text", "diagrams": [ { "label": "short caption", "box": { "x": 0.1, "y": 0.2, "width": 0.5, "height": 0.3 } } ] }',
  ].join("\n");
}

function buildDiagramRedrawPrompt(): string {
  return [
    "You are redrawing a cropped study diagram into a clean, minimalist black-and-white SVG.",
    "Rules:",
    "1. Preserve the visible geometry, arrows, and labels as faithfully as possible.",
    "2. Do NOT invent labels that are not clearly visible.",
    "3. Output ONLY a single valid, self-contained <svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 400 300\">...</svg> with no script tags, no external URLs, and no markdown fences.",
  ].join("\n");
}

function normalizeHttpError(status: number, fallbackMsg: string): OcrAdapterError {
  if (status === 429) {
    return new OcrAdapterError(
      "The AI text service is busy right now (rate limit reached). Please wait a moment and try again.",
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
  return new OcrAdapterError(fallbackMsg, status >= 400 && status < 600 ? status : 502, "OCR_UPSTREAM_ERROR");
}

async function callVisionProvider(
  cfg: ResolvedOcrConfig,
  imageBase64: string,
  mimeType: string,
  prompt: string
): Promise<string> {
  if (cfg.provider === "gemini") {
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
      });
      return (response.text || "").trim();
    } catch (err: unknown) {
      const status = Number((err as { status?: number })?.status || 0);
      const msg = (err as { message?: string })?.message || "OCR provider request failed";
      if (status === 429 || /429|rate.?limit|quota|resource.?exhausted/i.test(msg)) {
        throw normalizeHttpError(429, msg);
      }
      if (status === 503 || /503|high demand|unavailable/i.test(msg)) {
        throw new OcrAdapterError(
          "The AI text service is experiencing high demand right now. Please wait a moment and try again.",
          503,
          "HIGH_DEMAND"
        );
      }
      if (status === 401 || status === 403 || /api.?key|permission|unauthenticated/i.test(msg)) {
        throw normalizeHttpError(401, msg);
      }
      throw new OcrAdapterError("Could not process page image right now. Please try again.", 502, "OCR_UPSTREAM_ERROR");
    }
  }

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
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: mimeType,
                  data: imageBase64,
                },
              },
              { type: "text", text: prompt },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      throw normalizeHttpError(res.status, "OCR provider returned an error.");
    }
    const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
    const textPart = data.content?.find((c) => c.type === "text")?.text || "";
    return textPart.trim();
  }

  // OpenAI / Groq / OpenRouter / OpenAI-compatible chat completions with vision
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
      temperature: 0.1,
      max_tokens: 4096,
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

  if (!res.ok) {
    throw normalizeHttpError(res.status, "OCR provider returned an error.");
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return (data.choices?.[0]?.message?.content || "").trim();
}

function parseOcrJsonResponse(raw: string): { text: string; diagrams: OcrDiagramBox[] } {
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    const parsed = JSON.parse(cleaned) as {
      text?: unknown;
      diagrams?: Array<{
        label?: unknown;
        box?: { x?: unknown; y?: unknown; width?: unknown; height?: unknown };
      }>;
    };

    const text = typeof parsed.text === "string" ? parsed.text.trim() : "";
    const diagrams: OcrDiagramBox[] = [];
    if (Array.isArray(parsed.diagrams)) {
      for (const item of parsed.diagrams.slice(0, 8)) {
        const b = item?.box;
        if (!b) continue;
        const x = Number(b.x);
        const y = Number(b.y);
        const width = Number(b.width);
        const height = Number(b.height);
        if (
          Number.isFinite(x) &&
          Number.isFinite(y) &&
          Number.isFinite(width) &&
          Number.isFinite(height) &&
          width > 0.04 &&
          height > 0.04
        ) {
          diagrams.push({
            label: typeof item.label === "string" ? item.label.trim().slice(0, 80) : undefined,
            box: {
              x: Math.max(0, Math.min(0.95, x)),
              y: Math.max(0, Math.min(0.95, y)),
              width: Math.max(0.05, Math.min(1, width)),
              height: Math.max(0.05, Math.min(1, height)),
            },
          });
        }
      }
    }

    return { text, diagrams };
  } catch {
    // Fallback if model returned plain text instead of JSON
    return { text: cleaned, diagrams: [] };
  }
}

function sanitizeSvgOutput(raw: string): string {
  const stripped = raw
    .replace(/^```svg\s*/i, "")
    .replace(/^```xml\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const match = stripped.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) {
    throw new OcrAdapterError("AI did not return a valid SVG diagram.", 502, "INVALID_SVG");
  }

  // Strip potentially unsafe script/event-handler attributes
  return match[0]
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

export async function extractStudyPageText(params: {
  imageBase64: string;
  mimeType: string;
  langHint?: "bn" | "en" | "auto";
}): Promise<OcrExtractResult> {
  const cfg = resolveOcrConfig();
  const prompt = buildOcrPrompt(params.langHint || "auto");
  const raw = await callVisionProvider(cfg, params.imageBase64, params.mimeType, prompt);
  const { text, diagrams } = parseOcrJsonResponse(raw);
  return {
    text,
    diagrams,
    provider: cfg.provider,
    model: cfg.model,
  };
}

export async function redrawStudyDiagram(params: {
  imageBase64: string;
  mimeType: string;
}): Promise<DiagramRedrawResult> {
  const cfg = resolveOcrConfig();
  const raw = await callVisionProvider(
    cfg,
    params.imageBase64,
    params.mimeType,
    buildDiagramRedrawPrompt()
  );
  const svg = sanitizeSvgOutput(raw);
  return {
    svg,
    provider: cfg.provider,
    model: cfg.model,
  };
}
