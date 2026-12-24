import { NextRequest, NextResponse } from 'next/server';
import { getClientIp } from '@/lib/server/rateLimiter';
import { resolveGlorySubject } from '@/lib/server/gloryQuotaService';
import { saveGloryFeedback, type GloryVote } from '@/lib/server/gloryFeedbackService';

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

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function POST(req: NextRequest) {
  const corsHeaders = buildCorsHeaders(req);

  let body: { messageId?: unknown; vote?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: corsHeaders }
    );
  }

  const messageId = typeof body?.messageId === 'string' ? body.messageId.trim() : '';
  const rawVote = body?.vote;
  if (!messageId || messageId.length > 128) {
    return NextResponse.json(
      { error: 'Invalid messageId.' },
      { status: 400, headers: corsHeaders }
    );
  }
  if (rawVote !== 'up' && rawVote !== 'down' && rawVote !== null) {
    return NextResponse.json(
      { error: 'vote must be "up", "down", or null.' },
      { status: 400, headers: corsHeaders }
    );
  }

  const subject = await resolveGlorySubject({
    authHeader: req.headers.get('authorization') || undefined,
    guestIdHeader: req.headers.get('x-guest-id') || undefined,
    clientIp: getClientIp(req),
  });

  try {
    const result = await saveGloryFeedback(subject, messageId, rawVote as GloryVote);
    return NextResponse.json(result, { status: 200, headers: corsHeaders });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Could not save feedback.' },
      { status: 500, headers: corsHeaders }
    );
  }
}
