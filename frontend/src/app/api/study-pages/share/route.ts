import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimitAsync, getClientIp } from "@/lib/server/rateLimiter";
import { dbCreateStudyPageShare } from "@/lib/server/db";

const SHARE_BUCKET = "study-shares";
const MAX_SHARE_PAGES = 30;
const MAX_SHARE_BYTES = 25 * 1024 * 1024; // 25 MB
const DEFAULT_EXPIRY_DAYS = 30;

function getSupabaseAdmin() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function verifyBearerUser(req: NextRequest): Promise<{ id: string } | null> {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return null;

  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  ).trim();
  if (!url || !anonKey) return null;

  const client = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user?.id) return null;
  return { id: data.user.id };
}

let bucketReady = false;
async function ensureShareBucket(admin: ReturnType<typeof getSupabaseAdmin>) {
  if (!admin || bucketReady) return;
  try {
    const { data } = await admin.storage.getBucket(SHARE_BUCKET);
    if (!data) {
      await admin.storage.createBucket(SHARE_BUCKET, {
        public: false,
        fileSizeLimit: MAX_SHARE_BYTES,
      });
    }
    bucketReady = true;
  } catch {
    // Proceed — upload will report if bucket is missing
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await verifyBearerUser(req);
    if (!user) {
      return NextResponse.json(
        { code: "AUTH_REQUIRED", error: "Please log in to share a link." },
        { status: 401 }
      );
    }

    const clientIp = getClientIp(req);
    const rate = await checkRateLimitAsync(`study_share_create:${user.id}:${clientIp}`, 10, 10 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { code: "RATE_LIMITED", error: "Too many share links created. Try again in a few minutes." },
        { status: 429 }
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json(
        { code: "STORAGE_NOT_CONFIGURED", error: "Encrypted share storage is not configured on the server." },
        { status: 503 }
      );
    }

    const pageCountHeader = Number(req.headers.get("x-share-page-count") || "0");
    if (!Number.isInteger(pageCountHeader) || pageCountHeader < 1 || pageCountHeader > MAX_SHARE_PAGES) {
      return NextResponse.json(
        { code: "INVALID_PAGE_COUNT", error: `Share links support 1 to ${MAX_SHARE_PAGES} pages.` },
        { status: 400 }
      );
    }

    const expiryDaysRaw = Number(req.headers.get("x-share-expiry-days") || String(DEFAULT_EXPIRY_DAYS));
    const expiryDays =
      Number.isFinite(expiryDaysRaw) && expiryDaysRaw >= 1 && expiryDaysRaw <= 90
        ? Math.round(expiryDaysRaw)
        : DEFAULT_EXPIRY_DAYS;

    const rawBuffer = Buffer.from(await req.arrayBuffer());
    if (rawBuffer.byteLength < 28) {
      return NextResponse.json(
        { code: "INVALID_PAYLOAD", error: "Encrypted payload is empty or invalid." },
        { status: 400 }
      );
    }
    if (rawBuffer.byteLength > MAX_SHARE_BYTES) {
      return NextResponse.json(
        { code: "PAYLOAD_TOO_LARGE", error: "Shared note exceeds the 25 MB limit." },
        { status: 413 }
      );
    }

    await ensureShareBucket(admin);

    // 8 random bytes -> 11 compact URL-safe chars (64 bits entropy); old 16-char IDs remain valid
    const shareId = crypto.randomBytes(8).toString("base64url");
    const storagePath = `${user.id}/${shareId}.enc`;

    const { error: uploadErr } = await admin.storage
      .from(SHARE_BUCKET)
      .upload(storagePath, rawBuffer, {
        contentType: "application/octet-stream",
        upsert: false,
      });

    if (uploadErr) {
      console.error("[StudyShare POST] Storage upload error:", uploadErr.message);
      return NextResponse.json(
        { code: "UPLOAD_FAILED", error: "Could not upload encrypted pages right now." },
        { status: 502 }
      );
    }

    const expiresAt = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000).toISOString();

    await dbCreateStudyPageShare({
      id: shareId,
      userId: user.id,
      storagePath,
      pageCount: pageCountHeader,
      sizeBytes: rawBuffer.byteLength,
      expiresAt,
    });

    return NextResponse.json(
      {
        id: shareId,
        sharePath: `/s/${shareId}`,
        pageCount: pageCountHeader,
        sizeBytes: rawBuffer.byteLength,
        expiresAt,
      },
      {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-share-page-count, x-share-expiry-days",
        },
      }
    );
  } catch (err: unknown) {
    console.error("[StudyShare POST] Unexpected error:", (err as Error)?.message || "unknown");
    return NextResponse.json(
      { code: "SHARE_ERROR", error: "Could not create share link right now." },
      { status: 500 }
    );
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-share-page-count, x-share-expiry-days",
    },
  });
}
