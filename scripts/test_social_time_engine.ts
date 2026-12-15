/**
 * Automated TypeScript Verification Suite for Social Time:
 * 1. Social Habit Score formula & 7-day daily average
 * 2. Glory Social Mood Engine (tiers, opens, water, tips, praise, anti-repeat)
 * 3. Dexie v1 -> v2 upgrade preserves existing user data
 * 4. Legacy Reels record decoding (keeps totalAppTimeMs, ignores reelsCount/reelsTimeMs)
 * 5. Guest isolation, Multi-device merge, Authenticated delete, & Payload sanitization
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  computeSocialHabitScore,
  computeSocialHabitScoreForSummary,
} from "../frontend/src/features/social-time/socialHabitScore.ts";
import {
  createInitialGlorySocialMoodState,
  evaluateGlorySocialMood,
  GLORY_MESSAGE_POOLS,
} from "../frontend/src/features/social-time/glorySocialMood.ts";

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
  // -------------------------------------------------------------------------
  // TEST 1: Social Habit Score formula + 7-day average
  // -------------------------------------------------------------------------
  const zero = computeSocialHabitScore(0, 0);
  assert.equal(zero.score, 0);
  assert.equal(zero.level, "low");

  // 60m -> 20 pts; 10 opens -> 10 pts -> total 30 -> Low (< 35)
  const low = computeSocialHabitScore(60, 10);
  assert.equal(low.timeScore, 20);
  assert.equal(low.openScore, 10);
  assert.equal(low.score, 30);
  assert.equal(low.level, "low");

  // 90m -> 30 pts; 20 opens -> 20 pts -> total 50 -> Moderate (35..65)
  const mod = computeSocialHabitScore(90, 20);
  assert.equal(mod.score, 50);
  assert.equal(mod.level, "moderate");

  // Boundary 35 -> Moderate, Boundary 65 -> Moderate
  assert.equal(computeSocialHabitScore(105, 0).level, "moderate"); // 105/180*60 = 35
  assert.equal(computeSocialHabitScore(180, 5).score, 65);
  assert.equal(computeSocialHabitScore(180, 5).level, "moderate");

  // 180m -> 60 pts; 40 opens -> 40 pts -> total 100 -> High (> 65)
  const high = computeSocialHabitScore(250, 80); // clamped
  assert.equal(high.timeScore, 60);
  assert.equal(high.openScore, 40);
  assert.equal(high.score, 100);
  assert.equal(high.level, "high");

  // 7-day daily average: 7 days * 90m = 630m, 7 days * 20 opens = 140 opens -> avg 90m & 20 opens -> score 50 Moderate
  const weekScore = computeSocialHabitScoreForSummary({
    range: "7d",
    daysCount: 7,
    totalSocialTimeMs: 7 * 90 * 60_000,
    totalOpens: 7 * 20,
  });
  assert.equal(weekScore.score, 50);
  assert.equal(weekScore.level, "moderate");
  console.log("PASS [1/6]: Social Habit Score formula, boundaries, clamping, and 7-day average verified.");

  // -------------------------------------------------------------------------
  // TEST 2: Glory Social Mood Engine & Message Pools
  // -------------------------------------------------------------------------
  for (const [poolName, entries] of Object.entries(GLORY_MESSAGE_POOLS)) {
    assert.ok(entries.length >= 6, `Pool ${poolName} must have at least 6 variants`);
    for (const e of entries) {
      assert.ok(e.en.trim().length > 0 && e.bn.trim().length > 0, `Empty copy in ${e.key}`);
      assert.ok(!/addict/i.test(e.en), `Forbidden word 'addiction' in ${e.key}`);
    }
  }

  let mState = createInitialGlorySocialMoodState();
  const s0 = evaluateGlorySocialMood({ currentSessionMinutes: 2, todayTotalSocialMinutes: 2, todayOpens: 1, messageType: "open" }, mState);
  assert.ok(s0.mood === "idle" || s0.mood === "curious");
  mState = s0.nextState;

  const s5 = evaluateGlorySocialMood({ currentSessionMinutes: 6, todayTotalSocialMinutes: 10, todayOpens: 2, messageType: "session_break" }, mState);
  assert.ok(s5.mood === "worried" || s5.mood === "caring");
  assert.ok(s5.message !== null);
  mState = s5.nextState;

  const s15 = evaluateGlorySocialMood({ currentSessionMinutes: 18, todayTotalSocialMinutes: 20, todayOpens: 3, messageType: "session_break" }, mState);
  assert.ok(s15.mood === "sad" || s15.mood === "worried");
  mState = s15.nextState;

  const s30 = evaluateGlorySocialMood({ currentSessionMinutes: 35, todayTotalSocialMinutes: 35, todayOpens: 4, messageType: "session_break" }, mState);
  assert.ok(s30.mood === "stern" || s30.mood === "side_eye");
  mState = s30.nextState;

  const s60 = evaluateGlorySocialMood({ currentSessionMinutes: 65, todayTotalSocialMinutes: 65, todayOpens: 5, messageType: "session_break" }, mState);
  assert.equal(s60.mood, "cute_angry");
  mState = s60.nextState;

  // High opens override
  const opens15 = evaluateGlorySocialMood({ currentSessionMinutes: 1, todayTotalSocialMinutes: 15, todayOpens: 16, messageType: "reopen" }, createInitialGlorySocialMoodState());
  assert.ok(opens15.mood === "side_eye" || opens15.mood === "worried");

  const opens25 = evaluateGlorySocialMood({ currentSessionMinutes: 1, todayTotalSocialMinutes: 25, todayOpens: 26, messageType: "reopen" }, createInitialGlorySocialMoodState());
  assert.ok(opens25.mood === "annoyed" || opens25.mood === "stern");

  const opens40 = evaluateGlorySocialMood({ currentSessionMinutes: 1, todayTotalSocialMinutes: 40, todayOpens: 41, messageType: "reopen" }, createInitialGlorySocialMoodState());
  assert.equal(opens40.mood, "cute_angry");

  // Water -> drinking, Praise -> proud/happy, Study -> encouraging/happy/caring
  const waterRes = evaluateGlorySocialMood({ currentSessionMinutes: 0, todayTotalSocialMinutes: 0, todayOpens: 0, messageType: "water", lang: "bn" });
  assert.equal(waterRes.mood, "drinking");
  assert.ok(waterRes.message && waterRes.message.length > 0);

  const praiseRes = evaluateGlorySocialMood({ currentSessionMinutes: 0, todayTotalSocialMinutes: 0, todayOpens: 0, messageType: "praise" });
  assert.ok(praiseRes.mood === "proud" || praiseRes.mood === "happy");

  // Anti-repetition: 6 consecutive study tips must never repeat any of the last 5 keys, nor same mood twice in a row
  let tipState = createInitialGlorySocialMoodState();
  const seenKeys: string[] = [];
  let prevMood: string | null = null;
  for (let i = 0; i < 6; i++) {
    const r = evaluateGlorySocialMood({ currentSessionMinutes: 0, todayTotalSocialMinutes: 0, todayOpens: 0, messageType: "study_tip" }, tipState);
    assert.ok(r.messageKey);
    const last5 = seenKeys.slice(-5);
    assert.ok(!last5.includes(r.messageKey!), `Repeated key ${r.messageKey} within last 5`);
    if (prevMood !== null) {
      assert.notEqual(r.mood, prevMood, "Mood must not repeat twice in a row within multi-mood tier");
    }
    seenKeys.push(r.messageKey!);
    prevMood = r.mood;
    tipState = r.nextState;
  }
  console.log("PASS [2/6]: Glory Social Mood Engine tiers, opens, water, praise, and anti-repetition verified.");

  // -------------------------------------------------------------------------
  // TEST 3: Dexie v1 -> v2 migration + legacy Reels record decode
  // -------------------------------------------------------------------------
  if (typeof indexedDB === "undefined") {
    const req = createRequire(import.meta.url);
    req("fake-indexeddb/auto");
  }
  const { default: Dexie } = await import("../frontend/node_modules/dexie/dist/dexie.mjs");

  const DB_NAME = "focentia_e2ee_db_v1";
  await Dexie.delete(DB_NAME);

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
  v1Db.close();

  const { db } = await import("../frontend/src/lib/db.ts");
  const { localDb } = await import("../frontend/src/services/localDbService.ts");
  const {
    sanitizeDailySocialPayload,
    mergeMultiDeviceRecords,
    socialTimeSyncService,
  } = await import("../frontend/src/features/social-time/socialTimeSyncService.ts");

  await db.open();
  assert.equal(db.verno, 2);
  const upgradedTask = await db.tasks.get("user-1::task-1");
  assert.equal((upgradedTask as any)?.title, "Finish Physics Chapter 4");
  console.log("PASS [3/6]: Dexie v1 -> v2 upgrade preserved existing user data.");

  // -------------------------------------------------------------------------
  // TEST 4: Legacy synced Reels record decodes cleanly without crashing
  // -------------------------------------------------------------------------
  const mergedWithLegacy = mergeMultiDeviceRecords([
    // Old pre-1.1.18 synced record with totalAppTimeMs & reelsCount
    {
      date: "2026-12-14",
      isDeleted: false,
      otherSocialMediaTimeMs: 12000,
      platforms: {
        facebook: { totalAppTimeMs: 180000, reelsTimeMs: 60000, reelsCount: 15 },
        instagram: { totalAppTimeMs: 90000, reelsTimeMs: 30000, reelsCount: 8 },
        youtube: { totalAppTimeMs: 0, reelsTimeMs: 0, reelsCount: 0 },
        tiktok: { totalAppTimeMs: 0, reelsTimeMs: 0, reelsCount: 0 },
      },
    },
    // New 1.1.18 synced record from Phone B on the same date
    {
      date: "2026-12-14",
      isDeleted: false,
      otherSocialMediaTimeMs: 8000,
      otherSocialMediaOpenCount: 2,
      platforms: {
        facebook: { totalTimeMs: 60000, openCount: 4 },
        instagram: { totalTimeMs: 30000, openCount: 2 },
        youtube: { totalTimeMs: 50000, openCount: 1 },
        tiktok: { totalTimeMs: 10000, openCount: 1 },
      },
    },
    // Tombstoned device record must be ignored
    {
      date: "2026-12-14",
      isDeleted: true,
      otherSocialMediaTimeMs: 999999,
      platforms: {
        facebook: { totalTimeMs: 999999, openCount: 99 },
        instagram: { totalTimeMs: 0, openCount: 0 },
        youtube: { totalTimeMs: 0, openCount: 0 },
        tiktok: { totalTimeMs: 0, openCount: 0 },
      },
    },
  ]);

  assert.equal(mergedWithLegacy.length, 1);
  assert.equal(mergedWithLegacy[0].platforms.facebook.totalTimeMs, 240000);
  assert.equal(mergedWithLegacy[0].platforms.facebook.openCount, 4);
  assert.equal(mergedWithLegacy[0].platforms.instagram.totalTimeMs, 120000);
  assert.equal(mergedWithLegacy[0].platforms.instagram.openCount, 2);
  assert.equal(mergedWithLegacy[0].otherSocialMediaTimeMs, 20000);
  assert.equal(mergedWithLegacy[0].otherSocialMediaOpenCount, 2);
  console.log("PASS [4/6]: Legacy reelsCount/totalAppTimeMs records decoded & merged cleanly.");

  // -------------------------------------------------------------------------
  // TEST 5: Guest isolation & Authenticated sync/delete
  // -------------------------------------------------------------------------
  await socialTimeSyncService.persistAndLoadMerged("guest", true, [
    {
      date: "2026-12-15",
      platforms: {
        facebook: { totalTimeMs: 60000, openCount: 3, longestSessionMs: 30000 },
        instagram: { totalTimeMs: 120000, openCount: 2, longestSessionMs: 90000 },
        youtube: { totalTimeMs: 0, openCount: 0 },
        tiktok: { totalTimeMs: 0, openCount: 0 },
      },
      otherSocialMediaTimeMs: 5000,
      otherSocialMediaOpenCount: 1,
    },
  ]);
  const guestQueue = await db.sync_queue.toArray();
  assert.equal(guestQueue.length, 0, "Guest must never enqueue anything into sync_queue");

  const authUserId = "auth-user-99";
  await localDb.put("reels_daily_usage", {
    id: "2026-12-15::phone_a",
    userId: authUserId,
    date: "2026-12-15",
    deviceId: "phone_a",
    platforms: {
      facebook: { totalTimeMs: 30000, openCount: 2 },
      instagram: { totalTimeMs: 40000, openCount: 3 },
      youtube: { totalTimeMs: 0, openCount: 0 },
      tiktok: { totalTimeMs: 0, openCount: 0 },
    },
    otherSocialMediaTimeMs: 0,
    otherSocialMediaOpenCount: 0,
  });
  const authQueueBefore = await db.sync_queue.where("userId").equals(authUserId).toArray();
  assert.equal(authQueueBefore.length, 1);
  assert.equal(authQueueBefore[0].isDeleted, false);

  await socialTimeSyncService.deleteAllData(authUserId, false);
  const deletedRec = await db.reels_daily_usage.get(`${authUserId}::2026-12-15::phone_a`);
  assert.equal(deletedRec?.isDeleted, true);
  console.log("PASS [5/6]: Guest isolation and authenticated tombstone sync verified.");

  // -------------------------------------------------------------------------
  // TEST 6: Payload sanitization strips raw events, sessions, and legacy reels fields
  // -------------------------------------------------------------------------
  const dirty: any = {
    date: "2026-12-15",
    platforms: {
      facebook: {
        totalTimeMs: 60000,
        openCount: 3,
        longestSessionMs: 40000,
        sessions: [{ startMs: 1000, endMs: 41000 }],
        reelsCount: 12,
      },
      instagram: { totalTimeMs: 5000, openCount: 1 },
      youtube: { totalTimeMs: 0, openCount: 0 },
      tiktok: { totalTimeMs: 0, openCount: 0 },
    },
    otherSocialMediaTimeMs: 3000,
    otherSocialMediaOpenCount: 1,
    rawEvents: [{ pkg: "com.facebook.katana", t: 123456 }],
  };

  const sanitized = sanitizeDailySocialPayload(dirty, "phone_x");
  assert.deepEqual(Object.keys(sanitized).sort(), [
    "date",
    "deviceId",
    "otherSocialMediaOpenCount",
    "otherSocialMediaTimeMs",
    "platforms",
  ]);
  assert.deepEqual(Object.keys(sanitized.platforms.facebook).sort(), [
    "openCount",
    "totalTimeMs",
  ]);
  assert.equal((sanitized as any).rawEvents, undefined);
  assert.equal((sanitized.platforms.facebook as any).sessions, undefined);
  assert.equal((sanitized.platforms.facebook as any).reelsCount, undefined);
  console.log("PASS [6/6]: Payload sanitization stripped raw events, sessions, and legacy reels fields.");

  db.close();
  await Dexie.delete(DB_NAME);
  console.log("\nALL 6 SOCIAL TIME TS TESTS PASSED.");
}

runTests().catch((err) => {
  console.error("SOCIAL TIME TS TEST FAILED:", err);
  process.exit(1);
});
