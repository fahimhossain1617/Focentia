import { localDb } from '@/services/localDbService';
import { syncService } from '@/services/syncService';
import { getOrCreateGuestId, resolveOwnerId } from '@/lib/guestId';
import type { AgentMessage } from '@/types/aiAgent';
import type { GloryAttachmentInput } from '@/types/glory';

const GREETING_OR_FILLER_RE =
  /^(?:hi+|hello+|hey+|heya|yo|hola|salam|assalamu\s*alaikum|good\s*(?:morning|afternoon|evening|night)|thanks?|thank\s*you|ok+|okay|hmm+|yes|no|please|glory|হাই+|হ্যালো+|সালাম|আসসালামু\s*আলাইকুম|সুপ্রভাত|শুভ\s*(?:সকাল|রাত্রি)|ধন্যবাদ|থ্যাংকস|আচ্ছা|হুম+|হ্যাঁ|না|ঠিক\s*আছে|গ্লোরি|ভাই|প্লিজ|একটু|দয়া\s*করে)$/i;

const UNRELATED_COMMAND_RE =
  /^(?:(?:start|open|pause|stop|enable|disable|switch|change)\s+(?:focus|timer|pomodoro|stopwatch|planner|diary|notes|mind|learning|settings|blocker|dark\s*mode|light\s*mode)|(?:ফোকাস|টাইমার|প্ল্যানার|ডায়েরি|ডায়েরি|সেটিংস|ব্লকার)\s*(?:শুরু|খোলো|বন্ধ|চালু)\s*(?:করো|করুন)?)[.!?\s।]*$/i;

export interface StoredConversationFileRef {
  kind: 'pdf' | 'image' | 'drive' | 'audio';
  fileUri: string;
  mimeType: string;
  name?: string;
  pageCount?: number;
  expiresAt: number;
}

const CONV_FILE_PREFIX = 'focusforge_glory_conv_file_';

function getConvFileScope(userId: string | null | undefined): string {
  const trimmed = (userId || '').trim();
  if (trimmed) return trimmed;
  return getOrCreateGuestId();
}

function getConvFileStorageKey(userId: string | null | undefined, conversationId: string): string {
  return `${CONV_FILE_PREFIX}${getConvFileScope(userId)}_${conversationId}`;
}

export function removeConversationFileRef(
  userId: string | null | undefined,
  conversationId: string
): void {
  if (typeof window === 'undefined' || !conversationId) return;
  try {
    localStorage.removeItem(getConvFileStorageKey(userId, conversationId));
  } catch {}
}

export function clearAllConversationFileRefs(): void {
  if (typeof window === 'undefined') return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CONV_FILE_PREFIX)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      localStorage.removeItem(k);
    }
  } catch {}
}

export function saveConversationFileRef(
  userId: string | null | undefined,
  conversationId: string,
  fileRef: StoredConversationFileRef
): void {
  if (typeof window === 'undefined' || !conversationId || !fileRef?.fileUri) return;
  try {
    localStorage.setItem(getConvFileStorageKey(userId, conversationId), JSON.stringify(fileRef));
  } catch {}
}

export function loadConversationFileRef(
  userId: string | null | undefined,
  conversationId: string
): StoredConversationFileRef | null {
  if (typeof window === 'undefined' || !conversationId) return null;
  try {
    const raw = localStorage.getItem(getConvFileStorageKey(userId, conversationId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredConversationFileRef;
    return parsed && typeof parsed.fileUri === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export function isMessageRelatedToFile(message: string): boolean {
  const clean = (message || '').normalize('NFC').trim();
  if (!clean) return false;
  if (GREETING_OR_FILLER_RE.test(clean.replace(/[.!?।\s]+$/g, ''))) return false;
  if (UNRELATED_COMMAND_RE.test(clean)) return false;
  return true;
}

/**
 * Builds a clean conversation title locally (0 tokens) from the first meaningful user message:
 * takes the first sentence, strips leading greetings/fillers, cuts at a word boundary around 40 chars.
 * Returns "" if the message has no meaningful content beyond greetings/fillers.
 */
export function buildLocalChatTitle(rawMessage: string): string {
  const normalized = (rawMessage || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!normalized) return '';

  // Take first sentence
  const firstSentence = normalized.split(/[.!?।\n]+/)[0]?.trim() || normalized;
  const tokens = firstSentence
    .replace(/^[,\s:;—–-]+|[,\s:;—–-]+$/g, '')
    .split(/\s+/)
    .filter(Boolean);

  // Strip leading greetings/fillers
  let start = 0;
  while (start < tokens.length && GREETING_OR_FILLER_RE.test(tokens[start].replace(/[,!?.।]+$/g, ''))) {
    start++;
  }

  const meaningful = tokens.slice(start);
  if (meaningful.length === 0) {
    return '';
  }

  const joined = meaningful.join(' ');
  if (joined.length <= 40) return joined;

  // Cut at word boundary around 40 chars
  const slice = joined.slice(0, 40);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= 18 ? slice.slice(0, lastSpace) : slice;
  return `${cut.trim()}…`;
}

export function isPlaceholderTitle(title?: string | null): boolean {
  const t = (title || '').trim();
  return !t || t === 'New Chat' || t === 'নতুন চ্যাট' || t === 'নতুন আলাপ' || t === 'Chat';
}

// Uses shared getOrCreateGuestId from @/lib/guestId

export async function saveConversationLocal(params: {
  userId: string | null;
  conversationId: string;
  title: string;
  titleSource?: 'fallback' | 'ai' | 'user';
  isPinned?: boolean;
  pinnedAt?: string | null;
  messageCount?: number;
  topicSummary?: string;
  createdAt?: string;
  updatedAt?: string;
}): Promise<void> {
  const effectiveUserId = resolveOwnerId(params.userId);
  const now = new Date().toISOString();
  const existing = await localDb.get<any>('conversations', effectiveUserId, params.conversationId);
  await localDb.put('conversations', {
    id: params.conversationId,
    userId: effectiveUserId,
    guestId: params.userId ? undefined : getOrCreateGuestId(),
    title: params.title,
    titleSource: params.titleSource ?? existing?.titleSource,
    isPinned: params.isPinned !== undefined ? params.isPinned : Boolean(existing?.isPinned),
    pinnedAt: params.pinnedAt !== undefined ? params.pinnedAt : (existing?.pinnedAt ?? null),
    messageCount: params.messageCount !== undefined ? params.messageCount : existing?.messageCount,
    topicSummary: params.topicSummary !== undefined ? params.topicSummary : existing?.topicSummary,
    createdAt: existing?.createdAt || params.createdAt || now,
    updatedAt: params.updatedAt || now,
  });
  if (params.userId) {
    syncService.scheduleSync(params.userId, 1200);
  }
}

export async function togglePinConversationLocal(
  userId: string | null,
  conversationId: string,
  isPinned: boolean
): Promise<void> {
  const effectiveUserId = resolveOwnerId(userId);
  const existing = await localDb.get<any>('conversations', effectiveUserId, conversationId);
  const now = new Date().toISOString();
  await localDb.put('conversations', {
    ...(existing || { id: conversationId, title: 'Chat', createdAt: now }),
    id: conversationId,
    userId: effectiveUserId,
    guestId: userId ? undefined : getOrCreateGuestId(),
    isPinned,
    pinnedAt: isPinned ? now : null,
    updatedAt: existing?.updatedAt || now,
  });
  if (userId) {
    syncService.scheduleSync(userId, 600);
  }
}

export async function saveMessageLocal(params: {
  userId: string | null;
  conversationId: string;
  message: AgentMessage;
  attachments?: GloryAttachmentInput[];
  vote?: 'up' | 'down' | null;
  source?: 'local' | 'gemini';
}): Promise<void> {
  const effectiveUserId = resolveOwnerId(params.userId);
  const createdIso =
    params.message.createdAt instanceof Date
      ? params.message.createdAt.toISOString()
      : String(params.message.createdAt || new Date().toISOString());

  const existingMeta = (params.message.payload as any)?.attachmentMetadata;
  const attachmentMetadata = Array.isArray(params.attachments) && params.attachments.length > 0
    ? params.attachments.map((a) => ({
        ...(a.id ? { id: a.id } : {}),
        kind: a.kind,
        name: a.name || a.mimeType,
        mimeType: a.mimeType,
        ...(typeof a.sizeBytes === 'number' ? { sizeBytes: a.sizeBytes } : {}),
        ...(typeof a.pageCount === 'number' ? { pageCount: a.pageCount } : {}),
        ...(a.youtubeUrl ? { youtubeUrl: a.youtubeUrl } : {}),
        ...(a.kind === 'text' && a.textContent ? { textContent: a.textContent } : {}),
        ...(a.kind === 'image' && a.inlineBase64
          ? { thumbnailUrl: `data:${a.mimeType};base64,${a.inlineBase64}` }
          : {}),
      }))
    : Array.isArray(existingMeta)
    ? existingMeta
    : undefined;

  await localDb.put('messages', {
    id: params.message.id,
    userId: effectiveUserId,
    conversationId: params.conversationId,
    role: params.message.role === 'user' ? 'user' : 'assistant',
    text: params.message.content || '',
    attachmentMetadata,
    createdAt: createdIso,
    updatedAt: new Date().toISOString(),
    vote: params.vote ?? null,
    source: params.source || (params.message.payload?.source as 'local' | 'gemini' | undefined),
    intent: params.message.intent,
    actions: params.message.actions,
    payload: params.message.payload,
  });

  if (params.userId) {
    syncService.scheduleSync(params.userId, 1200);
  }
}

export async function loadConversationsLocal(
  userId: string | null
): Promise<Array<{
  id: string;
  title: string;
  titleSource?: 'fallback' | 'ai' | 'user';
  isPinned?: boolean;
  pinnedAt?: string | null;
  messageCount?: number;
  topicSummary?: string;
  updated_at: string;
  created_at?: string;
}>> {
  const effectiveUserId = resolveOwnerId(userId);
  const [convs, legacy] = await Promise.all([
    localDb.getAllForUser<any>('conversations', effectiveUserId, false).catch(() => []),
    localDb.getAllForUser<any>('ai_sessions', effectiveUserId, false).catch(() => []),
  ]);

  const byId = new Map<string, {
    id: string;
    title: string;
    titleSource?: 'fallback' | 'ai' | 'user';
    isPinned?: boolean;
    pinnedAt?: string | null;
    messageCount?: number;
    topicSummary?: string;
    updated_at: string;
    created_at?: string;
  }>();
  for (const c of [...legacy, ...convs]) {
    if (!c?.id) continue;
    const prev = byId.get(String(c.id));
    const updatedAt = c.updatedAt || c.updated_at || c.createdAt || new Date().toISOString();
    if (!prev || new Date(updatedAt).getTime() >= new Date(prev.updated_at).getTime()) {
      byId.set(String(c.id), {
        id: String(c.id),
        title: c.title || 'New Chat',
        titleSource: c.titleSource,
        isPinned: Boolean(c.isPinned ?? prev?.isPinned),
        pinnedAt: c.pinnedAt ?? prev?.pinnedAt ?? null,
        messageCount: typeof c.messageCount === 'number' ? c.messageCount : prev?.messageCount,
        topicSummary: c.topicSummary ?? prev?.topicSummary,
        updated_at: updatedAt,
        created_at: c.createdAt || c.created_at || prev?.created_at,
      });
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
      return a.isPinned ? -1 : 1;
    }
    return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
  });
}

export async function loadMessagesLocal(
  userId: string | null,
  conversationId: string
): Promise<AgentMessage[]> {
  const effectiveUserId = resolveOwnerId(userId);
  const [msgs, legacyMsgs] = await Promise.all([
    localDb.getAllForUser<any>('messages', effectiveUserId, false).catch(() => []),
    localDb.getAllForUser<any>('ai_messages', effectiveUserId, false).catch(() => []),
  ]);

  const byId = new Map<string, AgentMessage>();
  for (const m of legacyMsgs) {
    if (m.sessionId !== conversationId) continue;
    byId.set(String(m.id), {
      id: String(m.id),
      role: m.role === 'user' ? 'user' : 'assistant',
      content: (m.content || '').replace(/\s*\[TITLE:\s*[^\]]*\]?\s*/gi, '').trim(),
      intent: m.intent,
      payload: m.payload,
      actions: m.actions,
      createdAt: new Date(m.createdAt || Date.now()),
    });
  }
  for (const m of msgs) {
    if (m.conversationId !== conversationId) continue;
    byId.set(String(m.id), {
      id: String(m.id),
      role: m.role === 'user' ? 'user' : 'assistant',
      content: String(m.text ?? m.content ?? '').replace(/\s*\[TITLE:\s*[^\]]*\]?\s*/gi, '').trim(),
      intent: m.intent,
      payload: {
        ...(m.payload || {}),
        ...(m.source ? { source: m.source } : {}),
        ...(m.attachmentMetadata ? { attachmentMetadata: m.attachmentMetadata } : {}),
      },
      actions: m.actions,
      createdAt: new Date(m.createdAt || Date.now()),
    });
  }

  return Array.from(byId.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

export async function loadDeletedConversationIdsLocal(
  userId: string | null
): Promise<Set<string>> {
  const effectiveUserId = resolveOwnerId(userId);
  const [convs, legacy] = await Promise.all([
    localDb.getAllForUser<any>('conversations', effectiveUserId, true).catch(() => []),
    localDb.getAllForUser<any>('ai_sessions', effectiveUserId, true).catch(() => []),
  ]);
  const deleted = new Set<string>();
  for (const c of [...legacy, ...convs]) {
    if (c?.id && c.isDeleted) {
      deleted.add(String(c.id));
    }
  }
  return deleted;
}

export async function deleteConversationLocal(
  userId: string | null,
  conversationId: string
): Promise<void> {
  const effectiveUserId = resolveOwnerId(userId);
  await localDb.softDelete('conversations', effectiveUserId, conversationId).catch(() => {});
  await localDb.softDelete('ai_sessions', effectiveUserId, conversationId).catch(() => {});

  const [msgs, legacyMsgs] = await Promise.all([
    localDb.getAllForUser<any>('messages', effectiveUserId, false).catch(() => []),
    localDb.getAllForUser<any>('ai_messages', effectiveUserId, false).catch(() => []),
  ]);
  for (const m of msgs) {
    if (m.conversationId === conversationId) {
      await localDb.softDelete('messages', effectiveUserId, m.id).catch(() => {});
    }
  }
  for (const m of legacyMsgs) {
    if (m.sessionId === conversationId) {
      await localDb.softDelete('ai_messages', effectiveUserId, m.id).catch(() => {});
    }
  }

  removeConversationFileRef(userId, conversationId);

  if (userId) {
    syncService.scheduleSync(userId, 500);
  }
}

export async function clearAllConversationsLocal(userId: string | null): Promise<void> {
  const effectiveUserId = resolveOwnerId(userId);
  const [convs, msgs, legacyConvs, legacyMsgs] = await Promise.all([
    localDb.getAllForUser<any>('conversations', effectiveUserId, false).catch(() => []),
    localDb.getAllForUser<any>('messages', effectiveUserId, false).catch(() => []),
    localDb.getAllForUser<any>('ai_sessions', effectiveUserId, false).catch(() => []),
    localDb.getAllForUser<any>('ai_messages', effectiveUserId, false).catch(() => []),
  ]);
  for (const c of convs) await localDb.softDelete('conversations', effectiveUserId, c.id).catch(() => {});
  for (const m of msgs) await localDb.softDelete('messages', effectiveUserId, m.id).catch(() => {});
  for (const c of legacyConvs) await localDb.softDelete('ai_sessions', effectiveUserId, c.id).catch(() => {});
  for (const m of legacyMsgs) await localDb.softDelete('ai_messages', effectiveUserId, m.id).catch(() => {});

  clearAllConversationFileRefs();

  if (userId) {
    syncService.scheduleSync(userId, 500);
  }
}
