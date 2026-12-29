import express from 'express';
import { checkGloryRateLimit, resolveGlorySubject } from '../services/gloryQuotaService';
import {
  GlorySpeechError,
  MAX_GLORY_AUDIO_BYTES,
  transcribeGloryAudio,
} from '../services/glorySpeechService';

const router = express.Router();
const MAX_MULTIPART_BYTES = MAX_GLORY_AUDIO_BYTES + 128 * 1024; // 4 MB audio + multipart overhead

function extractClientIp(req: express.Request): string {
  const forwarded = String(req.headers['x-forwarded-for'] || '');
  return forwarded ? forwarded.split(',')[0].trim() : req.ip || '127.0.0.1';
}

router.options('/transcribe', (_req, res) => {
  res.setHeader('Access-Control-Expose-Headers', 'Retry-After, X-Glory-Model-Ms');
  res.sendStatus(204);
});

router.post(
  '/transcribe',
  express.raw({ type: 'multipart/form-data', limit: MAX_MULTIPART_BYTES }),
  async (req, res) => {
    const isEn = req.headers['x-app-lang'] === 'en';
    res.setHeader('Access-Control-Expose-Headers', 'Retry-After, X-Glory-Model-Ms');
    res.setHeader('Cache-Control', 'no-store');

    try {
      const contentType = String(req.headers['content-type'] || '');
      if (!contentType.toLowerCase().includes('multipart/form-data') || !Buffer.isBuffer(req.body)) {
        return res.status(400).json({
          code: 'INVALID_CONTENT_TYPE',
          error: isEn
            ? 'Invalid audio upload format.'
            : 'অডিও আপলোড ফরম্যাটটি সঠিক নয়।',
        });
      }

      const [subject, formData] = await Promise.all([
        resolveGlorySubject({
          authHeader: req.headers.authorization ? String(req.headers.authorization) : undefined,
          guestIdHeader: req.headers['x-guest-id'] ? String(req.headers['x-guest-id']) : undefined,
          clientIp: extractClientIp(req),
        }),
        new Response(new Uint8Array(req.body), {
          headers: { 'content-type': contentType },
        }).formData(),
      ]);

      const rate = await checkGloryRateLimit(subject.subjectKey);
      if (!rate.allowed) {
        if (rate.retryAfterSeconds) {
          res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        }
        return res.status(429).json({
          code: 'RATE_LIMITED',
          error: isEn
            ? 'Too many voice requests. Please wait a moment.'
            : 'খুব দ্রুত চেষ্টা করছো, একটু পরে আবার বলো।',
        });
      }

      const rawFile = formData.get('file') ?? formData.get('audio');
      if (!rawFile || typeof rawFile === 'string') {
        return res.status(400).json({
          code: 'AUDIO_MISSING',
          error: isEn
            ? 'No audio file found in upload.'
            : 'কোনো অডিও ফাইল পাওয়া যায়নি।',
        });
      }
      const file = rawFile;

      if (file.size === 0) {
        return res.status(400).json({
          code: 'AUDIO_MISSING',
          error: isEn
            ? 'Audio recording is empty.'
            : 'অডিও রেকর্ডিং খালি।',
        });
      }

      if (file.size > MAX_GLORY_AUDIO_BYTES) {
        return res.status(413).json({
          code: 'AUDIO_TOO_LARGE',
          error: isEn
            ? 'Audio recording exceeds the 4 MB limit.'
            : 'অডিও রেকর্ডিং ৪ MB সীমার বেশি হয়ে গেছে।',
        });
      }

      const durationRaw = formData.get('durationSec');
      const parsedDuration =
        typeof durationRaw === 'string' && durationRaw.trim() !== ''
          ? Number.parseFloat(durationRaw)
          : undefined;
      const durationSec =
        typeof parsedDuration === 'number' && Number.isFinite(parsedDuration) && parsedDuration >= 0
          ? parsedDuration
          : undefined;

      const audioBytes = new Uint8Array(await file.arrayBuffer());
      const result = await transcribeGloryAudio({
        audioBytes,
        mimeType: file.type || undefined,
        fileName: 'name' in file ? file.name : undefined,
        durationSec,
      });

      res.setHeader('X-Glory-Model-Ms', String(result.modelLatencyMs));
      return res.status(200).json({
        text: result.text,
        detectedLanguage: result.detectedLanguage,
        isSilence: result.isSilence,
        modelId: result.modelId,
        modelLatencyMs: result.modelLatencyMs,
      });
    } catch (err) {
      if (err instanceof GlorySpeechError) {
        return res.status(err.status).json({
          code: err.code,
          error: err.localized(isEn),
        });
      }

      return res.status(502).json({
        code: 'SPEECH_FAILED',
        error: isEn
          ? 'Could not transcribe audio right now. Please try again.'
          : 'এই মুহূর্তে অডিওটি লেখায় রূপান্তর করা যায়নি। আবার চেষ্টা করো।',
      });
    }
  }
);

router.use(
  (
    err: { type?: string; status?: number },
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (err && (err.type === 'entity.too.large' || err.status === 413)) {
      const isEn = req.headers['x-app-lang'] === 'en';
      return res.status(413).json({
        code: 'AUDIO_TOO_LARGE',
        error: isEn
          ? 'Audio recording exceeds the 4 MB limit.'
          : 'অডিও রেকর্ডিং ৪ MB সীমার বেশি হয়ে গেছে।',
      });
    }
    return next(err);
  }
);

export default router;
