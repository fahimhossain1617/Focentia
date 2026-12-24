import { GoogleGenAI, Modality } from '@google/genai';
import {
  checkGloryRateLimit,
  type GlorySubject,
} from './gloryQuotaService';

const DEFAULT_USER_DAILY_MINUTES = 0;
const DEFAULT_GUEST_DAILY_MINUTES = 0;
const UNLIMITED_SESSION_SECONDS = 900;

const voiceSecondsUsed = new Map<string, { date: string; seconds: number }>();
const activeVoiceSessions = new Map<string, { sessionId: string; expiresAtMs: number }>();

function getDhakaDateStr(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function getEnvNonNegativeInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw.trim() === '') return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function getVoiceDailyLimitSeconds(isGuest: boolean): number {
  const minutes = isGuest
    ? getEnvNonNegativeInt('GLORY_VOICE_GUEST_DAILY_MINUTES', DEFAULT_GUEST_DAILY_MINUTES)
    : getEnvNonNegativeInt('GLORY_VOICE_USER_DAILY_MINUTES', DEFAULT_USER_DAILY_MINUTES);
  return minutes * 60;
}

function getVoiceApiKey(): string {
  return (process.env.GEMINI_API_KEY || '').replace(/^["']|["']$/g, '').trim();
}

export function getGloryVoiceModel(): string {
  return (process.env.GLORY_VOICE_MODEL || 'gemini-3.8-live').trim();
}

function getUsedSeconds(key: string, date: string): number {
  const existing = voiceSecondsUsed.get(key);
  if (!existing || existing.date !== date) return 0;
  return existing.seconds;
}

export function recordGloryVoiceSeconds(subject: GlorySubject, elapsedSeconds: number): {
  usedSecondsToday: number;
  remainingSecondsToday: number;
  limitSecondsToday: number;
} {
  activeVoiceSessions.delete(subject.subjectKey);
  const today = getDhakaDateStr();
  const limitSecondsToday = getVoiceDailyLimitSeconds(subject.isGuest);
  const safeAdd = Math.max(0, Math.round(elapsedSeconds));
  const current = getUsedSeconds(subject.subjectKey, today);
  if (limitSecondsToday === 0) {
    const next = current + safeAdd;
    voiceSecondsUsed.set(subject.subjectKey, { date: today, seconds: next });
    return {
      usedSecondsToday: next,
      remainingSecondsToday: UNLIMITED_SESSION_SECONDS,
      limitSecondsToday: 0,
    };
  }
  const boundedAdd = Math.min(limitSecondsToday, safeAdd);
  const next = Math.min(limitSecondsToday, current + boundedAdd);
  voiceSecondsUsed.set(subject.subjectKey, { date: today, seconds: next });
  return {
    usedSecondsToday: next,
    remainingSecondsToday: Math.max(0, limitSecondsToday - next),
    limitSecondsToday,
  };
}

export function getGloryVoiceQuotaStatus(subject: GlorySubject): {
  usedSecondsToday: number;
  remainingSecondsToday: number;
  limitSecondsToday: number;
  isExhausted: boolean;
} {
  const today = getDhakaDateStr();
  const limitSecondsToday = getVoiceDailyLimitSeconds(subject.isGuest);
  const usedSecondsToday = getUsedSeconds(subject.subjectKey, today);
  if (limitSecondsToday === 0) {
    return {
      usedSecondsToday,
      remainingSecondsToday: UNLIMITED_SESSION_SECONDS,
      limitSecondsToday: 0,
      isExhausted: false,
    };
  }
  const remainingSecondsToday = Math.max(0, limitSecondsToday - usedSecondsToday);
  return {
    usedSecondsToday,
    remainingSecondsToday,
    limitSecondsToday,
    isExhausted: remainingSecondsToday <= 0,
  };
}

export interface GloryVoiceTokenResult {
  token: string;
  model: string;
  expiresAtIso: string;
  maxSessionSeconds: number;
  remainingSecondsToday: number;
  limitSecondsToday: number;
}

export async function mintGloryVoiceToken(subject: GlorySubject): Promise<GloryVoiceTokenResult> {
  const apiKey = getVoiceApiKey();
  if (!apiKey) {
    throw new Error('NO_KEY:GEMINI_API_KEY');
  }

  // 1. Burst rate limit
  const rate = await checkGloryRateLimit(subject.subjectKey);
  if (!rate.allowed) {
    throw new Error('RATE_LIMITED');
  }

  // 1b. One active voice session per user/device
  const existingActive = activeVoiceSessions.get(subject.subjectKey);
  if (existingActive && existingActive.expiresAtMs > Date.now()) {
    throw new Error('VOICE_SESSION_ACTIVE');
  }

  // 2. Daily voice minutes limit (0 = unlimited)
  const limitSecondsToday = getVoiceDailyLimitSeconds(subject.isGuest);
  const today = getDhakaDateStr();
  const usedSecondsToday = getUsedSeconds(subject.subjectKey, today);
  const remainingSecondsToday =
    limitSecondsToday === 0
      ? UNLIMITED_SESSION_SECONDS
      : Math.max(0, limitSecondsToday - usedSecondsToday);
  if (limitSecondsToday > 0 && remainingSecondsToday <= 0) {
    throw new Error('VOICE_LIMIT_REACHED');
  }

  // 3. Mint single-use ephemeral token expiring with the exact remaining daily voice time
  const model = getGloryVoiceModel();
  const maxSessionSeconds = remainingSecondsToday;
  const expireTime = new Date(Date.now() + maxSessionSeconds * 1000).toISOString();
  const newSessionExpireTime = new Date(
    Date.now() + Math.min(maxSessionSeconds, 120) * 1000
  ).toISOString();

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: 'v1alpha' },
  });

  const authToken = await ai.authTokens.create({
    config: {
      uses: 1,
      expireTime,
      newSessionExpireTime,
      liveConnectConstraints: {
        model,
        config: {
          responseModalities: [Modality.AUDIO],
          temperature: 0.6,
        },
      },
    },
  });

  if (!authToken?.name) {
    throw new Error('EPHEMERAL_TOKEN_FAILED');
  }

  activeVoiceSessions.set(subject.subjectKey, {
    sessionId: authToken.name,
    expiresAtMs: Date.now() + maxSessionSeconds * 1000,
  });

  return {
    token: authToken.name,
    model,
    expiresAtIso: expireTime,
    maxSessionSeconds,
    remainingSecondsToday,
    limitSecondsToday,
  };
}
