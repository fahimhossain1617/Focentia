import express from "express";
import {
  handleUnifiedTranscription,
  normalizeVoiceMode,
} from "../services/voiceTranscriptionService";

const router = express.Router();
const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB (matches Vercel limit)

router.post(
  "/",
  express.raw({ type: "multipart/form-data", limit: MAX_AUDIO_BYTES + 64 * 1024 }),
  async (req, res) => {
    try {
      res.setHeader("Access-Control-Expose-Headers", "Retry-After");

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

      const modeRaw = formData.get("mode") ?? formData.get("language");
      const mode = normalizeVoiceMode(modeRaw);
      const rawPrompt = formData.get("prompt");
      const prompt =
        typeof rawPrompt === "string" && rawPrompt.trim().length > 0
          ? rawPrompt.trim().slice(-220)
          : undefined;

      const durationRaw = formData.get("durationSec");
      const durationSec =
        typeof durationRaw === "string" && Number.isFinite(Number(durationRaw))
          ? Number(durationRaw)
          : undefined;

      const hasSpeechRaw = formData.get("hasSpeech");
      const hasSpeech = hasSpeechRaw === "1" || hasSpeechRaw === "true";

      const forwarded = String(req.headers["x-forwarded-for"] || "");
      const clientIp = forwarded ? forwarded.split(",")[0].trim() : req.ip || "127.0.0.1";

      const audioBytes = new Uint8Array(await fileEntry.arrayBuffer());
      const result = await handleUnifiedTranscription({
        audioBytes,
        mimeType: fileEntry.type || "audio/webm",
        originalName: "name" in fileEntry ? fileEntry.name : undefined,
        mode,
        prompt,
        durationSec,
        hasSpeech,
        authHeader: req.headers.authorization ? String(req.headers.authorization) : undefined,
        userIdHeader: req.headers["x-user-id"] ? String(req.headers["x-user-id"]) : undefined,
        guestIdHeader: req.headers["x-guest-id"] ? String(req.headers["x-guest-id"]) : undefined,
        clientIp,
        uiLang: req.headers["x-app-lang"] ? String(req.headers["x-app-lang"]) : undefined,
      });

      if (result.headers) {
        for (const [k, v] of Object.entries(result.headers)) {
          res.setHeader(k, v);
        }
      }
      return res.status(result.status).json(result.body);
    } catch {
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
