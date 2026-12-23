import { NextRequest, NextResponse } from 'next/server';
import { getClientIp } from '@/lib/server/rateLimiter';
import { resolveGlorySubject } from '@/lib/server/gloryQuotaService';
import { streamGloryChat } from '@/lib/server/gloryChatService';
import type { GloryChatRequest } from '@/types/glory';

export const runtime = 'nodejs';
export const maxDuration = 60;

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

  let body: GloryChatRequest;
  try {
    body = (await req.json()) as GloryChatRequest;
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: corsHeaders }
    );
  }

  if (!body || (typeof body.message !== 'string' && !Array.isArray(body.toolResults))) {
    return NextResponse.json(
      { error: 'Missing message or toolResults.' },
      { status: 400, headers: corsHeaders }
    );
  }

  const subject = await resolveGlorySubject({
    authHeader: req.headers.get('authorization') || undefined,
    guestIdHeader: req.headers.get('x-guest-id') || undefined,
    clientIp: getClientIp(req),
  });

  const uiLangHeader = req.headers.get('x-app-lang');
  const normalizedBody: GloryChatRequest = {
    ...body,
    lang: body.lang === 'en' || body.lang === 'bn' ? body.lang : uiLangHeader === 'en' ? 'en' : 'bn',
  };

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const event of streamGloryChat({
          req: normalizedBody,
          subject,
          signal: req.signal,
        })) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        }
      } catch (err) {
        if (!req.signal.aborted) {
          console.warn('[api/glory/chat] Stream error:', err instanceof Error ? err.name : 'unknown');
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                type: 'error',
                code: 'UNKNOWN',
                message: 'Stream interrupted.',
              })}\n\n`
            )
          );
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'done' })}\n\n`));
        }
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      ...corsHeaders,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
