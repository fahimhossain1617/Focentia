/**
 * Settings & App State Repository (lib/repositories/settingsRepository.ts)
 */

import { db, type DexieAppPreferences, type DexieAppStateBackup } from "../db";
import type { AppState } from "../../types";

export const settingsRepository = {
  async getPreferences(userId: string): Promise<DexieAppPreferences | null> {
    const cleanUserId = userId?.trim() || "guest";
    const localKey = db.makeLocalKey(cleanUserId, "prefs");
    const item = await db.app_preferences.get(localKey);
    return item || null;
  },

  async savePreferences(userId: string, prefs: Partial<DexieAppPreferences>): Promise<void> {
    const cleanUserId = userId?.trim() || "guest";
    const localKey = db.makeLocalKey(cleanUserId, "prefs");
    const now = new Date().toISOString();
    const existing = await db.app_preferences.get(localKey);

    const record: DexieAppPreferences = {
      ...(existing || {}),
      id: existing?.id || "prefs",
      localKey,
      userId: cleanUserId,
      theme: prefs.theme !== undefined ? prefs.theme : existing?.theme,
      lang: prefs.lang !== undefined ? prefs.lang : existing?.lang,
      notifPreferences:
        prefs.notifPreferences !== undefined ? prefs.notifPreferences : existing?.notifPreferences,
      calendarPreferences:
        prefs.calendarPreferences !== undefined
          ? prefs.calendarPreferences
          : existing?.calendarPreferences,
      assistantCharacter:
        prefs.assistantCharacter !== undefined
          ? prefs.assistantCharacter
          : existing?.assistantCharacter,
      assistantEnabled:
        prefs.assistantEnabled !== undefined
          ? prefs.assistantEnabled
          : existing?.assistantEnabled,
      updatedAt: now,
    };

    await db.app_preferences.put(record);
  },

  async getAppStateBackup(userId: string): Promise<Partial<AppState> | null> {
    const cleanUserId = userId?.trim() || "guest";
    const localKey = db.makeLocalKey(cleanUserId, "state_backup");
    const item = await db.app_state.get(localKey);
    return item?.state || null;
  },

  async saveAppStateBackup(userId: string, state: Partial<AppState>): Promise<void> {
    const cleanUserId = userId?.trim() || "guest";
    const localKey = db.makeLocalKey(cleanUserId, "state_backup");
    const now = new Date().toISOString();

    const record: DexieAppStateBackup = {
      localKey,
      userId: cleanUserId,
      state,
      updatedAt: now,
    };

    await db.app_state.put(record);
  },
};
