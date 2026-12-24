import { db, type DexieSocialDailyUsage, type DexieSocialPlatformStats } from "../../lib/db";
import { isGuestOwnerId, resolveOwnerId } from "../../lib/guestId";
import { localDb } from "../../services/localDbService";
import { getDeviceId, syncService } from "../../services/syncService";
import { socialTimeBridge } from "./socialTimeBridge";
import {
  createEmptyPlatformStats,
  SOCIAL_PLATFORM_KEYS,
  type DailyUsageRecord,
  type PlatformDailyStats,
  type SocialPlatformKey,
} from "./types";

export interface SanitizedDailySocialPayload {
  date: string;
  deviceId: string;
  platforms: Record<SocialPlatformKey, { totalTimeMs: number; openCount: number; longestSessionMs: number }>;
  otherSocialMediaTimeMs: number;
  otherSocialMediaOpenCount: number;
  totalPhoneTimeMs: number;
  otherApps: Array<{ packageName: string; label: string; totalTimeMs: number }>;
}

/**
 * Decodes both current Social Time stats (`totalTimeMs`, `openCount`) and legacy
 * Reels Counter synced records (`totalAppTimeMs`, ignoring `reelsCount` / `reelsTimeMs`)
 * without ever crashing or losing historical app time.
 */
export function normalizePlatformStats(
  raw: Partial<DexieSocialPlatformStats> | null | undefined
): PlatformDailyStats {
  if (!raw) return createEmptyPlatformStats();
  const timeVal =
    typeof raw.totalTimeMs === "number" && Number.isFinite(raw.totalTimeMs)
      ? raw.totalTimeMs
      : typeof raw.totalAppTimeMs === "number" && Number.isFinite(raw.totalAppTimeMs)
      ? raw.totalAppTimeMs
      : 0;
  const opensVal =
    typeof raw.openCount === "number" && Number.isFinite(raw.openCount)
      ? raw.openCount
      : 0;
  const longestVal =
    typeof raw.longestSessionMs === "number" && Number.isFinite(raw.longestSessionMs)
      ? raw.longestSessionMs
      : 0;
  return {
    totalTimeMs: Math.max(0, Math.floor(timeVal)),
    openCount: Math.max(0, Math.floor(opensVal)),
    longestSessionMs: Math.max(0, Math.floor(longestVal)),
  };
}

/**
 * Strictly whitelists ONLY daily aggregate totals `{ date, deviceId, platforms: { totalTimeMs, openCount }, otherSocial... }`
 * before persistence or E2EE sync. Raw UsageEvents, timestamps, and sessions NEVER leave the device.
 */
export function sanitizeDailySocialPayload(
  record: DailyUsageRecord,
  deviceId: string
): SanitizedDailySocialPayload {
  const safeDeviceId = String(deviceId || "unknown").trim() || "unknown";
  const safeDate = String(record.date || "").slice(0, 10);

  const platforms: Record<SocialPlatformKey, { totalTimeMs: number; openCount: number; longestSessionMs: number }> = {
    facebook: { totalTimeMs: 0, openCount: 0, longestSessionMs: 0 },
    instagram: { totalTimeMs: 0, openCount: 0, longestSessionMs: 0 },
    youtube: { totalTimeMs: 0, openCount: 0, longestSessionMs: 0 },
    tiktok: { totalTimeMs: 0, openCount: 0, longestSessionMs: 0 },
    messenger: { totalTimeMs: 0, openCount: 0, longestSessionMs: 0 },
  };

  for (const key of SOCIAL_PLATFORM_KEYS) {
    const normalized = normalizePlatformStats(record.platforms?.[key]);
    platforms[key] = {
      totalTimeMs: normalized.totalTimeMs,
      openCount: normalized.openCount,
      longestSessionMs: normalized.longestSessionMs ?? 0,
    };
  }

  const otherApps = Array.isArray(record.otherApps)
    ? record.otherApps
        .filter((a) => a && typeof a.packageName === "string" && a.packageName.trim() && Number(a.totalTimeMs) > 0)
        .slice(0, 40)
        .map((a) => ({
          packageName: a.packageName.trim(),
          label: String(a.label || a.packageName).trim().slice(0, 80),
          totalTimeMs: Math.max(0, Math.floor(Number(a.totalTimeMs) || 0)),
        }))
    : [];

  return {
    date: safeDate,
    deviceId: safeDeviceId,
    platforms,
    otherSocialMediaTimeMs: Math.max(
      0,
      Math.floor(Number(record.otherSocialMediaTimeMs) || 0)
    ),
    otherSocialMediaOpenCount: Math.max(
      0,
      Math.floor(Number(record.otherSocialMediaOpenCount) || 0)
    ),
    totalPhoneTimeMs: Math.max(0, Math.floor(Number(record.totalPhoneTimeMs) || 0)),
    otherApps,
  };
}

/**
 * Sums all non-deleted per-device records per `YYYY-MM-DD` date so multiple devices
 * logged into the same account combine cleanly instead of overwriting each other.
 * Decodes legacy records containing `totalAppTimeMs` / `reelsCount` safely.
 */
export function mergeMultiDeviceRecords(
  records: Array<
    Pick<
      DexieSocialDailyUsage,
      | "date"
      | "platforms"
      | "otherSocialMediaTimeMs"
      | "otherSocialMediaOpenCount"
      | "totalPhoneTimeMs"
      | "otherApps"
      | "isDeleted"
    >
  >,
  localLongestByDate?: Map<string, Record<SocialPlatformKey, number>>
): DailyUsageRecord[] {
  const byDate = new Map<string, DailyUsageRecord>();
  const otherAppsByDate = new Map<string, Map<string, { label: string; totalTimeMs: number }>>();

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
          messenger: createEmptyPlatformStats(),
        },
        otherSocialMediaTimeMs: 0,
        otherSocialMediaOpenCount: 0,
        totalPhoneTimeMs: 0,
        otherApps: [],
      };
      byDate.set(rec.date, agg);
      otherAppsByDate.set(rec.date, new Map());
    }

    agg.otherSocialMediaTimeMs += Math.max(0, Number(rec.otherSocialMediaTimeMs) || 0);
    agg.otherSocialMediaOpenCount =
      (agg.otherSocialMediaOpenCount || 0) +
      Math.max(0, Number(rec.otherSocialMediaOpenCount) || 0);
    agg.totalPhoneTimeMs =
      (agg.totalPhoneTimeMs || 0) + Math.max(0, Number(rec.totalPhoneTimeMs) || 0);

    const dayOtherMap = otherAppsByDate.get(rec.date)!;
    if (Array.isArray(rec.otherApps)) {
      for (const app of rec.otherApps) {
        if (!app?.packageName) continue;
        const ms = Math.max(0, Number(app.totalTimeMs) || 0);
        if (ms <= 0) continue;
        const prev = dayOtherMap.get(app.packageName);
        dayOtherMap.set(app.packageName, {
          label: app.label || prev?.label || app.packageName,
          totalTimeMs: (prev?.totalTimeMs || 0) + ms,
        });
      }
    }

    for (const key of SOCIAL_PLATFORM_KEYS) {
      const norm = normalizePlatformStats(rec.platforms?.[key]);
      agg.platforms[key].totalTimeMs += norm.totalTimeMs;
      agg.platforms[key].openCount += norm.openCount;
      const localLongest = localLongestByDate?.get(rec.date)?.[key] ?? 0;
      agg.platforms[key].longestSessionMs = Math.max(
        agg.platforms[key].longestSessionMs || 0,
        norm.longestSessionMs || 0,
        localLongest
      );
    }
  }

  for (const [dateKey, agg] of byDate.entries()) {
    const appMap = otherAppsByDate.get(dateKey);
    agg.otherApps = appMap
      ? Array.from(appMap.entries())
          .map(([packageName, info]) => ({
            packageName,
            label: info.label,
            totalTimeMs: info.totalTimeMs,
          }))
          .sort((a, b) => b.totalTimeMs - a.totalTimeMs)
      : [];
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function hasNonZeroData(rec: SanitizedDailySocialPayload): boolean {
  if (
    rec.otherSocialMediaTimeMs > 0 ||
    rec.otherSocialMediaOpenCount > 0 ||
    rec.totalPhoneTimeMs > 0 ||
    rec.otherApps.length > 0
  ) {
    return true;
  }
  for (const key of SOCIAL_PLATFORM_KEYS) {
    const p = rec.platforms[key];
    if (p.totalTimeMs > 0 || p.openCount > 0) return true;
  }
  return false;
}

function areSameAggregates(
  existing: DexieSocialDailyUsage | undefined,
  next: SanitizedDailySocialPayload
): boolean {
  if (!existing || existing.isDeleted) return false;
  if ((existing.otherSocialMediaTimeMs || 0) !== next.otherSocialMediaTimeMs) return false;
  if ((existing.otherSocialMediaOpenCount || 0) !== next.otherSocialMediaOpenCount) return false;
  if ((existing.totalPhoneTimeMs || 0) !== next.totalPhoneTimeMs) return false;
  const exOther = existing.otherApps || [];
  if (exOther.length !== next.otherApps.length) return false;
  for (let i = 0; i < next.otherApps.length; i++) {
    if (
      exOther[i]?.packageName !== next.otherApps[i].packageName ||
      exOther[i]?.totalTimeMs !== next.otherApps[i].totalTimeMs
    ) {
      return false;
    }
  }
  for (const key of SOCIAL_PLATFORM_KEYS) {
    const pa = normalizePlatformStats(existing.platforms?.[key]);
    const pb = next.platforms[key];
    if (
      pa.totalTimeMs !== pb.totalTimeMs ||
      pa.openCount !== pb.openCount ||
      (pa.longestSessionMs || 0) !== pb.longestSessionMs
    ) {
      return false;
    }
  }
  return true;
}

export const socialTimeSyncService = {
  /**
   * Persists sanitized daily totals into Dexie store `reels_daily_usage` (preserved store name
   * so existing local history and E2EE cloud blobs remain 100% compatible) keyed by
   * `${date}::${deviceId}`, and schedules E2EE sync for authenticated users ONLY.
   * Guest data stays strictly local and NEVER enters `sync_queue`.
   */
  async persistAndLoadMerged(
    userId: string | null | undefined,
    isGuest: boolean,
    nativeDays: DailyUsageRecord[]
  ): Promise<DailyUsageRecord[]> {
    const cleanUserId = !isGuest && userId?.trim() ? userId.trim() : "guest";
    const deviceId = getDeviceId();
    let changed = false;

    const localLongestByDate = new Map<string, Record<SocialPlatformKey, number>>();

    for (const day of nativeDays) {
      if (!day?.date) continue;
      localLongestByDate.set(day.date, {
        facebook: Math.max(0, day.platforms?.facebook?.longestSessionMs || 0),
        instagram: Math.max(0, day.platforms?.instagram?.longestSessionMs || 0),
        youtube: Math.max(0, day.platforms?.youtube?.longestSessionMs || 0),
        tiktok: Math.max(0, day.platforms?.tiktok?.longestSessionMs || 0),
        messenger: Math.max(0, day.platforms?.messenger?.longestSessionMs || 0),
      });

      const sanitized = sanitizeDailySocialPayload(day, deviceId);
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

    return mergeMultiDeviceRecords(allForUser, localLongestByDate);
  },

  async deleteAllData(
    userId: string | null | undefined,
    isGuest: boolean
  ): Promise<boolean> {
    await socialTimeBridge.deleteAllData();
    const cleanUserId = !isGuest && userId?.trim() ? userId.trim() : resolveOwnerId(null);

    const existingRecords = await db.reels_daily_usage
      .where("userId")
      .equals(cleanUserId)
      .toArray();

    if (isGuestOwnerId(cleanUserId)) {
      for (const rec of existingRecords) {
        await localDb.hardDelete("reels_daily_usage", cleanUserId, rec.id);
      }
      return true;
    }

    for (const rec of existingRecords) {
      if (!rec.isDeleted) {
        await localDb.softDelete("reels_daily_usage", cleanUserId, rec.id);
      }
    }

    try {
      await syncService.syncNow(cleanUserId);
    } catch {
      // Offline tombstones remain safely in sync_queue
    }
    return true;
  },
};
