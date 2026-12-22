import { NextRequest, NextResponse } from "next/server";
import { getClientIp } from "@/lib/server/rateLimiter";
import {
  handleUnifiedTranscription,
  normalizeVoiceMode,
} from "@/lib/server/voiceTranscriptionService";

export const runtime = "nodejs";
export const maxDuration = 35;

const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB (strictly under Vercel's 4.5 MB body limit)

const ALLOWED_ORIGINS = new Set([
  "https://focentia.vercel.app",
  "https://focus-forge-fahimhossain1617-7909s-projects.vercel.app",
  "https://localhost",
  "capacitor://localhost",
  "http://localhost",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5000",
]);

function buildCorsHeaders(req: NextRequest): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const allowedOrigin =
    !origin
      ? "*"
      : ALLOWED_ORIGINS.has(origin) || origin.endsWith(".vercel.app")
      ? origin
      : "https://focentia.vercel.app";

  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-user-id, x-guest-id, x-app-lang",
    "Access-Control-Expose-Headers": "Retry-After",
    Vary: "Origin",
  };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(req),
  });
}

export async function POST(req: NextRequest) {
  const corsHeaders = buildCorsHeaders(req);

  try {
    const contentLengthHeader = req.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(contentLength) && contentLength > MAX_AUDIO_BYTES + 64 * 1024) {
        return NextResponse.json(
          { error: "Audio segment exceeds maximum upload size (4 MB)." },
          { status: 413, headers: corsHeaders }
        );
      }
    }

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return NextResponse.json(
        { error: "Invalid multipart audio upload." },
        { status: 400, headers: corsHeaders }
      );
    }

    const fileEntry = formData.get("file");
    if (!fileEntry || typeof fileEntry === "string") {
      return NextResponse.json(
        { error: "Missing audio file." },
        { status: 400, headers: corsHeaders }
      );
    }

    const modeRaw = formData.get("mode") ?? formData.get("language");
    const mode = normalizeVoiceMode(modeRaw);
    const rawPrompt = formData.get("prompt");
    const prompt =
      typeof rawPrompt === "string" && rawPrompt.trim().length > 0
        ? rawPrompt.trim().slice(-220)
        : undefined;

    const durationRaw = formData.get("durationSec");
    const durationSec =
      typeof durationRaw === "string" && Number.isFinite(Number(durationRaw))
        ? Number(durationRaw)
        : undefined;

    const hasSpeechRaw = formData.get("hasSpeech");
    const hasSpeech = hasSpeechRaw === "1" || hasSpeechRaw === "true";

    const audioBytes = new Uint8Array(await fileEntry.arrayBuffer());
    const result = await handleUnifiedTranscription({
      audioBytes,
      mimeType: fileEntry.type || "audio/webm",
      originalName: "name" in fileEntry ? fileEntry.name : undefined,
      mode,
      prompt,
      durationSec,
      hasSpeech,
      authHeader: req.headers.get("authorization") || undefined,
      userIdHeader: req.headers.get("x-user-id") || undefined,
      guestIdHeader: req.headers.get("x-guest-id") || undefined,
      clientIp: getClientIp(req),
      uiLang: req.headers.get("x-app-lang") || undefined,
    });

    return NextResponse.json(result.body, {
      status: result.status,
      headers: {
        ...corsHeaders,
        ...(result.headers || {}),
      },
    });
  } catch {
    console.error("[Transcribe] Unexpected server error");
    return NextResponse.json(
      { error: "Audio transcription failed." },
      { status: 500, headers: corsHeaders }
    );
  }
}
