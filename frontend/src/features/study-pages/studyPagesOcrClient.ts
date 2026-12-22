import { resolveApiUrl } from "../../lib/backendUrl";
import { studyPagesService } from "./studyPagesService";
import {
  buildFriendlyOcrError,
  computeClientRetryDelayMs,
  fetchJsonWithSilentRetry,
  isClientRetryableError,
  type OcrClientError,
} from "./studyPagesOcrRetry";
import type { StudyPagesOcrResponse, StudyPagesRedrawResponse } from "./types";

export type { OcrClientError };
export {
  buildFriendlyOcrError,
  computeClientRetryDelayMs,
  fetchJsonWithSilentRetry,
  isClientRetryableError,
};

export async function requestStudyPageOcr(params: {
  imageDataUrl: string;
  lang: "en" | "bn";
  userId?: string | null;
  langHint?: "auto" | "bn" | "en";
}): Promise<StudyPagesOcrResponse> {
  const url = resolveApiUrl("/api/study-pages/ocr");
  const payload = await fetchJsonWithSilentRetry<Partial<StudyPagesOcrResponse>>(
    url,
    {
      mode: "ocr",
      imageBase64: params.imageDataUrl,
      mimeType: "image/jpeg",
      langHint: params.langHint ?? "auto",
    },
    params.lang
  );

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
  const payload = await fetchJsonWithSilentRetry<Partial<StudyPagesRedrawResponse>>(
    url,
    {
      mode: "redraw_diagram",
      imageBase64: params.croppedDataUrl,
      mimeType: "image/jpeg",
    },
    params.lang
  );

  if (!payload.svg) {
    throw {
      code: "REDRAW_ERROR",
      status: 502,
      retryable: true,
      message: buildFriendlyOcrError(502, "REDRAW_ERROR", params.lang),
    } as OcrClientError;
  }

  studyPagesService.incrementLocalAiConversionCount(params.userId, 1);

  return {
    svg: payload.svg,
    provider: payload.provider,
    model: payload.model,
  };
}
