import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimitAsync, getClientIp } from "@/lib/server/rateLimiter";
import { dbDeleteStudyPageShare, dbGetStudyPageShare } from "@/lib/server/db";

const SHARE_BUCKET = "study-shares";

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

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const shareId = (id || "").trim();
    if (!shareId || !/^[A-Za-z0-9_-]{8,64}$/.test(shareId)) {
      return NextResponse.json({ code: "NOT_FOUND", error: "Link not found." }, { status: 404 });
    }

    const clientIp = getClientIp(req);
    const rate = await checkRateLimitAsync(`study_share_get:${clientIp}`, 60, 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { code: "RATE_LIMITED", error: "Too many requests. Try again in a minute." },
        { status: 429 }
      );
    }

    const row = await dbGetStudyPageShare(shareId);
    if (!row) {
      return NextResponse.json(
        { code: "NOT_FOUND", error: "This shared link does not exist or has been stopped." },
        { status: 404 }
      );
    }

    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
      return NextResponse.json(
        { code: "EXPIRED", error: "This shared link has expired." },
        { status: 410 }
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json(
        { code: "STORAGE_NOT_CONFIGURED", error: "Share storage unavailable." },
        { status: 503 }
      );
    }

    const { data: fileBlob, error: dlErr } = await admin.storage
      .from(SHARE_BUCKET)
      .download(row.storage_path);

    if (dlErr || !fileBlob) {
      return NextResponse.json(
        { code: "NOT_FOUND", error: "Shared file is no longer available." },
        { status: 404 }
      );
    }

    const bytes = Buffer.from(await fileBlob.arrayBuffer());
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey",
      },
    });
  } catch (err: unknown) {
    console.error("[StudyShare GET] Unexpected error:", (err as Error)?.message || "unknown");
    return NextResponse.json(
      { code: "SHARE_ERROR", error: "Could not load shared note." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await verifyBearerUser(req);
    if (!user) {
      return NextResponse.json(
        { code: "AUTH_REQUIRED", error: "Authentication required." },
        { status: 401 }
      );
    }

    const { id } = await context.params;
    const shareId = (id || "").trim();
    if (!shareId || !/^[A-Za-z0-9_-]{8,64}$/.test(shareId)) {
      return NextResponse.json({ code: "NOT_FOUND", error: "Link not found." }, { status: 404 });
    }

    const deleted = await dbDeleteStudyPageShare(shareId, user.id);
    if (!deleted) {
      return NextResponse.json({ code: "NOT_FOUND", error: "Link not found." }, { status: 404 });
    }

    const admin = getSupabaseAdmin();
    if (admin && deleted.storage_path) {
      await admin.storage.from(SHARE_BUCKET).remove([deleted.storage_path]).catch(() => {});
    }

    return NextResponse.json(
      { deleted: true, id: shareId },
      {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey",
        },
      }
    );
  } catch (err: unknown) {
    console.error("[StudyShare DELETE] Unexpected error:", (err as Error)?.message || "unknown");
    return NextResponse.json(
      { code: "SHARE_ERROR", error: "Could not stop sharing right now." },
      { status: 500 }
    );
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey",
    },
  });
}
