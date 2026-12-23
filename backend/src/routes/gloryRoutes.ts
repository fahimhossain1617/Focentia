import express from 'express';
import { getGloryQuotaStatus, resolveGlorySubject } from '../services/gloryQuotaService';
import { saveGloryFeedback, type GloryVote } from '../services/gloryFeedbackService';
import { streamGloryChat } from '../services/gloryChatService';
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

export default router;
