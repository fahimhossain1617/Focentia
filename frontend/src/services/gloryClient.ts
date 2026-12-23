import { resolveApiUrl } from '@/lib/backendUrl';
import { supabase } from '@/lib/supabaseClient';
import { localDb } from '@/services/localDbService';
import type { GloryChatRequest, GloryEvent } from '@/types/glory';
import type { MessageVote } from '@/components/ui/MessageActionBar';

export interface GloryQuotaClientStatus {
  limitLeftPercent: number;
  isExhausted: boolean;
  quotaDate: string;
  resetAtIso: string;
  isGuest: boolean;
}

function getOrCreateGuestId(): string {
  if (typeof window === 'undefined') return 'guest_ssr';
  let gid = localStorage.getItem('focusforge_guest_id');
  if (!gid) {
    gid = `guest_${crypto.randomUUID().slice(0, 12)}`;
    localStorage.setItem('focusforge_guest_id', gid);
  }
  return gid;
}

async function getAuthHeaders(lang: 'bn' | 'en'): Promise<Record<string, string>> {
  let token = '';
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    token = session?.access_token || '';
  } catch {}

  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    'x-guest-id': getOrCreateGuestId(),
    'x-app-lang': lang,
  };
}

export async function fetchGloryQuota(lang: 'bn' | 'en' = 'en'): Promise<GloryQuotaClientStatus | null> {
  try {
    const headers = await getAuthHeaders(lang);
    const res = await fetch(resolveApiUrl('/api/glory/quota'), {
      method: 'GET',
      headers,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (typeof data?.limitLeftPercent === 'number') {
      return data as GloryQuotaClientStatus;
    }
    return null;
  } catch {
    return null;
  }
}

export async function streamGloryChatClient(
  payload: GloryChatRequest,
  onEvent: (event: GloryEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const lang: 'bn' | 'en' = payload.lang === 'bn' ? 'bn' : 'en';
  const headers = await getAuthHeaders(lang);

  const res = await fetch(resolveApiUrl('/api/glory/chat'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    onEvent({
      type: 'error',
      code: res.status === 429 ? 'RATE_LIMIT' : 'UNKNOWN',
      message:
        lang === 'bn'
          ? 'সার্ভারের সাথে সংযোগে সমস্যা হয়েছে। আবার চেষ্টা করো।'
          : 'Could not reach Glory AI. Please try again.',
    });
    onEvent({ type: 'done' });
    return;
  }

  const reader = res.body?.getReader();
  if (!reader) {
    onEvent({ type: 'error', code: 'UNKNOWN', message: 'Empty stream.' });
    onEvent({ type: 'done' });
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr) continue;
        try {
          const ev = JSON.parse(jsonStr) as GloryEvent;
          onEvent(ev);
        } catch {
          // Ignore malformed SSE fragment
        }
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }
}

export async function loadGloryVotesFromDexie(
  userId?: string | null
): Promise<Record<string, MessageVote>> {
  const effectiveUser = userId?.trim() || 'guest';
  try {
    const rows = await localDb.getAllForUser<any>('ai_memory', effectiveUser, false);
    const map: Record<string, MessageVote> = {};
    for (const row of rows) {
      if (row.category === 'glory_vote' && row.key && (row.value === 'up' || row.value === 'down')) {
        map[String(row.key)] = row.value;
      }
    }
    return map;
  } catch {
    return {};
  }
}

export async function saveGloryVote(params: {
  messageId: string;
  vote: MessageVote;
  userId?: string | null;
  lang?: 'bn' | 'en';
}): Promise<void> {
  const effectiveUser = params.userId?.trim() || 'guest';
  const recordId = `glory_vote_${params.messageId}`;

  // 1. Save locally in Dexie (keyed by message ID)
  try {
    if (params.vote === null) {
      await localDb.softDelete('ai_memory', effectiveUser, recordId);
    } else {
      await localDb.put('ai_memory', {
        id: recordId,
        userId: effectiveUser,
        category: 'glory_vote',
        key: params.messageId,
        value: params.vote,
      });
    }
  } catch (err) {
    console.warn('[gloryClient] Dexie vote save error:', err);
  }

  // 2. Sync feedback metadata to Supervisor backend (no raw message content)
  try {
    const headers = await getAuthHeaders(params.lang === 'bn' ? 'bn' : 'en');
    await fetch(resolveApiUrl('/api/glory/feedback'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        messageId: params.messageId,
        vote: params.vote,
      }),
    });
  } catch {
    // Offline or transient network error — Dexie copy already persisted
  }
}
