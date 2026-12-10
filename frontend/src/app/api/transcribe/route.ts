import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { checkRateLimitAsync, getClientIp } from "@/lib/server/rateLimiter";

export const runtime = "nodejs";
export const maxDuration = 30;

const GROQ_TRANSCRIPTIONS_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB (strictly under Vercel's 4.5 MB body limit)
const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 60_000;
const UPSTREAM_TIMEOUT_MS = 25_000;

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

function resolveRequesterRateKey(req: NextRequest): string {
  const authHeader = req.headers.get("authorization") || "";
  const userIdHeader = (req.headers.get("x-user-id") || "").trim();

  if (authHeader.startsWith("Bearer ") && authHeader.length > 20) {
    const tokenHash = crypto
      .createHash("sha256")
      .update(authHeader.slice(7).trim())
      .digest("hex")
      .slice(0, 16);
    return `transcribe:tok:${tokenHash}`;
  }

  if (userIdHeader && userIdHeader.length <= 64) {
    return `transcribe:uid:${userIdHeader}`;
  }

  return `transcribe:ip:${getClientIp(req)}`;
}

function normalizeLanguage(raw: unknown): "bn" | "en" | undefined {
  if (typeof raw !== "string") return undefined;
  const val = raw.trim().toLowerCase();
  if (val === "bn" || val === "bn-bd" || val.startsWith("bn-")) return "bn";
  if (val === "en" || val === "en-us" || val.startsWith("en-")) return "en";
  return undefined;
}

function inferFilename(mimeType: string, originalName?: string): string {
  if (originalName && /\.[a-z0-9]{2,5}$/i.test(originalName)) {
    return originalName;
  }
  const lower = (mimeType || "").toLowerCase();
  if (lower.includes("mp4") || lower.includes("m4a")) return "audio.m4a";
  if (lower.includes("ogg")) return "audio.ogg";
  if (lower.includes("wav")) return "audio.wav";
  if (lower.includes("mpeg") || lower.includes("mp3")) return "audio.mp3";
  return "audio.webm";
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
    // 1. Per-user / per-IP rate limit (guest mode supported via IP)
    const rateKey = resolveRequesterRateKey(req);
    const rateCheck = await checkRateLimitAsync(rateKey, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: "Too many transcription requests. Please wait a moment." },
        {
          status: 429,
          headers: {
            ...corsHeaders,
            "Retry-After": String(Math.max(1, rateCheck.retryAfterSeconds)),
          },
        }
      );
    }

    // 2. Check Content-Length upfront before reading body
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

    const apiKey = (process.env.GROQ_API_KEY || "").trim();
    if (!apiKey) {
      return NextResponse.json(
        { error: "Speech transcription service is not configured." },
        { status: 503, headers: corsHeaders }
      );
    }

    // 3. Parse multipart/form-data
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

    const audioSize = fileEntry.size;
    if (audioSize === 0) {
      return NextResponse.json({ text: "" }, { status: 200, headers: corsHeaders });
    }
    if (audioSize > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "Audio segment exceeds maximum upload size (4 MB)." },
        { status: 413, headers: corsHeaders }
      );
    }

    const language = normalizeLanguage(formData.get("language"));
    const rawPrompt = formData.get("prompt");
    const prompt =
      typeof rawPrompt === "string" && rawPrompt.trim().length > 0
        ? rawPrompt.trim().slice(-220)
        : undefined;

    // 4. Build Groq Whisper transcription payload (NEVER translation)
    const mimeType = fileEntry.type || "audio/webm";
    const fileName = inferFilename(mimeType, "name" in fileEntry ? fileEntry.name : undefined);
    const audioBytes = await fileEntry.arrayBuffer();
    const uploadBlob = new Blob([audioBytes], { type: mimeType });

    const groqForm = new FormData();
    groqForm.append("file", uploadBlob, fileName);
    groqForm.append("model", "whisper-large-v3");
    groqForm.append("temperature", "0");
    groqForm.append("response_format", "json");
    if (language) {
      groqForm.append("language", language);
    }
    if (prompt) {
      groqForm.append("prompt", prompt);
    }

    // 5. Call Groq Audio Transcriptions API
    const groqRes = await fetch(GROQ_TRANSCRIPTIONS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: groqForm,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    if (groqRes.status === 429) {
      const retryAfter = groqRes.headers.get("retry-after") || "2";
      return NextResponse.json(
        { error: "Transcription rate limit reached. Please retry shortly." },
        {
          status: 429,
          headers: {
            ...corsHeaders,
            "Retry-After": retryAfter,
          },
        }
      );
    }

    if (!groqRes.ok) {
      // Do not log audio, transcripts, or keys
      console.error(`[Transcribe] Upstream error status=${groqRes.status}`);
      const statusOut = groqRes.status >= 400 && groqRes.status < 500 ? 400 : 502;
      return NextResponse.json(
        { error: "Audio transcription failed." },
        { status: statusOut, headers: corsHeaders }
      );
    }

    const data = (await groqRes.json().catch(() => ({}))) as { text?: string };
    const text = typeof data?.text === "string" ? data.text.trim() : "";

    return NextResponse.json({ text }, { status: 200, headers: corsHeaders });
  } catch (err: unknown) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    if (isTimeout) {
      return NextResponse.json(
        { error: "Transcription request timed out." },
        { status: 504, headers: corsHeaders }
      );
    }
    console.error("[Transcribe] Unexpected server error");
    return NextResponse.json(
      { error: "Audio transcription failed." },
      { status: 500, headers: corsHeaders }
    );
  }
}
