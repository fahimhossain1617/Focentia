import { NextRequest, NextResponse } from 'next/server';
import { getClientIp } from '@/lib/server/rateLimiter';
import { checkGloryRateLimit, getPdfMaxPages, resolveGlorySubject } from '@/lib/server/gloryQuotaService';
import { uploadGloryFileToGemini } from '@/lib/server/gloryAttachmentService';

export const runtime = 'nodejs';

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_VERCEL_SAFE_BYTES = 4 * 1024 * 1024; // 4 MB safe multipart ceiling on Vercel serverless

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

function localizedError(code: string, isEn: boolean): { status: number; message: string } {
  if (code.startsWith('PDF_PAGE_LIMIT:')) {
    const [, actual, max] = code.split(':');
    return {
      status: 400,
      message: isEn
        ? `Guests can upload PDFs up to ${max} pages (this file has ${actual} pages). Log in for unlimited pages.`
        : `গেস্ট হিসেবে সর্বোচ্চ ${max} পৃষ্ঠার PDF দেওয়া যায় (তোমার ফাইলে ${actual} পৃষ্ঠা আছে)। আরও বড় PDF-এর জন্য লগইন করো।`,
    };
  }
  switch (code) {
    case 'NO_KEY:GLORY_GEMINI_API_KEY':
      return {
        status: 503,
        message: isEn ? 'Glory AI server key is not configured.' : 'গ্লোরি এআই সার্ভার কী সেট করা নেই।',
      };
    case 'BAD_FILE_SIZE':
      return {
        status: 413,
        message: isEn
          ? 'File is empty or exceeds the 15 MB limit.'
          : 'ফাইলটি খালি অথবা ১৫ MB সীমার বেশি।',
      };
    case 'BAD_FILE_TYPE':
      return {
        status: 415,
        message: isEn
          ? 'Supported formats: PDF, JPG, PNG, WebP, and audio (MP3, WAV, M4A, OGG, WebM, AAC, FLAC).'
          : 'সাপোর্টেড ফরম্যাট: PDF, JPG, PNG, WebP এবং অডিও (MP3, WAV, M4A, OGG, WebM, AAC, FLAC)।',
      };
    case 'PAYLOAD_TOO_LARGE_FOR_HOST':
      return {
        status: 413,
        message: isEn
          ? 'This file is larger than the 4 MB web upload limit. Please compress it or share a Google Drive link.'
          : 'এই ফাইলটি ৪ MB ওয়েব আপলোড সীমার চেয়ে বড়। অনুগ্রহ করে ছোট করো অথবা Google Drive লিংক দাও।',
      };
    default:
      return {
        status: 500,
        message: isEn ? 'Could not upload the file to Glory AI.' : 'ফাইলটি আপলোড করা যায়নি।',
      };
  }
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function POST(req: NextRequest) {
  const corsHeaders = buildCorsHeaders(req);
  const langHeader = req.headers.get('x-app-lang');
  const isEn = langHeader === 'en';

  const subject = await resolveGlorySubject({
    authHeader: req.headers.get('authorization') || undefined,
    guestIdHeader: req.headers.get('x-guest-id') || undefined,
    clientIp: getClientIp(req),
  });

  const rate = await checkGloryRateLimit(subject.subjectKey);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: isEn ? 'Too many uploads. Please wait a moment.' : 'খুব দ্রুত চেষ্টা করছো, একটু পরে আবার দাও।' },
      { status: 429, headers: corsHeaders }
    );
  }

  const contentLength = Number.parseInt(req.headers.get('content-length') || '0', 10);
  if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_BYTES) {
    const mapped = localizedError('BAD_FILE_SIZE', isEn);
    return NextResponse.json({ error: mapped.message, code: 'BAD_FILE_SIZE' }, { status: mapped.status, headers: corsHeaders });
  }

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: isEn ? 'Missing file in form data.' : 'কোনো ফাইল পাওয়া যায়নি।' },
        { status: 400, headers: corsHeaders }
      );
    }

    if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
      const mapped = localizedError('BAD_FILE_SIZE', isEn);
      return NextResponse.json({ error: mapped.message, code: 'BAD_FILE_SIZE' }, { status: mapped.status, headers: corsHeaders });
    }

    // On Vercel serverless, bodies > ~4.5MB fail at the edge before reaching Next.js;
    // keep a clear 413 error if a slightly oversized payload arrives on Vercel.
    if (process.env.VERCEL && file.size > MAX_VERCEL_SAFE_BYTES) {
      const mapped = localizedError('PAYLOAD_TOO_LARGE_FOR_HOST', isEn);
      return NextResponse.json({ error: mapped.message, code: 'PAYLOAD_TOO_LARGE_FOR_HOST' }, { status: mapped.status, headers: corsHeaders });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const mimeType = file.type || 'application/pdf';
    const result = await uploadGloryFileToGemini({
      bytes,
      mimeType,
      displayName: file.name,
      maxPdfPages: getPdfMaxPages(subject.isGuest),
    });

    return NextResponse.json(
      {
        fileUri: result.fileUri,
        mimeType: result.mimeType,
        kind: result.kind,
        name: file.name,
        sizeBytes: file.size,
        ...(result.pageCount !== undefined ? { pageCount: result.pageCount } : {}),
      },
      { status: 200, headers: corsHeaders }
    );
  } catch (err: any) {
    const code = err instanceof Error ? err.message : 'UPLOAD_FAILED';
    const mapped = localizedError(code, isEn);
    return NextResponse.json(
      { error: mapped.message, code },
      { status: mapped.status, headers: corsHeaders }
    );
  }
}
