import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { pool } from './db';
import { checkRateLimitAsync } from './rateLimiter';
import type { GloryQuotaStatus } from '@/types/glory';

const DEFAULT_USER_DAILY_LIMIT = 0;
const DEFAULT_GUEST_DAILY_LIMIT = 10000;
const DEFAULT_GUEST_IP_DAILY_LIMIT = 50000;
const DEFAULT_GUEST_PDF_MAX_PAGES = 10;
const DEFAULT_USER_PDF_MAX_PAGES = 0;
const DHAKA_TZ = 'Asia/Dhaka';
const RATE_LIMIT_MAX_PER_MIN = 15;
const RATE_LIMIT_WINDOW_MS = 60_000;

export interface GlorySubject {
  subjectKey: string;
  ipSubjectKey?: string;
  subjectType: 'user' | 'guest';
  limit: number;
  isGuest: boolean;
}

const memoryQuotaFallback = new Map<string, number>();
let supabaseServerClient: SupabaseClient | null = null;

function getSupabaseServerClient(): SupabaseClient | null {
  if (supabaseServerClient) return supabaseServerClient;
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return null;
  supabaseServerClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return supabaseServerClient;
}

function getEnvNonNegativeInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw.trim() === '') return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function getUserDailyLimit(): number {
  return getEnvNonNegativeInt('GLORY_USER_DAILY_TOKEN_LIMIT', DEFAULT_USER_DAILY_LIMIT);
}

export function getGuestDailyLimit(): number {
  return getEnvNonNegativeInt('GLORY_GUEST_DAILY_TOKEN_LIMIT', DEFAULT_GUEST_DAILY_LIMIT);
}

export function getGuestIpDailyLimit(): number {
  return getEnvNonNegativeInt('GLORY_GUEST_IP_DAILY_TOKEN_LIMIT', DEFAULT_GUEST_IP_DAILY_LIMIT);
}

export function getPdfMaxPages(isGuest: boolean): number {
  return isGuest
    ? getEnvNonNegativeInt('GLORY_GUEST_PDF_MAX_PAGES', DEFAULT_GUEST_PDF_MAX_PAGES)
    : getEnvNonNegativeInt('GLORY_USER_PDF_MAX_PAGES', DEFAULT_USER_PDF_MAX_PAGES);
}

export function getDhakaQuotaDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function getNextDhakaResetIso(now: Date = new Date()): string {
  const dhakaDate = getDhakaQuotaDate(now);
  const [y, m, d] = dhakaDate.split('-').map((n) => Number.parseInt(n, 10));
  // Asia/Dhaka is UTC+06:00 year-round (no DST). Next midnight is +1 day 00:00+06:00 = 18:00Z today.
  const nextMidnightUtcMs = Date.UTC(y, m - 1, d + 1, 0, 0, 0) - 6 * 60 * 60 * 1000;
  return new Date(nextMidnightUtcMs).toISOString();
}

export function computeLimitLeftPercent(limit: number, used: number): number {
  if (!Number.isFinite(limit) || limit <= 0) return 100;
  const safeUsed = Number.isFinite(used) && used > 0 ? used : 0;
  return Math.max(0, Math.round(((limit - safeUsed) / limit) * 100));
}

function sanitizeDeviceId(raw: string | undefined, clientIp: string): string {
  const cleaned = (raw || '').trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 96);
  if (cleaned.length >= 6) {
    return crypto.createHash('sha256').update(cleaned).digest('hex').slice(0, 32);
  }
  return crypto.createHash('sha256').update(`ip:${clientIp || 'unknown'}`).digest('hex').slice(0, 32);
}

/**
 * Resolves the caller's quota identity strictly via Supabase JWT verification for users,
 * or hashed device ID for guests. Never trusts a raw client-supplied user ID header.
 */
export async function resolveGlorySubject(params: {
  authHeader?: string;
  guestIdHeader?: string;
  clientIp?: string;
}): Promise<GlorySubject> {
  const token = (params.authHeader || '').replace(/^Bearer\s+/i, '').trim();
  if (token) {
    const client = getSupabaseServerClient();
    if (client) {
      try {
        const { data, error } = await client.auth.getUser(token);
        if (!error && data?.user?.id) {
          return {
            subjectKey: `user:${data.user.id}`,
            subjectType: 'user',
            limit: getUserDailyLimit(),
            isGuest: false,
          };
        }
      } catch {
        // Fall through to guest identity on invalid/unverifiable token
      }
    }
  }

  const deviceHash = sanitizeDeviceId(params.guestIdHeader, params.clientIp || '');
  const ipHash = crypto
    .createHash('sha256')
    .update(`ip:${(params.clientIp || 'unknown').trim()}`)
    .digest('hex')
    .slice(0, 32);
  return {
    subjectKey: `guest:${deviceHash}`,
    ipSubjectKey: `guest_ip:${ipHash}`,
    subjectType: 'guest',
    limit: getGuestDailyLimit(),
    isGuest: true,
  };
}

export async function checkGloryRateLimit(subjectKey: string) {
  return checkRateLimitAsync(`glory:${subjectKey}`, RATE_LIMIT_MAX_PER_MIN, RATE_LIMIT_WINDOW_MS);
}

export async function getGloryQuotaStatus(subject: GlorySubject): Promise<GloryQuotaStatus> {
  const quotaDate = getDhakaQuotaDate();
  const resetAtIso = getNextDhakaResetIso();
  const ipLimit = getGuestIpDailyLimit();
  let deviceUsed = 0;
  let ipUsed = 0;

  try {
    const keys =
      subject.isGuest && subject.ipSubjectKey
        ? [subject.subjectKey, subject.ipSubjectKey]
        : [subject.subjectKey];
    const res = await pool.query(
      `SELECT subject_key, tokens_used FROM public.glory_daily_quota WHERE subject_key = ANY($1::text[]) AND quota_date = $2::date`,
      [keys, quotaDate]
    );
    for (const row of res.rows) {
      const val = Number(row.tokens_used) || 0;
      if (row.subject_key === subject.subjectKey) deviceUsed = val;
      if (subject.ipSubjectKey && row.subject_key === subject.ipSubjectKey) ipUsed = val;
    }
    memoryQuotaFallback.set(`${subject.subjectKey}:${quotaDate}`, deviceUsed);
    if (subject.ipSubjectKey) memoryQuotaFallback.set(`${subject.ipSubjectKey}:${quotaDate}`, ipUsed);
  } catch (err: any) {
    console.warn('[gloryQuota] Read fallback to memory:', err?.message || err);
    deviceUsed = memoryQuotaFallback.get(`${subject.subjectKey}:${quotaDate}`) || 0;
    if (subject.ipSubjectKey) {
      ipUsed = memoryQuotaFallback.get(`${subject.ipSubjectKey}:${quotaDate}`) || 0;
    }
  }

  const isUnlimited = subject.limit === 0;
  const deviceRemaining = isUnlimited ? Number.MAX_SAFE_INTEGER : Math.max(0, subject.limit - deviceUsed);
  const ipExceeded = Boolean(subject.isGuest && subject.ipSubjectKey && ipLimit > 0 && ipUsed >= ipLimit);
  const isExhausted = (!isUnlimited && deviceRemaining <= 0) || ipExceeded;
  const limitLeftPercent = isUnlimited ? 100 : ipExceeded ? 0 : computeLimitLeftPercent(subject.limit, deviceUsed);
  return {
    limit: subject.limit,
    used: deviceUsed,
    remaining: ipExceeded ? 0 : deviceRemaining,
    limitLeftPercent,
    isExhausted,
    isUnlimited,
    quotaDate,
    resetAtIso,
    isGuest: subject.isGuest,
  };
}

export async function recordGloryTokenUsage(
  subject: GlorySubject,
  tokens: number
): Promise<{ used: number; limitLeftPercent: number }> {
  const delta = Math.max(0, Math.round(Number.isFinite(tokens) ? tokens : 0));
  const quotaDate = getDhakaQuotaDate();
  const keys =
    subject.isGuest && subject.ipSubjectKey && subject.ipSubjectKey !== subject.subjectKey
      ? [subject.subjectKey, subject.ipSubjectKey]
      : [subject.subjectKey];

  if (delta === 0) {
    const status = await getGloryQuotaStatus(subject);
    return { used: status.used, limitLeftPercent: status.limitLeftPercent };
  }

  let deviceUsed = 0;
  try {
    for (const k of keys) {
      const res = await pool.query(
        `INSERT INTO public.glory_daily_quota (subject_key, subject_type, quota_date, tokens_used, request_count, updated_at)
         VALUES ($1, $2, $3::date, $4, 1, NOW())
         ON CONFLICT (subject_key, quota_date)
         DO UPDATE SET
           tokens_used = public.glory_daily_quota.tokens_used + EXCLUDED.tokens_used,
           request_count = public.glory_daily_quota.request_count + 1,
           updated_at = NOW()
         RETURNING tokens_used`,
        [k, subject.subjectType, quotaDate, delta]
      );
      const rowUsed = Number(res.rows[0]?.tokens_used) || delta;
      memoryQuotaFallback.set(`${k}:${quotaDate}`, rowUsed);
      if (k === subject.subjectKey) deviceUsed = rowUsed;
    }
    return { used: deviceUsed, limitLeftPercent: computeLimitLeftPercent(subject.limit, deviceUsed) };
  } catch (err: any) {
    console.warn('[gloryQuota] Write fallback to memory:', err?.message || err);
    for (const k of keys) {
      const memKey = `${k}:${quotaDate}`;
      const nextUsed = (memoryQuotaFallback.get(memKey) || 0) + delta;
      memoryQuotaFallback.set(memKey, nextUsed);
      if (k === subject.subjectKey) deviceUsed = nextUsed;
    }
    return { used: deviceUsed, limitLeftPercent: computeLimitLeftPercent(subject.limit, deviceUsed) };
  }
}
