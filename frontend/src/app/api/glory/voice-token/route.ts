import { NextRequest, NextResponse } from 'next/server';
import { getClientIp } from '@/lib/server/rateLimiter';
import { resolveGlorySubject } from '@/lib/server/gloryQuotaService';
import { mintGloryVoiceToken } from '@/lib/server/gloryVoiceService';

export const runtime = 'nodejs';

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
    Vary: 'Origin',
  };
}

function mapVoiceError(code: string, isEn: boolean): { status: number; message: string } {
  switch (code) {
    case 'NO_KEY:GEMINI_API_KEY':
      return {
        status: 503,
        message: isEn ? 'Voice server key is not configured.' : 'ভয়েস সার্ভার কী সেট করা নেই।',
      };
    case 'RATE_LIMITED':
      return {
        status: 429,
        message: isEn ? 'Too many voice requests. Wait a moment.' : 'খুব দ্রুত চেষ্টা করছো, একটু পরে আবার দাও।',
      };
    case 'QUOTA_EXHAUSTED':
      return {
        status: 429,
        message: isEn ? 'Daily Glory limit reached.' : 'আজকের গ্লোরি লিমিট শেষ হয়ে গেছে।',
      };
    case 'VOICE_SESSION_ACTIVE':
      return {
        status: 409,
        message: isEn
          ? 'A voice call is already active on your account.'
          : 'তোমার অ্যাকাউন্টে ইতিমধ্যে একটি ভয়েস কল চালু আছে।',
      };
    case 'VOICE_LIMIT_REACHED':
    case 'VOICE_SESSION_LIMIT_REACHED':
      return {
        status: 429,
        message: isEn
          ? 'Daily voice limit reached. You can still use text chat.'
          : 'আজকের ভয়েস ব্যবহারের সীমা শেষ হয়েছে। টেক্সট চ্যাটে কথা বলতে পারো।',
      };
    case 'VOICE_IP_LIMIT_REACHED':
      return {
        status: 429,
        message: isEn
          ? 'Too many voice calls from this network today.'
          : 'এই নেটওয়ার্ক থেকে আজ অনেকবার ভয়েস কল করা হয়েছে।',
      };
    default:
      return {
        status: 500,
        message: isEn ? 'Could not start voice call.' : 'ভয়েস কল শুরু করা যায়নি।',
      };
  }
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function POST(req: NextRequest) {
  const corsHeaders = buildCorsHeaders(req);
  const isEn = req.headers.get('x-app-lang') === 'en';

  const subject = await resolveGlorySubject({
    authHeader: req.headers.get('authorization') || undefined,
    guestIdHeader: req.headers.get('x-guest-id') || undefined,
    clientIp: getClientIp(req),
  });

  try {
    const result = await mintGloryVoiceToken(subject);
    return NextResponse.json(result, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: any) {
    const code = err instanceof Error ? err.message : 'EPHEMERAL_TOKEN_FAILED';
    const mapped = mapVoiceError(code, isEn);
    return NextResponse.json(
      { error: mapped.message, code },
      { status: mapped.status, headers: corsHeaders }
    );
  }
}
