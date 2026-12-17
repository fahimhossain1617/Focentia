import { resolveApiUrl } from "../../lib/backendUrl";
import { studyPagesService } from "./studyPagesService";
import type { StudyPagesOcrResponse, StudyPagesRedrawResponse } from "./types";

export interface OcrClientError {
  code: string;
  message: string;
  status: number;
}

function buildFriendlyError(status: number, code: string, fallback: string, lang: "en" | "bn"): string {
  if (status === 429 || code === "RATE_LIMITED") {
    return lang === "bn"
      ? "অনেক বেশি অনুরোধ হয়েছে। এক মিনিট পর আবার চেষ্টা করুন।"
      : "Too many requests. Try again in a minute.";
  }
  if (status === 503 || code === "OCR_NOT_CONFIGURED") {
    return lang === "bn"
      ? "সার্ভারে এখনো OCR API key সেট করা হয়নি।"
      : "OCR service is not configured on the server yet (OCR_API_KEY missing).";
  }
  return fallback || (lang === "bn" ? "টেক্সট বের করা যায়নি। আবার চেষ্টা করুন।" : "Could not convert page right now.");
}

export async function requestStudyPageOcr(params: {
  imageDataUrl: string;
  lang: "en" | "bn";
  userId?: string | null;
}): Promise<StudyPagesOcrResponse> {
  const url = resolveApiUrl("/api/study-pages/ocr");
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      mode: "ocr",
      imageBase64: params.imageDataUrl,
      mimeType: "image/jpeg",
      langHint: params.lang,
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as Partial<StudyPagesOcrResponse> & {
    error?: string;
    code?: string;
  };

  if (!res.ok) {
    throw {
      code: payload.code || "OCR_ERROR",
      status: res.status,
      message: buildFriendlyError(res.status, payload.code || "", payload.error || "", params.lang),
    } as OcrClientError;
  }

  // Count AI conversions locally only (everything free now, no paywall, no app-side limit)
  studyPagesService.incrementLocalAiConversionCount(params.userId, 1);

  return {
    page: payload.page,
    blocks: Array.isArray(payload.blocks) ? payload.blocks : [],
    text: payload.text || "",
    diagrams: Array.isArray(payload.diagrams) ? payload.diagrams : [],
    provider: payload.provider,
    model: payload.model,
    promptVersion: payload.promptVersion,
    repairedCount: typeof payload.repairedCount === "number" ? payload.repairedCount : 0,
    fallbackCropCount: typeof payload.fallbackCropCount === "number" ? payload.fallbackCropCount : 0,
    pass2Added: typeof payload.pass2Added === "number" ? payload.pass2Added : 0,
  };
}

export async function requestDiagramRedraw(params: {
  croppedDataUrl: string;
  lang: "en" | "bn";
  userId?: string | null;
}): Promise<StudyPagesRedrawResponse> {
  const url = resolveApiUrl("/api/study-pages/ocr");
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      mode: "redraw_diagram",
      imageBase64: params.croppedDataUrl,
      mimeType: "image/jpeg",
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as Partial<StudyPagesRedrawResponse> & {
    error?: string;
    code?: string;
  };

  if (!res.ok || !payload.svg) {
    throw {
      code: payload.code || "REDRAW_ERROR",
      status: res.status,
      message: buildFriendlyError(res.status, payload.code || "", payload.error || "", params.lang),
    } as OcrClientError;
  }

  studyPagesService.incrementLocalAiConversionCount(params.userId, 1);

  return {
    svg: payload.svg,
    provider: payload.provider,
    model: payload.model,
  };
}
