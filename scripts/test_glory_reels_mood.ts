import assert from "node:assert/strict";
import {
  createInitialGloryReelsMoodState,
  evaluateGloryReelsMood,
  GLORY_REELS_MESSAGES,
  GLORY_REELS_MOOD_CONFIG,
} from "../frontend/src/features/reels-counter/gloryReelsMood";
import { computeUsageSummary } from "../frontend/src/features/reels-counter/reelsAnalytics";
import { mergeMultiDeviceRecords } from "../frontend/src/features/reels-counter/reelsSyncService";
import { createEmptyPlatformStats, type DailyUsageRecord } from "../frontend/src/features/reels-counter/types";

function runTests() {
  // 1. Tier 0-9 -> happy, no message
  let state = createInitialGloryReelsMoodState();
  let res = evaluateGloryReelsMood(
    { totalReelsToday: 5, totalSocialTimeTodayMs: 5 * 60_000, nowMs: 1_000_000, lang: "en" },
    state
  );
  assert.equal(res.mood, "happy");
  assert.equal(res.tier, "tier_0_9");
  assert.equal(res.message, null);
  state = res.nextState;

  // 2. Tier 10-19 -> curious, no message
  res = evaluateGloryReelsMood(
    { totalReelsToday: 14, totalSocialTimeTodayMs: 10 * 60_000, nowMs: 1_100_000, lang: "en" },
    state
  );
  assert.equal(res.mood, "curious");
  assert.equal(res.tier, "tier_10_19");
  assert.equal(res.message, null);
  state = res.nextState;

  // 3. Tier 20-29 -> sad + ONE short message
  res = evaluateGloryReelsMood(
    { totalReelsToday: 20, totalSocialTimeTodayMs: 15 * 60_000, nowMs: 1_200_000, lang: "en" },
    state
  );
  assert.equal(res.mood, "sad");
  assert.equal(res.tier, "tier_20_29");
  assert.ok(res.message && res.message.length > 0 && res.message.length <= 48, `Message length: ${res.message}`);
  assert.equal(res.displayDurationMs, GLORY_REELS_MOOD_CONFIG.MESSAGE_DISPLAY_MS);
  state = res.nextState;

  // 4. Cooldown: within 2 minutes -> NO message even if entering new tier
  res = evaluateGloryReelsMood(
    { totalReelsToday: 30, totalSocialTimeTodayMs: 25 * 60_000, nowMs: 1_260_000, lang: "en" },
    state
  );
  assert.equal(res.tier, "tier_30_39");
  assert.equal(res.message, null, "Cooldown must suppress message within 2 minutes");
  state = res.nextState;

  // 5. Tier 30-39 mood rotation: never same mood twice in a row
  const seenMoods: string[] = [res.mood];
  for (let i = 0; i < 6; i++) {
    const nextRes = evaluateGloryReelsMood(
      {
        totalReelsToday: 31 + i,
        totalSocialTimeTodayMs: 25 * 60_000,
        nowMs: 1_400_000 + i * 1000,
        lang: "bn",
      },
      state
    );
    assert.notEqual(nextRes.mood, seenMoods[seenMoods.length - 1], "30-39 must not repeat mood consecutively");
    seenMoods.push(nextRes.mood);
    state = nextRes.nextState;
  }
  assert.ok(seenMoods.includes("sad") && seenMoods.includes("worried") && seenMoods.includes("side_eye"));

  // 6. Tier 40-59 after cooldown -> stern + BN message
  res = evaluateGloryReelsMood(
    { totalReelsToday: 42, totalSocialTimeTodayMs: 35 * 60_000, nowMs: 2_000_000, lang: "bn" },
    state
  );
  assert.equal(res.mood, "stern");
  assert.equal(res.tier, "tier_40_59");
  assert.ok(res.message && res.message.length > 0);
  const firstSternKey = res.messageKey;
  state = res.nextState;

  // 7. +10 reels step inside 40-59 after cooldown -> re-triggers with non-repeating message
  res = evaluateGloryReelsMood(
    { totalReelsToday: 52, totalSocialTimeTodayMs: 40 * 60_000, nowMs: 2_200_000, lang: "bn" },
    state
  );
  assert.equal(res.mood, "stern");
  assert.ok(res.message && res.messageKey !== firstSternKey, "Should not repeat previous message");
  state = res.nextState;

  // 8. Tier 60+ -> cute_angry + message
  res = evaluateGloryReelsMood(
    { totalReelsToday: 65, totalSocialTimeTodayMs: 50 * 60_000, nowMs: 2_500_000, lang: "en" },
    state
  );
  assert.equal(res.mood, "cute_angry");
  assert.equal(res.tier, "tier_60_plus");
  assert.ok(res.message && res.message.length > 0);

  // 9. Social time overrides: > 60 min -> worried, > 120 min -> cute_angry
  const time60 = evaluateGloryReelsMood(
    { totalReelsToday: 2, totalSocialTimeTodayMs: 65 * 60_000, nowMs: 3_000_000, lang: "en" },
    createInitialGloryReelsMoodState()
  );
  assert.equal(time60.mood, "worried");
  assert.equal(time60.tier, "time_60m");
  assert.ok(time60.message);

  const time120 = evaluateGloryReelsMood(
    { totalReelsToday: 2, totalSocialTimeTodayMs: 125 * 60_000, nowMs: 3_300_000, lang: "bn" },
    time60.nextState
  );
  assert.equal(time120.mood, "cute_angry");
  assert.equal(time120.tier, "time_120m");
  assert.ok(time120.message);

  // 10. All message pools have >= 3 variants in EN & BN
  for (const [tierKey, entries] of Object.entries(GLORY_REELS_MESSAGES)) {
    assert.ok(entries.length >= 3, `Tier ${tierKey} should have >= 3 variants`);
    for (const e of entries) {
      assert.ok(e.en.length > 0 && e.en.length <= 48, `EN message too long: ${e.en}`);
      assert.ok(e.bn.length > 0 && e.bn.length <= 52, `BN message too long: ${e.bn}`);
    }
  }

  // 11. Daily rollover & increment-merge across sessions / devices
  const day1RecA: DailyUsageRecord = {
    date: "2026-12-14",
    platforms: {
      facebook: { totalAppTimeMs: 10 * 60_000, reelsTimeMs: 3 * 60_000, reelsCount: 4 },
      instagram: createEmptyPlatformStats(),
      youtube: createEmptyPlatformStats(),
      tiktok: createEmptyPlatformStats(),
    },
    otherSocialMediaTimeMs: 0,
  };
  const day1RecB: DailyUsageRecord = {
    date: "2026-12-14",
    platforms: {
      facebook: { totalAppTimeMs: 5 * 60_000, reelsTimeMs: 2 * 60_000, reelsCount: 3 },
      instagram: { totalAppTimeMs: 8 * 60_000, reelsTimeMs: 4 * 60_000, reelsCount: 6 },
      youtube: createEmptyPlatformStats(),
      tiktok: createEmptyPlatformStats(),
    },
    otherSocialMediaTimeMs: 0,
  };
  const merged = mergeMultiDeviceRecords([
    { ...day1RecA, isDeleted: false },
    { ...day1RecB, isDeleted: false },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].platforms.facebook.reelsCount, 7);
  assert.equal(merged[0].platforms.facebook.totalAppTimeMs, 15 * 60_000);
  assert.equal(merged[0].platforms.instagram.reelsCount, 6);

  // Midnight rollover: today is 2026-12-15 -> Today starts fresh at 0, Last 7 Days retains 2026-12-14
  const todayRollover = computeUsageSummary(merged, "today", "2026-12-15");
  assert.equal(todayRollover.totalReelsCount, 0);
  assert.equal(todayRollover.totalSocialMediaTimeMs, 0);
  const weekRollover = computeUsageSummary(merged, "7d", "2026-12-15");
  assert.equal(weekRollover.totalReelsCount, 13);
  assert.equal(weekRollover.totalSocialMediaTimeMs, 23 * 60_000);

  console.log("PASS: All Glory reels mood, rotation, cooldown, rollover, and merge tests passed.");
}

runTests();
