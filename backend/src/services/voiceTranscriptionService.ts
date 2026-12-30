import crypto from 'node:crypto';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { createClient } from '@supabase/supabase-js';

export type VoiceMode = 'auto' | 'bn' | 'en';
export type VoiceProvider = 'gemini' | 'groq';

export interface VoiceTranscribeInput {
  audioBytes: Uint8Array;
  mimeType: string;
  originalName?: string;
  mode: VoiceMode;
  prompt?: string;
  durationSec?: number;
  hasSpeech?: boolean;
  authHeader?: string;
  userIdHeader?: string;
  guestIdHeader?: string;
  clientIp: string;
  uiLang?: string;
}

export interface VoiceTranscribeResult {
  status: number;
  headers?: Record<string, string>;
  body:
    | {
        text: string;
        detectedLanguage: string;
        provider: VoiceProvider;
      }
    | {
        error: string;
        code?: string;
        dailyLimitReached?: boolean;
        limitMinutes?: number;
        usedMinutes?: number;
      };
}

const GROQ_TRANSCRIPTIONS_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 25_000;
const PUNCTUATION_TIMEOUT_MS = 6_000;

const CUSTOM_VOCABULARY = [
  'Focentia',
  'Glory',
  'Pomodoro',
  'planner',
  'routine',
  'My Mind',
  'Time Log',
  'Diary',
  'Deep Focus',
  'Focus Mode',
  'Banglish',
];

const GROQ_STYLE_PROMPT_BN =
  'আমি আজকে ফোকেনশিয়া অ্যাপে পমোডোরো রুটিন সাজাব। কাজটা কি আজ শেষ হবে, নাকি কালকে করব?';
const GROQ_STYLE_PROMPT_EN =
  'Hello Glory, let us plan my Pomodoro routine in Focentia. Will we finish this task today, or move it to tomorrow?';

const HALLUCINATION_PATTERNS = [
  /^thank you\.?$/i,
  /^thanks for watching\.?$/i,
  /^please subscribe\.?$/i,
  /^subscribe\.?$/i,
  /^you\.?$/i,
  /^\.+$/,
  /^ধন্যবাদ[।.]?$/,
  /^সবাইকে ধন্যবাদ[।.]?$/,
  /^ভিডিওটি দেখার জন্য ধন্যবাদ[।.]?$/,
  /^সাবস্ক্রাইব করুন[।.]?$/,
  /^সাবস্ক্রাইব[।.]?$/,
];

const rateStore = new Map<string, number[]>();
const dailyUsageMemory = new Map<string, { seconds: number; expiresAt: number }>();
const verifiedTokenUidCache = new Map<string, { uid: string; expiresAt: number }>();

const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const supabaseClient =
  supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;

function getEnvNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function normalizeVoiceMode(raw: unknown): VoiceMode {
  if (typeof raw !== 'string') return 'auto';
  const val = raw.trim().toLowerCase();
  if (val === 'bn' || val === 'bn-bd' || val.startsWith('bn-')) return 'bn';
  if (val === 'en' || val === 'en-us' || val.startsWith('en-')) return 'en';
  return 'auto';
}

const EXT_TO_VOICE_MIME: Record<string, string> = {
  '.webm': 'audio/webm',
  '.m4a': 'audio/m4a',
  '.mp4': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.aac': 'audio/aac',
  '.3gp': 'audio/3gpp',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.mpeg': 'audio/mpeg',
  '.flac': 'audio/flac',
};

function resolveVoiceMimeFromInput(mimeType: string, originalName?: string): string {
  const base = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (base === 'video/webm') return 'audio/webm';
  if (base === 'video/mp4') return 'audio/mp4';
  if (base && base !== 'application/octet-stream' && base.startsWith('audio/')) {
    return base;
  }
  if (originalName) {
    const lower = originalName.trim().toLowerCase();
    const dot = lower.lastIndexOf('.');
    if (dot >= 0) {
      const mapped = EXT_TO_VOICE_MIME[lower.slice(dot)];
      if (mapped) return mapped;
    }
  }
  return base && base !== 'application/octet-stream' ? base : 'audio/webm';
}

export function inferAudioFilename(mimeType: string, originalName?: string): string {
  const resolved = resolveVoiceMimeFromInput(mimeType, originalName);
  const lower = resolved.toLowerCase();
  if (lower.includes('webm')) return 'audio.webm';
  if (lower.includes('3gpp') || lower.includes('3gp')) return 'audio.3gp';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'audio.m4a';
  if (lower.includes('aac')) return 'audio.aac';
  if (lower.includes('ogg') || lower.includes('opus')) return 'audio.ogg';
  if (lower.includes('wav')) return 'audio.wav';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'audio.mp3';
  if (lower.includes('flac')) return 'audio.flac';
  if (originalName && /\.(webm|m4a|mp4|ogg|oga|opus|aac|3gp|wav|mp3|flac)$/i.test(originalName)) {
    return originalName;
  }
  return 'audio.webm';
}

function normalizeMimeForGemini(mimeType: string, originalName?: string): string {
  const base = resolveVoiceMimeFromInput(mimeType, originalName);
  if (base === 'audio/mp4' || base === 'audio/x-m4a') return 'audio/m4a';
  if (base === 'audio/x-aac') return 'audio/aac';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/3gp') return 'audio/3gpp';
  if (
    base === 'audio/webm' ||
    base === 'audio/ogg' ||
    base === 'audio/wav' ||
    base === 'audio/mp3' ||
    base === 'audio/mpeg' ||
    base === 'audio/m4a' ||
    base === 'audio/aac' ||
    base === 'audio/flac' ||
    base === 'audio/opus' ||
    base === 'audio/3gpp' ||
    base === 'audio/3gpp2'
  ) {
    return base;
  }
  return 'audio/webm';
}

async function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (upstashUrl && upstashToken) {
    try {
      const redisKey = `ratelimit:${key}`;
      const expireSeconds = Math.max(1, Math.ceil(windowMs / 1000));
      const response = await fetch(`${upstashUrl}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${upstashToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['INCR', redisKey],
          ['EXPIRE', redisKey, expireSeconds, 'NX'],
        ]),
        signal: AbortSignal.timeout(1500),
      });
      if (response.ok) {
        const results = (await response.json()) as Array<{ result?: number }>;
        const currentCount = Number(results[0]?.result) || 1;
        if (currentCount > limit) {
          return { allowed: false, retryAfterSeconds: expireSeconds };
        }
        return { allowed: true, retryAfterSeconds: 0 };
      }
    } catch {
      /* fallback to memory */
    }
  }

  const now = Date.now();
  const list = (rateStore.get(key) || []).filter((ts) => now - ts < windowMs);
  if (list.length >= limit) {
    const oldest = list[0];
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000)),
    };
  }
  list.push(now);
  rateStore.set(key, list);
  return { allowed: true, retryAfterSeconds: 0 };
}

async function resolveRequesterIdentity(params: {
  authHeader?: string;
  userIdHeader?: string;
  guestIdHeader?: string;
  clientIp: string;
}): Promise<{ rateKey: string; dailyKey: string; isGuest: boolean }> {
  const authHeader = (params.authHeader || '').trim();
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();

  if (token && token !== 'guest' && token.length > 20) {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex').slice(0, 24);
    const cached = verifiedTokenUidCache.get(tokenHash);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        rateKey: `voice:uid:${cached.uid}`,
        dailyKey: `uid:${cached.uid}`,
        isGuest: false,
      };
    }
    if (supabaseClient) {
      try {
        const { data, error } = await supabaseClient.auth.getUser(token);
        if (!error && data?.user?.id) {
          verifiedTokenUidCache.set(tokenHash, {
            uid: data.user.id,
            expiresAt: Date.now() + 60_000,
          });
          return {
            rateKey: `voice:uid:${data.user.id}`,
            dailyKey: `uid:${data.user.id}`,
            isGuest: false,
          };
        }
      } catch {
        /* fallback */
      }
    }
    const shortHash = tokenHash.slice(0, 16);
    return {
      rateKey: `voice:tok:${shortHash}`,
      dailyKey: `tok:${shortHash}`,
      isGuest: false,
    };
  }

  const guestRaw = (params.guestIdHeader || params.userIdHeader || '').trim();
  const cleanGuest = guestRaw && guestRaw !== 'guest' && guestRaw.length <= 64 ? guestRaw : '';
  const ipHash = crypto.createHash('sha256').update(params.clientIp || '127.0.0.1').digest('hex').slice(0, 16);
  const keyPart = cleanGuest ? `${cleanGuest}:${ipHash}` : ipHash;
  return {
    rateKey: `voice:guest:${keyPart}`,
    dailyKey: `guest:${keyPart}`,
    isGuest: true,
  };
}

function getUtcDayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

async function getDailyUsedSeconds(dailyKey: string): Promise<number> {
  const day = getUtcDayStamp();
  const fullKey = `voice_daily:${day}:${dailyKey}`;
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (upstashUrl && upstashToken) {
    try {
      const res = await fetch(`${upstashUrl}/get/${encodeURIComponent(fullKey)}`, {
        headers: { Authorization: `Bearer ${upstashToken}` },
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        const json = (await res.json()) as { result?: string | number | null };
        const val = Number(json?.result || 0);
        if (Number.isFinite(val)) return val;
      }
    } catch {
      /* fallback */
    }
  }

  const mem = dailyUsageMemory.get(fullKey);
  if (!mem || mem.expiresAt < Date.now()) return 0;
  return mem.seconds;
}

async function addDailyUsedSeconds(dailyKey: string, addSeconds: number): Promise<void> {
  const sec = Math.max(1, Math.round(addSeconds));
  const day = getUtcDayStamp();
  const fullKey = `voice_daily:${day}:${dailyKey}`;
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (upstashUrl && upstashToken) {
    try {
      const res = await fetch(`${upstashUrl}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${upstashToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['INCRBY', fullKey, sec],
          ['EXPIRE', fullKey, 172800, 'NX'],
        ]),
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) return;
    } catch {
      /* fallback */
    }
  }

  const now = Date.now();
  const existing = dailyUsageMemory.get(fullKey);
  const current = existing && existing.expiresAt >= now ? existing.seconds : 0;
  dailyUsageMemory.set(fullKey, { seconds: current + sec, expiresAt: now + 48 * 3600 * 1000 });
}

function estimateAudioDurationSec(byteLength: number, provided?: number): number {
  if (typeof provided === 'number' && Number.isFinite(provided) && provided > 0) {
    return Math.min(Math.max(provided, 0.5), 600);
  }
  return Math.min(Math.max(Math.round((byteLength / 7000) * 10) / 10, 1), 600);
}

function detectScriptLanguage(text: string, fallbackLang = 'unknown'): string {
  const hasBn = /[\u0980-\u09FF]/.test(text);
  const hasEn = /[a-zA-Z]/.test(text);
  if (hasBn && hasEn) return 'mixed';
  if (hasBn) return 'bn';
  if (hasEn) return 'en';
  return fallbackLang;
}

function stripPunctuationAndWhitespace(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\p{P}\p{S}\s\u0964\u0965]/gu, '');
}

function cleanBasicPunctuationSpacing(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\s+([,.\u0964!?;:])/g, '$1')
    .replace(/([,.\u0964!?;:])([^\s,.\u0964!?;:\d"'\u201D\u2019)\]])/gu, '$1 $2')
    .replace(/[^\S\r\n]+/g, ' ')
    .trim();
}

function needsPunctuationPass(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length < 4 && clean.length < 24) return false;

  const hasTerminal = /[\u0964.?!]$/.test(clean);
  const endsWithComma = /,$/.test(clean);
  const hasAnyPunct = /[\u0964.,?!;:]/.test(clean);

  if (endsWithComma) return true;
  if (!hasTerminal) return true;
  if (words.length >= 16 && !hasAnyPunct) return true;
  return false;
}

async function applyGeminiPunctuationPass(
  rawText: string,
  mode: VoiceMode,
  geminiKey: string
): Promise<string> {
  const nfcOriginal = cleanBasicPunctuationSpacing(rawText);
  if (!geminiKey || !needsPunctuationPass(nfcOriginal)) {
    return nfcOriginal;
  }

  const ai = new GoogleGenAI({ apiKey: geminiKey });
  const hint =
    mode === 'bn'
      ? 'Primary language is Bengali.'
      : mode === 'en'
      ? 'Primary language is English.'
      : 'Language may be Bengali, English, or mixed Bengali-English.';

  const prompt = [
    'Add ONLY punctuation and spacing to the transcript below.',
    'STRICT RULES:',
    '1. Do NOT add, remove, translate, respell, or change ANY word or script.',
    '2. Bengali sentences end with dari (।), commas (,), or question mark (?).',
    '3. English sentences end with full stop (.), commas (,), or question mark (?).',
    '4. Any question MUST end with ?, NEVER with a comma.',
    '5. Output ONLY the punctuated text with no quotes or explanations.',
    hint,
    '',
    `Transcript: ${nfcOriginal}`,
  ].join('\n');

  for (const model of ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite']) {
    try {
      const resp = await Promise.race([
        ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: { temperature: 0 },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('PUNCT_TIMEOUT')), PUNCTUATION_TIMEOUT_MS)
        ),
      ]);

      const candidate = cleanBasicPunctuationSpacing(
        (resp.text || '').replace(/^["'\u201C]+|["'\u201D]+$/g, '').trim()
      );
      if (
        candidate &&
        stripPunctuationAndWhitespace(candidate) === stripPunctuationAndWhitespace(nfcOriginal)
      ) {
        return candidate;
      }
      return nfcOriginal;
    } catch {
      /* try fallback model */
    }
  }
  return nfcOriginal;
}

class ProviderError extends Error {
  status: number;
  code: string;
  retryAfter?: string;
  constructor(message: string, status: number, code: string, retryAfter?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

async function callGeminiTranscribe(params: {
  audioBase64: string;
  mimeType: string;
  originalName?: string;
  mode: VoiceMode;
  hasSpeech?: boolean;
  apiKey: string;
}): Promise<{ text: string; detectedLanguage: string }> {
  const geminiMime = normalizeMimeForGemini(params.mimeType, params.originalName);
  const aiFast = new GoogleGenAI({ apiKey: params.apiKey });

  const langRule =
    params.mode === 'bn'
      ? 'Primary language: Bangladeshi Bengali (বাংলা লিপি). Keep English technical words in English.'
      : params.mode === 'en'
      ? 'Primary language: English.'
      : 'Detect spoken language automatically: use Bangladeshi Bengali script (বাংলা লিপি) for Bengali/Banglish speech (keeping English technical/brand terms in English), or English for English speech.';

  const fastPrompt = [
    'Listen carefully to the audio and transcribe ONLY clearly spoken words verbatim.',
    langRule,
    'Add natural punctuation (।, ?, ., ,) and end questions with ?.',
    'App terms (only if clearly spoken): Focentia, Glory, Pomodoro.',
    'If the audio is silent, quiet, noise-only, or has no clear human speech, output ONLY: [SILENCE]. Do NOT guess or invent words.',
    'Output ONLY the spoken transcript or [SILENCE].',
  ].join(' ');

  try {
    const fastResp = await Promise.race([
      aiFast.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { data: params.audioBase64, mimeType: geminiMime } },
              { text: fastPrompt },
            ],
          },
        ],
        config: {
          temperature: 0,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        } as Record<string, unknown>,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new ProviderError('Gemini timeout', 504, 'TIMEOUT')), UPSTREAM_TIMEOUT_MS)
      ),
    ]);

    const rawFast = (fastResp.text || '').replace(/^["'\u201C]+|["'\u201D]+$/g, '').trim().normalize('NFC');
    const isSilenceMarker =
      /^\[?\s*silence\s*\]?\.?$/i.test(rawFast) ||
      HALLUCINATION_PATTERNS.some((re) => re.test(rawFast)) ||
      (!params.hasSpeech && /^[\s.,!?"'()[\]]*(?:silence|focentia|glory|pomodoro|thank\s*you|thanks|you|music|applause)[\s.,!?"'()[\]]*$/i.test(rawFast));
    const fastText = isSilenceMarker ? '' : rawFast;
    if (fastText || !params.hasSpeech) {
      const resolvedLang = detectScriptLanguage(
        fastText,
        params.mode === 'auto' ? 'auto' : params.mode
      );
      return { text: fastText, detectedLanguage: resolvedLang };
    }
  } catch (fastErr: unknown) {
    const status = (fastErr as { status?: number })?.status || (fastErr instanceof ProviderError ? fastErr.status : 500);
    if (status === 429) {
      throw new ProviderError('Gemini quota exceeded', 429, 'GEMINI_QUOTA');
    }
  }

  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: { apiVersion: 'v1beta' },
  });

  const languageCodes =
    params.mode === 'bn' ? ['bn-BD'] : params.mode === 'en' ? ['en-US'] : undefined;

  const candidateModels = ['gemini-transcribe-1', 'gemini-3.5-transcribe'];
  let lastErr: unknown = null;

  for (const model of candidateModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const transcriptionConfig: {
          language_codes?: string[];
          custom_vocabulary: string[];
        } = {
          custom_vocabulary: CUSTOM_VOCABULARY,
        };
        if (languageCodes) {
          transcriptionConfig.language_codes = languageCodes;
        }

        const interactionPromise = ai.interactions.create({
          model,
          input: [
            {
              type: 'audio',
              data: params.audioBase64,
              mime_type: geminiMime,
            },
          ],
          generation_config: {
            transcription_config: transcriptionConfig,
          },
        } as Parameters<typeof ai.interactions.create>[0]);

        const response = (await Promise.race([
          interactionPromise,
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new ProviderError('Gemini timeout', 504, 'TIMEOUT')), UPSTREAM_TIMEOUT_MS)
          ),
        ])) as {
          output_text?: string;
          steps?: Array<{
            content?: Array<{
              text?: string;
              annotations?: Array<{ language_code?: string }>;
            }>;
          }>;
        };

        let rawText = typeof response?.output_text === 'string' ? response.output_text.trim() : '';
        let detectedLang = '';

        if (Array.isArray(response?.steps)) {
          const textParts: string[] = [];
          for (const step of response.steps) {
            for (const c of step?.content || []) {
              if (typeof c?.text === 'string' && c.text.trim()) {
                textParts.push(c.text.trim());
              }
              if (!detectedLang && Array.isArray(c?.annotations)) {
                for (const ann of c.annotations) {
                  if (ann?.language_code) {
                    detectedLang = ann.language_code;
                    break;
                  }
                }
              }
            }
          }
          if (!rawText && textParts.length > 0) {
            rawText = textParts.join(' ').trim();
          }
        }

        const text = rawText.normalize('NFC');
        const resolvedLang = detectScriptLanguage(
          text,
          detectedLang || (params.mode === 'auto' ? 'auto' : params.mode)
        );
        return { text, detectedLanguage: resolvedLang };
      } catch (err: unknown) {
        lastErr = err;
        const status =
          (err as { status?: number })?.status ||
          (err instanceof ProviderError ? err.status : 500);
        if (status === 404 || status === 403 || status === 400) {
          break;
        }
        if (status === 429) {
          throw new ProviderError('Gemini quota exceeded', 429, 'GEMINI_QUOTA');
        }
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }
    }
  }

  const errStatus =
    (lastErr as { status?: number })?.status ||
    (lastErr instanceof ProviderError ? lastErr.status : 502);
  throw new ProviderError(
    'Gemini transcription failed',
    errStatus,
    errStatus === 504 ? 'GEMINI_TIMEOUT' : 'GEMINI_ERROR'
  );
}

interface GroqVerboseResponse {
  text?: string;
  language?: string;
  segments?: Array<{
    text?: string;
    avg_logprob?: number;
    no_speech_prob?: number;
  }>;
}

async function callGroqTranscribe(params: {
  audioBytes: Uint8Array;
  mimeType: string;
  fileName: string;
  mode: VoiceMode;
  prompt?: string;
  apiKey: string;
}): Promise<{
  text: string;
  detectedLanguage: string;
  avgLogprob: number | null;
  lowConfidence: boolean;
}> {
  let lastErr: unknown = null;

  const groqModels =
    params.mode === 'en' ? ['whisper-large-v3-turbo', 'whisper-large-v3'] : ['whisper-large-v3'];

  for (const groqModel of groqModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const groqForm = new FormData();
        const uploadBlob = new Blob([params.audioBytes as BlobPart], { type: params.mimeType });
        groqForm.append('file', uploadBlob, params.fileName);
        groqForm.append('model', groqModel);
        groqForm.append('temperature', '0');
        groqForm.append('response_format', 'verbose_json');

      if (params.mode === 'en') {
        groqForm.append('language', 'en');
        const tail = params.prompt?.trim();
        const combinedPrompt = tail ? `${GROQ_STYLE_PROMPT_EN} ${tail}`.slice(-220) : GROQ_STYLE_PROMPT_EN;
        groqForm.append('prompt', combinedPrompt);
      } else if (params.mode === 'bn') {
        groqForm.append('language', 'bn');
        const tail = params.prompt?.trim();
        const combinedPrompt = tail ? `${GROQ_STYLE_PROMPT_BN} ${tail}`.slice(-220) : GROQ_STYLE_PROMPT_BN;
        groqForm.append('prompt', combinedPrompt);
      }

      const groqRes = await fetch(GROQ_TRANSCRIPTIONS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
        },
        body: groqForm,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });

      if (groqRes.status === 429) {
        const retryAfter = groqRes.headers.get('retry-after') || '2';
        throw new ProviderError('Groq rate limit reached', 429, 'GROQ_QUOTA', retryAfter);
      }

      if (!groqRes.ok) {
        const statusOut = groqRes.status >= 400 && groqRes.status < 500 ? groqRes.status : 502;
        if (groqRes.status === 404 && groqModels.length > 1) {
          lastErr = new ProviderError('Groq model unavailable', 404, 'GROQ_MODEL_UNAVAILABLE');
          break;
        }
        if (groqRes.status >= 500 && attempt === 0) {
          await new Promise((r) => setTimeout(r, 300));
          continue;
        }
        throw new ProviderError('Groq transcription failed', statusOut, 'GROQ_ERROR');
      }

      const data = (await groqRes.json().catch(() => ({}))) as GroqVerboseResponse;
      const segments = Array.isArray(data?.segments) ? data.segments : [];
      const rawGroqLang = (data?.language || '').trim().toLowerCase();

      const keptTexts: string[] = [];
      let logprobSum = 0;
      let logprobCount = 0;

      if (segments.length > 0) {
        for (const seg of segments) {
          const segText = typeof seg?.text === 'string' ? seg.text.trim() : '';
          const noSpeech = typeof seg?.no_speech_prob === 'number' ? seg.no_speech_prob : 0;
          const logprob = typeof seg?.avg_logprob === 'number' ? seg.avg_logprob : 0;

          if (!segText) continue;
          if (noSpeech > 0.88) continue;
          if (noSpeech > 0.72 && (logprob < -0.85 || HALLUCINATION_PATTERNS.some((re) => re.test(segText)))) {
            continue;
          }
          if (HALLUCINATION_PATTERNS.some((re) => re.test(segText)) && logprob < -0.75) {
            continue;
          }

          keptTexts.push(segText);
          if (typeof seg?.avg_logprob === 'number') {
            logprobSum += seg.avg_logprob;
            logprobCount += 1;
          }
        }
      } else if (typeof data?.text === 'string' && data.text.trim()) {
        const candidate = data.text.trim();
        if (!HALLUCINATION_PATTERNS.some((re) => re.test(candidate))) {
          keptTexts.push(candidate);
        }
      }

      const text = keptTexts.join(' ').replace(/\s+/g, ' ').trim().normalize('NFC');
      const avgLogprob = logprobCount > 0 ? logprobSum / logprobCount : null;
      const lowConfidence = avgLogprob !== null && avgLogprob < -0.85;
      const detectedLanguage =
        rawGroqLang === 'bengali' || rawGroqLang === 'bn'
          ? 'bn'
          : rawGroqLang === 'english' || rawGroqLang === 'en'
          ? 'en'
          : detectScriptLanguage(text, rawGroqLang || 'unknown');

      return { text, detectedLanguage, avgLogprob, lowConfidence };
    } catch (err: unknown) {
      lastErr = err;
      if (err instanceof ProviderError && (err.status === 429 || err.status < 500)) {
        throw err;
      }
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      if (attempt === 0 && !isTimeout) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      lastErr = new ProviderError(
        'Groq transcription failed',
        isTimeout ? 504 : 502,
        isTimeout ? 'GROQ_TIMEOUT' : 'GROQ_ERROR'
      );
      break;
    }
    }
  }

  throw lastErr instanceof ProviderError
    ? lastErr
    : new ProviderError('Groq transcription failed', 502, 'GROQ_ERROR');
}

export async function handleUnifiedTranscription(
  input: VoiceTranscribeInput
): Promise<VoiceTranscribeResult> {
  const startedAt = Date.now();
  const isBnUi = input.uiLang === 'bn' || input.mode === 'bn';

  if (input.audioBytes.byteLength === 0) {
    return {
      status: 200,
      body: {
        text: '',
        detectedLanguage: input.mode === 'auto' ? 'unknown' : input.mode,
        provider: input.mode === 'en' ? 'groq' : 'gemini',
      },
    };
  }

  if (input.audioBytes.byteLength > MAX_AUDIO_BYTES) {
    return {
      status: 413,
      body: {
        error: isBnUi
          ? 'অডিও অংশটি ৪ এমবি সীমার চেয়ে বড় হয়ে গেছে।'
          : 'Audio segment exceeds maximum upload size (4 MB).',
        code: 'TOO_LARGE',
      },
    };
  }

  const identity = await resolveRequesterIdentity({
    authHeader: input.authHeader,
    userIdHeader: input.userIdHeader,
    guestIdHeader: input.guestIdHeader,
    clientIp: input.clientIp,
  });

  const rateMax = Math.round(getEnvNumber('VOICE_RATE_LIMIT_MAX', 30));
  const limitMinutes = identity.isGuest
    ? getEnvNumber('VOICE_DAILY_LIMIT_GUEST_MINUTES', 10)
    : getEnvNumber('VOICE_DAILY_LIMIT_USER_MINUTES', 30);

  const [rateCheck, usedSeconds] = await Promise.all([
    checkRateLimit(identity.rateKey, rateMax, 60_000),
    getDailyUsedSeconds(identity.dailyKey),
  ]);

  if (!rateCheck.allowed) {
    return {
      status: 429,
      headers: { 'Retry-After': String(Math.max(1, rateCheck.retryAfterSeconds)) },
      body: {
        error: isBnUi
          ? 'অনেক বেশি অনুরোধ হয়েছে, একটু পর আবার চেষ্টা করুন।'
          : 'Too many transcription requests. Please wait a moment.',
        code: 'RATE_LIMIT',
      },
    };
  }

  const usedMinutes = Math.round((usedSeconds / 60) * 10) / 10;

  if (usedSeconds >= limitMinutes * 60) {
    return {
      status: 429,
      headers: { 'Retry-After': '3600' },
      body: {
        error: isBnUi
          ? `আজকের ভয়েস টাইপিং সীমা (${limitMinutes} মিনিট) শেষ হয়েছে। আগামীকাল আবার চেষ্টা করুন।`
          : `Daily voice typing limit (${limitMinutes} minutes) reached. Please try again tomorrow.`,
        code: 'DAILY_LIMIT_REACHED',
        dailyLimitReached: true,
        limitMinutes,
        usedMinutes,
      },
    };
  }

  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const groqKey = (process.env.GROQ_API_KEY || '').trim();

  if (!geminiKey && !groqKey) {
    return {
      status: 503,
      body: {
        error: isBnUi
          ? 'ভয়েস ট্রান্সক্রিপশন সার্ভিস কনফিগার করা নেই।'
          : 'Speech transcription service is not configured.',
        code: 'NOT_CONFIGURED',
      },
    };
  }

  const durationSec = estimateAudioDurationSec(input.audioBytes.byteLength, input.durationSec);
  let isZeroEnergyWav = false;
  if (/audio\/wav|wave/i.test(input.mimeType) && input.audioBytes.byteLength > 44) {
    let maxSampleAbs = 0;
    const view = new DataView(input.audioBytes.buffer, input.audioBytes.byteOffset, input.audioBytes.byteLength);
    for (let offset = 44; offset + 1 < input.audioBytes.byteLength; offset += 2) {
      const sample = Math.abs(view.getInt16(offset, true));
      if (sample > maxSampleAbs) maxSampleAbs = sample;
      if (maxSampleAbs > 12) break;
    }
    if (maxSampleAbs <= 12) {
      isZeroEnergyWav = true;
    }
  }
  const audioBase64 = Buffer.from(input.audioBytes).toString('base64');
  const fileName = inferAudioFilename(input.mimeType, input.originalName);

  let finalProvider: VoiceProvider = input.mode === 'en' ? 'groq' : 'gemini';
  let finalText = '';
  let detectedLanguage = input.mode === 'auto' ? 'unknown' : input.mode;
  let fallbackUsed = false;
  let errorCode: string | undefined;

  try {
    if (isZeroEnergyWav) {
      finalText = '';
    } else if (input.mode === 'auto' || input.mode === 'bn') {
      if (geminiKey) {
        try {
          const gemRes = await callGeminiTranscribe({
            audioBase64,
            mimeType: input.mimeType,
            originalName: input.originalName,
            mode: input.mode,
            hasSpeech: input.hasSpeech,
            apiKey: geminiKey,
          });
          finalProvider = 'gemini';
          finalText = gemRes.text;
          detectedLanguage = gemRes.detectedLanguage;
        } catch (gemErr: unknown) {
          errorCode = gemErr instanceof ProviderError ? gemErr.code : 'GEMINI_ERROR';
          if (!groqKey) throw gemErr;
          fallbackUsed = true;
          const groqRes = await callGroqTranscribe({
            audioBytes: input.audioBytes,
            mimeType: input.mimeType,
            fileName,
            mode: input.mode,
            prompt: input.prompt,
            apiKey: groqKey,
          });
          finalProvider = 'groq';
          finalText = groqRes.text;
          detectedLanguage = groqRes.detectedLanguage;
        }
      } else {
        const groqRes = await callGroqTranscribe({
          audioBytes: input.audioBytes,
          mimeType: input.mimeType,
          fileName,
          mode: input.mode,
          prompt: input.prompt,
          apiKey: groqKey,
        });
        finalProvider = 'groq';
        finalText = groqRes.text;
        detectedLanguage = groqRes.detectedLanguage;
      }
    } else {
      if (groqKey) {
        let shouldFallbackToGemini = false;
        try {
          const groqRes = await callGroqTranscribe({
            audioBytes: input.audioBytes,
            mimeType: input.mimeType,
            fileName,
            mode: 'en',
            prompt: input.prompt,
            apiKey: groqKey,
          });
          finalProvider = 'groq';
          finalText = groqRes.text;
          detectedLanguage = groqRes.detectedLanguage;

          const notEnglish =
            Boolean(finalText) &&
            groqRes.detectedLanguage !== 'en' &&
            groqRes.detectedLanguage !== 'english';
          const emptyWithSpeech = !finalText && Boolean(input.hasSpeech);

          if (notEnglish || groqRes.lowConfidence || emptyWithSpeech) {
            shouldFallbackToGemini = true;
            errorCode = notEnglish
              ? 'GROQ_NON_EN'
              : groqRes.lowConfidence
              ? 'GROQ_LOW_CONF'
              : 'GROQ_EMPTY_SPEECH';
          }
        } catch (groqErr: unknown) {
          errorCode = groqErr instanceof ProviderError ? groqErr.code : 'GROQ_ERROR';
          if (!geminiKey) throw groqErr;
          shouldFallbackToGemini = true;
        }

        if (shouldFallbackToGemini && geminiKey) {
          fallbackUsed = true;
          const gemRes = await callGeminiTranscribe({
            audioBase64,
            mimeType: input.mimeType,
            originalName: input.originalName,
            mode: 'en',
            hasSpeech: input.hasSpeech,
            apiKey: geminiKey,
          });
          finalProvider = 'gemini';
          finalText = gemRes.text;
          detectedLanguage = gemRes.detectedLanguage;
        }
      } else {
        const gemRes = await callGeminiTranscribe({
          audioBase64,
          mimeType: input.mimeType,
          originalName: input.originalName,
          mode: 'en',
          hasSpeech: input.hasSpeech,
          apiKey: geminiKey,
        });
        finalProvider = 'gemini';
        finalText = gemRes.text;
        detectedLanguage = gemRes.detectedLanguage;
      }
    }

    const postStartMs = Date.now();
    if (finalText) {
      finalText = cleanBasicPunctuationSpacing(finalText);
    }
    const postProcessMs = Date.now() - postStartMs;

    void addDailyUsedSeconds(identity.dailyKey, durationSec);

    const latencyMs = Date.now() - startedAt;
    console.info(
      '[VoiceTranscribe]',
      JSON.stringify({
        provider: finalProvider,
        mode: input.mode,
        durationSec,
        latencyMs,
        postProcessMs,
        success: true,
        fallbackUsed,
        ...(errorCode ? { fallbackReason: errorCode } : {}),
      })
    );

    return {
      status: 200,
      body: {
        text: finalText,
        detectedLanguage,
        provider: finalProvider,
      },
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - startedAt;
    const status = err instanceof ProviderError ? err.status : 500;
    const code = err instanceof ProviderError ? err.code : 'TRANSCRIBE_ERROR';

    console.info(
      '[VoiceTranscribe]',
      JSON.stringify({
        provider: finalProvider,
        mode: input.mode,
        durationSec,
        latencyMs,
        success: false,
        fallbackUsed,
        errorCode: code,
      })
    );

    const isTimeout = status === 504;
    return {
      status: isTimeout ? 504 : status === 429 ? 429 : 502,
      headers: err instanceof ProviderError && err.retryAfter ? { 'Retry-After': err.retryAfter } : undefined,
      body: {
        error: isTimeout
          ? isBnUi
            ? 'ভয়েস প্রসেস করতে সময় বেশি লাগছে। আবার চেষ্টা করুন।'
            : 'Transcription request timed out. Please try again.'
          : status === 429
          ? isBnUi
            ? 'সার্ভারের ভয়েস সীমা সাময়িকভাবে পূর্ণ। কিছুক্ষণ পর আবার চেষ্টা করুন।'
            : 'Transcription capacity temporarily reached. Please retry shortly.'
          : isBnUi
          ? 'ভয়েস টেক্সটে রূপান্তর করা যায়নি। আবার চেষ্টা করুন।'
          : 'Audio transcription failed. Please try again.',
        code,
      },
    };
  }
}
