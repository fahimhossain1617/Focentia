import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export const MAX_GLORY_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB

export function computeSpeechTimeoutMs(durationSec?: number): number {
  const safeDuration =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
      ? durationSec
      : 0;
  return Math.max(25_000, Math.min(90_000, Math.round((25 + safeDuration * 0.35) * 1000)));
}

const DEFAULT_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const MODEL_SKIP_TTL_MS = 15 * 60 * 1000; // 15 minutes
const skippedModelsUntil = new Map<string, number>();

function isModelSkipped(modelId: string, now: number = Date.now()): boolean {
  const until = skippedModelsUntil.get(modelId);
  if (!until) return false;
  if (now >= until) {
    skippedModelsUntil.delete(modelId);
    return false;
  }
  return true;
}

function markModelSkipped(modelId: string, now: number = Date.now()): void {
  if (modelId === DEFAULT_FALLBACK_MODEL) return;
  skippedModelsUntil.set(modelId, now + MODEL_SKIP_TTL_MS);
  if (skippedModelsUntil.size > 32) {
    const oldestKey = skippedModelsUntil.keys().next().value;
    if (oldestKey) skippedModelsUntil.delete(oldestKey);
  }
}

const BANGLA_TRANSCRIPTION_PROMPT = [
  'Transcribe this audio strictly verbatim from the very first word to the very last word, including whispered, soft, quiet, or trailing-off speech.',
  '- Bangladeshi Bengali speech: standard Bengali script (বাংলা লিপি) with exact conjuncts (যুক্তবর্ণ), e.g. সৃজনশীল, বিজ্ঞান, শিক্ষার্থী, যুক্তবর্ণ, প্রযুক্তি, স্বাস্থ্য, দৃষ্টিভঙ্গি, উচ্চাকাঙ্ক্ষা, বিশ্ববিদ্যালয়, দায়িত্ব, অর্থনীতি, ব্যবস্থাপনা, স্পষ্টভাবে, গুরুত্বপূর্ণ.',
  '- Keep English words, technical terms, questions, and names spoken in English in English script (do NOT transliterate English words like Newton, second law, calculus, PDF, AI, listen, listening into Bangla).',
  '- Do NOT invent missing words, do NOT autocomplete grammar, do NOT translate between Bangla and English, and do NOT rewrite, summarize, or add labels, commentary, markdown, or surrounding quotes.',
  '- Use natural punctuation (।, ?, ,) only where implied by intonation.',
  '- Output ONLY the exact verbatim transcript text, or exactly [SILENCE] if there is genuinely no speech.',
].join('\n');

let cachedAi: { key: string; client: GoogleGenAI } | null = null;

function getGeminiClient(apiKey: string): GoogleGenAI {
  if (cachedAi && cachedAi.key === apiKey) {
    return cachedAi.client;
  }
  const client = new GoogleGenAI({ apiKey });
  cachedAi = { key: apiKey, client };
  return client;
}

const ALLOWED_AUDIO_MIME_MAP: Record<string, string> = {
  'audio/webm': 'audio/webm',
  'video/webm': 'audio/webm',
  'audio/ogg': 'audio/ogg',
  'audio/opus': 'audio/ogg',
  'audio/mp4': 'audio/mp4',
  'video/mp4': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/aac': 'audio/aac',
  'audio/x-aac': 'audio/aac',
  'audio/wav': 'audio/wav',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/mpeg': 'audio/mpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/flac': 'audio/flac',
  'audio/x-flac': 'audio/flac',
  'audio/3gpp': 'audio/3gpp',
  'audio/3gp': 'audio/3gpp',
  'audio/3gpp2': 'audio/3gpp2',
};

const EXT_MIME_MAP: Record<string, string> = {
  '.webm': 'audio/webm',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.mp4': 'audio/mp4',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.mpeg': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.3gp': 'audio/3gpp',
};

export type GloryDetectedLanguage = 'bn' | 'en' | 'mixed' | 'unknown';

export type GlorySpeechErrorCode =
  | 'NO_SPEECH_KEY'
  | 'AUDIO_MISSING'
  | 'AUDIO_TOO_LARGE'
  | 'AUDIO_UNSUPPORTED_TYPE'
  | 'RATE_LIMITED'
  | 'SPEECH_TIMEOUT'
  | 'SPEECH_UNAVAILABLE'
  | 'SPEECH_FAILED';

export class GlorySpeechError extends Error {
  readonly code: GlorySpeechErrorCode;
  readonly status: number;
  readonly messageEn: string;
  readonly messageBn: string;

  constructor(
    code: GlorySpeechErrorCode,
    status: number,
    messageEn: string,
    messageBn: string
  ) {
    super(code);
    this.name = 'GlorySpeechError';
    this.code = code;
    this.status = status;
    this.messageEn = messageEn;
    this.messageBn = messageBn;
  }

  localized(isEn: boolean): string {
    return isEn ? this.messageEn : this.messageBn;
  }
}

export interface GloryTranscribeInput {
  audioBytes: Uint8Array;
  mimeType?: string;
  fileName?: string;
  durationSec?: number;
}

export interface GloryTranscribeResult {
  text: string;
  detectedLanguage: GloryDetectedLanguage;
  isSilence: boolean;
  modelId: string;
  modelLatencyMs: number;
}

function getSpeechApiKey(): string {
  // Strictly uses the separate server-only GEMINI_API_KEY (NEVER GLORY_GEMINI_API_KEY or NEXT_PUBLIC_*).
  return (process.env.GEMINI_API_KEY || '').replace(/^["']|["']$/g, '').trim();
}

function getPrimarySpeechModel(): string {
  const configured = (process.env.GLORY_SPEECH_MODEL || '').replace(/^["']|["']$/g, '').trim();
  return configured || DEFAULT_PRIMARY_MODEL;
}

export function resolveSupportedAudioMimeType(rawMime?: string, fileName?: string): string | null {
  const baseMime = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (baseMime && ALLOWED_AUDIO_MIME_MAP[baseMime]) {
    return ALLOWED_AUDIO_MIME_MAP[baseMime];
  }

  if (fileName) {
    const lower = fileName.trim().toLowerCase();
    const dotIdx = lower.lastIndexOf('.');
    if (dotIdx >= 0) {
      const ext = lower.slice(dotIdx);
      if (EXT_MIME_MAP[ext]) {
        return EXT_MIME_MAP[ext];
      }
    }
  }

  if (baseMime.startsWith('audio/')) {
    return baseMime;
  }

  return null;
}

function sanitizeDurationSec(raw?: number): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return undefined;
  return Math.round(raw * 100) / 100;
}

/**
 * Normalizes a transcript to Unicode NFC and cleans punctuation spacing safely
 * without altering, translating, or rewriting words.
 */
export function normalizeGloryTranscript(raw: string): { text: string; isSilence: boolean } {
  const nfc = (raw || '').normalize('NFC').trim();
  if (!nfc) {
    return { text: '', isSilence: false };
  }

  const silenceStripped = nfc
    .replace(/^["'“”‘’`\s]*\[SILENCE\]["'“”‘’`।.!?\s]*$/i, '')
    .trim();
  if (!silenceStripped) {
    return { text: '', isSilence: true };
  }

  const cleaned = silenceStripped
    .replace(/\r?\n+/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([।,?!;:])/g, '$1')
    .replace(/([।?!,])(?=[\u0980-\u09FFA-Za-z])/g, '$1 ')
    .trim();

  return { text: cleaned, isSilence: false };
}

export function detectTranscriptLanguage(text: string): GloryDetectedLanguage {
  if (!text) return 'unknown';
  const bnMatches = text.match(/[\u0980-\u09FF]/g);
  const enMatches = text.match(/[A-Za-z]/g);
  const bnCount = bnMatches ? bnMatches.length : 0;
  const enCount = enMatches ? enMatches.length : 0;

  if (bnCount === 0 && enCount === 0) return 'unknown';
  if (bnCount > 0 && enCount === 0) return 'bn';
  if (enCount > 0 && bnCount === 0) return 'en';
  return 'mixed';
}

function extractHttpStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const candidate = err as {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
    message?: unknown;
    error?: { code?: unknown; status?: unknown; message?: unknown };
  };
  if (typeof candidate.status === 'number') return candidate.status;
  if (typeof candidate.statusCode === 'number') return candidate.statusCode;
  if (typeof candidate.code === 'number' && candidate.code >= 400 && candidate.code <= 599) {
    return candidate.code;
  }
  if (
    typeof candidate.error?.code === 'number' &&
    candidate.error.code >= 400 &&
    candidate.error.code <= 599
  ) {
    return candidate.error.code;
  }
  const msg = [
    typeof candidate.message === 'string' ? candidate.message : '',
    typeof candidate.error?.message === 'string' ? candidate.error.message : '',
    typeof candidate.error?.status === 'string' ? candidate.error.status : '',
  ].join(' ');
  const match = msg.match(/\b(400|401|403|404|408|429|500|502|503|504)\b/);
  if (match) return Number.parseInt(match[1], 10);
  if (/NOT_FOUND/i.test(msg)) return 404;
  return undefined;
}

function isModelUnsupportedOrNotFound(status?: number, err?: unknown): boolean {
  if (status === 404 || status === 400) return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return /not[_\s-]?found|unsupported|not supported|model.*not available|does not exist/i.test(msg);
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { name?: unknown; code?: unknown; message?: unknown };
  const name = typeof candidate.name === 'string' ? candidate.name : '';
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  const msg = typeof candidate.message === 'string' ? candidate.message : '';
  return (
    name === 'AbortError' ||
    code === 'ETIMEDOUT' ||
    code === 'ABORT_ERR' ||
    /timeout|timed out|deadline exceeded/i.test(msg)
  );
}

function isAuthError(status?: number, err?: unknown): boolean {
  if (status === 401 || status === 403) return true;
  const msg = err instanceof Error ? err.message : '';
  return /API_KEY_INVALID|invalid api key|permission denied/i.test(msg);
}

function resolveThinkingLevel(modelId: string): {
  level: ThinkingLevel;
  label: 'MINIMAL' | 'LOW';
} | null {
  // Dedicated transcribe models do not take thinkingConfig.
  if (/transcribe/i.test(modelId)) {
    return null;
  }
  // NEVER send thinkingLevel 'minimal' to gemini-3.8-flash.
  if (/gemini-3\.8/i.test(modelId)) {
    return { level: ThinkingLevel.LOW, label: 'LOW' };
  }
  if (/flash-lite/i.test(modelId)) {
    return { level: ThinkingLevel.MINIMAL, label: 'MINIMAL' };
  }
  return { level: ThinkingLevel.MINIMAL, label: 'MINIMAL' };
}

function logSpeechMetadata(meta: {
  modelId: string;
  thinkingLevel: 'MINIMAL' | 'LOW' | 'NONE';
  modelLatencyMs: number;
  audioBytes: number;
  durationSec?: number;
  isSilence: boolean;
  success: boolean;
  fallbackUsed?: boolean;
  errorCode?: string;
}): void {
  // Strictly metadata-only logging: NEVER audio bytes, transcripts, prompts, or API keys.
  const payload: Record<string, string | number | boolean> = {
    modelId: meta.modelId,
    thinkingLevel: meta.thinkingLevel,
    modelLatencyMs: meta.modelLatencyMs,
    audioBytes: meta.audioBytes,
    isSilence: meta.isSilence,
    success: meta.success,
  };
  if (meta.durationSec !== undefined) payload.durationSec = meta.durationSec;
  if (meta.fallbackUsed) payload.fallbackUsed = true;
  if (meta.errorCode) payload.errorCode = meta.errorCode;
  console.info('[glorySpeech]', JSON.stringify(payload));
}

function extractTextFromResponseParts(response: any): string {
  const parts = response?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts) && parts.length > 0) {
    return parts
      .filter((p: any) => !p?.thought && typeof p?.text === 'string')
      .map((p: any) => p.text)
      .join('');
  }
  return typeof response?.text === 'string' ? response.text : '';
}

async function callGeminiTranscribe(params: {
  ai: GoogleGenAI;
  modelId: string;
  thinkingLevel: ThinkingLevel | null;
  base64Audio: string;
  mimeType: string;
  timeoutMs: number;
}): Promise<string> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      const timeoutErr = new Error('SPEECH_REQUEST_TIMEOUT');
      timeoutErr.name = 'AbortError';
      reject(timeoutErr);
    }, params.timeoutMs);
  });

  try {
    const config: Record<string, unknown> = {
      temperature: 0,
      abortSignal: controller.signal,
    };
    if (params.thinkingLevel) {
      // NEVER send thinkingLevel 'minimal' to gemini-3.8-flash.
      config.thinkingConfig = { thinkingLevel: params.thinkingLevel };
    }

    const requestPromise = params.ai.models.generateContent({
      model: params.modelId,
      contents: [
        {
          role: 'user',
          parts: [
            { text: BANGLA_TRANSCRIPTION_PROMPT },
            {
              inlineData: {
                mimeType: params.mimeType,
                data: params.base64Audio,
              },
            },
          ],
        },
      ],
      config,
    });

    const response = await Promise.race([requestPromise, timeoutPromise]);
    return extractTextFromResponseParts(response);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function transcribeGloryAudio(
  input: GloryTranscribeInput
): Promise<GloryTranscribeResult> {
  if (!input.audioBytes || input.audioBytes.byteLength === 0) {
    throw new GlorySpeechError(
      'AUDIO_MISSING',
      400,
      'No audio recording was received.',
      'কোনো অডিও রেকর্ডিং পাওয়া যায়নি।'
    );
  }

  if (input.audioBytes.byteLength > MAX_GLORY_AUDIO_BYTES) {
    throw new GlorySpeechError(
      'AUDIO_TOO_LARGE',
      413,
      'Audio recording exceeds the 4 MB limit.',
      'অডিও রেকর্ডিং ৪ MB সীমার বেশি হয়ে গেছে।'
    );
  }

  const normalizedMime = resolveSupportedAudioMimeType(input.mimeType, input.fileName);
  if (!normalizedMime) {
    throw new GlorySpeechError(
      'AUDIO_UNSUPPORTED_TYPE',
      415,
      'Unsupported audio format. Please record again.',
      'এই অডিও ফরম্যাটটি সাপোর্ট করে না। আবার রেকর্ড করো।'
    );
  }

  const apiKey = getSpeechApiKey();
  if (!apiKey) {
    throw new GlorySpeechError(
      'NO_SPEECH_KEY',
      503,
      'Glory voice transcription is not configured right now.',
      'গ্লোরি ভয়েস ট্রান্সক্রিপশন সার্ভিস এই মুহূর্তে সেট করা নেই।'
    );
  }

  const primaryModel = getPrimarySpeechModel();
  const rawCandidates =
    primaryModel === DEFAULT_FALLBACK_MODEL
      ? [primaryModel]
      : [primaryModel, DEFAULT_FALLBACK_MODEL];
  const candidates = rawCandidates.filter(
    (modelId) => modelId === DEFAULT_FALLBACK_MODEL || !isModelSkipped(modelId)
  );
  const durationSec = sanitizeDurationSec(input.durationSec);
  const timeoutMs = computeSpeechTimeoutMs(durationSec);
  const audioBytes = input.audioBytes.byteLength;
  const base64Audio = Buffer.from(input.audioBytes).toString('base64');
  const ai = getGeminiClient(apiKey);
  const startedAt = Date.now();

  let lastErr: unknown = null;
  for (let i = 0; i < candidates.length; i++) {
    const modelId = candidates[i];
    const thinking = resolveThinkingLevel(modelId);
    const attemptStart = Date.now();
    try {
      const rawText = await callGeminiTranscribe({
        ai,
        modelId,
        thinkingLevel: thinking ? thinking.level : null,
        base64Audio,
        mimeType: normalizedMime,
        timeoutMs,
      });

      const modelLatencyMs = Math.max(0, Date.now() - attemptStart);
      const normalized = normalizeGloryTranscript(rawText);
      const isEmpty = !normalized.text && !normalized.isSilence;
      const isSilence = normalized.isSilence || isEmpty;

      logSpeechMetadata({
        modelId,
        thinkingLevel: thinking ? thinking.label : 'NONE',
        modelLatencyMs,
        audioBytes,
        durationSec,
        isSilence,
        success: !isEmpty,
        fallbackUsed: i > 0,
        ...(isEmpty ? { errorCode: 'EMPTY_RESPONSE' } : {}),
      });

      return {
        text: normalized.text,
        detectedLanguage: detectTranscriptLanguage(normalized.text),
        isSilence,
        modelId,
        modelLatencyMs,
      };
    } catch (err) {
      lastErr = err;
      const status = extractHttpStatus(err);
      const timedOut = isTimeoutError(err);
      const attemptMs = Math.max(0, Date.now() - attemptStart);

      logSpeechMetadata({
        modelId,
        thinkingLevel: thinking ? thinking.label : 'NONE',
        modelLatencyMs: attemptMs,
        audioBytes,
        durationSec,
        isSilence: false,
        success: false,
        fallbackUsed: i > 0,
        errorCode: timedOut ? 'TIMEOUT' : status ? `HTTP_${status}` : 'API_ERROR',
      });

      if (isModelUnsupportedOrNotFound(status, err)) {
        markModelSkipped(modelId);
        if (i < candidates.length - 1) {
          continue;
        }
      }
      if (isAuthError(status, err)) {
        break;
      }
      if (i < candidates.length - 1) {
        continue;
      }
    }
  }

  const totalMs = Math.max(0, Date.now() - startedAt);
  void totalMs;
  const status = extractHttpStatus(lastErr);
  const timedOut = isTimeoutError(lastErr);

  if (isAuthError(status, lastErr)) {
    throw new GlorySpeechError(
      'NO_SPEECH_KEY',
      503,
      'Glory voice transcription key is invalid or unauthorized.',
      'ভয়েস ট্রান্সক্রিপশন কী সঠিক নয় বা অনুমতি নেই।'
    );
  }

  if (timedOut) {
    throw new GlorySpeechError(
      'SPEECH_TIMEOUT',
      503,
      'Voice transcription timed out. Please try again.',
      'ভয়েস বুঝতে বেশি সময় লাগছে। আবার চেষ্টা করো।'
    );
  }

  if (status === 429 || status === 503) {
    throw new GlorySpeechError(
      'SPEECH_UNAVAILABLE',
      503,
      'Voice service is temporarily busy. Please try again in a moment.',
      'ভয়েস সার্ভিস এখন ব্যস্ত আছে। একটু পরে আবার চেষ্টা করো।'
    );
  }

  throw new GlorySpeechError(
    'SPEECH_FAILED',
    502,
    'Could not transcribe audio right now. Please try again.',
    'এই মুহূর্তে অডিওটি লেখায় রূপান্তর করা যায়নি। আবার চেষ্টা করো।'
  );
}
