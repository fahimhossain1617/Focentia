package com.focentia.app

import android.content.Context

/**
 * Tracks the active Focentia owner ID for Android native SharedPreferences stores
 * (BlockerStore, UsageStore, NotchStore) so each user/guest gets an isolated
 * SharedPreferences file without destroying unsynced data on logout.
 */
object NativeOwnerScope {
    private const val POINTER_PREFS = "focentia_active_owner_prefs"
    private const val KEY_ACTIVE_OWNER = "active_owner_id"
    const val SIGNED_OUT_OWNER = "__signed_out__"

    fun sanitizeOwnerId(raw: String?): String {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed == "guest" || trimmed == "anonymous") {
            return SIGNED_OUT_OWNER
        }
        return trimmed.replace(Regex("[^a-zA-Z0-9_-]"), "_")
    }

    @Synchronized
    fun getActiveOwnerId(context: Context): String {
        val prefs = context.applicationContext.getSharedPreferences(POINTER_PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_ACTIVE_OWNER, null)
        return sanitizeOwnerId(raw)
    }

    @Synchronized
    fun setActiveOwnerId(context: Context, ownerId: String?) {
        val safe = sanitizeOwnerId(ownerId)
        val prefs = context.applicationContext.getSharedPreferences(POINTER_PREFS, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_ACTIVE_OWNER, safe).commit()
    }

    fun prefsNameForOwner(baseName: String, ownerId: String): String {
        return "${baseName}__${sanitizeOwnerId(ownerId)}"
    }
}
