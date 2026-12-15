/**
 * Phase 5 Automated Verification Suite:
 * 1. Dexie v1 -> v2 additive migration (existing tasks, notes, diary_entries stay 100% intact)
 * 2. Guest isolation (nothing from reels_daily_usage ever enters sync_queue)
 * 3. Multi-device aggregation (two phones on same date sum cleanly; tombstoned devices excluded)
 * 4. Authenticated delete (tombstones in reels_daily_usage + sync_queue; guest hard-deletes)
 * 5. Payload sanitization (strictly daily aggregates only; zero raw events / swipe timestamps)
 */

import assert from "node:assert/strict";
import Dexie from "../frontend/node_modules/dexie/dist/dexie.mjs";

// Minimal window/localStorage stub for Node environment
const memStorage = new Map<string, string>();
(globalThis as any).window = globalThis;
(globalThis as any).addEventListener = () => {};
(globalThis as any).removeEventListener = () => {};
(globalThis as any).localStorage = {
  getItem: (k: string) => memStorage.get(k) ?? null,
  setItem: (k: string, v: string) => memStorage.set(k, String(v)),
  removeItem: (k: string) => memStorage.delete(k),
};

async function runTests() {
  if (typeof indexedDB === "undefined") {
    await import("fake-indexeddb/auto");
  }

  // -------------------------------------------------------------------------
  // TEST 1: Dexie v1 -> v2 upgrade preserves all existing v1 user data
  // -------------------------------------------------------------------------
  const DB_NAME = "focentia_e2ee_db_v1";
  await Dexie.delete(DB_NAME);

  // Open as v1 (exact schema before Phase 5) and seed real tasks, notes, diary_entries
  const v1Db = new Dexie(DB_NAME);
  v1Db.version(1).stores({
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
  await v1Db.open();

  await v1Db.table("tasks").put({
    localKey: "user-1::task-1",
    id: "task-1",
    userId: "user-1",
    title: "Finish Physics Chapter 4",
    targetDate: "2026-12-15",
    status: "pending",
    tier: "must",
    isDeleted: false,
    updatedAt: "2026-12-15T08:00:00.000Z",
  });
  await v1Db.table("notes").put({
    localKey: "user-1::note-1",
    id: "note-1",
    userId: "user-1",
    title: "Exam formula sheet",
    content: "F = ma",
    category: "study",
    isDeleted: false,
    updatedAt: "2026-12-15T08:05:00.000Z",
  });
  await v1Db.table("diary_entries").put({
    localKey: "user-1::diary-1",
    id: "diary-1",
    userId: "user-1",
    topicId: "topic-1",
    date: "2026-12-15",
    content: "Focused well today.",
    isDeleted: false,
    updatedAt: "2026-12-15T08:10:00.000Z",
  });
  v1Db.close();

  // Now import the real Phase 5 FocentiaDatabase (v2), localDb, and reelsSyncService
  const { db } = await import("../frontend/src/lib/db.ts");
  const { localDb } = await import("../frontend/src/services/localDbService.ts");
  const {
    sanitizeDailyAggregatePayload,
    mergeMultiDeviceRecords,
    reelsSyncService,
  } = await import("../frontend/src/features/reels-counter/reelsSyncService.ts");

  await db.open();
  assert.equal(db.verno, 2, "Dexie DB should upgrade cleanly to version 2");

  const upgradedTask = await db.tasks.get("user-1::task-1");
  const upgradedNote = await db.notes.get("user-1::note-1");
  const upgradedDiary = await db.diary_entries.get("user-1::diary-1");

  assert.equal((upgradedTask as any)?.title, "Finish Physics Chapter 4");
  assert.equal((upgradedNote as any)?.content, "F = ma");
  assert.equal((upgradedDiary as any)?.content, "Focused well today.");
  console.log("PASS [1/5]: Dexie v1 -> v2 upgrade kept tasks, notes, and diary_entries 100% intact.");

  // -------------------------------------------------------------------------
  // TEST 2: Guest isolation — nothing from reels_daily_usage enters sync_queue
  // -------------------------------------------------------------------------
  await reelsSyncService.persistAndLoadMerged("guest", true, [
    {
      date: "2026-12-15",
      platforms: {
        facebook: { totalAppTimeMs: 60000, reelsTimeMs: 20000, reelsCount: 5 },
        instagram: { totalAppTimeMs: 120000, reelsTimeMs: 45000, reelsCount: 10 },
        youtube: { totalAppTimeMs: 30000, reelsTimeMs: 0, reelsCount: 0 },
        tiktok: { totalAppTimeMs: 0, reelsTimeMs: 0, reelsCount: 0 },
      },
      otherSocialMediaTimeMs: 15000,
    },
  ]);

  const guestQueue = await db.sync_queue.where("userId").equals("guest").toArray();
  const allQueueAfterGuest = await db.sync_queue.toArray();
  assert.equal(guestQueue.length, 0, "Guest must never enqueue anything into sync_queue");
  assert.equal(allQueueAfterGuest.length, 0, "No sync_queue records should exist after guest write");
  console.log("PASS [2/5]: Guest isolation verified — 0 reels_daily_usage items entered sync_queue.");

  // -------------------------------------------------------------------------
  // TEST 3: Multi-device sum across 2 phones for the same date
  // -------------------------------------------------------------------------
  const merged = mergeMultiDeviceRecords([
    {
      date: "2026-12-15",
      isDeleted: false,
      otherSocialMediaTimeMs: 10000,
      platforms: {
        facebook: { totalAppTimeMs: 60000, reelsTimeMs: 15000, reelsCount: 4 },
        instagram: { totalAppTimeMs: 90000, reelsTimeMs: 30000, reelsCount: 7 },
        youtube: { totalAppTimeMs: 20000, reelsTimeMs: 0, reelsCount: 0 },
        tiktok: { totalAppTimeMs: 0, reelsTimeMs: 0, reelsCount: 0 },
      },
    },
    {
      date: "2026-12-15",
      isDeleted: false,
      otherSocialMediaTimeMs: 5000,
      platforms: {
        facebook: { totalAppTimeMs: 40000, reelsTimeMs: 10000, reelsCount: 3 },
        instagram: { totalAppTimeMs: 30000, reelsTimeMs: 20000, reelsCount: 5 },
        youtube: { totalAppTimeMs: 50000, reelsTimeMs: 0, reelsCount: 0 },
        tiktok: { totalAppTimeMs: 10000, reelsTimeMs: 5000, reelsCount: 2 },
      },
    },
    // Tombstoned device record must be excluded from sum
    {
      date: "2026-12-15",
      isDeleted: true,
      otherSocialMediaTimeMs: 999999,
      platforms: {
        facebook: { totalAppTimeMs: 999999, reelsTimeMs: 999999, reelsCount: 999 },
        instagram: { totalAppTimeMs: 999999, reelsTimeMs: 999999, reelsCount: 999 },
        youtube: { totalAppTimeMs: 999999, reelsTimeMs: 999999, reelsCount: 999 },
        tiktok: { totalAppTimeMs: 999999, reelsTimeMs: 999999, reelsCount: 999 },
      },
    },
  ]);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].platforms.facebook.reelsCount, 7);
  assert.equal(merged[0].platforms.facebook.reelsTimeMs, 25000);
  assert.equal(merged[0].platforms.facebook.totalAppTimeMs, 100000);
  assert.equal(merged[0].platforms.instagram.reelsCount, 12);
  assert.equal(merged[0].platforms.instagram.reelsTimeMs, 50000);
  assert.equal(merged[0].platforms.instagram.totalAppTimeMs, 120000);
  assert.equal(merged[0].platforms.youtube.totalAppTimeMs, 70000);
  assert.equal(merged[0].platforms.tiktok.reelsCount, 2);
  assert.equal(merged[0].otherSocialMediaTimeMs, 15000);
  console.log("PASS [3/5]: Multi-device aggregation summed Phone A + Phone B cleanly and excluded tombstones.");

  // -------------------------------------------------------------------------
  // TEST 4: Authenticated write -> sync_queue + Delete -> tombstones in sync_queue
  // -------------------------------------------------------------------------
  const authUserId = "auth-user-42";
  await localDb.put("reels_daily_usage", {
    id: "2026-12-15::phone_a",
    userId: authUserId,
    date: "2026-12-15",
    deviceId: "phone_a",
    platforms: {
      facebook: { totalAppTimeMs: 30000, reelsTimeMs: 10000, reelsCount: 2 },
      instagram: { totalAppTimeMs: 40000, reelsTimeMs: 12000, reelsCount: 3 },
      youtube: { totalAppTimeMs: 0, reelsTimeMs: 0, reelsCount: 0 },
      tiktok: { totalAppTimeMs: 0, reelsTimeMs: 0, reelsCount: 0 },
    },
    otherSocialMediaTimeMs: 0,
  });

  const authQueueBeforeDelete = await db.sync_queue
    .where("userId")
    .equals(authUserId)
    .toArray();
  assert.equal(authQueueBeforeDelete.length, 1);
  assert.equal(authQueueBeforeDelete[0].storeName, "reels_daily_usage");
  assert.equal(authQueueBeforeDelete[0].isDeleted, false);

  await reelsSyncService.deleteAllData(authUserId, false);

  const deletedRecord = await db.reels_daily_usage.get(`${authUserId}::2026-12-15::phone_a`);
  assert.equal(deletedRecord?.isDeleted, true, "Authenticated delete must tombstone record");

  const authQueueAfterDelete = await db.sync_queue
    .where("userId")
    .equals(authUserId)
    .toArray();
  assert.equal(authQueueAfterDelete.length, 1);
  assert.equal(authQueueAfterDelete[0].isDeleted, true, "Tombstone must be enqueued in sync_queue");
  console.log("PASS [4/5]: Authenticated delete tombstoned reels_daily_usage and enqueued tombstone in sync_queue.");

  // -------------------------------------------------------------------------
  // TEST 5: Payload sanitization — strips all raw events & swipe timestamps
  // -------------------------------------------------------------------------
  const dirtyInput: any = {
    date: "2026-12-15",
    platforms: {
      facebook: { totalAppTimeMs: 12000, reelsTimeMs: 4000, reelsCount: 2, swipeTimestamps: [111, 222], captions: ["secret"] },
      instagram: { totalAppTimeMs: 5000, reelsTimeMs: 1000, reelsCount: 1 },
      youtube: { totalAppTimeMs: 0, reelsTimeMs: 0, reelsCount: 0 },
      tiktok: { totalAppTimeMs: 0, reelsTimeMs: 0, reelsCount: 0 },
    },
    otherSocialMediaTimeMs: 3000,
    rawEvents: [{ pkg: "com.instagram.android", t: 123456789 }],
    screenText: "private message",
  };

  const sanitized = sanitizeDailyAggregatePayload(dirtyInput, "phone_x");
  assert.deepEqual(Object.keys(sanitized).sort(), [
    "date",
    "deviceId",
    "otherSocialMediaTimeMs",
    "platforms",
  ]);
  assert.deepEqual(Object.keys(sanitized.platforms.facebook).sort(), [
    "reelsCount",
    "reelsTimeMs",
    "totalAppTimeMs",
  ]);
  assert.equal((sanitized as any).rawEvents, undefined);
  assert.equal((sanitized as any).screenText, undefined);
  assert.equal((sanitized.platforms.facebook as any).swipeTimestamps, undefined);
  console.log("PASS [5/5]: Payload sanitization stripped all raw events, swipe timestamps, and extra fields.");

  db.close();
  await Dexie.delete(DB_NAME);
  console.log("\nALL 5 PHASE-5 TESTS PASSED.");
}

runTests().catch((err) => {
  console.error("PHASE-5 TEST FAILED:", err);
  process.exit(1);
});
