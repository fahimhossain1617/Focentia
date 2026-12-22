import { NextRequest, NextResponse } from "next/server";
import { checkRateLimitAsync, getClientIp } from "@/lib/server/rateLimiter";
import {
  extractStudyPageText,
  OcrAdapterError,
  redrawStudyDiagram,
  validateOcrEnvOnStartup,
} from "@/lib/server/studyPagesOcrAdapter";

// Validate required OCR environment variables at module startup
validateOcrEnvOnStartup("NextRoute");

export const maxDuration = 60;

const MAX_IMAGE_BASE64_BYTES = 16 * 1024 * 1024; // Supports 2400px JPEG @ 85% quality

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

export async function POST(req: NextRequest) {
  try {
    const clientIp = getClientIp(req);
    const rateCheck = await checkRateLimitAsync(`study_pages_ocr:${clientIp}`, 30, 60000);
    if (!rateCheck.allowed) {
      console.warn("[StudyPagesOCR Route]", { status: 429, code: "RATE_LIMITED" });
      return NextResponse.json(
        {
          code: "RATE_LIMITED",
          error: "Too many requests. Try again in a minute.",
        },
        { status: 429 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      mode?: "ocr" | "redraw_diagram";
      imageBase64?: string;
      mimeType?: string;
      langHint?: "bn" | "en" | "auto";
    };

    const mode = body.mode === "redraw_diagram" ? "redraw_diagram" : "ocr";
    const rawImage = typeof body.imageBase64 === "string" ? body.imageBase64 : "";
    const cleanBase64 = rawImage.replace(/^data:[^;]+;base64,/, "").trim();

    if (!cleanBase64) {
      return NextResponse.json(
        { code: "INVALID_IMAGE", error: "Image data is required." },
        { status: 400 }
      );
    }

    if (cleanBase64.length > MAX_IMAGE_BASE64_BYTES) {
      return NextResponse.json(
        { code: "IMAGE_TOO_LARGE", error: "Image is too large. Please try a smaller page photo." },
        { status: 413 }
      );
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
      return NextResponse.json(result);
    }

    const langHint =
      body.langHint === "bn" || body.langHint === "en" ? body.langHint : "auto";

    const result = await extractStudyPageText({
      imageBase64: cleanBase64,
      mimeType,
      langHint,
    });
    return NextResponse.json(result);
  } catch (err: unknown) {
    if (err instanceof OcrAdapterError) {
      console.error("[StudyPagesOCR Route]", { status: err.statusCode, code: err.code });
      return NextResponse.json(
        { code: err.code, error: err.message },
        { status: err.statusCode }
      );
    }
    console.error("[StudyPagesOCR Route]", {
      status: 500,
      code: "OCR_ERROR",
      message: (err as Error)?.message?.slice(0, 200) || "unknown",
    });
    return NextResponse.json(
      { code: "OCR_ERROR", error: "Could not convert page right now. Please try again." },
      { status: 500 }
    );
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey",
    },
  });
}
