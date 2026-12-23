import { GoogleGenAI, Modality } from '@google/genai';
import {
  checkGloryRateLimit,
  getGloryQuotaStatus,
  recordGloryTokenUsage,
  type GlorySubject,
} from './gloryQuotaService';

const VOICE_USER_DAILY_SESSIONS = Number.parseInt(process.env.GLORY_VOICE_USER_DAILY_SESSIONS || '15', 10) || 15;
const VOICE_GUEST_DAILY_SESSIONS = Number.parseInt(process.env.GLORY_VOICE_GUEST_DAILY_SESSIONS || '3', 10) || 3;
const VOICE_IP_DAILY_SESSIONS = Number.parseInt(process.env.GLORY_VOICE_IP_DAILY_SESSIONS || '25', 10) || 25;
const VOICE_MAX_SESSION_SECONDS = 600; // 10 minutes hard ceiling per ephemeral session
const VOICE_SESSION_TOKEN_COST = 500; // Counts toward daily quota bar to prevent quota bypass

const voiceSessionCounters = new Map<string, { date: string; count: number }>();

function getDhakaDateStr(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function getVoiceApiKey(): string {
  return (process.env.GEMINI_API_KEY || '').replace(/^["']|["']$/g, '').trim();
}

export function getGloryVoiceModel(): string {
  return (process.env.GLORY_VOICE_MODEL || 'gemini-3.8-live').trim();
}

function incrementCounter(key: string, date: string): number {
  const existing = voiceSessionCounters.get(key);
  if (!existing || existing.date !== date) {
    voiceSessionCounters.set(key, { date, count: 1 });
    return 1;
  }
  existing.count += 1;
  return existing.count;
}

function getCounter(key: string, date: string): number {
  const existing = voiceSessionCounters.get(key);
  if (!existing || existing.date !== date) return 0;
  return existing.count;
}

export interface GloryVoiceTokenResult {
  token: string;
  model: string;
  expiresAtIso: string;
  maxSessionSeconds: number;
  remainingSessionsToday: number;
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

  // 2. Daily text/overall quota check
  const quota = await getGloryQuotaStatus(subject);
  if (quota.isExhausted) {
    throw new Error('QUOTA_EXHAUSTED');
  }

  // 3. Dedicated daily voice session limits (subject + IP)
  const today = getDhakaDateStr();
  const subjectLimit = subject.isGuest ? VOICE_GUEST_DAILY_SESSIONS : VOICE_USER_DAILY_SESSIONS;
  const usedSubject = getCounter(`sub:${subject.subjectKey}`, today);
  if (usedSubject >= subjectLimit) {
    throw new Error('VOICE_SESSION_LIMIT_REACHED');
  }

  if (subject.ipSubjectKey) {
    const usedIp = getCounter(`ip:${subject.ipSubjectKey}`, today);
    if (usedIp >= VOICE_IP_DAILY_SESSIONS) {
      throw new Error('VOICE_IP_LIMIT_REACHED');
    }
  }

  // 4. Mint single-use, short-lived ephemeral token locked to gemini-3.8-live
  const model = getGloryVoiceModel();
  const expireTime = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const newSessionExpireTime = new Date(Date.now() + 2 * 60 * 1000).toISOString();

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

  const nextUsed = incrementCounter(`sub:${subject.subjectKey}`, today);
  if (subject.ipSubjectKey) {
    incrementCounter(`ip:${subject.ipSubjectKey}`, today);
  }
  await recordGloryTokenUsage(subject, VOICE_SESSION_TOKEN_COST);

  return {
    token: authToken.name,
    model,
    expiresAtIso: expireTime,
    maxSessionSeconds: VOICE_MAX_SESSION_SECONDS,
    remainingSessionsToday: Math.max(0, subjectLimit - nextUsed),
  };
}
