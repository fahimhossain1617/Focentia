import { Router, type Request, type Response } from "express";
import {
  extractStudyPageText,
  OcrAdapterError,
  redrawStudyDiagram,
} from "../services/studyPagesOcrService";

const router = Router();

const MAX_IMAGE_BASE64_BYTES = 12 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

// Simple per-IP in-memory rate limit (30 req / 60s, matching Next.js route)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 30) return false;
  entry.count += 1;
  return true;
}

router.post("/ocr", async (req: Request, res: Response) => {
  try {
    const clientIp =
      (typeof req.headers["x-forwarded-for"] === "string"
        ? req.headers["x-forwarded-for"].split(",")[0].trim()
        : "") ||
      req.ip ||
      "unknown";

    if (!checkIpRateLimit(clientIp)) {
      res.status(429).json({
        code: "RATE_LIMITED",
        error: "Service is busy right now. Please try again in a moment.",
      });
      return;
    }

    const body = (req.body || {}) as {
      mode?: "ocr" | "redraw_diagram";
      imageBase64?: string;
      mimeType?: string;
      langHint?: "bn" | "en" | "auto";
    };

    const mode = body.mode === "redraw_diagram" ? "redraw_diagram" : "ocr";
    const rawImage = typeof body.imageBase64 === "string" ? body.imageBase64 : "";
    const cleanBase64 = rawImage.replace(/^data:[^;]+;base64,/, "").trim();

    if (!cleanBase64) {
      res.status(400).json({ code: "INVALID_IMAGE", error: "Image data is required." });
      return;
    }

    if (cleanBase64.length > MAX_IMAGE_BASE64_BYTES) {
      res.status(413).json({
        code: "IMAGE_TOO_LARGE",
        error: "Image is too large. Please try a smaller page photo.",
      });
      return;
    }

    const mimeType =
      typeof body.mimeType === "string" && ALLOWED_MIME_TYPES.has(body.mimeType.toLowerCase())
        ? body.mimeType.toLowerCase() === "image/jpg"
          ? "image/jpeg"
          : body.mimeType.toLowerCase()
        : "image/jpeg";

    if (mode === "redraw_diagram") {
      const result = await redrawStudyDiagram({
        imageBase64: cleanBase64,
        mimeType,
      });
      res.json(result);
      return;
    }

    const langHint =
      body.langHint === "bn" || body.langHint === "en" ? body.langHint : "auto";

    const result = await extractStudyPageText({
      imageBase64: cleanBase64,
      mimeType,
      langHint,
    });
    res.json(result);
  } catch (err: unknown) {
    if (err instanceof OcrAdapterError) {
      console.error("[Express StudyPagesOCR Route]", { status: err.statusCode, code: err.code });
      res.status(err.statusCode).json({ code: err.code, error: err.message });
      return;
    }
    console.error("[Express StudyPagesOCR Route]", {
      status: 500,
      code: "OCR_ERROR",
      message: (err as Error)?.message?.slice(0, 200) || "unknown",
    });
    res.status(500).json({
      code: "OCR_ERROR",
      error: "Could not convert page right now. Please try again.",
    });
  }
});

export default router;
