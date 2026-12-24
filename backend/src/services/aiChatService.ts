import { pool } from './db';

let tablesChecked = false;

async function ensureAiChatTablesExist() {
  if (tablesChecked) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ai_chat_sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id TEXT,
        title TEXT NOT NULL DEFAULT 'New Conversation',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS ai_chat_messages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id UUID REFERENCES ai_chat_sessions(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        intent TEXT,
        payload_json JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_ai_chat_sessions_user ON ai_chat_sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_session ON ai_chat_messages(session_id);
    `);
    tablesChecked = true;
  } catch (err) {
    console.warn('[aiChatService] Table check notice:', err);
  }
}

export function isValidUuid(id?: string | null): boolean {
  if (!id) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

export function sanitizeUserId(userId?: string | null): string | null {
  if (!userId) return null;
  return isValidUuid(userId) ? userId : null;
}

export async function getChatSessions(userId: string) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return [];
  await ensureAiChatTablesExist();
  const res = await pool.query(
    'SELECT * FROM ai_chat_sessions WHERE user_id = $1 ORDER BY updated_at DESC',
    [cleanId]
  );
  return res.rows.map((row: any) => ({
    id: row.id,
    user_id: row.user_id,
    title: row.title,
    created_at: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  }));
}

export async function getChatMessages(userId: string, sessionId: string) {
  if (!isValidUuid(sessionId)) return [];
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    throw new Error('Session not found or unauthorized');
  }
  await ensureAiChatTablesExist();
  // Verify ownership first
  const sessionRes = await pool.query(
    'SELECT id FROM ai_chat_sessions WHERE id = $1 AND user_id = $2',
    [sessionId, cleanId]
  );

  if (sessionRes.rows.length === 0) {
    throw new Error('Session not found or unauthorized');
  }

  const res = await pool.query(
    'SELECT * FROM ai_chat_messages WHERE session_id = $1 ORDER BY created_at ASC',
    [sessionId]
  );

  return res.rows.map((row: any) => {
    let payload = row.payload_json;
    if (typeof payload === 'string') {
      try {
        payload = JSON.parse(payload);
      } catch {}
    }
    return {
      id: row.id,
      session_id: row.session_id,
      role: row.role,
      content: row.content,
      intent: row.intent,
      payload_json: payload,
      created_at: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    };
  });
}

export async function createChatSession(userId: string | null, title: string = 'New Conversation', customId?: string) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) {
    throw new Error('Authentication required for server chat sessions');
  }
  await ensureAiChatTablesExist();
  const isCustomUuid = customId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(customId);
  
  let res;
  if (isCustomUuid) {
    res = await pool.query(
      `INSERT INTO ai_chat_sessions (id, user_id, title, created_at, updated_at)
       VALUES ($1, $2, $3, NOW(), NOW())
       ON CONFLICT (id) DO UPDATE SET updated_at = NOW()
       WHERE ai_chat_sessions.user_id = $2
       RETURNING *`,
      [customId, cleanId, title]
    );
    if (res.rows.length === 0) {
      throw new Error('Session ID conflict or unauthorized');
    }
  } else {
    res = await pool.query(
      'INSERT INTO ai_chat_sessions (user_id, title) VALUES ($1, $2) RETURNING *',
      [cleanId, title]
    );
  }
  const row = res.rows[0];
  return {
    id: row.id,
    user_id: row.user_id,
    title: row.title,
    created_at: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
    updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function updateChatSessionTitle(sessionId: string, userId: string | null, title: string) {
  if (!isValidUuid(sessionId)) return null;
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return null;
  await ensureAiChatTablesExist();
  const res = await pool.query(
    'UPDATE ai_chat_sessions SET title = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3 RETURNING *',
    [title, sessionId, cleanId]
  );
  return res.rows[0] || null;
}

export async function addChatMessage(
  sessionId: string,
  userId: string | null,
  role: 'user' | 'assistant',
  content: string,
  intent?: string,
  payload_json?: any
) {
  if (!isValidUuid(sessionId)) return null;
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return null;
  await ensureAiChatTablesExist();
  // First, verify session ownership or auto-create if missing
  const sessionRes = await pool.query(
    'SELECT id FROM ai_chat_sessions WHERE id = $1 AND user_id = $2',
    [sessionId, cleanId]
  );

  if (sessionRes.rows.length === 0) {
    await createChatSession(cleanId, 'New Conversation', sessionId);
  }

  const res = await pool.query(
    'INSERT INTO ai_chat_messages (session_id, role, content, intent, payload_json) VALUES ($1, $2, $3, $4, $5) RETURNING *',
    [sessionId, role, content, intent || null, payload_json ? JSON.stringify(payload_json) : null]
  );

  // Update session updated_at
  await pool.query(
    'UPDATE ai_chat_sessions SET updated_at = NOW() WHERE id = $1',
    [sessionId]
  ).catch(() => {});

  const row = res.rows[0];
  return {
    id: row.id,
    session_id: row.session_id,
    role: row.role,
    content: row.content,
    intent: row.intent,
    payload_json: payload_json || null,
    created_at: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
  };
}

export async function deleteChatSession(sessionId: string, userId?: string | null) {
  if (!isValidUuid(sessionId)) return { success: true };
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: true };
  await ensureAiChatTablesExist();
  await pool.query(
    'DELETE FROM ai_chat_messages WHERE session_id = $1 AND session_id IN (SELECT id FROM ai_chat_sessions WHERE user_id = $2)',
    [sessionId, cleanId]
  );
  await pool.query(
    'DELETE FROM ai_chat_sessions WHERE id = $1 AND user_id = $2',
    [sessionId, cleanId]
  );
  return { success: true };
}

export async function clearAllChatSessions(userId?: string | null) {
  const cleanId = sanitizeUserId(userId);
  if (!cleanId) return { success: true };
  await ensureAiChatTablesExist();
  await pool.query(
    'DELETE FROM ai_chat_messages WHERE session_id IN (SELECT id FROM ai_chat_sessions WHERE user_id = $1)',
    [cleanId]
  );
  await pool.query('DELETE FROM ai_chat_sessions WHERE user_id = $1', [cleanId]);
  return { success: true };
}
