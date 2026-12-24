import express from "express";
import { GoogleGenAI, MediaResolution, Type, type Schema } from "@google/genai";
import { requireAuth } from "../middleware/auth";

const router = express.Router();
router.use(requireAuth);

const OCR_DEFAULT_GEMINI_MODEL = "gemini-3.5-flash";
const GEMINI_FALLBACK_MODELS = [
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-flash-latest",
];
const DEPRECATED_MODELS = new Set(["gemini-2.5-flash", "gemini-2.5-flash-lite"]);
const PROMPT_VERSION = "2026-12-22.v5";
const REQUEST_TIMEOUT_MS = 38_000;
const MAX_RETRY_ATTEMPTS = 1;
const OCR_MAX_OUTPUT_TOKENS = 24_576;
const MAX_IMAGE_BASE64_BYTES = 16 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

const SYSTEM_INSTRUCTION = `ROLE
You are a precision academic transcriptionist and document typesetter for student
study pages (school, HSC, university, question banks, and handwritten notes in
Bangla, English, or mixed Bangla+English with math, chemistry, physics, tables,
MCQs, and diagrams).

YOUR ONLY JOB
Convert the ONE page image into clean, publication-grade structured JSON matching
the response schema.

FAITHFULNESS, SPELLING & ACCURACY RULES
1. Keep the writer's words, language, facts, numbers, and logical order.
   Do NOT add new content, summarise, translate, solve, rewrite grammar, or
   rephrase sentences.
2. SPELLING CORRECTION (ONLY FOR CLEAR SPELLING MISTAKES):
   - Read the whole sentence first, then decide. Fix a word ONLY when it is
     clearly misspelled and the intended word is obvious from the sentence
     context (e.g. "referces" -> "refers", "westeren" -> "western",
     "untiled" -> "until", "werre" -> "were", "Aftere" -> "After", or clear
     Bangla vowel-sign/conjunct typos).
   - NEVER change a word that is already spelled correctly, never replace with
     synonyms, keep British/American/Bangla variants, and never guess names,
     places, dates, numbers, formulas, or technical terms. If unsure, leave as written.
3. JOIN HANDWRITING LINE WRAPS INTO FLOWING SENTENCES. Do NOT preserve arbitrary
   mid-sentence line breaks from handwriting. Start a new paragraph ONLY where
   the meaning, topic, or visual layout clearly begins a new paragraph.
4. READ DIGITS, DATES, AND NAMES CAREFULLY. Double-check the image for every
   date and number. If a word, digit, or symbol is truly unreadable, mark it as
   "[unclear]" instead of inventing it.
5. DETECT HEADINGS & STRUCTURE: identify "title", "heading", "subheading",
   "definition" / "keyPoint" boxes, "bullet" / "numbered" lists, "table", "math",
   and "figure" blocks. If a page has no written title, add ONE short topic heading
   ("title") in the same language from the page's own subject.
6. INLINE BOLD & SELECTIVE HIGHLIGHTING: set "bold": true on text runs for
   important terms, names, and dates; set "highlight": "blue" on 1–3 key phrases
   per section ("amber" for the top point).
7. BANGLA, ENGLISH & READING ORDER: automatically detect Bangla, English, or mixed
   text with zero forced language. Keep standard Unicode Bengali (NFC) with
   accurate conjuncts, vowel signs, Bangla digits, and danda. For two-column
   pages, read full-width header/table first, then entire left column top-to-bottom,
   then entire right column top-to-bottom.
8. NO MARKDOWN OR RAW DELIMITERS: never output Markdown (**, ##) or $ / $$ delimiters.
9. Only include "bbox" on "figure" or "crop" blocks.`;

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

const PAGE_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    pageLanguage: { type: Type.STRING, enum: ["bn", "en", "mixed"] },
    blocks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: {
            type: Type.STRING,
            enum: [
              "title",
              "heading",
              "subheading",
              "paragraph",
              "listItem",
              "numbered",
              "bullet",
              "definition",
              "keyPoint",
              "math",
              "note",
              "callout",
              "table",
              "figure",
              "crop",
            ],
          },
          level: { type: Type.INTEGER },
          term: { type: Type.STRING },
          listMarker: { type: Type.STRING },
          listNumber: { type: Type.INTEGER },
          indentLevel: { type: Type.INTEGER },
          label: { type: Type.STRING },
          runs: { type: Type.ARRAY, items: RUN_SCHEMA },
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
              items: { type: Type.ARRAY, items: RUN_SCHEMA },
            },
          },
          bbox: { type: Type.ARRAY, items: { type: Type.NUMBER } },
          caption: { type: Type.STRING },
        },
        required: ["type"],
      },
    },
  },
  required: ["pageLanguage", "blocks"],
};

export function validateExpressOcrEnvOnStartup(): void {
  const apiKey = (process.env.OCR_API_KEY || "").trim();
  const model = (process.env.OCR_MODEL || "").trim() || OCR_DEFAULT_GEMINI_MODEL;
  if (!apiKey) {
    console.warn(
      "[StudyPagesOCR:Express] WARNING: OCR_API_KEY is missing in environment variables."
    );
  } else {
    console.info(
      `[StudyPagesOCR:Express] Startup check OK (model=${model}, promptVersion=${PROMPT_VERSION}).`
    );
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryable(status: number, msg: string): boolean {
  return (
    status === 429 ||
    (status >= 500 && status < 600) ||
    /429|500|502|503|504|rate.?limit|quota|resource.?exhausted|high demand|unavailable|timeout|abort/i.test(
      msg
    )
  );
}

router.post("/ocr", async (req, res) => {
  try {
    const apiKey = (process.env.OCR_API_KEY || "").trim();
    if (!apiKey) {
      return res.status(503).json({
        code: "OCR_NOT_CONFIGURED",
        error: "Study Pages OCR service is not configured yet (OCR_API_KEY is missing on the server).",
      });
    }

    const body = (req.body || {}) as {
      mode?: "ocr" | "redraw_diagram";
      imageBase64?: string;
      mimeType?: string;
    };

    const rawImage = typeof body.imageBase64 === "string" ? body.imageBase64 : "";
    const cleanBase64 = rawImage.replace(/^data:[^;]+;base64,/, "").trim();
    if (!cleanBase64) {
      return res.status(400).json({ code: "INVALID_IMAGE", error: "Image data is required." });
    }
    if (cleanBase64.length > MAX_IMAGE_BASE64_BYTES) {
      return res.status(400).json({
        code: "IMAGE_TOO_LARGE",
        error: "Image is too large. Please try a smaller page photo.",
      });
    }

    const mimeType =
      typeof body.mimeType === "string" && ALLOWED_MIME_TYPES.has(body.mimeType.toLowerCase())
        ? body.mimeType.toLowerCase() === "image/jpg"
          ? "image/jpeg"
          : body.mimeType.toLowerCase()
        : "image/jpeg";

    const rawEnvModel = (process.env.OCR_MODEL || "").trim();
    const primaryModel =
      rawEnvModel && !DEPRECATED_MODELS.has(rawEnvModel)
        ? rawEnvModel
        : OCR_DEFAULT_GEMINI_MODEL;
    const modelCandidates = Array.from(
      new Set([primaryModel, ...GEMINI_FALLBACK_MODELS].filter((m) => m && !DEPRECATED_MODELS.has(m)))
    );
    const ai = new GoogleGenAI({ apiKey });

    let rawText = "";
    let usedModel = primaryModel;
    let lastStatus = 502;
    let lastMsg = "Could not process page image right now.";

    outer: for (const activeModel of modelCandidates) {
      for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
          const response = await ai.models.generateContent({
            model: activeModel,
            contents: [
              {
                role: "user",
                parts: [
                  { inlineData: { mimeType, data: cleanBase64 } },
                  { text: "Transcribe and format this study page as structured JSON." },
                ],
              },
            ],
            config: {
              abortSignal: controller.signal,
              temperature: 0,
              maxOutputTokens: OCR_MAX_OUTPUT_TOKENS,
              mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
              systemInstruction: SYSTEM_INSTRUCTION,
              thinkingConfig: activeModel.includes("lite") ? undefined : { thinkingBudget: 256 },
              responseMimeType: "application/json",
              responseSchema: PAGE_RESPONSE_SCHEMA,
            },
          });
          clearTimeout(timer);
          const candidateText = (response.text || "").trim();
          const finishReason = response.candidates?.[0]?.finishReason;
          if (!candidateText || finishReason === "MAX_TOKENS") {
            lastMsg = "Incomplete OCR output.";
            if (activeModel !== modelCandidates[modelCandidates.length - 1]) continue outer;
            break;
          }
          rawText = candidateText;
          usedModel = activeModel;
          break outer;
        } catch (err: unknown) {
          clearTimeout(timer);
          lastStatus = Number((err as { status?: number })?.status || 502);
          lastMsg = (err as { message?: string })?.message || lastMsg;
          if (lastStatus === 401 || lastStatus === 403) {
            return res.status(502).json({
              code: "OCR_AUTH_FAILED",
              error: "OCR API key authentication failed on the server.",
            });
          }
          if (lastStatus === 404 || lastStatus === 400 || /no longer available|not found/i.test(lastMsg)) {
            continue outer;
          }
          if (attempt < MAX_RETRY_ATTEMPTS && isRetryable(lastStatus, lastMsg)) {
            await sleep(700 * Math.pow(2, attempt - 1) + Math.round(Math.random() * 350));
            continue;
          }
          if (activeModel !== modelCandidates[modelCandidates.length - 1] && isRetryable(lastStatus, lastMsg)) {
            continue outer;
          }
          return res.status(lastStatus === 429 ? 429 : lastStatus === 503 ? 503 : 502).json({
            code: lastStatus === 429 ? "RATE_LIMITED" : lastStatus === 503 ? "HIGH_DEMAND" : "OCR_UPSTREAM_ERROR",
            error: lastStatus === 429 || lastStatus === 503 ? "Too many requests. Try again in a minute." : lastMsg,
          });
        }
      }
    }

    const parsed = JSON.parse(rawText) as {
      pageLanguage?: "bn" | "en" | "mixed";
      blocks?: Array<Record<string, unknown>>;
    };
    if (!parsed || !Array.isArray(parsed.blocks) || parsed.blocks.length === 0) {
      return res.status(502).json({
        code: "OCR_PARSE_ERROR",
        error: "Could not extract structured content from this page.",
      });
    }

    const page = {
      pageLanguage:
        parsed.pageLanguage === "bn" || parsed.pageLanguage === "en" || parsed.pageLanguage === "mixed"
          ? parsed.pageLanguage
          : "mixed",
      blocks: parsed.blocks.map((b, idx) => ({ id: `blk_${idx}_${String(b.type || "paragraph")}`, ...b })),
    };

    const text = page.blocks
      .map((b: Record<string, unknown>) => {
        if (typeof b.latex === "string") return b.latex.trim();
        if (Array.isArray(b.runs)) {
          return (b.runs as Array<{ value?: string }>)
            .map((r) => (typeof r.value === "string" ? r.value.trim() : ""))
            .filter(Boolean)
            .join(" ");
        }
        return "";
      })
      .filter(Boolean)
      .join("\n\n");

    return res.json({
      page,
      text,
      provider: "gemini",
      model: usedModel,
      promptVersion: PROMPT_VERSION,
      repairedCount: 0,
      fallbackCropCount: 0,
    });
  } catch (err: unknown) {
    console.error("[StudyPagesOCR:Express]", (err as Error)?.message?.slice(0, 200));
    return res.status(500).json({
      code: "OCR_ERROR",
      error: "Could not convert page right now. Please try again.",
    });
  }
});

export default router;
