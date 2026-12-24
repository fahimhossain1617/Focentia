import { NextRequest, NextResponse } from 'next/server';
import { getClientIp } from '@/lib/server/rateLimiter';
import { resolveGlorySubject } from '@/lib/server/gloryQuotaService';
import { recordGloryVoiceSeconds } from '@/lib/server/gloryVoiceService';

export const runtime = 'nodejs';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-guest-id, x-app-lang',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  const subject = await resolveGlorySubject({
    authHeader: req.headers.get('authorization') || undefined,
    guestIdHeader: req.headers.get('x-guest-id') || undefined,
    clientIp: getClientIp(req),
  });

  try {
    const body = await req.json().catch(() => ({}));
    const elapsedSeconds = Number(body?.elapsedSeconds || 0);
    const updated = recordGloryVoiceSeconds(subject, elapsedSeconds);
    return NextResponse.json(updated, { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'VOICE_USAGE_FAILED' },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
