/**
 * Focentia Dexie.js Client Database Layer (lib/db.ts)
 *
 * Provides a versioned, typed IndexedDB schema powered by Dexie.js.
 * Guarantees strict user isolation by scoping every store and record to the active user ID.
 */

import Dexie, { type EntityTable } from "dexie";
import { resolveOwnerId } from "./guestId";
import type {
  Task,
  Note,
  DiaryTopic,
  DiaryEntry,
  FocusSession,
  LearningFolder,
  LearningLog,
  MindItem,
  RoutineTemplate,
  AppState,
} from "../types";
import type { StudyNoteRecord, StudyPageRecord } from "../features/study-pages/types";

export interface DexieBaseRecord {
  localKey: string; // Composite key: `${userId}::${id}`
  id: string | number;
  userId: string;
  createdAt?: string;
  updatedAt?: string;
  isDeleted?: boolean;
  deletedAt?: string | null;
  syncVersion?: number;
}

export type DexieTask = DexieBaseRecord & Task;
export type DexieNote = DexieBaseRecord & Note;
export type DexieDiaryTopic = DexieBaseRecord & DiaryTopic;
export type DexieDiaryEntry = DexieBaseRecord & DiaryEntry & { topicId: string };
export type DexieFocusSession = DexieBaseRecord & FocusSession;
export type DexieLearningFolder = DexieBaseRecord & LearningFolder;
export type DexieLearningLog = DexieBaseRecord & LearningLog;
export type DexieMindItem = DexieBaseRecord & MindItem;
export type DexieRoutineTemplate = DexieBaseRecord & RoutineTemplate;

export interface DexieAttachment extends DexieBaseRecord {
  fileName: string;
  fileSize: number;
  fileType: string;
  dataUrl?: string;
  encryptedBlobPath?: string;
  iv?: string;
}

export interface DexieAISession extends DexieBaseRecord {
  title: string;
  model?: string;
  isPinned?: boolean;
}

export interface DexieAIMessage extends DexieBaseRecord {
  sessionId: string;
  role: "user" | "model" | "assistant" | "system";
  content: string;
  action?: string;
  actionPayload?: any;
}

export interface DexieConversation extends DexieBaseRecord {
  guestId?: string;
  title: string;
  titleSource?: "fallback" | "ai" | "user";
  isPinned?: boolean;
  pinnedAt?: string | null;
  messageCount?: number;
  topicSummary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DexieGloryMessage extends DexieBaseRecord {
  conversationId: string;
  role: "user" | "assistant" | "system";
  text: string;
  attachmentMetadata?: Array<{ kind: string; name: string; mimeType?: string }>;
  createdAt: string;
  vote?: "up" | "down" | null;
  source?: "local" | "gemini";
  intent?: string;
  actions?: any[];
  payload?: any;
}

export interface DexieAIMemory extends DexieBaseRecord {
  category: string;
  key: string;
  value: string;
  confidence?: number;
}

export interface DexieAppPreferences {
  id?: string;
  localKey: string;
  userId: string;
  theme?: any;
  lang?: string;
  notifPreferences?: any;
  calendarPreferences?: any;
  blockerConfig?: unknown;
  assistantCharacter?: "glory" | "figi";
  assistantEnabled?: boolean;
  updatedAt: string;
}

export interface DexieAppStateBackup {
  localKey: string;
  userId: string;
  state: Partial<AppState>;
  updatedAt: string;
}

export interface DexieSocialPlatformStats {
  totalTimeMs?: number;
  openCount?: number;
  longestSessionMs?: number;
  /** Legacy fields from pre-1.1.18 records; preserved optional for decode compatibility only. */
  totalAppTimeMs?: number;
  reelsTimeMs?: number;
  reelsCount?: number;
}

/**
 * Per-device daily aggregate record for Social Time.
 * Privacy boundary: ONLY daily aggregates (`{ date, totalTimeMs, openCount }`),
 * never raw UsageEvents or session timestamps.
 * Store name `reels_daily_usage` is preserved in Dexie v2 so existing local records
 * and cloud E2EE sync blobs remain 100% readable without data loss.
 */
export interface DexieOtherAppDailyStat {
  packageName: string;
  label: string;
  totalTimeMs: number;
}

export interface DexieSocialDailyUsage extends DexieBaseRecord {
  date: string; // YYYY-MM-DD (local calendar date)
  deviceId: string;
  platforms: {
    facebook: DexieSocialPlatformStats;
    instagram: DexieSocialPlatformStats;
    youtube: DexieSocialPlatformStats;
    tiktok: DexieSocialPlatformStats;
    messenger?: DexieSocialPlatformStats;
  };
  otherSocialMediaTimeMs: number;
  otherSocialMediaOpenCount?: number;
  totalPhoneTimeMs?: number;
  otherApps?: DexieOtherAppDailyStat[];
}

export interface DexieBlockedDailyUsage extends DexieBaseRecord {
  date: string; // YYYY-MM-DD (local calendar date)
  deviceId: string;
  /** packageName -> { label, minutes } */
  apps: Record<string, { label: string; minutes: number }>;
}

export type DexieReelsPlatformStats = DexieSocialPlatformStats;
export type DexieReelsDailyUsage = DexieSocialDailyUsage;
export type DexieStudyNote = DexieBaseRecord & StudyNoteRecord;
export type DexieStudyPage = DexieBaseRecord & StudyPageRecord;

export interface DexieSyncQueueItem {
  localKey: string; // `${userId}::${storeName}::${recordId}`
  userId: string;
  storeName: string;
  recordId: string | number;
  updatedAt: string;
  isDeleted: boolean;
}

export interface DexieCryptoMetadata {
  userId: string;
  keyVersion: number;
  algorithm: string;
  kdfAlgorithm: string;
  kdfSalt: string;
  kdfParams: Record<string, any>;
  wrappedMasterKey: string;
  hasLocalRecoveryKey?: boolean;
  updatedAt: string;
}

// ============================================================================
// DEXIE DATABASE CLASS
// ============================================================================

export class FocentiaDatabase extends Dexie {
  tasks!: EntityTable<DexieTask, "localKey">;
  routine_templates!: EntityTable<DexieRoutineTemplate, "localKey">;
  notes!: EntityTable<DexieNote, "localKey">;
  diary_topics!: EntityTable<DexieDiaryTopic, "localKey">;
  diary_entries!: EntityTable<DexieDiaryEntry, "localKey">;
  focus_sessions!: EntityTable<DexieFocusSession, "localKey">;
  learning_folders!: EntityTable<DexieLearningFolder, "localKey">;
  learning_logs!: EntityTable<DexieLearningLog, "localKey">;
  mind_items!: EntityTable<DexieMindItem, "localKey">;
  attachments!: EntityTable<DexieAttachment, "localKey">;
  ai_sessions!: EntityTable<DexieAISession, "localKey">;
  ai_messages!: EntityTable<DexieAIMessage, "localKey">;
  conversations!: EntityTable<DexieConversation, "localKey">;
  messages!: EntityTable<DexieGloryMessage, "localKey">;
  ai_memory!: EntityTable<DexieAIMemory, "localKey">;
  app_preferences!: EntityTable<DexieAppPreferences, "localKey">;
  app_state!: EntityTable<DexieAppStateBackup, "localKey">;
  reels_daily_usage!: EntityTable<DexieReelsDailyUsage, "localKey">;
  blocked_daily_usage!: EntityTable<DexieBlockedDailyUsage, "localKey">;
  study_notes!: EntityTable<DexieStudyNote, "localKey">;
  study_pages!: EntityTable<DexieStudyPage, "localKey">;
  sync_queue!: EntityTable<DexieSyncQueueItem, "localKey">;
  crypto_metadata!: EntityTable<DexieCryptoMetadata, "userId">;

  constructor() {
    super("focentia_e2ee_db_v1");

    this.version(1).stores({
      tasks: "localKey, id, userId, targetDate, status, tier, [userId+targetDate], [userId+updatedAt], isDeleted",
      routine_templates: "localKey, id, userId, weekday, [userId+updatedAt], isDeleted",
      notes: "localKey, id, userId, category, [userId+category], [userId+updatedAt], isDeleted",
      diary_topics: "localKey, id, userId, [userId+updatedAt], isDeleted",
      diary_entries: "localKey, id, userId, topicId, date, [userId+topicId], [userId+date], [userId+updatedAt], isDeleted",
      focus_sessions: "localKey, id, userId, startTime, [userId+startTime], [userId+updatedAt], isDeleted",
      learning_folders: "localKey, id, userId, [userId+updatedAt], isDeleted",
      learning_logs: "localKey, id, userId, folderId, date, [userId+folderId], [userId+updatedAt], isDeleted",
      mind_items: "localKey, id, userId, [userId+updatedAt], isDeleted",
      attachments: "localKey, id, userId, fileType, [userId+updatedAt], isDeleted",
      ai_sessions: "localKey, id, userId, [userId+updatedAt], isDeleted",
      ai_messages: "localKey, id, userId, sessionId, [userId+sessionId], [userId+updatedAt], isDeleted",
      ai_memory: "localKey, id, userId, category, [userId+category], [userId+updatedAt], isDeleted",
      app_preferences: "localKey, userId, updatedAt",
      app_state: "localKey, userId, updatedAt",
      sync_queue: "localKey, userId, storeName, [userId+storeName], updatedAt, isDeleted",
      crypto_metadata: "userId, keyVersion, updatedAt",
    });

    // Version 2: Strictly additive upgrade adding `reels_daily_usage` only.
    // All v1 stores and user records remain completely intact.
    this.version(2).stores({
      tasks: "localKey, id, userId, targetDate, status, tier, [userId+targetDate], [userId+updatedAt], isDeleted",
      routine_templates: "localKey, id, userId, weekday, [userId+updatedAt], isDeleted",
      notes: "localKey, id, userId, category, [userId+category], [userId+updatedAt], isDeleted",
      diary_topics: "localKey, id, userId, [userId+updatedAt], isDeleted",
      diary_entries: "localKey, id, userId, topicId, date, [userId+topicId], [userId+date], [userId+updatedAt], isDeleted",
      focus_sessions: "localKey, id, userId, startTime, [userId+startTime], [userId+updatedAt], isDeleted",
      learning_folders: "localKey, id, userId, [userId+updatedAt], isDeleted",
      learning_logs: "localKey, id, userId, folderId, date, [userId+folderId], [userId+updatedAt], isDeleted",
      mind_items: "localKey, id, userId, [userId+updatedAt], isDeleted",
      attachments: "localKey, id, userId, fileType, [userId+updatedAt], isDeleted",
      ai_sessions: "localKey, id, userId, [userId+updatedAt], isDeleted",
      ai_messages: "localKey, id, userId, sessionId, [userId+sessionId], [userId+updatedAt], isDeleted",
      ai_memory: "localKey, id, userId, category, [userId+category], [userId+updatedAt], isDeleted",
      app_preferences: "localKey, userId, updatedAt",
      app_state: "localKey, userId, updatedAt",
      reels_daily_usage: "localKey, id, userId, date, deviceId, [userId+date], [userId+updatedAt], isDeleted",
      sync_queue: "localKey, userId, storeName, [userId+storeName], updatedAt, isDeleted",
      crypto_metadata: "userId, keyVersion, updatedAt",
    });

    // Version 3: Strictly additive upgrade adding device-local Study Pages stores
    // (`study_notes`, `study_pages`). All v1/v2 stores and user records remain completely intact.
    // Images stay strictly on-device (excluded from sync_queue).
    this.version(3).stores({
      tasks: "localKey, id, userId, targetDate, status, tier, [userId+targetDate], [userId+updatedAt], isDeleted",
      routine_templates: "localKey, id, userId, weekday, [userId+updatedAt], isDeleted",
      notes: "localKey, id, userId, category, [userId+category], [userId+updatedAt], isDeleted",
      diary_topics: "localKey, id, userId, [userId+updatedAt], isDeleted",
      diary_entries: "localKey, id, userId, topicId, date, [userId+topicId], [userId+date], [userId+updatedAt], isDeleted",
      focus_sessions: "localKey, id, userId, startTime, [userId+startTime], [userId+updatedAt], isDeleted",
      learning_folders: "localKey, id, userId, [userId+updatedAt], isDeleted",
      learning_logs: "localKey, id, userId, folderId, date, [userId+folderId], [userId+updatedAt], isDeleted",
      mind_items: "localKey, id, userId, [userId+updatedAt], isDeleted",
      attachments: "localKey, id, userId, fileType, [userId+updatedAt], isDeleted",
      ai_sessions: "localKey, id, userId, [userId+updatedAt], isDeleted",
      ai_messages: "localKey, id, userId, sessionId, [userId+sessionId], [userId+updatedAt], isDeleted",
      ai_memory: "localKey, id, userId, category, [userId+category], [userId+updatedAt], isDeleted",
      app_preferences: "localKey, userId, updatedAt",
      app_state: "localKey, userId, updatedAt",
      reels_daily_usage: "localKey, id, userId, date, deviceId, [userId+date], [userId+updatedAt], isDeleted",
      study_notes: "localKey, id, userId, folderId, [userId+folderId], [userId+updatedAt], isDeleted",
      study_pages: "localKey, id, userId, folderId, noteId, pageOrder, [userId+noteId], [userId+folderId], [userId+updatedAt], isDeleted",
      sync_queue: "localKey, userId, storeName, [userId+storeName], updatedAt, isDeleted",
      crypto_metadata: "userId, keyVersion, updatedAt",
    });

    // Version 4: Strictly additive upgrade adding `blocked_daily_usage` for compact per-day,
    // per-app blocked duration aggregates (E2EE synced for logged-in users, local-only for guests).
    this.version(4).stores({
      tasks: "localKey, id, userId, targetDate, status, tier, [userId+targetDate], [userId+updatedAt], isDeleted",
      routine_templates: "localKey, id, userId, weekday, [userId+updatedAt], isDeleted",
      notes: "localKey, id, userId, category, [userId+category], [userId+updatedAt], isDeleted",
      diary_topics: "localKey, id, userId, [userId+updatedAt], isDeleted",
      diary_entries: "localKey, id, userId, topicId, date, [userId+topicId], [userId+date], [userId+updatedAt], isDeleted",
      focus_sessions: "localKey, id, userId, startTime, [userId+startTime], [userId+updatedAt], isDeleted",
      learning_folders: "localKey, id, userId, [userId+updatedAt], isDeleted",
      learning_logs: "localKey, id, userId, folderId, date, [userId+folderId], [userId+updatedAt], isDeleted",
      mind_items: "localKey, id, userId, [userId+updatedAt], isDeleted",
      attachments: "localKey, id, userId, fileType, [userId+updatedAt], isDeleted",
      ai_sessions: "localKey, id, userId, [userId+updatedAt], isDeleted",
      ai_messages: "localKey, id, userId, sessionId, [userId+sessionId], [userId+updatedAt], isDeleted",
      ai_memory: "localKey, id, userId, category, [userId+category], [userId+updatedAt], isDeleted",
      app_preferences: "localKey, userId, updatedAt",
      app_state: "localKey, userId, updatedAt",
      reels_daily_usage: "localKey, id, userId, date, deviceId, [userId+date], [userId+updatedAt], isDeleted",
      blocked_daily_usage: "localKey, id, userId, date, deviceId, [userId+date], [userId+updatedAt], isDeleted",
      study_notes: "localKey, id, userId, folderId, [userId+folderId], [userId+updatedAt], isDeleted",
      study_pages: "localKey, id, userId, folderId, noteId, pageOrder, [userId+noteId], [userId+folderId], [userId+updatedAt], isDeleted",
      sync_queue: "localKey, userId, storeName, [userId+storeName], updatedAt, isDeleted",
      crypto_metadata: "userId, keyVersion, updatedAt",
    });

    // Version 5: Strictly additive upgrade adding `conversations` and `messages`
    // for Glory AI chat history & E2EE sync without touching existing v1-v4 data.
    this.version(5).stores({
      tasks: "localKey, id, userId, targetDate, status, tier, [userId+targetDate], [userId+updatedAt], isDeleted",
      routine_templates: "localKey, id, userId, weekday, [userId+updatedAt], isDeleted",
      notes: "localKey, id, userId, category, [userId+category], [userId+updatedAt], isDeleted",
      diary_topics: "localKey, id, userId, [userId+updatedAt], isDeleted",
      diary_entries: "localKey, id, userId, topicId, date, [userId+topicId], [userId+date], [userId+updatedAt], isDeleted",
      focus_sessions: "localKey, id, userId, startTime, [userId+startTime], [userId+updatedAt], isDeleted",
      learning_folders: "localKey, id, userId, [userId+updatedAt], isDeleted",
      learning_logs: "localKey, id, userId, folderId, date, [userId+folderId], [userId+updatedAt], isDeleted",
      mind_items: "localKey, id, userId, [userId+updatedAt], isDeleted",
      attachments: "localKey, id, userId, fileType, [userId+updatedAt], isDeleted",
      ai_sessions: "localKey, id, userId, [userId+updatedAt], isDeleted",
      ai_messages: "localKey, id, userId, sessionId, [userId+sessionId], [userId+updatedAt], isDeleted",
      conversations: "localKey, id, userId, guestId, [userId+updatedAt], isDeleted",
      messages: "localKey, id, userId, conversationId, [userId+conversationId], [userId+updatedAt], isDeleted",
      ai_memory: "localKey, id, userId, category, [userId+category], [userId+updatedAt], isDeleted",
      app_preferences: "localKey, userId, updatedAt",
      app_state: "localKey, userId, updatedAt",
      reels_daily_usage: "localKey, id, userId, date, deviceId, [userId+date], [userId+updatedAt], isDeleted",
      blocked_daily_usage: "localKey, id, userId, date, deviceId, [userId+date], [userId+updatedAt], isDeleted",
      study_notes: "localKey, id, userId, folderId, [userId+folderId], [userId+updatedAt], isDeleted",
      study_pages: "localKey, id, userId, folderId, noteId, pageOrder, [userId+noteId], [userId+folderId], [userId+updatedAt], isDeleted",
      sync_queue: "localKey, userId, storeName, [userId+storeName], updatedAt, isDeleted",
      crypto_metadata: "userId, keyVersion, updatedAt",
    });
  }

  /**
   * Helper to build a unique user-scoped composite key:
   * `${userId}::${recordId}`
   */
  makeLocalKey(userId: string | null | undefined, recordId: string | number): string {
    const cleanUserId = resolveOwnerId(userId);
    return `${cleanUserId}::${recordId}`;
  }

  /**
   * Helper to build a sync queue composite key:
   * `${userId}::${storeName}::${recordId}`
   */
  makeSyncQueueKey(userId: string | null | undefined, storeName: string, recordId: string | number): string {
    const cleanUserId = resolveOwnerId(userId);
    return `${cleanUserId}::${storeName}::${recordId}`;
  }
}

// Global Singleton Database Instance
export const db = new FocentiaDatabase();
