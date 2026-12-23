import { NextRequest, NextResponse } from 'next/server';
import { getClientIp } from '@/lib/server/rateLimiter';
import { checkGloryRateLimit, resolveGlorySubject } from '@/lib/server/gloryQuotaService';
import { fetchGoogleDriveAttachment } from '@/lib/server/gloryAttachmentService';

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

function mapDriveError(code: string, isEn: boolean): { status: number; message: string } {
  switch (code) {
    case 'INVALID_DRIVE_LINK':
      return {
        status: 400,
        message: isEn
          ? 'Please enter a valid https://drive.google.com or docs.google.com link.'
          : 'অনুগ্রহ করে একটি সঠিক https://drive.google.com বা docs.google.com লিংক দাও।',
      };
    case 'FOLDER_NOT_SUPPORTED':
      return {
        status: 400,
        message: isEn
          ? 'Google Drive folders are not supported. Please share a single file link.'
          : 'Google Drive ফোল্ডার লিংক কাজ করবে না। অনুগ্রহ করে একটি নির্দিষ্ট ফাইলের লিংক দাও।',
      };
    case 'PRIVATE_DRIVE_FILE':
      return {
        status: 403,
        message: isEn
          ? 'This Google Drive file is private. Set sharing to "Anyone with the link" or upload the file directly.'
          : 'এই Google Drive ফাইলটি প্রাইভেট। শেয়ারিং "Anyone with the link" করো অথবা ফাইলটি সরাসরি আপলোড করো।',
      };
    case 'BLOCKED_INTERNAL_HOST':
    case 'BLOCKED_INTERNAL_IP':
    case 'UNSAFE_REDIRECT_TARGET':
    case 'HTTPS_ONLY':
    case 'INVALID_URL':
      return {
        status: 400,
        message: isEn
          ? 'This link was blocked for security reasons. Only public Google Drive HTTPS links are allowed.'
          : 'নিরাপত্তার কারণে এই লিংকটি ব্লক করা হয়েছে। শুধু পাবলিক Google Drive HTTPS লিংক দেওয়া যাবে।',
      };
    case 'TOO_MANY_REDIRECTS':
    case 'DRIVE_FETCH_FAILED':
    case 'DNS_FAILED':
      return {
        status: 502,
        message: isEn
          ? 'Could not fetch the file from Google Drive. Please check the link or upload it directly.'
          : 'Google Drive থেকে ফাইলটি আনা যায়নি। লিংকটি ঠিক আছে কিনা দেখো অথবা সরাসরি আপলোড করো।',
      };
    case 'BAD_FILE_SIZE':
      return {
        status: 413,
        message: isEn
          ? 'The Google Drive file is empty or exceeds the 15 MB limit.'
          : 'Google Drive ফাইলটি খালি অথবা ১৫ MB সীমার বেশি।',
      };
    case 'BAD_FILE_TYPE':
      return {
        status: 415,
        message: isEn
          ? 'Only PDF, JPG, PNG, and WebP files from Google Drive are supported.'
          : 'Google Drive থেকে শুধু PDF, JPG, PNG এবং WebP ফাইল সাপোর্ট করে।',
      };
    default:
      return {
        status: 500,
        message: isEn ? 'Failed to load Google Drive attachment.' : 'Google Drive ফাইলটি লোড করা যায়নি।',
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
      { error: isEn ? 'Too many requests. Please wait a moment.' : 'খুব দ্রুত চেষ্টা করছো, একটু পরে আবার দাও।' },
      { status: 429, headers: corsHeaders }
    );
  }

  let body: { url?: string } | null = null;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: isEn ? 'Invalid JSON body.' : 'ভুল রিকোয়েস্ট ফরম্যাট।' },
      { status: 400, headers: corsHeaders }
    );
  }

  const url = typeof body?.url === 'string' ? body.url.trim() : '';
  if (!url) {
    return NextResponse.json(
      { error: isEn ? 'Missing Drive URL.' : 'Google Drive লিংক দাও।' },
      { status: 400, headers: corsHeaders }
    );
  }

  try {
    const attachment = await fetchGoogleDriveAttachment(url);
    return NextResponse.json(attachment, { status: 200, headers: corsHeaders });
  } catch (err: any) {
    const code = err instanceof Error ? err.message : 'DRIVE_FETCH_FAILED';
    const mapped = mapDriveError(code, isEn);
    return NextResponse.json(
      { error: mapped.message, code },
      { status: mapped.status, headers: corsHeaders }
    );
  }
}
