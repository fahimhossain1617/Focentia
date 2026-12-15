import { db, type DexieReelsDailyUsage } from "../../lib/db";
import { localDb } from "../../services/localDbService";
import { getDeviceId, syncService } from "../../services/syncService";
import { reelsBridge } from "./reelsBridge";
import {
  createEmptyPlatformStats,
  SOCIAL_PLATFORM_KEYS,
  type DailyUsageRecord,
  type PlatformDailyStats,
  type SocialPlatformKey,
} from "./types";

export interface SanitizedDailyAggregatePayload {
  date: string;
  deviceId: string;
  platforms: Record<SocialPlatformKey, PlatformDailyStats>;
  otherSocialMediaTimeMs: number;
}

/**
 * Strictly whitelists ONLY daily aggregate fields before persistence or E2EE sync.
 * Guarantees no raw accessibility events, individual swipe timestamps, or screen content
 * can ever enter Dexie or `sync_queue`.
 */
export function sanitizeDailyAggregatePayload(
  record: DailyUsageRecord,
  deviceId: string
): SanitizedDailyAggregatePayload {
  const safeDeviceId = String(deviceId || "unknown").trim() || "unknown";
  const safeDate = String(record.date || "").slice(0, 10);

  const platforms: Record<SocialPlatformKey, PlatformDailyStats> = {
    facebook: createEmptyPlatformStats(),
    instagram: createEmptyPlatformStats(),
    youtube: createEmptyPlatformStats(),
    tiktok: createEmptyPlatformStats(),
  };

  for (const key of SOCIAL_PLATFORM_KEYS) {
    const src = record.platforms?.[key];
    if (!src) continue;
    platforms[key] = {
      totalAppTimeMs: Math.max(0, Math.floor(Number(src.totalAppTimeMs) || 0)),
      reelsTimeMs: Math.max(0, Math.floor(Number(src.reelsTimeMs) || 0)),
      reelsCount: Math.max(0, Math.floor(Number(src.reelsCount) || 0)),
    };
  }

  return {
    date: safeDate,
    deviceId: safeDeviceId,
    platforms,
    otherSocialMediaTimeMs: Math.max(
      0,
      Math.floor(Number(record.otherSocialMediaTimeMs) || 0)
    ),
  };
}

/**
 * Sums all non-deleted per-device records per `YYYY-MM-DD` date so multiple phones
 * logged into the same account add up instead of overwriting each other.
 */
export function mergeMultiDeviceRecords(
  records: Array<Pick<DexieReelsDailyUsage, "date" | "platforms" | "otherSocialMediaTimeMs" | "isDeleted">>
): DailyUsageRecord[] {
  const byDate = new Map<string, DailyUsageRecord>();

  for (const rec of records) {
    if (!rec || rec.isDeleted || !rec.date) continue;
    let agg = byDate.get(rec.date);
    if (!agg) {
      agg = {
        date: rec.date,
        platforms: {
          facebook: createEmptyPlatformStats(),
          instagram: createEmptyPlatformStats(),
          youtube: createEmptyPlatformStats(),
          tiktok: createEmptyPlatformStats(),
        },
        otherSocialMediaTimeMs: 0,
      };
      byDate.set(rec.date, agg);
    }

    agg.otherSocialMediaTimeMs += Math.max(0, Number(rec.otherSocialMediaTimeMs) || 0);
    for (const key of SOCIAL_PLATFORM_KEYS) {
      const src = rec.platforms?.[key];
      if (!src) continue;
      agg.platforms[key].totalAppTimeMs += Math.max(0, Number(src.totalAppTimeMs) || 0);
      agg.platforms[key].reelsTimeMs += Math.max(0, Number(src.reelsTimeMs) || 0);
      agg.platforms[key].reelsCount += Math.max(0, Number(src.reelsCount) || 0);
    }
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function hasNonZeroData(rec: SanitizedDailyAggregatePayload): boolean {
  if (rec.otherSocialMediaTimeMs > 0) return true;
  for (const key of SOCIAL_PLATFORM_KEYS) {
    const p = rec.platforms[key];
    if (p.totalAppTimeMs > 0 || p.reelsTimeMs > 0 || p.reelsCount > 0) return true;
  }
  return false;
}

function areSameAggregates(
  a: DexieReelsDailyUsage | undefined,
  b: SanitizedDailyAggregatePayload
): boolean {
  if (!a || a.isDeleted) return false;
  if (a.otherSocialMediaTimeMs !== b.otherSocialMediaTimeMs) return false;
  for (const key of SOCIAL_PLATFORM_KEYS) {
    const pa = a.platforms?.[key];
    const pb = b.platforms[key];
    if (
      !pa ||
      pa.totalAppTimeMs !== pb.totalAppTimeMs ||
      pa.reelsTimeMs !== pb.reelsTimeMs ||
      pa.reelsCount !== pb.reelsCount
    ) {
      return false;
    }
  }
  return true;
}

export const reelsSyncService = {
  /**
   * Persists sanitized native daily aggregates into Dexie `reels_daily_usage` keyed by
   * `${date}::${deviceId}` and schedules E2EE sync for authenticated users ONLY.
   * Guest data stays 100% on-device and NEVER enters `sync_queue`.
   */
  async persistAndLoadMerged(
    userId: string | null | undefined,
    isGuest: boolean,
    nativeDays: DailyUsageRecord[]
  ): Promise<DailyUsageRecord[]> {
    const cleanUserId = !isGuest && userId?.trim() ? userId.trim() : "guest";
    const deviceId = getDeviceId();
    let changed = false;

    for (const day of nativeDays) {
      if (!day?.date) continue;
      const sanitized = sanitizeDailyAggregatePayload(day, deviceId);
      const recordId = `${sanitized.date}::${deviceId}`;
      const localKey = db.makeLocalKey(cleanUserId, recordId);
      const existing = await db.reels_daily_usage.get(localKey);

      if (!hasNonZeroData(sanitized) && !existing) {
        continue;
      }
      if (areSameAggregates(existing, sanitized)) {
        continue;
      }

      await localDb.put("reels_daily_usage", {
        id: recordId,
        userId: cleanUserId,
        ...sanitized,
        isDeleted: false,
      });
      changed = true;
    }

    if (changed && cleanUserId !== "guest") {
      syncService.scheduleSync(cleanUserId, 1500);
    }

    const allForUser = await db.reels_daily_usage
      .where("userId")
      .equals(cleanUserId)
      .toArray();

    return mergeMultiDeviceRecords(allForUser);
  },

  /**
   * Clears local native data AND deletes/tombstones Dexie `reels_daily_usage` records.
   * For authenticated users, tombstones (`isDeleted: true`) are enqueued in `sync_queue`
   * and pushed via the existing E2EE sync pipeline so other devices also remove them.
   */
  async deleteAllData(
    userId: string | null | undefined,
    isGuest: boolean
  ): Promise<boolean> {
    await reelsBridge.deleteAllData();
    const cleanUserId = !isGuest && userId?.trim() ? userId.trim() : "guest";

    const existingRecords = await db.reels_daily_usage
      .where("userId")
      .equals(cleanUserId)
      .toArray();

    if (cleanUserId === "guest") {
      for (const rec of existingRecords) {
        await localDb.hardDelete("reels_daily_usage", "guest", rec.id);
      }
      return true;
    }

    for (const rec of existingRecords) {
      if (!rec.isDeleted) {
        await localDb.softDelete("reels_daily_usage", cleanUserId, rec.id);
      }
    }

    // Trigger immediate E2EE sync push for tombstones (best-effort if offline, stays queued)
    try {
      await syncService.syncNow(cleanUserId);
    } catch {
      // Offline tombstones remain safely in sync_queue for automatic flush on reconnect.
    }
    return true;
  },
};
