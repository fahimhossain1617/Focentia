import { NextRequest, NextResponse } from 'next/server';
import { getClientIp } from '@/lib/server/rateLimiter';
import { checkGloryRateLimit, resolveGlorySubject } from '@/lib/server/gloryQuotaService';
import {
  GlorySpeechError,
  MAX_GLORY_AUDIO_BYTES,
  transcribeGloryAudio,
} from '@/lib/server/glorySpeechService';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_MULTIPART_BYTES = MAX_GLORY_AUDIO_BYTES + 128 * 1024; // 4 MB audio + multipart overhead

const ALLOWED_ORIGINS = new Set([
  'https://focentia.vercel.app',
  'https://focus-forge-fahimhossain1617-7909s-projects.vercel.app',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5000',
]);

function buildCorsHeaders(req: NextRequest): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allowedOrigin = !origin
    ? '*'
    : ALLOWED_ORIGINS.has(origin) || origin.endsWith('.vercel.app')
    ? origin
    : 'https://focentia.vercel.app';

  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-guest-id, x-app-lang',
    'Access-Control-Expose-Headers': 'Retry-After, X-Glory-Model-Ms',
    Vary: 'Origin',
  };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function POST(req: NextRequest) {
  const corsHeaders = buildCorsHeaders(req);
  const isEn = req.headers.get('x-app-lang') === 'en';

  const contentLength = Number.parseInt(req.headers.get('content-length') || '0', 10);
  if (Number.isFinite(contentLength) && contentLength > MAX_MULTIPART_BYTES) {
    return NextResponse.json(
      {
        code: 'AUDIO_TOO_LARGE',
        error: isEn
          ? 'Audio recording exceeds the 4 MB limit.'
          : 'অডিও রেকর্ডিং ৪ MB সীমার বেশি হয়ে গেছে।',
      },
      { status: 413, headers: corsHeaders }
    );
  }

  try {
    const contentType = req.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return NextResponse.json(
        {
          code: 'INVALID_CONTENT_TYPE',
          error: isEn
            ? 'Invalid audio upload format.'
            : 'অডিও আপলোড ফরম্যাটটি সঠিক নয়।',
        },
        { status: 400, headers: corsHeaders }
      );
    }

    const [subject, formData] = await Promise.all([
      resolveGlorySubject({
        authHeader: req.headers.get('authorization') || undefined,
        guestIdHeader: req.headers.get('x-guest-id') || undefined,
        clientIp: getClientIp(req),
      }),
      req.formData(),
    ]);

    const rate = await checkGloryRateLimit(subject.subjectKey);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          code: 'RATE_LIMITED',
          error: isEn
            ? 'Too many voice requests. Please wait a moment.'
            : 'খুব দ্রুত চেষ্টা করছো, একটু পরে আবার বলো।',
        },
        {
          status: 429,
          headers: {
            ...corsHeaders,
            ...(rate.retryAfterSeconds ? { 'Retry-After': String(rate.retryAfterSeconds) } : {}),
          },
        }
      );
    }

    const rawFile = formData.get('file') ?? formData.get('audio');
    if (!(rawFile instanceof File)) {
      return NextResponse.json(
        {
          code: 'AUDIO_MISSING',
          error: isEn
            ? 'No audio file found in upload.'
            : 'কোনো অডিও ফাইল পাওয়া যায়নি।',
        },
        { status: 400, headers: corsHeaders }
      );
    }
    const file = rawFile;

    if (file.size === 0) {
      return NextResponse.json(
        {
          code: 'AUDIO_MISSING',
          error: isEn
            ? 'Audio recording is empty.'
            : 'অডিও রেকর্ডিং খালি।',
        },
        { status: 400, headers: corsHeaders }
      );
    }

    if (file.size > MAX_GLORY_AUDIO_BYTES) {
      return NextResponse.json(
        {
          code: 'AUDIO_TOO_LARGE',
          error: isEn
            ? 'Audio recording exceeds the 4 MB limit.'
            : 'অডিও রেকর্ডিং ৪ MB সীমার বেশি হয়ে গেছে।',
        },
        { status: 413, headers: corsHeaders }
      );
    }

    const durationRaw = formData.get('durationSec');
    const parsedDuration =
      typeof durationRaw === 'string' && durationRaw.trim() !== ''
        ? Number.parseFloat(durationRaw)
        : undefined;
    const durationSec =
      typeof parsedDuration === 'number' && Number.isFinite(parsedDuration) && parsedDuration >= 0
        ? parsedDuration
        : undefined;

    const audioBytes = new Uint8Array(await file.arrayBuffer());
    const result = await transcribeGloryAudio({
      audioBytes,
      mimeType: file.type || undefined,
      fileName: file.name || undefined,
      durationSec,
    });

    return NextResponse.json(
      {
        text: result.text,
        detectedLanguage: result.detectedLanguage,
        isSilence: result.isSilence,
        modelId: result.modelId,
        modelLatencyMs: result.modelLatencyMs,
      },
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store',
          'X-Glory-Model-Ms': String(result.modelLatencyMs),
        },
      }
    );
  } catch (err) {
    if (err instanceof GlorySpeechError) {
      return NextResponse.json(
        {
          code: err.code,
          error: err.localized(isEn),
        },
        { status: err.status, headers: corsHeaders }
      );
    }

    return NextResponse.json(
      {
        code: 'SPEECH_FAILED',
        error: isEn
          ? 'Could not transcribe audio right now. Please try again.'
          : 'এই মুহূর্তে অডিওটি লেখায় রূপান্তর করা যায়নি। আবার চেষ্টা করো।',
      },
      { status: 502, headers: corsHeaders }
    );
  }
}
