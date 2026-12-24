import express from 'express';
import { checkGloryRateLimit, getGloryQuotaStatus, getPdfMaxPages, resolveGlorySubject } from '../services/gloryQuotaService';
import { saveGloryFeedback, type GloryVote } from '../services/gloryFeedbackService';
import { streamGloryChat } from '../services/gloryChatService';
import { fetchGoogleDriveAttachment, uploadGloryFileToGemini } from '../services/gloryAttachmentService';
import { mintGloryVoiceToken, recordGloryVoiceSeconds } from '../services/gloryVoiceService';
import type { GloryChatRequest } from '../types/glory';

const router = express.Router();

function extractClientIp(req: express.Request): string {
  const forwarded = String(req.headers['x-forwarded-for'] || '');
  return forwarded ? forwarded.split(',')[0].trim() : req.ip || '127.0.0.1';
}

router.get('/quota', async (req, res) => {
  try {
    const subject = await resolveGlorySubject({
      authHeader: req.headers.authorization ? String(req.headers.authorization) : undefined,
      guestIdHeader: req.headers['x-guest-id'] ? String(req.headers['x-guest-id']) : undefined,
      clientIp: extractClientIp(req),
    });

    const status = await getGloryQuotaStatus(subject);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      limitLeftPercent: status.limitLeftPercent,
      isExhausted: status.isExhausted,
      isUnlimited: Boolean(status.isUnlimited),
      maxPdfPages: getPdfMaxPages(subject.isGuest),
      quotaDate: status.quotaDate,
      resetAtIso: status.resetAtIso,
      isGuest: status.isGuest,
    });
  } catch {
    return res.status(500).json({ error: 'Could not read Glory quota.' });
  }
});

router.post('/feedback', async (req, res) => {
  const body = req.body || {};
  const messageId = typeof body.messageId === 'string' ? body.messageId.trim() : '';
  const rawVote = body.vote;

  if (!messageId || messageId.length > 128) {
    return res.status(400).json({ error: 'Invalid messageId.' });
  }
  if (rawVote !== 'up' && rawVote !== 'down' && rawVote !== null) {
    return res.status(400).json({ error: 'vote must be "up", "down", or null.' });
  }

  try {
    const subject = await resolveGlorySubject({
      authHeader: req.headers.authorization ? String(req.headers.authorization) : undefined,
      guestIdHeader: req.headers['x-guest-id'] ? String(req.headers['x-guest-id']) : undefined,
      clientIp: extractClientIp(req),
    });
    const result = await saveGloryFeedback(subject, messageId, rawVote as GloryVote);
    return res.status(200).json(result);
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Could not save feedback.',
    });
  }
});

router.post('/chat', async (req, res) => {
  const body = (req.body || {}) as GloryChatRequest;
  if (!body || (typeof body.message !== 'string' && !Array.isArray(body.toolResults))) {
    return res.status(400).json({ error: 'Missing message or toolResults.' });
  }

  const subject = await resolveGlorySubject({
    authHeader: req.headers.authorization ? String(req.headers.authorization) : undefined,
    guestIdHeader: req.headers['x-guest-id'] ? String(req.headers['x-guest-id']) : undefined,
    clientIp: extractClientIp(req),
  });

  const uiLangHeader = req.headers['x-app-lang'];
  const normalizedBody: GloryChatRequest = {
    ...body,
    lang: body.lang === 'en' || body.lang === 'bn' ? body.lang : uiLangHeader === 'en' ? 'en' : 'bn',
  };

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const abortController = new AbortController();
  req.on('close', () => {
    abortController.abort();
  });

  try {
    for await (const event of streamGloryChat({
      req: normalizedBody,
      subject,
      signal: abortController.signal,
    })) {
      if (res.writableEnded) break;
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  } catch {
    if (!abortController.signal.aborted && !res.writableEnded) {
      res.write(
        `data: ${JSON.stringify({
          type: 'error',
          code: 'UNKNOWN',
          message: 'Stream interrupted.',
        })}\n\n`
      );
      res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

router.post('/upload', express.raw({ type: '*/*', limit: '16mb' }), async (req, res) => {
  const isEn = req.headers['x-app-lang'] === 'en';
  try {
    const subject = await resolveGlorySubject({
      authHeader: req.headers.authorization ? String(req.headers.authorization) : undefined,
      guestIdHeader: req.headers['x-guest-id'] ? String(req.headers['x-guest-id']) : undefined,
      clientIp: extractClientIp(req),
    });

    const rate = await checkGloryRateLimit(subject.subjectKey);
    if (!rate.allowed) {
      return res.status(429).json({
        error: isEn ? 'Too many uploads. Please wait a moment.' : 'খুব দ্রুত চেষ্টা করছো, একটু পরে আবার দাও।',
      });
    }

    const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (bodyBuf.byteLength === 0) {
      return res.status(400).json({ error: isEn ? 'Empty upload payload.' : 'কোনো ফাইল পাওয়া যায়নি।' });
    }

    const request = new Request('http://localhost/api/glory/upload', {
      method: 'POST',
      headers: req.headers as Record<string, string>,
      body: new Uint8Array(bodyBuf),
    });
    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return res.status(400).json({ error: isEn ? 'Missing file in form data.' : 'কোনো ফাইল পাওয়া যায়নি।' });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await uploadGloryFileToGemini({
      bytes,
      mimeType: file.type || 'application/pdf',
      displayName: file.name,
      maxPdfPages: getPdfMaxPages(subject.isGuest),
    });

    return res.status(200).json({
      fileUri: result.fileUri,
      mimeType: result.mimeType,
      name: file.name,
      sizeBytes: file.size,
      ...(result.pageCount !== undefined ? { pageCount: result.pageCount } : {}),
    });
  } catch (err: any) {
    const code = err instanceof Error ? err.message : 'UPLOAD_FAILED';
    if (code.startsWith('PDF_PAGE_LIMIT:')) {
      const [, actual, max] = code.split(':');
      return res.status(400).json({
        code,
        error: isEn
          ? `Guests can upload PDFs up to ${max} pages (this file has ${actual} pages). Log in for unlimited pages.`
          : `গেস্ট হিসেবে সর্বোচ্চ ${max} পৃষ্ঠার PDF দেওয়া যায় (তোমার ফাইলে ${actual} পৃষ্ঠা আছে)। আরও বড় PDF-এর জন্য লগইন করো।`,
      });
    }
    const status = code === 'BAD_FILE_SIZE' ? 413 : code === 'BAD_FILE_TYPE' ? 415 : 500;
    return res.status(status).json({ error: code, code });
  }
});

router.post('/drive-fetch', async (req, res) => {
  const isEn = req.headers['x-app-lang'] === 'en';
  try {
    const subject = await resolveGlorySubject({
      authHeader: req.headers.authorization ? String(req.headers.authorization) : undefined,
      guestIdHeader: req.headers['x-guest-id'] ? String(req.headers['x-guest-id']) : undefined,
      clientIp: extractClientIp(req),
    });

    const rate = await checkGloryRateLimit(subject.subjectKey);
    if (!rate.allowed) {
      return res.status(429).json({
        error: isEn ? 'Too many requests. Please wait a moment.' : 'খুব দ্রুত চেষ্টা করছো, একটু পরে আবার দাও।',
      });
    }

    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!url) {
      return res.status(400).json({ error: isEn ? 'Missing Drive URL.' : 'Google Drive লিংক দাও।' });
    }

    const attachment = await fetchGoogleDriveAttachment(url);
    return res.status(200).json(attachment);
  } catch (err: any) {
    const code = err instanceof Error ? err.message : 'DRIVE_FETCH_FAILED';
    const status =
      code === 'PRIVATE_DRIVE_FILE'
        ? 403
        : code === 'BAD_FILE_SIZE'
        ? 413
        : code === 'BAD_FILE_TYPE'
        ? 415
        : code === 'INVALID_DRIVE_LINK' || code === 'FOLDER_NOT_SUPPORTED' || code.startsWith('BLOCKED_')
        ? 400
        : 502;
    return res.status(status).json({ error: code, code });
  }
});

router.post('/voice-token', async (req, res) => {
  try {
    const subject = await resolveGlorySubject({
      authHeader: req.headers.authorization ? String(req.headers.authorization) : undefined,
      guestIdHeader: req.headers['x-guest-id'] ? String(req.headers['x-guest-id']) : undefined,
      clientIp: extractClientIp(req),
    });

    const result = await mintGloryVoiceToken(subject);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(result);
  } catch (err: any) {
    const code = err instanceof Error ? err.message : 'EPHEMERAL_TOKEN_FAILED';
    const status =
      code === 'RATE_LIMITED' ||
      code === 'QUOTA_EXHAUSTED' ||
      code === 'VOICE_LIMIT_REACHED' ||
      code === 'VOICE_SESSION_LIMIT_REACHED' ||
      code === 'VOICE_IP_LIMIT_REACHED'
        ? 429
        : code.startsWith('NO_KEY')
        ? 503
        : 500;
    return res.status(status).json({ error: code, code });
  }
});

router.post('/voice-usage', async (req, res) => {
  try {
    const subject = await resolveGlorySubject({
      authHeader: req.headers.authorization ? String(req.headers.authorization) : undefined,
      guestIdHeader: req.headers['x-guest-id'] ? String(req.headers['x-guest-id']) : undefined,
      clientIp: extractClientIp(req),
    });
    const elapsedSeconds = Number(req.body?.elapsedSeconds || 0);
    const updated = recordGloryVoiceSeconds(subject, elapsedSeconds);
    return res.status(200).json(updated);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'VOICE_USAGE_FAILED' });
  }
});

export default router;
