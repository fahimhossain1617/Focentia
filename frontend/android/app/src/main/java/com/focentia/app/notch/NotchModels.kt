package com.focentia.app.notch

import org.json.JSONArray
import org.json.JSONObject

data class NotchConfig(
    val enabled: Boolean = false,
    val showGlory: Boolean = true,
    val gloryMovement: Boolean = true,
    val showTasks: Boolean = true,
    val showFocusTimer: Boolean = true,
    val verticalOffsetDp: Int = 4,
    val language: String = "en",
    val accentHex: String = "#4A6C9B",
    /** "light" | "dark" (resolved app theme) */
    val themeMode: String = "light",
    /** "follow" | "light" | "dark" */
    val appearanceMode: String = APPEARANCE_FOLLOW,
    /** Legacy pill size preset kept for backward compatibility with older unit tests */
    val pillSize: String = PILL_SIZE_SMALL,
    /** Shared continuous size value (40..64 dp for Side ball; Top notch scales proportionally by sizeScale/48) */
    val sizeScale: Int = DEFAULT_SIZE_DP,
    val weatherCity: String = DEFAULT_WEATHER_CITY,
    val weatherLat: Double = DEFAULT_WEATHER_LAT,
    val weatherLon: Double = DEFAULT_WEATHER_LON,
    /** Optional user-chosen custom focus duration saved from the app's Focus screen (0 = none). */
    val customFocusMinutes: Int = 0,
    /** "top" | "side" */
    val placementMode: String = PLACEMENT_TOP,
    /** "left" | "right" | "top" | "bottom" (internal persisted edge for Side ball) */
    val ballEdge: String = EDGE_RIGHT,
    /** 0..100 position percentage along the docked edge */
    val ballOffsetPercent: Int = 38,
) {
    companion object {
        const val PILL_SIZE_LOW = "low"
        const val PILL_SIZE_SMALL = "small"
        const val PILL_SIZE_MEDIUM = "medium"
        const val PILL_SIZE_HIGH = "high"
        /** Legacy alias preserved for backward compatibility with older configs/tests. */
        const val PILL_SIZE_LARGE = "high"
        const val APPEARANCE_FOLLOW = "follow"
        const val APPEARANCE_LIGHT = "light"
        const val APPEARANCE_DARK = "dark"
        const val PLACEMENT_TOP = "top"
        const val PLACEMENT_SIDE = "side"
        const val EDGE_LEFT = "left"
        const val EDGE_RIGHT = "right"
        const val EDGE_TOP = "top"
        const val EDGE_BOTTOM = "bottom"
        const val MIN_SIZE_DP = 40
        const val DEFAULT_SIZE_DP = 48
        const val MAX_SIZE_DP = 64
        const val DEFAULT_WEATHER_CITY = "Dhaka"
        const val DEFAULT_WEATHER_LAT = 23.8103
        const val DEFAULT_WEATHER_LON = 90.4125
    }
}

/**
 * Named dimension constants for the collapsed Focentia Notch pill across all 4 size presets.
 * Enlarged in BOTH width (+35-45%) and height (+18-30%) compared to v1.1.17 (27/31/35dp)
 * so Glory and text scale proportionally while remaining clearly distinct per preset.
 */
data class NotchPillSpec(
    val heightDp: Int,
    val idleMinWidthDp: Int,
    val activeMinWidthDp: Int,
    val glorySizeDp: Int,
    val textSp: Float,
    val padStartDp: Int,
    val padEndDp: Int,
    val topGrowOffsetDp: Int,
)

object NotchPillDimensions {
    val LOW = NotchPillSpec(
        heightDp = 32,
        idleMinWidthDp = 96,
        activeMinWidthDp = 128,
        glorySizeDp = 24,
        textSp = 12.0f,
        padStartDp = 12,
        padEndDp = 14,
        topGrowOffsetDp = 2,
    )
    val SMALL = NotchPillSpec(
        heightDp = 36,
        idleMinWidthDp = 112,
        activeMinWidthDp = 148,
        glorySizeDp = 27,
        textSp = 12.8f,
        padStartDp = 14,
        padEndDp = 16,
        topGrowOffsetDp = 4,
    )
    val MEDIUM = NotchPillSpec(
        heightDp = 41,
        idleMinWidthDp = 128,
        activeMinWidthDp = 168,
        glorySizeDp = 31,
        textSp = 13.8f,
        padStartDp = 16,
        padEndDp = 18,
        topGrowOffsetDp = 6,
    )
    val HIGH = NotchPillSpec(
        heightDp = 46,
        idleMinWidthDp = 146,
        activeMinWidthDp = 190,
        glorySizeDp = 35,
        textSp = 14.8f,
        padStartDp = 18,
        padEndDp = 20,
        topGrowOffsetDp = 8,
    )

    fun forPreset(pillSize: String?): NotchPillSpec = when (NotchJsonCodec.sanitizePillSize(pillSize)) {
        NotchConfig.PILL_SIZE_LOW -> LOW
        NotchConfig.PILL_SIZE_MEDIUM -> MEDIUM
        NotchConfig.PILL_SIZE_HIGH -> HIGH
        else -> SMALL
    }
}

data class NotchWeatherSnapshot(
    val city: String = "",
    val tempC: Int = 0,
    val symbolCode: String = "",
    val fetchedAtMs: Long = 0L,
    val expiresAtMs: Long = 0L,
    val valid: Boolean = false,
)

data class NotchFocusState(
    /** "idle" | "focus" | "break" | "timer_countdown" | "timer_stopwatch" */
    val mode: String = MODE_IDLE,
    val running: Boolean = false,
    val durationMs: Long = 25L * 60_000L,
    val startedAtWallMs: Long = 0L,
    val accumulatedPausedMs: Long = 0L,
    val pausedAtWallMs: Long = 0L,
    val endsAtWallMs: Long = 0L,
    val taskTitle: String = "",
    val sessionId: String = "",
    val updatedAtWallMs: Long = 0L,
) {
    companion object {
        const val MODE_IDLE = "idle"
        const val MODE_FOCUS = "focus"
        const val MODE_BREAK = "break"
        const val MODE_TIMER_COUNTDOWN = "timer_countdown"
        const val MODE_TIMER_STOPWATCH = "timer_stopwatch"
    }
}

data class NotchTaskItem(
    val id: Long,
    val title: String,
    /** "HH:mm" or "" */
    val time: String = "",
    /** "YYYY-MM-DD" */
    val date: String = "",
    val completed: Boolean = false,
    val updatedAtMs: Long = 0L,
)

data class NotchHistoryItem(
    val id: String,
    /** "focus" | "timer" */
    val sessionType: String = "focus",
    val taskName: String = "",
    val durationMinutes: Int = 0,
    val elapsedSeconds: Long = 0L,
    val completedAtMs: Long = 0L,
    val date: String = "",
)

data class NotchActionItem(
    val actionId: String,
    /** "tick_task" | "add_task" | "focus_start" | "focus_pause" | "focus_resume" | "focus_done" | "timer_done" | "set_custom_focus" */
    val type: String,
    val taskId: Long = 0L,
    val completed: Boolean = false,
    val durationMinutes: Int = 0,
    val taskTitle: String = "",
    val taskTime: String = "",
    val taskDate: String = "",
    val sessionId: String = "",
    val startedAtWallMs: Long = 0L,
    val endsAtWallMs: Long = 0L,
    val elapsedSeconds: Long = 0L,
    val clientTsMs: Long = 0L,
)

enum class NotchTab {
    HOME,
    GLORY_AI,
    FOCUS,
    TIMER,
}

data class NotchAiMessage(
    val id: String,
    val role: String,
    val content: String,
)

data class NotchAiChatSummary(
    val id: String,
    val title: String,
    val messages: List<NotchAiMessage> = emptyList(),
    val updatedAt: Long = 0L,
)

data class NotchAiSnapshot(
    val sessionId: String = "",
    val greeting: String = "",
    val streamingText: String = "",
    val isThinking: Boolean = false,
    val isTyping: Boolean = false,
    val statusText: String = "",
    val errorText: String = "",
    val isLimitExhausted: Boolean = false,
    val doneReady: Boolean = false,
    val assistantName: String = "Glory",
    val messages: List<NotchAiMessage> = emptyList(),
    val recentChats: List<NotchAiChatSummary> = emptyList(),
)

data class NotchAiAuthContext(
    val authToken: String = "",
    val guestId: String = "",
    val apiBaseUrl: String = "",
    val appLang: String = "en",
    val userId: String = "",
)

enum class NotchJobState {
    QUEUED,
    THINKING,
    TOOL,
    RESPONDING,
    DONE,
    ERROR,
    CANCELLED;

    val isTerminal: Boolean
        get() = this == DONE || this == ERROR || this == CANCELLED
}

data class NotchJob(
    val jobId: String,
    val userId: String,
    val conversationId: String,
    val clientMessageId: String,
    val assistantMessageId: String,
    val state: NotchJobState,
    val label: String = "",
    val previousLabel: String = "",
    val toolName: String = "",
    val seq: Long = 0L,
    val startedAt: Long = 0L,
    val updatedAt: Long = 0L,
    val error: String = "",
    val userText: String = "",
    val assistantText: String = "",
    val source: String = "notch",
    val imageBase64: String? = null,
    val imageMime: String = "image/jpeg",
)

data class NotchJobEvent(
    val jobId: String,
    val seq: Long,
    val state: NotchJobState,
    val label: String,
    val previousLabel: String = "",
    val toolName: String = "",
    val delta: String? = null,
    val error: String? = null,
)

data class NotchInboxItem(
    val userId: String,
    val conversationId: String,
    val clientMessageId: String,
    val userText: String,
    val assistantMessageId: String,
    val assistantText: String,
    val createdAt: Long = 0L,
    val source: String = "notch",
    val actionsJson: String = "[]",
)

enum class NotchGloryMood {
    IDLE,
    HAPPY,
    HAPPY_AWAKE,
    PLAYFUL,
    CARING,
    ENCOURAGING,
    THINKING,
    CURIOUS,
    PROUD,
    WINK,
    DRINKING,
    SAD,
    WORRIED,
    SIDE_EYE,
    ANNOYED,
    STERN,
    CUTE_ANGRY,
    FIRM_ANGRY,
    FOCUS,
    TASK_COMPLETED,
    SLEEPY,
    OVERDUE,
    DIZZY,
    JUGGLING,
    TYPING,
    YAWN,
    PEEKING,
    HUMMING,
}

object NotchJsonCodec {

    fun configToJson(cfg: NotchConfig): JSONObject = JSONObject().apply {
        put("enabled", cfg.enabled)
        put("showGlory", true)
        put("gloryMovement", true)
        put("showTasks", true)
        put("showFocusTimer", true)
        put("verticalOffsetDp", cfg.verticalOffsetDp)
        put("language", if (cfg.language == "bn") "bn" else "en")
        put("accentHex", cfg.accentHex)
        put("themeMode", if (cfg.themeMode == "dark") "dark" else "light")
        put("appearanceMode", sanitizeAppearanceMode(cfg.appearanceMode))
        put("pillSize", sanitizePillSize(cfg.pillSize))
        put("sizeScale", cfg.sizeScale.coerceIn(NotchConfig.MIN_SIZE_DP, NotchConfig.MAX_SIZE_DP))
        put("weatherCity", cfg.weatherCity)
        if (!cfg.weatherLat.isNaN()) put("weatherLat", cfg.weatherLat)
        if (!cfg.weatherLon.isNaN()) put("weatherLon", cfg.weatherLon)
        put("customFocusMinutes", cfg.customFocusMinutes.coerceIn(0, 720))
        put("placementMode", sanitizePlacementMode(cfg.placementMode))
        put("ballEdge", sanitizeBallEdge(cfg.ballEdge))
        put("ballOffsetPercent", cfg.ballOffsetPercent.coerceIn(0, 100))
    }

    fun configFromJson(obj: JSONObject): NotchConfig {
        val rawAccent = obj.optString("accentHex", "#4A6C9B").trim()
        val safeAccent = if (rawAccent.matches(Regex("^#[0-9a-fA-F]{6}$"))) rawAccent else "#4A6C9B"
        val lat = if (obj.has("weatherLat") && !obj.isNull("weatherLat")) obj.optDouble("weatherLat", Double.NaN) else Double.NaN
        val lon = if (obj.has("weatherLon") && !obj.isNull("weatherLon")) obj.optDouble("weatherLon", Double.NaN) else Double.NaN
        val rawPillSize = sanitizePillSize(obj.optString("pillSize", NotchConfig.PILL_SIZE_SMALL))
        val migratedSize = if (obj.has("sizeScale") && !obj.isNull("sizeScale")) {
            obj.optInt("sizeScale", NotchConfig.DEFAULT_SIZE_DP)
        } else {
            when (rawPillSize) {
                NotchConfig.PILL_SIZE_LOW -> 42
                NotchConfig.PILL_SIZE_MEDIUM -> 54
                NotchConfig.PILL_SIZE_HIGH -> 60
                else -> NotchConfig.DEFAULT_SIZE_DP
            }
        }.coerceIn(NotchConfig.MIN_SIZE_DP, NotchConfig.MAX_SIZE_DP)

        val migratedEdge = if (obj.has("ballEdge") && !obj.isNull("ballEdge")) {
            sanitizeBallEdge(obj.optString("ballEdge", NotchConfig.EDGE_RIGHT))
        } else {
            sanitizeBallEdge(obj.optString("sideDock", NotchConfig.EDGE_RIGHT))
        }
        val migratedOffset = if (obj.has("ballOffsetPercent") && !obj.isNull("ballOffsetPercent")) {
            obj.optInt("ballOffsetPercent", 38)
        } else {
            obj.optInt("sideVerticalPercent", 38)
        }.coerceIn(0, 100)

        return NotchConfig(
            enabled = obj.optBoolean("enabled", false),
            // Permanently ON per v2 brief (ignore any legacy stored false)
            showGlory = true,
            gloryMovement = true,
            showTasks = true,
            showFocusTimer = true,
            verticalOffsetDp = obj.optInt("verticalOffsetDp", 4).coerceIn(-8, 40),
            language = if (obj.optString("language", "en") == "bn") "bn" else "en",
            accentHex = safeAccent,
            themeMode = if (obj.optString("themeMode", "light") == "dark") "dark" else "light",
            appearanceMode = sanitizeAppearanceMode(obj.optString("appearanceMode", NotchConfig.APPEARANCE_FOLLOW)),
            pillSize = rawPillSize,
            sizeScale = migratedSize,
            weatherCity = obj.optString("weatherCity", NotchConfig.DEFAULT_WEATHER_CITY).trim()
                .ifEmpty { NotchConfig.DEFAULT_WEATHER_CITY },
            weatherLat = if (lat.isNaN()) NotchConfig.DEFAULT_WEATHER_LAT else lat,
            weatherLon = if (lon.isNaN()) NotchConfig.DEFAULT_WEATHER_LON else lon,
            customFocusMinutes = obj.optInt("customFocusMinutes", 0).coerceIn(0, 720),
            placementMode = sanitizePlacementMode(obj.optString("placementMode", NotchConfig.PLACEMENT_TOP)),
            ballEdge = migratedEdge,
            ballOffsetPercent = migratedOffset,
        )
    }

    fun sanitizePlacementMode(raw: String?): String = when (raw?.trim()?.lowercase()) {
        NotchConfig.PLACEMENT_SIDE -> NotchConfig.PLACEMENT_SIDE
        else -> NotchConfig.PLACEMENT_TOP
    }

    fun sanitizeBallEdge(raw: String?): String = when (raw?.trim()?.lowercase()) {
        NotchConfig.EDGE_LEFT -> NotchConfig.EDGE_LEFT
        NotchConfig.EDGE_TOP -> NotchConfig.EDGE_TOP
        NotchConfig.EDGE_BOTTOM -> NotchConfig.EDGE_BOTTOM
        else -> NotchConfig.EDGE_RIGHT
    }

    fun sanitizePillSize(raw: String?): String = when (raw?.trim()?.lowercase()) {
        NotchConfig.PILL_SIZE_LOW -> NotchConfig.PILL_SIZE_LOW
        NotchConfig.PILL_SIZE_MEDIUM -> NotchConfig.PILL_SIZE_MEDIUM
        NotchConfig.PILL_SIZE_HIGH, "large" -> NotchConfig.PILL_SIZE_HIGH
        else -> NotchConfig.PILL_SIZE_SMALL
    }

    fun sanitizeAppearanceMode(raw: String?): String = when (raw?.trim()?.lowercase()) {
        NotchConfig.APPEARANCE_LIGHT -> NotchConfig.APPEARANCE_LIGHT
        NotchConfig.APPEARANCE_DARK -> NotchConfig.APPEARANCE_DARK
        else -> NotchConfig.APPEARANCE_FOLLOW
    }

    fun weatherToJson(snap: NotchWeatherSnapshot): JSONObject = JSONObject().apply {
        put("city", snap.city)
        put("tempC", snap.tempC)
        put("symbolCode", snap.symbolCode)
        put("fetchedAtMs", snap.fetchedAtMs)
        put("expiresAtMs", snap.expiresAtMs)
        put("valid", snap.valid)
    }

    fun weatherFromJson(obj: JSONObject): NotchWeatherSnapshot = NotchWeatherSnapshot(
        city = obj.optString("city", "").trim(),
        tempC = obj.optInt("tempC", 0),
        symbolCode = obj.optString("symbolCode", "").trim(),
        fetchedAtMs = obj.optLong("fetchedAtMs", 0L),
        expiresAtMs = obj.optLong("expiresAtMs", 0L),
        valid = obj.optBoolean("valid", false),
    )

    fun focusToJson(state: NotchFocusState): JSONObject = JSONObject().apply {
        put("mode", state.mode)
        put("running", state.running)
        put("durationMs", state.durationMs)
        put("startedAtWallMs", state.startedAtWallMs)
        put("accumulatedPausedMs", state.accumulatedPausedMs)
        put("pausedAtWallMs", state.pausedAtWallMs)
        put("endsAtWallMs", state.endsAtWallMs)
        put("taskTitle", state.taskTitle)
        put("sessionId", state.sessionId)
        put("updatedAtWallMs", state.updatedAtWallMs)
    }

    fun focusFromJson(obj: JSONObject): NotchFocusState {
        val modeRaw = obj.optString("mode", NotchFocusState.MODE_IDLE)
        val validMode = when (modeRaw) {
            NotchFocusState.MODE_FOCUS,
            NotchFocusState.MODE_BREAK,
            NotchFocusState.MODE_TIMER_COUNTDOWN,
            NotchFocusState.MODE_TIMER_STOPWATCH -> modeRaw
            else -> NotchFocusState.MODE_IDLE
        }
        return NotchFocusState(
            mode = validMode,
            running = obj.optBoolean("running", false),
            durationMs = obj.optLong("durationMs", 25L * 60_000L).coerceAtLeast(0L),
            startedAtWallMs = obj.optLong("startedAtWallMs", 0L).coerceAtLeast(0L),
            accumulatedPausedMs = obj.optLong("accumulatedPausedMs", 0L).coerceAtLeast(0L),
            pausedAtWallMs = obj.optLong("pausedAtWallMs", 0L).coerceAtLeast(0L),
            endsAtWallMs = obj.optLong("endsAtWallMs", 0L).coerceAtLeast(0L),
            taskTitle = obj.optString("taskTitle", "").trim(),
            sessionId = obj.optString("sessionId", "").trim(),
            updatedAtWallMs = obj.optLong("updatedAtWallMs", 0L).coerceAtLeast(0L),
        )
    }

    fun tasksToJsonArray(tasks: List<NotchTaskItem>): JSONArray = JSONArray().apply {
        for (t in tasks) {
            put(
                JSONObject().apply {
                    put("id", t.id)
                    put("title", t.title)
                    put("time", t.time)
                    put("date", t.date)
                    put("completed", t.completed)
                    put("updatedAtMs", t.updatedAtMs)
                }
            )
        }
    }

    fun tasksFromJsonArray(arr: JSONArray?): List<NotchTaskItem> {
        if (arr == null) return emptyList()
        val list = mutableListOf<NotchTaskItem>()
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val id = obj.optLong("id", 0L)
            val title = obj.optString("title", "").trim()
            if (id == 0L || title.isEmpty()) continue
            list.add(
                NotchTaskItem(
                    id = id,
                    title = title,
                    time = obj.optString("time", "").trim(),
                    date = obj.optString("date", "").trim(),
                    completed = obj.optBoolean("completed", false),
                    updatedAtMs = obj.optLong("updatedAtMs", 0L),
                )
            )
        }
        return list
    }

    fun historyToJsonArray(items: List<NotchHistoryItem>): JSONArray = JSONArray().apply {
        for (h in items) {
            put(
                JSONObject().apply {
                    put("id", h.id)
                    put("sessionType", h.sessionType)
                    put("taskName", h.taskName)
                    put("durationMinutes", h.durationMinutes)
                    put("elapsedSeconds", h.elapsedSeconds)
                    put("completedAtMs", h.completedAtMs)
                    put("date", h.date)
                }
            )
        }
    }

    fun historyFromJsonArray(arr: JSONArray?): List<NotchHistoryItem> {
        if (arr == null) return emptyList()
        val list = mutableListOf<NotchHistoryItem>()
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val id = obj.optString("id", "").trim()
            if (id.isEmpty()) continue
            list.add(
                NotchHistoryItem(
                    id = id,
                    sessionType = if (obj.optString("sessionType", "focus") == "timer") "timer" else "focus",
                    taskName = obj.optString("taskName", "").trim(),
                    durationMinutes = obj.optInt("durationMinutes", 0).coerceAtLeast(0),
                    elapsedSeconds = obj.optLong("elapsedSeconds", 0L).coerceAtLeast(0L),
                    completedAtMs = obj.optLong("completedAtMs", 0L).coerceAtLeast(0L),
                    date = obj.optString("date", "").trim(),
                )
            )
        }
        return list
    }

    fun actionsToJsonArray(actions: List<NotchActionItem>): JSONArray = JSONArray().apply {
        for (a in actions) {
            put(
                JSONObject().apply {
                    put("actionId", a.actionId)
                    put("type", a.type)
                    put("taskId", a.taskId)
                    put("completed", a.completed)
                    put("durationMinutes", a.durationMinutes)
                    put("taskTitle", a.taskTitle)
                    put("taskTime", a.taskTime)
                    put("taskDate", a.taskDate)
                    put("sessionId", a.sessionId)
                    put("startedAtWallMs", a.startedAtWallMs)
                    put("endsAtWallMs", a.endsAtWallMs)
                    put("elapsedSeconds", a.elapsedSeconds)
                    put("clientTsMs", a.clientTsMs)
                }
            )
        }
    }

    fun actionsFromJsonArray(arr: JSONArray?): List<NotchActionItem> {
        if (arr == null) return emptyList()
        val list = mutableListOf<NotchActionItem>()
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val actionId = obj.optString("actionId", "").trim()
            val type = obj.optString("type", "").trim()
            if (actionId.isEmpty() || type.isEmpty()) continue
            list.add(
                NotchActionItem(
                    actionId = actionId,
                    type = type,
                    taskId = obj.optLong("taskId", 0L),
                    completed = obj.optBoolean("completed", false),
                    durationMinutes = obj.optInt("durationMinutes", 0),
                    taskTitle = obj.optString("taskTitle", "").trim(),
                    taskTime = obj.optString("taskTime", "").trim(),
                    taskDate = obj.optString("taskDate", "").trim(),
                    sessionId = obj.optString("sessionId", "").trim(),
                    startedAtWallMs = obj.optLong("startedAtWallMs", 0L),
                    endsAtWallMs = obj.optLong("endsAtWallMs", 0L),
                    elapsedSeconds = obj.optLong("elapsedSeconds", 0L),
                    clientTsMs = obj.optLong("clientTsMs", 0L),
                )
            )
        }
        return list
    }

    fun aiSnapshotToJson(s: NotchAiSnapshot): JSONObject = JSONObject().apply {
        put("sessionId", s.sessionId)
        put("greeting", s.greeting)
        put("streamingText", s.streamingText)
        put("isThinking", s.isThinking)
        put("isTyping", s.isTyping)
        put("statusText", s.statusText)
        put("errorText", s.errorText)
        put("isLimitExhausted", s.isLimitExhausted)
        put("doneReady", s.doneReady)
        put("assistantName", s.assistantName.ifBlank { "Glory" })
        put("messages", JSONArray().apply {
            for (m in s.messages) {
                put(JSONObject().apply {
                    put("id", m.id)
                    put("role", m.role)
                    put("content", m.content)
                })
            }
        })
        put("recentChats", JSONArray().apply {
            for (chat in s.recentChats.take(15)) {
                put(JSONObject().apply {
                    put("id", chat.id)
                    put("title", chat.title)
                    put("updatedAt", chat.updatedAt)
                    put("messages", JSONArray().apply {
                        for (m in chat.messages.takeLast(12)) {
                            put(JSONObject().apply {
                                put("id", m.id)
                                put("role", m.role)
                                put("content", m.content)
                            })
                        }
                    })
                })
            }
        })
    }

    fun aiSnapshotFromJson(obj: JSONObject?): NotchAiSnapshot {
        if (obj == null) return NotchAiSnapshot()
        val arr = obj.optJSONArray("messages")
        val list = mutableListOf<NotchAiMessage>()
        if (arr != null) {
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i) ?: continue
                val role = if (item.optString("role") == "user") "user" else "assistant"
                val content = item.optString("content", "")
                val id = item.optString("id", "msg_$i")
                if (content.isNotBlank()) {
                    list.add(NotchAiMessage(id = id, role = role, content = content))
                }
            }
        }
        val chatsArr = obj.optJSONArray("recentChats")
        val chats = mutableListOf<NotchAiChatSummary>()
        if (chatsArr != null) {
            for (i in 0 until chatsArr.length()) {
                val cObj = chatsArr.optJSONObject(i) ?: continue
                val cid = cObj.optString("id", "").trim()
                val title = cObj.optString("title", "").trim()
                if (cid.isEmpty()) continue
                val cMsgsArr = cObj.optJSONArray("messages")
                val cMsgs = mutableListOf<NotchAiMessage>()
                if (cMsgsArr != null) {
                    for (j in 0 until cMsgsArr.length()) {
                        val mObj = cMsgsArr.optJSONObject(j) ?: continue
                        val role = if (mObj.optString("role") == "user") "user" else "assistant"
                        val content = mObj.optString("content", "")
                        val mid = mObj.optString("id", "m_${i}_$j")
                        if (content.isNotBlank()) {
                            cMsgs.add(NotchAiMessage(id = mid, role = role, content = content))
                        }
                    }
                }
                chats.add(
                    NotchAiChatSummary(
                        id = cid,
                        title = title.ifBlank { cMsgs.firstOrNull { it.role == "user" }?.content?.take(36) ?: "Chat" },
                        messages = cMsgs,
                        updatedAt = cObj.optLong("updatedAt", 0L),
                    )
                )
            }
        }
        return NotchAiSnapshot(
            sessionId = obj.optString("sessionId", ""),
            greeting = obj.optString("greeting", ""),
            streamingText = obj.optString("streamingText", ""),
            isThinking = obj.optBoolean("isThinking", false),
            isTyping = obj.optBoolean("isTyping", false),
            statusText = obj.optString("statusText", ""),
            errorText = obj.optString("errorText", ""),
            isLimitExhausted = obj.optBoolean("isLimitExhausted", false),
            doneReady = obj.optBoolean("doneReady", false),
            assistantName = obj.optString("assistantName", "Glory").ifBlank { "Glory" },
            messages = list,
            recentChats = chats,
        )
    }

    fun aiAuthToJson(a: NotchAiAuthContext): JSONObject = JSONObject().apply {
        put("authToken", a.authToken)
        put("guestId", a.guestId)
        put("apiBaseUrl", a.apiBaseUrl)
        put("appLang", a.appLang)
        put("userId", a.userId)
    }

    fun aiAuthFromJson(obj: JSONObject?): NotchAiAuthContext {
        if (obj == null) return NotchAiAuthContext()
        return NotchAiAuthContext(
            authToken = obj.optString("authToken", ""),
            guestId = obj.optString("guestId", ""),
            apiBaseUrl = obj.optString("apiBaseUrl", ""),
            appLang = if (obj.optString("appLang", "en") == "bn") "bn" else "en",
            userId = obj.optString("userId", ""),
        )
    }

    fun inboxItemsToJsonArray(items: List<NotchInboxItem>): JSONArray = JSONArray().apply {
        for (item in items) {
            put(
                JSONObject().apply {
                    put("userId", item.userId)
                    put("conversationId", item.conversationId)
                    put("clientMessageId", item.clientMessageId)
                    put("userText", item.userText)
                    put("assistantMessageId", item.assistantMessageId)
                    put("assistantText", item.assistantText)
                    put("createdAt", item.createdAt)
                    put("source", item.source)
                    put("actionsJson", item.actionsJson)
                }
            )
        }
    }

    fun inboxItemsFromJsonArray(arr: JSONArray?): List<NotchInboxItem> {
        if (arr == null) return emptyList()
        val list = mutableListOf<NotchInboxItem>()
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val assistantId = obj.optString("assistantMessageId", "").trim()
            val userId = obj.optString("userId", "").trim()
            if (assistantId.isEmpty() || userId.isEmpty()) continue
            list.add(
                NotchInboxItem(
                    userId = userId,
                    conversationId = obj.optString("conversationId", "").trim(),
                    clientMessageId = obj.optString("clientMessageId", "").trim(),
                    userText = obj.optString("userText", ""),
                    assistantMessageId = assistantId,
                    assistantText = obj.optString("assistantText", ""),
                    createdAt = obj.optLong("createdAt", 0L),
                    source = obj.optString("source", "notch"),
                    actionsJson = obj.optString("actionsJson", "[]"),
                )
            )
        }
        return list
    }

    fun jobToJson(job: NotchJob): JSONObject = JSONObject().apply {
        put("jobId", job.jobId)
        put("userId", job.userId)
        put("conversationId", job.conversationId)
        put("clientMessageId", job.clientMessageId)
        put("assistantMessageId", job.assistantMessageId)
        put("state", job.state.name.lowercase())
        put("label", job.label)
        put("previousLabel", job.previousLabel)
        put("toolName", job.toolName)
        put("seq", job.seq)
        put("startedAt", job.startedAt)
        put("updatedAt", job.updatedAt)
        put("error", job.error)
        put("source", job.source)
    }
}
