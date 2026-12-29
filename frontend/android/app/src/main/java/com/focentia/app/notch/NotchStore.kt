package com.focentia.app.notch

import android.content.Context
import android.content.SharedPreferences
import com.focentia.app.NativeOwnerScope
import com.focentia.app.FocentiaBlockerService
import com.focentia.app.blocker.BlockerStore
import com.focentia.app.blocker.FocusNotificationHelper
import com.focentia.app.blocker.FocusState
import org.json.JSONArray
import org.json.JSONObject

object NotchEventBridge {
    interface Listener {
        fun onActionQueued(action: NotchActionItem)
        fun onFocusStateChanged(state: NotchFocusState)
        fun onPermissionChanged()
        fun onRouteRequested(route: String)
        fun onAiPromptRequested(prompt: String, sessionId: String) {}
        fun onAiStopRequested() {}
        fun onAiStateUpdated() {}
        fun onAiInboxUpdated() {}
    }

    @Volatile
    private var listener: Listener? = null

    @Volatile
    private var overlayListener: (() -> Unit)? = null

    fun setListener(l: Listener?) {
        listener = l
    }

    fun setOverlayAiListener(l: (() -> Unit)?) {
        overlayListener = l
    }

    fun notifyActionQueued(action: NotchActionItem) {
        listener?.onActionQueued(action)
    }

    fun notifyFocusStateChanged(state: NotchFocusState) {
        listener?.onFocusStateChanged(state)
    }

    fun notifyPermissionChanged() {
        listener?.onPermissionChanged()
    }

    fun notifyRouteRequested(route: String) {
        listener?.onRouteRequested(route)
    }

    fun notifyAiPromptRequested(prompt: String, sessionId: String) {
        listener?.onAiPromptRequested(prompt, sessionId)
    }

    fun notifyAiStopRequested() {
        listener?.onAiStopRequested()
    }

    fun notifyAiStateUpdated() {
        listener?.onAiStateUpdated()
        overlayListener?.invoke()
    }

    fun notifyAiInboxUpdated() {
        listener?.onAiInboxUpdated()
    }
}

/**
 * Thread-safe persistent native store for Notch config, clock-based Focus/Timer state,
 * Keystore-encrypted today's task snapshot, and Keystore-encrypted pending action queue.
 */
class NotchStore @JvmOverloads constructor(
    context: Context,
    private val cipher: NotchCipher = AndroidKeystoreNotchCipher(),
) {
    private val appContext = context.applicationContext
    private val prefs: SharedPreferences
        get() = appContext.getSharedPreferences(
            NativeOwnerScope.prefsNameForOwner(PREFS_NAME, NativeOwnerScope.getActiveOwnerId(appContext)),
            Context.MODE_PRIVATE
        )
    private val blockerStore by lazy { BlockerStore(appContext) }

    @Synchronized
    fun loadConfig(): NotchConfig {
        val raw = prefs.getString(KEY_CONFIG_JSON, null)
            ?: return NotchConfig(placementMode = NotchConfig.PLACEMENT_SIDE)
        return try {
            NotchJsonCodec.configFromJson(JSONObject(raw)).copy(placementMode = NotchConfig.PLACEMENT_SIDE)
        } catch (_: Throwable) {
            NotchConfig(placementMode = NotchConfig.PLACEMENT_SIDE)
        }
    }

    @Synchronized
    fun saveConfig(config: NotchConfig) {
        val prev = loadConfig()
        val enforced = config.copy(placementMode = NotchConfig.PLACEMENT_SIDE)
        prefs.edit().putString(KEY_CONFIG_JSON, NotchJsonCodec.configToJson(enforced).toString()).commit()
        if (!prev.weatherCity.equals(enforced.weatherCity, ignoreCase = true)) {
            prefs.edit().remove(KEY_WEATHER_JSON).commit()
        }
    }

    @Synchronized
    fun loadWeatherCache(): NotchWeatherSnapshot? {
        val raw = prefs.getString(KEY_WEATHER_JSON, null) ?: return null
        return try {
            NotchJsonCodec.weatherFromJson(JSONObject(raw))
        } catch (_: Throwable) {
            null
        }
    }

    @Synchronized
    fun saveWeatherCache(snapshot: NotchWeatherSnapshot) {
        prefs.edit().putString(KEY_WEATHER_JSON, NotchJsonCodec.weatherToJson(snapshot).toString()).commit()
    }

    @Synchronized
    fun loadFocusState(nowWallMs: Long = System.currentTimeMillis()): NotchFocusState {
        val raw = prefs.getString(KEY_FOCUS_JSON, null) ?: return NotchFocusState()
        val parsed = try {
            NotchJsonCodec.focusFromJson(JSONObject(raw))
        } catch (_: Throwable) {
            return NotchFocusState()
        }
        val snap = NotchTimerMath.compute(parsed, nowWallMs)
        if (parsed.mode == NotchFocusState.MODE_FOCUS || parsed.mode == NotchFocusState.MODE_BREAK) {
            if (snap.completedNow) {
                if (parsed.mode == NotchFocusState.MODE_FOCUS) {
                    val elapsedSec = (parsed.durationMs.coerceAtLeast(1000L) / 1000L)
                    val durMins = (elapsedSec / 60L).toInt().coerceAtLeast(1)
                    val stableKey = parsed.sessionId.ifBlank { parsed.startedAtWallMs.toString() }
                    val lastDoneKey = prefs.getString(KEY_LAST_DONE_SESSION_KEY, "") ?: ""
                    if (elapsedSec >= 10L && lastDoneKey != stableKey) {
                        enqueueAction(
                            NotchActionItem(
                                actionId = "focus_done_$stableKey",
                                type = "focus_done",
                                taskTitle = parsed.taskTitle,
                                sessionId = parsed.sessionId,
                                elapsedSeconds = elapsedSec,
                                durationMinutes = durMins,
                                clientTsMs = parsed.endsAtWallMs.takeIf { it > 0L } ?: nowWallMs,
                            )
                        )
                    }
                }
                val idle = NotchFocusState(mode = NotchFocusState.MODE_IDLE, updatedAtWallMs = nowWallMs)
                saveFocusStateInternal(idle, syncToBlocker = true)
                return idle
            }
        }
        return parsed
    }

    @Synchronized
    fun saveFocusState(state: NotchFocusState, syncToBlocker: Boolean = true) {
        saveFocusStateInternal(state, syncToBlocker)
    }

    private fun saveFocusStateInternal(state: NotchFocusState, syncToBlocker: Boolean) {
        prefs.edit().putString(KEY_FOCUS_JSON, NotchJsonCodec.focusToJson(state).toString()).commit()
        if (syncToBlocker) {
            syncBlockerFocus(state)
        }
    }

    private fun syncBlockerFocus(state: NotchFocusState) {
        try {
            val blockerFocus = when {
                state.mode == NotchFocusState.MODE_FOCUS && state.running -> {
                    FocusState(
                        active = true,
                        phase = FocusState.PHASE_FOCUS,
                        endsAtMillis = state.endsAtWallMs,
                        startedAtMillis = state.startedAtWallMs,
                    )
                }
                state.mode == NotchFocusState.MODE_BREAK && state.running -> {
                    FocusState(
                        active = true,
                        phase = FocusState.PHASE_BREAK,
                        endsAtMillis = state.endsAtWallMs,
                        startedAtMillis = state.startedAtWallMs,
                    )
                }
                state.mode == NotchFocusState.MODE_TIMER_STOPWATCH && state.running -> {
                    FocusState(
                        active = true,
                        phase = FocusState.PHASE_FOCUS,
                        endsAtMillis = 0L,
                        startedAtMillis = state.startedAtWallMs - state.accumulatedPausedMs,
                    )
                }
                else -> FocusState(active = false, phase = FocusState.PHASE_FOCUS, endsAtMillis = 0L, startedAtMillis = 0L)
            }
            blockerStore.saveFocusState(blockerFocus)
            val cfg = blockerStore.loadConfig()
            FocusNotificationHelper.sync(appContext, cfg, blockerFocus)
            if (!blockerFocus.active) {
                FocusNotificationHelper.cancel(appContext)
            }
            FocentiaBlockerService.syncServiceState(appContext)
        } catch (_: Throwable) {
        }
    }

    @Synchronized
    fun saveTasksSnapshot(tasks: List<NotchTaskItem>, dateStr: String) {
        val arr = NotchJsonCodec.tasksToJsonArray(tasks).toString()
        val encrypted = cipher.encrypt(arr)
        prefs.edit()
            .putString(KEY_TASKS_ENC, encrypted)
            .putString(KEY_TASKS_DATE, dateStr)
            .commit()
    }

    @Synchronized
    fun loadTasksSnapshot(nowWallMs: Long = System.currentTimeMillis()): List<NotchTaskItem> {
        val savedDate = prefs.getString(KEY_TASKS_DATE, "") ?: ""
        val today = NotchTimerMath.todayDateString(nowWallMs)
        val rawEnc = prefs.getString(KEY_TASKS_ENC, null) ?: return emptyList()
        val decrypted = cipher.decrypt(rawEnc) ?: return emptyList()
        val parsed = try {
            NotchJsonCodec.tasksFromJsonArray(JSONArray(decrypted))
        } catch (_: Throwable) {
            emptyList()
        }
        val dateFiltered = if (savedDate.isNotEmpty() && savedDate != today) {
            parsed.filter { it.date.isEmpty() || it.date == today }
        } else {
            parsed
        }
        return NotchActionQueueEngine.applySnapshotWithPendingActions(
            dateFiltered,
            loadPendingActionsLocked()
        )
    }

    @Synchronized
    fun enqueueAction(action: NotchActionItem) {
        if (action.type == "focus_done") {
            val doneKey = action.sessionId.ifBlank { action.actionId }
            val lastDoneKey = prefs.getString(KEY_LAST_DONE_SESSION_KEY, "") ?: ""
            if (doneKey.isNotBlank() && lastDoneKey == doneKey) {
                return
            }
            if (doneKey.isNotBlank()) {
                prefs.edit().putString(KEY_LAST_DONE_SESSION_KEY, doneKey).commit()
            }
        }
        val current = loadPendingActionsLocked()
        if (action.type == "focus_done" && action.sessionId.isNotBlank() && current.any { it.type == "focus_done" && it.sessionId == action.sessionId }) {
            return
        }
        val updated = NotchActionQueueEngine.enqueue(current, action)
        savePendingActionsLocked(updated)
        NotchEventBridge.notifyActionQueued(action)
    }

    @Synchronized
    fun drainPendingActions(): List<NotchActionItem> {
        val list = loadPendingActionsLocked()
        if (list.isNotEmpty()) {
            prefs.edit().remove(KEY_ACTIONS_ENC).commit()
        }
        return list
    }

    @Synchronized
    fun peekPendingActions(): List<NotchActionItem> = loadPendingActionsLocked()

    @Synchronized
    fun saveHistorySnapshot(items: List<NotchHistoryItem>, dateStr: String) {
        val enc = cipher.encrypt(NotchJsonCodec.historyToJsonArray(items).toString())
        prefs.edit()
            .putString(KEY_HISTORY_ENC, enc)
            .putString(KEY_HISTORY_DATE, dateStr)
            .commit()
    }

    @Synchronized
    fun loadHistorySnapshot(nowWallMs: Long = System.currentTimeMillis()): List<NotchHistoryItem> {
        val today = NotchTimerMath.todayDateString(nowWallMs)
        val savedDate = prefs.getString(KEY_HISTORY_DATE, "") ?: ""
        val parsed = prefs.getString(KEY_HISTORY_ENC, null)
            ?.let { cipher.decrypt(it) }
            ?.let {
                try {
                    NotchJsonCodec.historyFromJsonArray(JSONArray(it))
                } catch (_: Throwable) {
                    emptyList()
                }
            }
            .orEmpty()
        val todayItems = if (savedDate.isNotEmpty() && savedDate != today) {
            parsed.filter { it.date.isEmpty() || it.date == today }
        } else {
            parsed
        }
        return NotchActionQueueEngine.mergeHistoryWithPendingActions(
            todayItems,
            loadPendingActionsLocked(),
            today
        )
    }

    @Synchronized
    fun clearUserScopedData() {
        val idle = NotchFocusState(mode = NotchFocusState.MODE_IDLE, updatedAtWallMs = System.currentTimeMillis())
        prefs.edit()
            .remove(KEY_CONFIG_JSON)
            .remove(KEY_TASKS_ENC)
            .remove(KEY_TASKS_DATE)
            .remove(KEY_HISTORY_ENC)
            .remove(KEY_HISTORY_DATE)
            .remove(KEY_ACTIONS_ENC)
            .remove(KEY_WEATHER_JSON)
            .remove(KEY_GREETING_STATE_JSON)
            .remove(KEY_SIDE_TEXT_STATE_JSON)
            .remove(KEY_PENDING_ROUTE)
            .remove(KEY_LAST_COMPLETION_CELEBRATION_MS)
            .remove(KEY_LAST_DONE_SESSION_KEY)
            .remove(KEY_AI_STATE_ENC)
            .remove(KEY_AI_AUTH_ENC)
            .remove(KEY_AI_INBOX_ENC)
            .putString(KEY_FOCUS_JSON, NotchJsonCodec.focusToJson(idle).toString())
            .commit()
        syncBlockerFocus(idle)
    }

    @Synchronized
    fun loadAiSnapshot(): NotchAiSnapshot {
        val enc = prefs.getString(KEY_AI_STATE_ENC, null) ?: return NotchAiSnapshot()
        val dec = cipher.decrypt(enc) ?: return NotchAiSnapshot()
        return try {
            NotchJsonCodec.aiSnapshotFromJson(JSONObject(dec))
        } catch (_: Throwable) {
            NotchAiSnapshot()
        }
    }

    @Synchronized
    fun saveAiSnapshot(snapshot: NotchAiSnapshot) {
        val enc = cipher.encrypt(NotchJsonCodec.aiSnapshotToJson(snapshot).toString())
        prefs.edit().putString(KEY_AI_STATE_ENC, enc).commit()
    }

    @Synchronized
    fun loadAiAuthContext(): NotchAiAuthContext {
        val enc = prefs.getString(KEY_AI_AUTH_ENC, null) ?: return NotchAiAuthContext()
        val dec = cipher.decrypt(enc) ?: return NotchAiAuthContext()
        return try {
            NotchJsonCodec.aiAuthFromJson(JSONObject(dec))
        } catch (_: Throwable) {
            NotchAiAuthContext()
        }
    }

    @Synchronized
    fun saveAiAuthContext(auth: NotchAiAuthContext) {
        val enc = cipher.encrypt(NotchJsonCodec.aiAuthToJson(auth).toString())
        prefs.edit().putString(KEY_AI_AUTH_ENC, enc).commit()
    }

    @Synchronized
    fun enqueueInboxItem(item: NotchInboxItem) {
        val current = loadInboxItemsLocked().toMutableList()
        if (current.any { it.assistantMessageId == item.assistantMessageId }) return
        current.add(item)
        // Bound inbox size so encrypted prefs stay lightweight
        val trimmed = if (current.size > 40) current.takeLast(40) else current
        saveInboxItemsLocked(trimmed)
        NotchEventBridge.notifyAiInboxUpdated()
    }

    @Synchronized
    fun loadInboxItems(ownerId: String? = null): List<NotchInboxItem> {
        val items = loadInboxItemsLocked()
        if (ownerId.isNullOrBlank()) return items
        return items.filter { it.userId == ownerId }
    }

    @Synchronized
    fun removeInboxItem(assistantMessageId: String) {
        if (assistantMessageId.isBlank()) return
        val current = loadInboxItemsLocked()
        val updated = current.filterNot { it.assistantMessageId == assistantMessageId }
        if (updated.size != current.size) {
            saveInboxItemsLocked(updated)
        }
    }

    @Synchronized
    fun clearInbox() {
        prefs.edit().remove(KEY_AI_INBOX_ENC).commit()
    }

    @Synchronized
    fun getActiveOwnerId(): String = NativeOwnerScope.getActiveOwnerId(appContext)

    private fun loadInboxItemsLocked(): List<NotchInboxItem> {
        val enc = prefs.getString(KEY_AI_INBOX_ENC, null) ?: return emptyList()
        val dec = cipher.decrypt(enc) ?: return emptyList()
        return try {
            NotchJsonCodec.inboxItemsFromJsonArray(JSONArray(dec))
        } catch (_: Throwable) {
            emptyList()
        }
    }

    private fun saveInboxItemsLocked(items: List<NotchInboxItem>) {
        if (items.isEmpty()) {
            prefs.edit().remove(KEY_AI_INBOX_ENC).commit()
            return
        }
        val enc = cipher.encrypt(NotchJsonCodec.inboxItemsToJsonArray(items).toString())
        prefs.edit().putString(KEY_AI_INBOX_ENC, enc).commit()
    }

    @Synchronized
    fun markTaskCompletionBounce(nowWallMs: Long = System.currentTimeMillis()) {
        prefs.edit().putLong(KEY_LAST_COMPLETION_CELEBRATION_MS, nowWallMs).commit()
    }

    @Synchronized
    fun getLastTaskCompletionBounceMs(): Long =
        prefs.getLong(KEY_LAST_COMPLETION_CELEBRATION_MS, 0L)

    @Synchronized
    fun setPendingRoute(route: String?) {
        if (route.isNullOrBlank()) {
            prefs.edit().remove(KEY_PENDING_ROUTE).commit()
        } else {
            prefs.edit().putString(KEY_PENDING_ROUTE, route.trim()).commit()
        }
    }

    @Synchronized
    fun consumePendingRoute(): String? {
        val r = prefs.getString(KEY_PENDING_ROUTE, null)
        if (r != null) prefs.edit().remove(KEY_PENDING_ROUTE).commit()
        return r
    }

    @Synchronized
    fun loadGreetingTrackerState(): NotchGreetingAndUsageTracker.PersistedState {
        val raw = prefs.getString(KEY_GREETING_STATE_JSON, null)
            ?: return NotchGreetingAndUsageTracker.PersistedState()
        return try {
            val obj = JSONObject(raw)
            val recentArr = obj.optJSONArray("recentKeys")
            val recent = mutableListOf<String>()
            if (recentArr != null) {
                for (i in 0 until recentArr.length()) {
                    val k = recentArr.optString(i, "")
                    if (k.isNotEmpty()) recent.add(k)
                }
            }
            NotchGreetingAndUsageTracker.PersistedState(
                dateKey = obj.optString("dateKey", ""),
                morningGreetedDate = obj.optString("morningGreetedDate", ""),
                nightDateKey = obj.optString("nightDateKey", ""),
                nightGreetingCount = obj.optInt("nightGreetingCount", 0),
                lastNightGreetingWallMs = obj.optLong("lastNightGreetingWallMs", 0L),
                continuousScreenOnMs = obj.optLong("continuousScreenOnMs", 0L),
                todayTotalScreenOnMs = obj.optLong("todayTotalScreenOnMs", 0L),
                lastScreenOffWallMs = obj.optLong("lastScreenOffWallMs", 0L),
                longUseAlertsToday = obj.optInt("longUseAlertsToday", 0),
                firstLongUseThresholdMs = obj.optLong(
                    "firstLongUseThresholdMs",
                    NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS,
                ),
                secondLongUseThresholdMs = obj.optLong(
                    "secondLongUseThresholdMs",
                    NotchBehaviorConfig.LONG_USE_FIRST_MIN_MS + NotchBehaviorConfig.LONG_USE_GAP_STEP1_MIN_MS,
                ),
                nextLongUseThresholdMs = obj.optLong("nextLongUseThresholdMs", 0L),
                lastLongUseAlertWallMs = obj.optLong("lastLongUseAlertWallMs", 0L),
                activeSocialPlatform = obj.optString("activeSocialPlatform", ""),
                activeSocialContinuousMs = obj.optLong("activeSocialContinuousMs", 0L),
                nextSocialThresholdMs = obj.optLong("nextSocialThresholdMs", 0L),
                socialAlertsInStreak = obj.optInt("socialAlertsInStreak", 0),
                recentKeys = recent,
            )
        } catch (_: Throwable) {
            NotchGreetingAndUsageTracker.PersistedState()
        }
    }

    @Synchronized
    fun saveGreetingTrackerState(st: NotchGreetingAndUsageTracker.PersistedState) {
        val obj = JSONObject().apply {
            put("dateKey", st.dateKey)
            put("morningGreetedDate", st.morningGreetedDate)
            put("nightDateKey", st.nightDateKey)
            put("nightGreetingCount", st.nightGreetingCount)
            put("lastNightGreetingWallMs", st.lastNightGreetingWallMs)
            put("continuousScreenOnMs", st.continuousScreenOnMs)
            put("todayTotalScreenOnMs", st.todayTotalScreenOnMs)
            put("lastScreenOffWallMs", st.lastScreenOffWallMs)
            put("longUseAlertsToday", st.longUseAlertsToday)
            put("firstLongUseThresholdMs", st.firstLongUseThresholdMs)
            put("secondLongUseThresholdMs", st.secondLongUseThresholdMs)
            put("nextLongUseThresholdMs", st.nextLongUseThresholdMs)
            put("lastLongUseAlertWallMs", st.lastLongUseAlertWallMs)
            put("activeSocialPlatform", st.activeSocialPlatform)
            put("activeSocialContinuousMs", st.activeSocialContinuousMs)
            put("nextSocialThresholdMs", st.nextSocialThresholdMs)
            put("socialAlertsInStreak", st.socialAlertsInStreak)
            put("recentKeys", JSONArray(st.recentKeys))
        }
        prefs.edit().putString(KEY_GREETING_STATE_JSON, obj.toString()).apply()
    }

    @Synchronized
    fun loadSideTextState(): NotchSideTextEngine.PersistedState {
        val raw = prefs.getString(KEY_SIDE_TEXT_STATE_JSON, null)
            ?: return NotchSideTextEngine.PersistedState()
        return try {
            val obj = JSONObject(raw)
            val arr = obj.optJSONArray("usedKeysToday")
            val used = mutableListOf<String>()
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val k = arr.optString(i, "")
                    if (k.isNotEmpty()) used.add(k)
                }
            }
            NotchSideTextEngine.PersistedState(
                dateKey = obj.optString("dateKey", ""),
                usedKeysToday = used,
                lastKey = obj.optString("lastKey", ""),
            )
        } catch (_: Throwable) {
            NotchSideTextEngine.PersistedState()
        }
    }

    @Synchronized
    fun saveSideTextState(st: NotchSideTextEngine.PersistedState) {
        val obj = JSONObject().apply {
            put("dateKey", st.dateKey)
            put("usedKeysToday", JSONArray(st.usedKeysToday))
            put("lastKey", st.lastKey)
        }
        prefs.edit().putString(KEY_SIDE_TEXT_STATE_JSON, obj.toString()).apply()
    }

    private fun loadPendingActionsLocked(): List<NotchActionItem> {
        val enc = prefs.getString(KEY_ACTIONS_ENC, null) ?: return emptyList()
        val dec = cipher.decrypt(enc) ?: return emptyList()
        return try {
            NotchJsonCodec.actionsFromJsonArray(JSONArray(dec))
        } catch (_: Throwable) {
            emptyList()
        }
    }

    private fun savePendingActionsLocked(actions: List<NotchActionItem>) {
        if (actions.isEmpty()) {
            prefs.edit().remove(KEY_ACTIONS_ENC).commit()
            return
        }
        val enc = cipher.encrypt(NotchJsonCodec.actionsToJsonArray(actions).toString())
        prefs.edit().putString(KEY_ACTIONS_ENC, enc).commit()
    }

    companion object {
        private const val PREFS_NAME = "focentia_notch_store"
        private const val KEY_CONFIG_JSON = "notch_config_json"
        private const val KEY_FOCUS_JSON = "notch_focus_json"
        private const val KEY_TASKS_ENC = "notch_tasks_enc"
        private const val KEY_TASKS_DATE = "notch_tasks_date"
        private const val KEY_ACTIONS_ENC = "notch_actions_enc"
        private const val KEY_PENDING_ROUTE = "notch_pending_route"
        private const val KEY_LAST_COMPLETION_CELEBRATION_MS = "notch_last_task_celebration_ms"
        private const val KEY_WEATHER_JSON = "notch_weather_json"
        private const val KEY_HISTORY_ENC = "notch_history_enc"
        private const val KEY_HISTORY_DATE = "notch_history_date"
        private const val KEY_GREETING_STATE_JSON = "notch_greeting_state_json"
        private const val KEY_SIDE_TEXT_STATE_JSON = "notch_side_text_state_json"
        private const val KEY_LAST_DONE_SESSION_KEY = "notch_last_done_session_key"
        private const val KEY_AI_STATE_ENC = "notch_ai_state_enc"
        private const val KEY_AI_AUTH_ENC = "notch_ai_auth_enc"
        private const val KEY_AI_INBOX_ENC = "notch_ai_inbox_enc"
    }
}
