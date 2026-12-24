import { db, type DexieBlockedDailyUsage } from "../db";
import { resolveOwnerId } from "../guestId";
import { localDb } from "../../services/localDbService";
import { getDeviceId, syncService } from "../../services/syncService";
import { PERFORMANCE_RETENTION } from "./constants";
import { addLocalDays, toLocalDateKey } from "./dateRanges";
import type { DailyBlockedAppRecord } from "./types";

function areSameBlockedApps(
  existing: DexieBlockedDailyUsage | undefined,
  nextApps: Record<string, { label: string; minutes: number; usedPassMinutes?: number }>
): boolean {
  if (!existing || existing.isDeleted) return false;
  const exApps = existing.apps || {};
  const exKeys = Object.keys(exApps);
  const nextKeys = Object.keys(nextApps);
  if (exKeys.length !== nextKeys.length) return false;
  for (const key of nextKeys) {
    const a = exApps[key] as { label: string; minutes: number; usedPassMinutes?: number } | undefined;
    const b = nextApps[key];
    if (
      !a ||
      a.minutes !== b.minutes ||
      (a.usedPassMinutes ?? 0) !== (b.usedPassMinutes ?? 0) ||
      a.label !== b.label
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Merges multi-device blocked-time records per local date.
 */
export function mergeBlockedDailyRecords(
  records: Array<Pick<DexieBlockedDailyUsage, "date" | "deviceId" | "apps" | "isDeleted">>
): DailyBlockedAppRecord[] {
  const byDate = new Map<string, DailyBlockedAppRecord>();

  for (const rec of records) {
    if (!rec || rec.isDeleted || !rec.date) continue;
    let agg = byDate.get(rec.date);
    if (!agg) {
      agg = {
        date: rec.date,
        deviceId: rec.deviceId || "merged",
        apps: {},
      };
      byDate.set(rec.date, agg);
    }
    for (const [pkg, info] of Object.entries(rec.apps || {})) {
      const typed = info as { label: string; minutes: number; usedPassMinutes?: number };
      const mins = Math.max(0, Math.round(Number(typed?.minutes) || 0));
      const usedMins = Math.max(0, Math.round(Number(typed?.usedPassMinutes) || 0));
      if (mins <= 0 && usedMins <= 0) continue;
      const prev = agg.apps[pkg];
      agg.apps[pkg] = {
        label: typed.label || prev?.label || pkg,
        minutes: (prev?.minutes || 0) + mins,
        usedPassMinutes: (prev?.usedPassMinutes || 0) + usedMins,
      };
    }
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export const blockedTimeStore = {
  /**
   * Persists compact per-day, per-app blocked minutes into Dexie (`blocked_daily_usage`),
   * prunes records older than 90 days, and schedules E2EE sync for authenticated users ONLY.
   * Guest data stays strictly local and never enters `sync_queue`.
   */
  async persistAndLoadMerged(
    userId: string | null | undefined,
    isGuest: boolean,
    nativeDays: Array<{
      date: string;
      apps: Record<string, { label: string; minutes: number; usedPassMinutes?: number }>;
    }>
  ): Promise<DailyBlockedAppRecord[]> {
    const cleanUserId = !isGuest && userId?.trim() ? userId.trim() : resolveOwnerId(null);
    const deviceId = getDeviceId();
    const todayKey = toLocalDateKey();
    const cutoffDate = addLocalDays(todayKey, -PERFORMANCE_RETENTION.PRUNE_AFTER_DAYS);
    let changed = false;

    for (const day of nativeDays) {
      if (!day?.date || day.date < cutoffDate) continue;
      const cleanApps: Record<string, { label: string; minutes: number; usedPassMinutes?: number }> = {};
      for (const [pkg, info] of Object.entries(day.apps || {})) {
        const mins = Math.max(0, Math.round(Number(info?.minutes) || 0));
        const usedMins = Math.max(0, Math.round(Number(info?.usedPassMinutes) || 0));
        if (mins > 0 || usedMins > 0) {
          cleanApps[pkg] = {
            label: String(info.label || pkg).trim().slice(0, 80),
            minutes: mins,
            ...(usedMins > 0 ? { usedPassMinutes: usedMins } : {}),
          };
        }
      }

      const recordId = `${day.date}::${deviceId}`;
      const localKey = db.makeLocalKey(cleanUserId, recordId);
      const existing = await db.blocked_daily_usage.get(localKey);

      if (Object.keys(cleanApps).length === 0 && !existing) continue;
      if (areSameBlockedApps(existing, cleanApps)) continue;

      await localDb.put("blocked_daily_usage", {
        id: recordId,
        userId: cleanUserId,
        date: day.date,
        deviceId,
        apps: cleanApps,
        isDeleted: false,
      });
      changed = true;
    }

    // Prune records older than 90 days
    const allForUser = await db.blocked_daily_usage
      .where("userId")
      .equals(cleanUserId)
      .toArray();

    const retained: DexieBlockedDailyUsage[] = [];
    for (const rec of allForUser) {
      if (rec.date && rec.date < cutoffDate) {
        if (cleanUserId === "guest") {
          await localDb.hardDelete("blocked_daily_usage", "guest", rec.id);
        } else if (!rec.isDeleted) {
          await localDb.softDelete("blocked_daily_usage", cleanUserId, rec.id);
          changed = true;
        }
      } else {
        retained.push(rec);
      }
    }

    if (changed && cleanUserId !== "guest") {
      syncService.scheduleSync(cleanUserId, 2000);
    }

    return mergeBlockedDailyRecords(retained);
  },

  async loadMerged(
    userId: string | null | undefined,
    isGuest: boolean
  ): Promise<DailyBlockedAppRecord[]> {
    const cleanUserId = !isGuest && userId?.trim() ? userId.trim() : resolveOwnerId(null);
    const allForUser = await db.blocked_daily_usage
      .where("userId")
      .equals(cleanUserId)
      .toArray();
    return mergeBlockedDailyRecords(allForUser);
  },
};
