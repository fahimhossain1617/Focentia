import express from "express";
import crypto from "node:crypto";

const router = express.Router();

const GROQ_TRANSCRIPTIONS_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB (matches Vercel limit)
const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 60_000;
const UPSTREAM_TIMEOUT_MS = 25_000;

interface RateBucket {
  timestamps: number[];
}

const rateStore = new Map<string, RateBucket>();

function checkRateLimit(key: string): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  let bucket = rateStore.get(key);
  if (!bucket) {
    bucket = { timestamps: [] };
    rateStore.set(key, bucket);
  }
  bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (bucket.timestamps.length >= RATE_LIMIT_MAX) {
    const oldest = bucket.timestamps[0];
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000)),
    };
  }
  bucket.timestamps.push(now);
  return { allowed: true, retryAfterSeconds: 0 };
}

function resolveRequesterRateKey(req: express.Request): string {
  const authHeader = String(req.headers.authorization || "");
  const userIdHeader = String(req.headers["x-user-id"] || "").trim();

  if (authHeader.startsWith("Bearer ") && authHeader.length > 20) {
    const tokenHash = crypto
      .createHash("sha256")
      .update(authHeader.slice(7).trim())
      .digest("hex")
      .slice(0, 16);
    return `transcribe:tok:${tokenHash}`;
  }
  if (userIdHeader && userIdHeader.length <= 64) {
    return `transcribe:uid:${userIdHeader}`;
  }
  const forwarded = String(req.headers["x-forwarded-for"] || "");
  const ip = forwarded ? forwarded.split(",")[0].trim() : req.ip || "127.0.0.1";
  return `transcribe:ip:${ip}`;
}

function normalizeLanguage(raw: unknown): "bn" | "en" | undefined {
  if (typeof raw !== "string") return undefined;
  const val = raw.trim().toLowerCase();
  if (val === "bn" || val === "bn-bd" || val.startsWith("bn-")) return "bn";
  if (val === "en" || val === "en-us" || val.startsWith("en-")) return "en";
  return undefined;
}

function inferFilename(mimeType: string, originalName?: string): string {
  if (originalName && /\.[a-z0-9]{2,5}$/i.test(originalName)) {
    return originalName;
  }
  const lower = (mimeType || "").toLowerCase();
  if (lower.includes("mp4") || lower.includes("m4a")) return "audio.m4a";
  if (lower.includes("ogg")) return "audio.ogg";
  if (lower.includes("wav")) return "audio.wav";
  if (lower.includes("mpeg") || lower.includes("mp3")) return "audio.mp3";
  return "audio.webm";
}

router.post(
  "/",
  express.raw({ type: "multipart/form-data", limit: MAX_AUDIO_BYTES + 64 * 1024 }),
  async (req, res) => {
    try {
      res.setHeader("Access-Control-Expose-Headers", "Retry-After");

      const rateKey = resolveRequesterRateKey(req);
      const rateCheck = checkRateLimit(rateKey);
      if (!rateCheck.allowed) {
        res.setHeader("Retry-After", String(rateCheck.retryAfterSeconds));
        return res.status(429).json({
          error: "Too many transcription requests. Please wait a moment.",
        });
      }

      const apiKey = (process.env.GROQ_API_KEY || "").trim();
      if (!apiKey) {
        return res.status(503).json({
          error: "Speech transcription service is not configured.",
        });
      }

      const contentType = req.headers["content-type"] || "";
      if (!contentType.includes("multipart/form-data") || !Buffer.isBuffer(req.body)) {
        return res.status(400).json({ error: "Invalid multipart audio upload." });
      }

      const formData = await new Response(new Uint8Array(req.body), {
        headers: { "content-type": contentType },
      }).formData();

      const fileEntry = formData.get("file");
      if (!fileEntry || typeof fileEntry === "string") {
        return res.status(400).json({ error: "Missing audio file." });
      }

      if (fileEntry.size === 0) {
        return res.status(200).json({ text: "" });
      }
      if (fileEntry.size > MAX_AUDIO_BYTES) {
        return res.status(413).json({
          error: "Audio segment exceeds maximum upload size (4 MB).",
        });
      }

      const language = normalizeLanguage(formData.get("language"));
      const rawPrompt = formData.get("prompt");
      const prompt =
        typeof rawPrompt === "string" && rawPrompt.trim().length > 0
          ? rawPrompt.trim().slice(-220)
          : undefined;

      const mimeType = fileEntry.type || "audio/webm";
      const fileName = inferFilename(mimeType, "name" in fileEntry ? fileEntry.name : undefined);
      const audioBytes = await fileEntry.arrayBuffer();
      const uploadBlob = new Blob([audioBytes], { type: mimeType });

      const groqForm = new FormData();
      groqForm.append("file", uploadBlob, fileName);
      groqForm.append("model", "whisper-large-v3");
      groqForm.append("temperature", "0");
      groqForm.append("response_format", "json");
      if (language) {
        groqForm.append("language", language);
      }
      if (prompt) {
        groqForm.append("prompt", prompt);
      }

      const groqRes = await fetch(GROQ_TRANSCRIPTIONS_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: groqForm,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });

      if (groqRes.status === 429) {
        const retryAfter = groqRes.headers.get("retry-after") || "2";
        res.setHeader("Retry-After", retryAfter);
        return res.status(429).json({
          error: "Transcription rate limit reached. Please retry shortly.",
        });
      }

      if (!groqRes.ok) {
        console.error(`[Transcribe] Upstream error status=${groqRes.status}`);
        const statusOut = groqRes.status >= 400 && groqRes.status < 500 ? 400 : 502;
        return res.status(statusOut).json({ error: "Audio transcription failed." });
      }

      const data = (await groqRes.json().catch(() => ({}))) as { text?: string };
      const text = typeof data?.text === "string" ? data.text.trim() : "";

      return res.status(200).json({ text });
    } catch (err: unknown) {
      const isTimeout =
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError");
      if (isTimeout) {
        return res.status(504).json({ error: "Transcription request timed out." });
      }
      console.error("[Transcribe] Unexpected server error");
      return res.status(500).json({ error: "Audio transcription failed." });
    }
  }
);

router.use(
  (
    err: { type?: string; status?: number },
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (err && (err.type === "entity.too.large" || err.status === 413)) {
      return res.status(413).json({
        error: "Audio segment exceeds maximum upload size (4 MB).",
      });
    }
    return next(err);
  }
);

export default router;
