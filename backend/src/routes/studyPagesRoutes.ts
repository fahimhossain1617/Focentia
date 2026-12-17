import express from "express";
import { GoogleGenAI, MediaResolution, Type, type Schema } from "@google/genai";

const router = express.Router();

const OCR_DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const PROMPT_VERSION = "2026-12-17.v3";
const REQUEST_TIMEOUT_MS = 75_000;
const MAX_RETRY_ATTEMPTS = 3;
const MAX_IMAGE_BASE64_BYTES = 16 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

const SYSTEM_INSTRUCTION = `ROLE
You are a meticulous transcriptionist of handwritten student notes from Bangladesh
(school, HSC and university level). The page image can contain Bangla (Bengali
script), English, mathematics, chemistry and physics notation, tables, arrows and
hand-drawn figures, often mixed inside one line.

YOUR ONLY JOB
Convert exactly what is written on this ONE page into the structured JSON that the
response schema defines. You are transcribing, not teaching.

HARD RULES
1. Be faithful. Do not solve, simplify, correct, complete, reorder, translate or
   summarize anything. If the student made a mistake, keep the mistake. If a step
   is missing, do not add it. Do not add titles, captions, headings, comments or
   explanations that are not written on the page.
2. Keep the reading order of the page, top to bottom. A note written beside a line
   (for example a bracketed remark at the right side) comes immediately AFTER the
   line it belongs to.
3. Keep every label exactly as written (Q1), Qn.1, (a), (b), 1., (1), circled
   numbers, bullets) in the "label" field.
4. Bangla: write standard Unicode Bengali with the correct conjunct letters. Never
   romanize. Never use legacy ASCII font encodings. Do not translate Bangla to
   English or English to Bangla.
5. English: copy the words exactly as written, including the student's spelling.
6. Mixed lines: split them into runs in reading order. A "text" run holds only
   words (Bangla or English). A "math" run holds only mathematics. NEVER put Bangla
   or English words inside a math run and never use \\text{} .
7. If a word or symbol is truly unreadable, write your best reading followed by
   [?] . Never invent content to fill a gap.
8. Output only what the schema allows. No Markdown, no code fences, no $ or $$ or
   \\( \\) \\[ \\] delimiters anywhere.

MATHEMATICS (LaTeX that KaTeX can render)
- Write bare LaTeX in "math" fields/runs. One expression per math block. For a
  multi-step derivation write one math block per written line; a continuation line
  keeps its leading "=" exactly as written.
- Always brace exponents, subscripts and fraction parts: x^{2}, a_{1},
  \\frac{a}{b}, \\int_{0}^{\\ln 3}, \\sqrt{x+1}, e^{x}.
- Use \\dfrac for stacked fractions in display math. Use function commands:
  \\sin \\cos \\tan \\cot \\sec \\csc \\ln \\log \\lim, and \\sin^{-1} for inverse functions.
- Allowed: \\frac \\dfrac \\sqrt \\int \\sum \\prod \\lim \\infty \\theta \\alpha \\beta \\gamma
  \\pi \\Delta \\times \\cdot \\div \\pm \\mp \\le \\ge \\ne \\approx \\equiv \\to \\rightarrow
  \\Rightarrow \\Leftrightarrow \\therefore \\because \\left( \\right) \\left[ \\right]
  \\left\\{ \\right\\} \\vec \\bar \\hat \\overline \\angle \\parallel \\perp \\triangle
  \\mathrm{...} \\, \\; and ^\\circ for degrees (30^\\circ).
- FORBIDDEN: any \\begin ... \\end environment (aligned, align, array, cases ...),
  the line break \\\\ (with or without [6pt]), \\boxed, \\text, \\textbf, \\color, \\tag,
  \\label, and any delimiter characters. If the student boxed a final answer, set
  "boxed": true on that math block instead of using \\boxed.
- Copy the student's own notation. Do not rewrite 1/2 as \\frac{1}{2} unless it is
  written as a stacked fraction.

CHEMISTRY AND PHYSICS
- Electron configurations, ions and isotopes are math runs: 1s^{2} 2s^{2} 2p^{6},
  \\mathrm{Fe}^{2+}, {}^{35}\\mathrm{X}. Reaction arrows: \\to, \\rightarrow,
  \\rightleftharpoons. Units in \\mathrm{...} only if written that way.

FIGURES AND 2D CONTENT
- For every drawing (geometry construction, graph, circuit, diagram, chemical
  structure) return a block of type "figure" with bbox = [ymin, xmin, ymax, xmax]
  normalized to 0-1000, as TIGHT as possible around the drawing and its labels
  (A, B, P1, angle marks). The box must NOT include handwritten text lines that
  you transcribed separately, ruled margins, the notebook spiral/binding or the page
  edge. Never invent a caption; add a caption only if the student wrote one.
- For two-dimensional handwriting that cannot be faithfully expressed as lines
  (arrows with labels, freehand tables, circuits) return a block of type "crop"
  with a tight bbox instead of guessing.
- Return an approximate bbox for every text block too, same convention.

COLORS
- The text you output is always plain. If a region was visibly highlighted, boxed or
  written in a color (yellow highlighter box, pink title, colored note), set
  "highlight" to yellow, pink, blue, green, orange or purple (else "none") and
  "boxed" to true if a box/border is drawn around it. Transcribe such regions
  with exactly the same accuracy as everything else.

SELF-CHECK BEFORE ANSWERING
- Did I copy every line in order and nothing more?
- Is every math field valid LaTeX without delimiters and without forbidden items?
- Is every figure bbox tight and free of transcribed text?
- Is Bangla real Unicode with correct conjuncts?`;

const RUN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    kind: { type: Type.STRING, enum: ["text", "math"] },
    value: { type: Type.STRING },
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
              "heading",
              "paragraph",
              "listItem",
              "math",
              "note",
              "callout",
              "table",
              "figure",
              "crop",
            ],
          },
          level: { type: Type.INTEGER },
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

    const model = (process.env.OCR_MODEL || "").trim() || OCR_DEFAULT_GEMINI_MODEL;
    const ai = new GoogleGenAI({ apiKey });

    let rawText = "";
    let lastStatus = 502;
    let lastMsg = "Could not process page image right now.";

    for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const response = await ai.models.generateContent({
          model,
          contents: [
            {
              role: "user",
              parts: [
                { inlineData: { mimeType, data: cleanBase64 } },
                { text: "Transcribe this page." },
              ],
            },
          ],
          config: {
            abortSignal: controller.signal,
            temperature: 0,
            maxOutputTokens: 8192,
            mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
            systemInstruction: SYSTEM_INSTRUCTION,
            thinkingConfig: { thinkingBudget: 1536 },
            responseMimeType: "application/json",
            responseSchema: PAGE_RESPONSE_SCHEMA,
          },
        });
        clearTimeout(timer);
        rawText = (response.text || "").trim();
        break;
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
        if (attempt < MAX_RETRY_ATTEMPTS && isRetryable(lastStatus, lastMsg)) {
          await sleep(900 * Math.pow(2, attempt - 1) + Math.round(Math.random() * 450));
          continue;
        }
        return res.status(lastStatus === 429 ? 429 : 502).json({
          code: lastStatus === 429 ? "RATE_LIMITED" : "OCR_UPSTREAM_ERROR",
          error: lastStatus === 429 ? "Too many requests. Try again in a minute." : lastMsg,
        });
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
      model,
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
