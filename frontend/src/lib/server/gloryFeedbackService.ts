import { pool } from './db';
import type { GlorySubject } from './gloryQuotaService';

export type GloryVote = 'up' | 'down' | null;

const memoryFeedback = new Map<string, { vote: 'up' | 'down'; updatedAt: string }>();

/**
 * Persists feedback metadata (vote, messageId, subject ref, timestamp) to Supervisor storage.
 * Never stores raw message content.
 */
export async function saveGloryFeedback(
  subject: GlorySubject,
  messageId: string,
  vote: GloryVote
): Promise<{ saved: boolean; messageId: string; vote: GloryVote; persistedInDb: boolean }> {
  const cleanMsgId = (messageId || '').trim().slice(0, 128);
  if (!cleanMsgId) {
    throw new Error('messageId is required.');
  }

  const memKey = `${subject.subjectKey}::${cleanMsgId}`;

  try {
    if (vote === null) {
      await pool.query(
        `DELETE FROM public.glory_message_feedback WHERE subject_key = $1 AND message_id = $2`,
        [subject.subjectKey, cleanMsgId]
      );
      memoryFeedback.delete(memKey);
    } else {
      await pool.query(
        `INSERT INTO public.glory_message_feedback (message_id, subject_key, subject_type, vote, created_at, updated_at)
         VALUES ($1, $2, $3, $4, NOW(), NOW())
         ON CONFLICT (subject_key, message_id)
         DO UPDATE SET vote = EXCLUDED.vote, updated_at = NOW()`,
        [cleanMsgId, subject.subjectKey, subject.subjectType, vote]
      );
      memoryFeedback.set(memKey, { vote, updatedAt: new Date().toISOString() });
    }
    return { saved: true, messageId: cleanMsgId, vote, persistedInDb: true };
  } catch (err: any) {
    console.warn('[gloryFeedback] DB fallback to memory:', err?.message || err);
    if (vote === null) {
      memoryFeedback.delete(memKey);
    } else {
      memoryFeedback.set(memKey, { vote, updatedAt: new Date().toISOString() });
    }
    return { saved: true, messageId: cleanMsgId, vote, persistedInDb: false };
  }
}
