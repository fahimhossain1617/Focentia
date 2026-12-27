import { NextRequest, NextResponse } from 'next/server';
import { getClientIp } from '@/lib/server/rateLimiter';
import { getGloryQuotaStatus, getPdfMaxPages, resolveGlorySubject } from '@/lib/server/gloryQuotaService';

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
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, x-guest-id, x-app-lang',
    Vary: 'Origin',
  };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function GET(req: NextRequest) {
  const corsHeaders = buildCorsHeaders(req);
  const subject = await resolveGlorySubject({
    authHeader: req.headers.get('authorization') || undefined,
    guestIdHeader: req.headers.get('x-guest-id') || undefined,
    clientIp: getClientIp(req),
  });

  const status = await getGloryQuotaStatus(subject);

  // Never expose raw prompt/reply text; return usage & limit from existing quota system.
  return NextResponse.json(
    {
      limitLeftPercent: status.limitLeftPercent,
      used: status.used,
      limit: status.limit,
      isExhausted: status.isExhausted,
      isUnlimited: Boolean(status.isUnlimited),
      maxPdfPages: getPdfMaxPages(subject.isGuest),
      quotaDate: status.quotaDate,
      resetAtIso: status.resetAtIso,
      isGuest: status.isGuest,
    },
    {
      status: 200,
      headers: {
        ...corsHeaders,
        'Cache-Control': 'no-store',
      },
    }
  );
}
