package com.focentia.app.notch

import org.json.JSONArray
import org.json.JSONObject

data class NotchConfig(
    val enabled: Boolean = false,
    val showGlory: Boolean = true,
    val gloryMovement: Boolean = true,
    val showTasks: Boolean = true,
    val showFocusTimer: Boolean = true,
    val musicInNotch: Boolean = false,
    val musicDisclosureAccepted: Boolean = false,
    val verticalOffsetDp: Int = 4,
    val language: String = "en",
    val accentHex: String = "#5B8DEF",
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

data class NotchActionItem(
    val actionId: String,
    /** "tick_task" | "focus_start" | "focus_pause" | "focus_resume" | "focus_done" */
    val type: String,
    val taskId: Long = 0L,
    val completed: Boolean = false,
    val durationMinutes: Int = 0,
    val taskTitle: String = "",
    val sessionId: String = "",
    val startedAtWallMs: Long = 0L,
    val endsAtWallMs: Long = 0L,
    val elapsedSeconds: Long = 0L,
    val clientTsMs: Long = 0L,
)

data class NotchMediaState(
    val active: Boolean = false,
    val isPlaying: Boolean = false,
    val title: String = "",
    val artist: String = "",
    val packageName: String = "",
    val appName: String = "",
    val canPrev: Boolean = false,
    val canPlayPause: Boolean = true,
    val canNext: Boolean = false,
    val pausedSinceWallMs: Long = 0L,
    val lastUpdatedWallMs: Long = 0L,
)

enum class NotchTab {
    TASKS,
    FOCUS,
    TIMER,
}

enum class NotchGloryMood {
    IDLE,
    FOCUS,
    TASK_COMPLETED,
    SLEEPY,
    OVERDUE,
}

object NotchJsonCodec {

    fun configToJson(cfg: NotchConfig): JSONObject = JSONObject().apply {
        put("enabled", cfg.enabled)
        put("showGlory", cfg.showGlory)
        put("gloryMovement", cfg.gloryMovement)
        put("showTasks", cfg.showTasks)
        put("showFocusTimer", cfg.showFocusTimer)
        put("musicInNotch", cfg.musicInNotch)
        put("musicDisclosureAccepted", cfg.musicDisclosureAccepted)
        put("verticalOffsetDp", cfg.verticalOffsetDp)
        put("language", if (cfg.language == "bn") "bn" else "en")
        put("accentHex", cfg.accentHex)
    }

    fun configFromJson(obj: JSONObject): NotchConfig {
        val rawAccent = obj.optString("accentHex", "#5B8DEF").trim()
        val safeAccent = if (rawAccent.matches(Regex("^#[0-9a-fA-F]{6}$"))) rawAccent else "#5B8DEF"
        return NotchConfig(
            enabled = obj.optBoolean("enabled", false),
            showGlory = obj.optBoolean("showGlory", true),
            gloryMovement = obj.optBoolean("gloryMovement", true),
            showTasks = obj.optBoolean("showTasks", true),
            showFocusTimer = obj.optBoolean("showFocusTimer", true),
            musicInNotch = obj.optBoolean("musicInNotch", false),
            musicDisclosureAccepted = obj.optBoolean("musicDisclosureAccepted", false),
            verticalOffsetDp = obj.optInt("verticalOffsetDp", 4).coerceIn(-8, 40),
            language = if (obj.optString("language", "en") == "bn") "bn" else "en",
            accentHex = safeAccent,
        )
    }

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
}
