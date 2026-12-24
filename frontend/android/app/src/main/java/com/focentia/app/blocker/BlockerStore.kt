package com.focentia.app.blocker

import android.content.Context
import android.content.SharedPreferences
import com.focentia.app.NativeOwnerScope
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

/**
 * Thread-safe bridge allowing native components (FocentiaBlockerService, BlockerStore)
 * to notify FocentiaNativePlugin listeners when permissions or focus/blocker state change.
 */
object BlockerEventBridge {
    interface Listener {
        fun onBlockerStateChanged()
        fun onFocusEndedFromBlockScreen()
        fun onPermissionChanged()
    }

    @Volatile
    private var listener: Listener? = null

    fun setListener(l: Listener?) {
        listener = l
    }

    fun notifyBlockerStateChanged() {
        listener?.onBlockerStateChanged()
    }

    fun notifyFocusEndedFromBlockScreen() {
        listener?.onFocusEndedFromBlockScreen()
    }

    fun notifyPermissionChanged() {
        listener?.onPermissionChanged()
    }
}

/**
 * SharedPreferences-backed native storage for BlockerConfig and FocusState.
 * Accessible from FocentiaBlockerService even when the WebView / app UI is killed.
 */
class BlockerStore(context: Context) {

    private val appContext = context.applicationContext
    private val prefs: SharedPreferences
        get() = appContext.getSharedPreferences(
            NativeOwnerScope.prefsNameForOwner(PREFS_NAME, NativeOwnerScope.getActiveOwnerId(appContext)),
            Context.MODE_PRIVATE
        )

    @Synchronized
    fun clearUserData() {
        prefs.edit().clear().commit()
    }

    @Synchronized
    fun loadConfig(): BlockerConfig {
        val raw = prefs.getString(KEY_CONFIG_JSON, null) ?: return BlockerConfig()
        return try {
            BlockerJsonCodec.configFromJson(JSONObject(raw))
        } catch (_: Throwable) {
            BlockerConfig()
        }
    }

    @Synchronized
    fun saveConfig(config: BlockerConfig) {
        val prev = loadConfig()
        val nowMs = System.currentTimeMillis()
        val alwaysMapBefore = loadAlwaysEnabledTimestampsLocked()
        val schedMapBefore = loadScheduleEnabledTimestampsLocked(prev, nowMs)
        val firstSeenMs = loadOrInitFirstSeenMsLocked(prev, config, alwaysMapBefore, nowMs)

        if (prev.enabled) {
            // Snapshot unfinalized past days with previous rules before mutating config,
            // and record closed windows for rules disabled/removed mid-day today.
            finalizePastDaysIfNeededLocked(
                config = prev,
                alwaysMap = alwaysMapBefore,
                schedMap = schedMapBefore,
                firstSeenMs = firstSeenMs,
                maxDays = 90,
                nowMs = nowMs,
            )
            recordClosedWindowsOnConfigChangeLocked(
                prev = prev,
                next = config,
                alwaysMapBefore = alwaysMapBefore,
                schedMapBefore = schedMapBefore,
                nowMs = nowMs,
            )
        }

        updateAlwaysEnabledTimestampsLocked(prev.enabled, prev.alwaysApps, config.enabled, config.alwaysApps, nowMs)
        updateScheduleEnabledTimestampsLocked(prev, config, schedMapBefore, nowMs)
        val json = BlockerJsonCodec.configToJson(config).toString()
        prefs.edit().putString(KEY_CONFIG_JSON, json).commit()
    }

    @Synchronized
    fun loadFocusState(nowMs: Long = System.currentTimeMillis()): FocusState {
        val raw = prefs.getString(KEY_FOCUS_JSON, null) ?: return FocusState()
        val parsed = try {
            BlockerJsonCodec.focusFromJson(JSONObject(raw))
        } catch (_: Throwable) {
            return FocusState()
        }

        if (parsed.active && !BlockEngine.isFocusLive(parsed, nowMs)) {
            val expired = FocusState(
                active = false,
                phase = FocusState.PHASE_FOCUS,
                endsAtMillis = 0L,
                startedAtMillis = 0L,
            )
            saveFocusState(expired)
            FocusNotificationHelper.cancel(appContext)
            return expired
        }
        return parsed
    }

    @Synchronized
    fun saveFocusState(state: FocusState) {
        val prev = try {
            val raw = prefs.getString(KEY_FOCUS_JSON, null)
            if (raw != null) BlockerJsonCodec.focusFromJson(JSONObject(raw)) else FocusState()
        } catch (_: Throwable) {
            FocusState()
        }
        val nowMs = System.currentTimeMillis()
        if (prev.active && !state.active && prev.startedAtMillis > 0L) {
            val cfg = loadConfig()
            if (cfg.enabled && cfg.focusModeEnabled && cfg.focusApps.isNotEmpty()) {
                val endMs = if (prev.endsAtMillis > 0L) minOf(nowMs, prev.endsAtMillis) else nowMs
                if (endMs > prev.startedAtMillis) {
                    appendFocusBlockWindowLocked(prev.startedAtMillis, endMs, cfg.focusApps)
                }
            }
        }
        val json = BlockerJsonCodec.focusToJson(state).toString()
        prefs.edit().putString(KEY_FOCUS_JSON, json).commit()
    }

    fun endFocusFromBlockScreen() {
        val stopped = FocusState(
            active = false,
            phase = FocusState.PHASE_FOCUS,
            endsAtMillis = 0L,
            startedAtMillis = 0L,
        )
        saveFocusState(stopped)
        FocusNotificationHelper.cancel(appContext)
        BlockerEventBridge.notifyFocusEndedFromBlockScreen()
        BlockerEventBridge.notifyBlockerStateChanged()
    }

    @Synchronized
    fun markOpenedAccessibilitySettings(nowMs: Long = System.currentTimeMillis()) {
        prefs.edit().putLong(KEY_LAST_OPENED_A11Y_MS, nowMs).commit()
    }

    /**
     * Returns true once if openAccessibilitySettings() was called within [windowMs],
     * preventing MainActivity from popping up unexpectedly on device reboot.
     */
    @Synchronized
    fun consumeRecentAccessibilitySettingsOpen(
        windowMs: Long = 300_000L,
        nowMs: Long = System.currentTimeMillis(),
    ): Boolean {
        val ts = prefs.getLong(KEY_LAST_OPENED_A11Y_MS, 0L)
        if (ts <= 0L) return false
        prefs.edit().remove(KEY_LAST_OPENED_A11Y_MS).commit()
        return (nowMs - ts) in 0L..windowMs
    }

    @Synchronized
    fun grantTempPass(
        packageName: String,
        appLabel: String,
        nowElapsedMs: Long = SystemClock.elapsedRealtime(),
        nowWallMs: Long = System.currentTimeMillis(),
        durationMs: Long = TEMP_PASS_DURATION_MS,
    ): TempPassState {
        val bootCount = currentBootCount()
        val passes = loadAllActiveTempPassesLocked(nowElapsedMs, nowWallMs, bootCount).toMutableMap()
        val state = TempPassState(
            packageName = packageName,
            appLabel = appLabel,
            grantedAtElapsedMs = nowElapsedMs,
            endsAtElapsedMs = nowElapsedMs + durationMs,
            endsAtWallMs = nowWallMs + durationMs,
            bootCount = bootCount,
            warningShownForEndsAtElapsedMs = 0L,
        )
        passes[packageName] = state
        saveAllTempPassesLocked(passes)
        appendTempPassLogLocked(packageName, nowWallMs, nowWallMs + durationMs)
        return state
    }

    @Synchronized
    fun extendTempPass(
        packageName: String,
        nowElapsedMs: Long = SystemClock.elapsedRealtime(),
        nowWallMs: Long = System.currentTimeMillis(),
        extraMs: Long = TEMP_PASS_DURATION_MS,
    ): TempPassState? {
        val bootCount = currentBootCount()
        val passes = loadAllActiveTempPassesLocked(nowElapsedMs, nowWallMs, bootCount).toMutableMap()
        val current = passes[packageName] ?: return null
        val next = current.copy(
            endsAtElapsedMs = current.endsAtElapsedMs + extraMs,
            endsAtWallMs = current.endsAtWallMs + extraMs,
            warningShownForEndsAtElapsedMs = 0L,
            warnedOneMinForEndsAtElapsedMs = 0L,
        )
        passes[packageName] = next
        saveAllTempPassesLocked(passes)
        val extStartWall = if (current.endsAtWallMs > 0L) current.endsAtWallMs else nowWallMs
        appendTempPassLogLocked(packageName, extStartWall, extStartWall + extraMs)
        return next
    }

    @Synchronized
    fun markTempPassWarningShown(
        packageName: String,
        endsAtElapsedMs: Long,
        nowElapsedMs: Long = SystemClock.elapsedRealtime(),
        nowWallMs: Long = System.currentTimeMillis(),
        minutesLeft: Int = 2,
    ) {
        val bootCount = currentBootCount()
        val passes = loadAllActiveTempPassesLocked(nowElapsedMs, nowWallMs, bootCount).toMutableMap()
        val current = passes[packageName] ?: return
        if (current.endsAtElapsedMs != endsAtElapsedMs) return
        passes[packageName] = if (minutesLeft <= 1) {
            current.copy(warnedOneMinForEndsAtElapsedMs = endsAtElapsedMs)
        } else {
            current.copy(warningShownForEndsAtElapsedMs = endsAtElapsedMs)
        }
        saveAllTempPassesLocked(passes)
    }

    @Synchronized
    fun loadTempPass(
        packageName: String,
        nowElapsedMs: Long = SystemClock.elapsedRealtime(),
        nowWallMs: Long = System.currentTimeMillis(),
    ): TempPassState? {
        if (packageName.isBlank()) return null
        return loadAllActiveTempPassesLocked(nowElapsedMs, nowWallMs, currentBootCount())[packageName]
    }

    @Synchronized
    fun loadAllActiveTempPasses(
        nowElapsedMs: Long = SystemClock.elapsedRealtime(),
        nowWallMs: Long = System.currentTimeMillis(),
    ): Map<String, TempPassState> {
        return loadAllActiveTempPassesLocked(nowElapsedMs, nowWallMs, currentBootCount())
    }

    @Synchronized
    fun clearTempPass(packageName: String? = null) {
        if (packageName.isNullOrBlank()) {
            prefs.edit()
                .remove(KEY_TEMP_PASS_JSON)
                .remove(KEY_TEMP_PASSES_JSON)
                .commit()
            return
        }
        val passes = loadAllActiveTempPassesLocked(
            SystemClock.elapsedRealtime(),
            System.currentTimeMillis(),
            currentBootCount()
        ).toMutableMap()
        if (passes.remove(packageName) != null) {
            saveAllTempPassesLocked(passes)
        }
    }

    private fun currentBootCount(): Int {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try {
                Settings.Global.getInt(appContext.contentResolver, Settings.Global.BOOT_COUNT, -1)
            } catch (_: Throwable) {
                -1
            }
        } else {
            -1
        }
    }

    private fun loadAllActiveTempPassesLocked(
        nowElapsedMs: Long,
        nowWallMs: Long,
        currentBoot: Int,
    ): Map<String, TempPassState> {
        // Clean up legacy single-pass key if present
        if (prefs.contains(KEY_TEMP_PASS_JSON)) {
            prefs.edit().remove(KEY_TEMP_PASS_JSON).commit()
        }
        val raw = prefs.getString(KEY_TEMP_PASSES_JSON, null) ?: return emptyMap()
        val result = linkedMapOf<String, TempPassState>()
        var dirty = false
        try {
            val root = JSONObject(raw)
            val keys = root.keys()
            while (keys.hasNext()) {
                val pkg = keys.next().trim()
                val obj = root.optJSONObject(pkg)
                if (pkg.isEmpty() || obj == null) {
                    dirty = true
                    continue
                }
                val grantedElapsed = obj.optLong("grantedAtElapsedMs", 0L)
                val endsAtElapsed = obj.optLong("endsAtElapsedMs", 0L)
                val endsAtWall = obj.optLong("endsAtWallMs", 0L)
                val savedBoot = obj.optInt("bootCount", -1)
                val warnedFor = obj.optLong("warningShownForEndsAtElapsedMs", 0L)
                val warnedOneMinFor = obj.optLong("warnedOneMinForEndsAtElapsedMs", 0L)
                val label = obj.optString("appLabel", "").trim()

                // Expire immediately if device rebooted since pass was granted
                val rebooted = if (currentBoot >= 0 && savedBoot >= 0) {
                    currentBoot != savedBoot
                } else {
                    nowElapsedMs < grantedElapsed
                }
                if (rebooted) {
                    Log.d("FocentiaBlock", "pass expired due to reboot: pkg=$pkg")
                    dirty = true
                    continue
                }

                val expired = if (endsAtElapsed > 0L) {
                    nowElapsedMs >= endsAtElapsed
                } else if (endsAtWall > 0L) {
                    // Fallback to wall clock only if elapsed timestamp missing
                    nowWallMs >= endsAtWall
                } else {
                    true
                }
                if (expired) {
                    Log.d("FocentiaBlock", "pass expired: pkg=$pkg")
                    dirty = true
                    continue
                }

                result[pkg] = TempPassState(
                    packageName = pkg,
                    appLabel = label,
                    grantedAtElapsedMs = grantedElapsed,
                    endsAtElapsedMs = endsAtElapsed,
                    endsAtWallMs = endsAtWall,
                    bootCount = savedBoot,
                    warningShownForEndsAtElapsedMs = warnedFor,
                    warnedOneMinForEndsAtElapsedMs = warnedOneMinFor,
                )
            }
        } catch (_: Throwable) {
            prefs.edit().remove(KEY_TEMP_PASSES_JSON).commit()
            return emptyMap()
        }
        if (dirty) {
            saveAllTempPassesLocked(result)
        }
        return result
    }

    private fun saveAllTempPassesLocked(passes: Map<String, TempPassState>) {
        if (passes.isEmpty()) {
            prefs.edit().remove(KEY_TEMP_PASSES_JSON).commit()
            return
        }
        val root = JSONObject()
        for ((pkg, state) in passes) {
            root.put(
                pkg,
                JSONObject().apply {
                    put("packageName", state.packageName)
                    put("appLabel", state.appLabel)
                    put("grantedAtElapsedMs", state.grantedAtElapsedMs)
                    put("endsAtElapsedMs", state.endsAtElapsedMs)
                    put("endsAtWallMs", state.endsAtWallMs)
                    put("bootCount", state.bootCount)
                    put("warningShownForEndsAtElapsedMs", state.warningShownForEndsAtElapsedMs)
                    put("warnedOneMinForEndsAtElapsedMs", state.warnedOneMinForEndsAtElapsedMs)
                }
            )
        }
        prefs.edit().putString(KEY_TEMP_PASSES_JSON, root.toString()).commit()
    }

    data class BlockedAppDayEntry(
        val label: String,
        val minutes: Int,
        val usedPassMinutes: Int = 0,
    )

    data class BlockedAppLiveEntry(
        val label: String,
        val minutes: Int,
        val usedPassMinutes: Int = 0,
        val isLive: Boolean = false,
    )

    @Synchronized
    fun computeAndPersistBlockedUsage(
        days: Int = 62,
        nowMs: Long = System.currentTimeMillis(),
    ): Pair<List<Pair<String, Map<String, BlockedAppDayEntry>>>, Map<String, BlockedAppLiveEntry>> {
        val clamped = days.coerceIn(1, 90)
        val cfg = loadConfig()
        val liveFocus = loadFocusState(nowMs)
        val focusWindows = loadFocusBlockWindowsLocked()
        val tempPassWindows = loadTempPassLogLocked()
        val closedWindows = loadClosedBlockWindowsLocked()
        val alwaysMap = loadAlwaysEnabledTimestampsLocked()
        val schedMap = loadScheduleEnabledTimestampsLocked(cfg, nowMs)
        val firstSeenMs = loadOrInitFirstSeenMsLocked(cfg, cfg, alwaysMap, nowMs)
        val labelMap = try {
            InstalledAppsProvider.getLaunchableApps(appContext, includeIcons = false)
                .associate { it.packageName to it.label }
        } catch (_: Throwable) {
            emptyMap()
        }

        val zone = java.util.TimeZone.getDefault()
        finalizePastDaysIfNeededLocked(
            config = cfg,
            alwaysMap = alwaysMap,
            schedMap = schedMap,
            firstSeenMs = firstSeenMs,
            maxDays = clamped,
            nowMs = nowMs,
            labelMap = labelMap,
            focusWindows = focusWindows,
            tempPassWindows = tempPassWindows,
            closedWindows = closedWindows,
        )

        val todayWindow = com.focentia.app.usage.AppUsageCalculator.computeLocalDayWindow(nowMs, 0, zone)
        val todayComputed = BlockedTimeCalculator.computeDayBlockedApps(
            config = cfg,
            focusWindows = focusWindows,
            liveFocus = liveFocus,
            tempPassWindows = tempPassWindows,
            alwaysEnabledAtByPkg = alwaysMap,
            dayStartMs = todayWindow.startMs,
            dayEndMs = todayWindow.endMs,
            nowMs = nowMs,
            zone = zone,
            scheduleEnabledAtById = schedMap,
            closedBlockWindows = closedWindows,
        )

        val todayPassMinutesByPkg = computePassMinutesForDay(
            tempPassWindows = tempPassWindows,
            dayStartMs = todayWindow.startMs,
            effectiveEndMs = minOf(todayWindow.endMs, nowMs),
        )

        val allTodayPkgs = linkedSetOf<String>().apply {
            addAll(todayComputed.keys)
            addAll(todayPassMinutesByPkg.keys)
        }

        val todayAppsForStore = LinkedHashMap<String, BlockedAppDayEntry>()
        val todayLive = LinkedHashMap<String, BlockedAppLiveEntry>()
        for (pkg in allTodayPkgs) {
            val summary = todayComputed[pkg]
            val blockedMins = summary?.blockedMinutes ?: 0
            val usedMins = todayPassMinutesByPkg[pkg] ?: 0
            val isLive = summary?.isLive ?: false
            val label = labelMap[pkg] ?: pkg
            todayLive[pkg] = BlockedAppLiveEntry(label, blockedMins, usedMins, isLive)
            if (blockedMins > 0 || usedMins > 0) {
                todayAppsForStore[pkg] = BlockedAppDayEntry(label, blockedMins, usedMins)
            }
        }
        saveBlockedDayAggregateLocked(todayWindow.date, todayAppsForStore)
        pruneOldBlockedLogsLocked(nowMs)

        val daysOut = mutableListOf<Pair<String, Map<String, BlockedAppDayEntry>>>()
        for (offset in (clamped - 1) downTo 0) {
            val w = com.focentia.app.usage.AppUsageCalculator.computeLocalDayWindow(nowMs, offset, zone)
            val apps = if (w.isToday) todayAppsForStore else loadBlockedDayAggregateLocked(w.date)
            if (apps.isNotEmpty()) {
                daysOut.add(w.date to apps)
            }
        }
        return daysOut to todayLive
    }

    private fun computePassMinutesForDay(
        tempPassWindows: List<BlockedTimeCalculator.TempPassWindow>,
        dayStartMs: Long,
        effectiveEndMs: Long,
    ): Map<String, Int> {
        if (effectiveEndMs <= dayStartMs) return emptyMap()
        val out = LinkedHashMap<String, Int>()
        val passesByPkg = tempPassWindows.groupBy { it.packageName }
        for ((pkg, list) in passesByPkg) {
            val clampedIntervals = list.mapNotNull { w ->
                val s = maxOf(w.startMs, dayStartMs)
                val e = minOf(w.endMs, effectiveEndMs)
                if (e > s) BlockedTimeCalculator.TimeInterval(s, e) else null
            }
            if (clampedIntervals.isNotEmpty()) {
                val merged = BlockedTimeCalculator.mergeIntervals(clampedIntervals)
                val totalMs = merged.sumOf { (it.endMs - it.startMs).coerceAtLeast(0L) }
                val mins = (totalMs / 60_000L).toInt()
                if (mins > 0) out[pkg] = mins
            }
        }
        return out
    }

    private fun finalizePastDaysIfNeededLocked(
        config: BlockerConfig,
        alwaysMap: Map<String, Long>,
        schedMap: Map<String, Long>,
        firstSeenMs: Long,
        maxDays: Int,
        nowMs: Long,
        labelMap: Map<String, String> = emptyMap(),
        focusWindows: List<BlockedTimeCalculator.FocusBlockWindow> = loadFocusBlockWindowsLocked(),
        tempPassWindows: List<BlockedTimeCalculator.TempPassWindow> = loadTempPassLogLocked(),
        closedWindows: List<BlockedTimeCalculator.ClosedBlockWindow> = loadClosedBlockWindowsLocked(),
    ) {
        if (maxDays <= 1) return
        val zone = java.util.TimeZone.getDefault()
        val resolvedLabels = if (labelMap.isNotEmpty()) labelMap else try {
            InstalledAppsProvider.getLaunchableApps(appContext, includeIcons = false)
                .associate { it.packageName to it.label }
        } catch (_: Throwable) {
            emptyMap()
        }

        val earliestStart = listOfNotNull(
            firstSeenMs.takeIf { it > 0L },
            alwaysMap.values.minOrNull(),
            schedMap.values.minOrNull(),
            focusWindows.minOfOrNull { it.startMs },
            closedWindows.minOfOrNull { it.startMs },
        ).minOrNull() ?: nowMs

        val noLiveFocus = FocusState(active = false)
        for (offset in (maxDays - 1) downTo 1) {
            val w = com.focentia.app.usage.AppUsageCalculator.computeLocalDayWindow(nowMs, offset, zone)
            if (w.isToday || w.endMs > nowMs || isDayFinalizedLocked(w.date)) continue
            if (w.endMs <= earliestStart) {
                markDayFinalizedLocked(w.date)
                continue
            }

            val dayComputed = BlockedTimeCalculator.computeDayBlockedApps(
                config = config,
                focusWindows = focusWindows,
                liveFocus = noLiveFocus,
                tempPassWindows = tempPassWindows,
                alwaysEnabledAtByPkg = alwaysMap,
                dayStartMs = w.startMs,
                dayEndMs = w.endMs,
                nowMs = w.endMs,
                zone = zone,
                scheduleEnabledAtById = schedMap,
                closedBlockWindows = closedWindows,
            )
            val passByPkg = computePassMinutesForDay(tempPassWindows, w.startMs, w.endMs)
            val existing = loadBlockedDayAggregateLocked(w.date)
            val allPkgs = linkedSetOf<String>().apply {
                addAll(existing.keys)
                addAll(dayComputed.keys)
                addAll(passByPkg.keys)
            }
            val merged = LinkedHashMap<String, BlockedAppDayEntry>()
            for (pkg in allPkgs) {
                val prevEntry = existing[pkg]
                val recomputedMins = dayComputed[pkg]?.blockedMinutes ?: 0
                val recomputedPass = passByPkg[pkg] ?: 0
                val mins = maxOf(prevEntry?.minutes ?: 0, recomputedMins)
                val usedPass = maxOf(prevEntry?.usedPassMinutes ?: 0, recomputedPass)
                val label = resolvedLabels[pkg] ?: prevEntry?.label ?: pkg
                if (mins > 0 || usedPass > 0) {
                    merged[pkg] = BlockedAppDayEntry(label, mins, usedPass)
                }
            }
            if (merged.isNotEmpty()) {
                saveBlockedDayAggregateLocked(w.date, merged)
            }
            markDayFinalizedLocked(w.date)
        }
    }

    private fun recordClosedWindowsOnConfigChangeLocked(
        prev: BlockerConfig,
        next: BlockerConfig,
        alwaysMapBefore: Map<String, Long>,
        schedMapBefore: Map<String, Long>,
        nowMs: Long,
    ) {
        if (!prev.enabled) return
        val zone = java.util.TimeZone.getDefault()
        val todayWindow = com.focentia.app.usage.AppUsageCalculator.computeLocalDayWindow(nowMs, 0, zone)
        val newClosed = mutableListOf<BlockedTimeCalculator.ClosedBlockWindow>()

        // 1. Removed always-blocked apps (or blocker toggled off)
        for (pkg in prev.alwaysApps) {
            if (!next.enabled || pkg !in next.alwaysApps) {
                val startMs = maxOf(todayWindow.startMs, alwaysMapBefore[pkg] ?: todayWindow.startMs)
                if (nowMs > startMs) {
                    newClosed.add(BlockedTimeCalculator.ClosedBlockWindow(pkg, startMs, nowMs))
                }
            }
        }

        // 2. Removed/disabled/edited schedules on today up to nowMs
        val nextSchedById = next.schedules.associateBy { it.id }
        val todayIso = BlockEngine.isoWeekday(java.util.Calendar.getInstance(zone).apply { timeInMillis = todayWindow.startMs })
        val yesterdayIso = if (todayIso == 1) 7 else todayIso - 1

        for (ps in prev.schedules) {
            if (!ps.enabled || ps.days.isEmpty()) continue
            val ns = nextSchedById[ps.id]
            val keptUnchanged = next.enabled &&
                ns != null &&
                ns.enabled &&
                ns.days == ps.days &&
                ns.startMin == ps.startMin &&
                ns.endMin == ps.endMin &&
                ns.useFocusApps == ps.useFocusApps &&
                (if (ps.useFocusApps) next.focusApps == prev.focusApps else ns.apps == ps.apps)
            if (keptUnchanged) continue

            val prevApps = if (ps.useFocusApps) prev.focusApps else ps.apps
            if (prevApps.isEmpty()) continue
            val schedEnabledAt = schedMapBefore[ps.id] ?: todayWindow.startMs
            val startMin = ps.startMin.coerceIn(0, 1439)
            val endMin = ps.endMin.coerceIn(0, 1439)
            val rawIntervals = mutableListOf<BlockedTimeCalculator.TimeInterval>()
            if (endMin > startMin) {
                if (todayIso in ps.days) {
                    rawIntervals.add(
                        BlockedTimeCalculator.TimeInterval(
                            todayWindow.startMs + startMin * 60_000L,
                            todayWindow.startMs + endMin * 60_000L,
                        )
                    )
                }
            } else {
                if (yesterdayIso in ps.days && endMin > 0) {
                    rawIntervals.add(
                        BlockedTimeCalculator.TimeInterval(todayWindow.startMs, todayWindow.startMs + endMin * 60_000L)
                    )
                }
                if (todayIso in ps.days) {
                    rawIntervals.add(
                        BlockedTimeCalculator.TimeInterval(todayWindow.startMs + startMin * 60_000L, todayWindow.endMs)
                    )
                }
            }
            for (iv in rawIntervals) {
                val s = maxOf(iv.startMs, todayWindow.startMs, schedEnabledAt)
                val e = minOf(iv.endMs, nowMs)
                if (e > s) {
                    for (pkg in prevApps) {
                        newClosed.add(BlockedTimeCalculator.ClosedBlockWindow(pkg, s, e))
                    }
                }
            }
        }

        if (newClosed.isNotEmpty()) {
            appendClosedBlockWindowsLocked(newClosed, nowMs)
        }
    }

    private fun updateAlwaysEnabledTimestampsLocked(
        prevEnabled: Boolean,
        prevApps: Set<String>,
        nextEnabled: Boolean,
        nextApps: Set<String>,
        nowMs: Long,
    ) {
        if (!nextEnabled) {
            if (prefs.contains(KEY_ALWAYS_ENABLED_AT_JSON)) {
                prefs.edit().remove(KEY_ALWAYS_ENABLED_AT_JSON).apply()
            }
            return
        }
        val current = loadAlwaysEnabledTimestampsLocked().toMutableMap()
        var dirty = false
        for (pkg in nextApps) {
            if (!prevEnabled || pkg !in prevApps || pkg !in current) {
                current[pkg] = nowMs
                dirty = true
            }
        }
        val removed = current.keys.filter { it !in nextApps }
        for (pkg in removed) {
            current.remove(pkg)
            dirty = true
        }
        if (dirty) {
            val obj = JSONObject()
            for ((pkg, ts) in current) obj.put(pkg, ts)
            prefs.edit().putString(KEY_ALWAYS_ENABLED_AT_JSON, obj.toString()).apply()
        }
    }

    private fun updateScheduleEnabledTimestampsLocked(
        prev: BlockerConfig,
        next: BlockerConfig,
        schedMapBefore: Map<String, Long>,
        nowMs: Long,
    ) {
        if (!next.enabled) {
            if (prefs.contains(KEY_SCHEDULE_ENABLED_AT_JSON)) {
                prefs.edit().remove(KEY_SCHEDULE_ENABLED_AT_JSON).apply()
            }
            return
        }
        val prevById = prev.schedules.associateBy { it.id }
        val updated = LinkedHashMap<String, Long>()
        for (sched in next.schedules) {
            if (!sched.enabled) continue
            val ps = prevById[sched.id]
            val wasActiveUnchanged = prev.enabled &&
                ps != null &&
                ps.enabled &&
                ps.days == sched.days &&
                ps.startMin == sched.startMin &&
                ps.endMin == sched.endMin &&
                ps.useFocusApps == sched.useFocusApps &&
                (if (sched.useFocusApps) next.focusApps == prev.focusApps else ps.apps == sched.apps)
            updated[sched.id] = if (wasActiveUnchanged) {
                schedMapBefore[sched.id] ?: nowMs
            } else {
                nowMs
            }
        }
        val obj = JSONObject()
        for ((id, ts) in updated) obj.put(id, ts)
        prefs.edit().putString(KEY_SCHEDULE_ENABLED_AT_JSON, obj.toString()).apply()
    }

    private fun loadScheduleEnabledTimestampsLocked(cfg: BlockerConfig, nowMs: Long): Map<String, Long> {
        val raw = prefs.getString(KEY_SCHEDULE_ENABLED_AT_JSON, null)
        val out = LinkedHashMap<String, Long>()
        if (raw != null) {
            try {
                val obj = JSONObject(raw)
                val it = obj.keys()
                while (it.hasNext()) {
                    val k = it.next()
                    val v = obj.optLong(k, 0L)
                    if (v > 0L) out[k] = v
                }
            } catch (_: Throwable) {
            }
        } else if (cfg.enabled && cfg.schedules.any { it.enabled }) {
            // Migrate pre-existing enabled schedules without fabricating distant history
            val baseline = loadFirstSeenTimestampOrNullLocked() ?: nowMs
            for (s in cfg.schedules) {
                if (s.enabled) out[s.id] = baseline
            }
        }
        return out
    }

    private fun loadFirstSeenTimestampOrNullLocked(): Long? {
        val v = prefs.getLong(KEY_BLOCKED_FIRST_SEEN_MS, 0L)
        return v.takeIf { it > 0L }
    }

    private fun loadOrInitFirstSeenMsLocked(
        prev: BlockerConfig,
        next: BlockerConfig,
        alwaysMap: Map<String, Long>,
        nowMs: Long,
    ): Long {
        val existing = loadFirstSeenTimestampOrNullLocked()
        if (existing != null) return existing
        if (!prev.enabled && !next.enabled) return nowMs
        val earliestSavedDate = prefs.all.keys
            .asSequence()
            .filter { it.startsWith(KEY_BLOCKED_DAY_PREFIX) }
            .map { it.removePrefix(KEY_BLOCKED_DAY_PREFIX) }
            .filter { it.length == 10 }
            .minOrNull()
        val savedDateMs = earliestSavedDate?.let { d ->
            try {
                val parts = d.split("-")
                val cal = java.util.Calendar.getInstance().apply {
                    set(parts[0].toInt(), parts[1].toInt() - 1, parts[2].toInt(), 0, 0, 0)
                    set(java.util.Calendar.MILLISECOND, 0)
                }
                cal.timeInMillis
            } catch (_: Throwable) {
                null
            }
        }
        val candidate = listOfNotNull(
            savedDateMs,
            alwaysMap.values.minOrNull(),
            nowMs,
        ).minOrNull() ?: nowMs
        prefs.edit().putLong(KEY_BLOCKED_FIRST_SEEN_MS, candidate).apply()
        return candidate
    }

    private fun isDayFinalizedLocked(date: String): Boolean =
        prefs.getBoolean("$KEY_BLOCKED_FINALIZED_PREFIX$date", false)

    private fun markDayFinalizedLocked(date: String) {
        prefs.edit().putBoolean("$KEY_BLOCKED_FINALIZED_PREFIX$date", true).apply()
    }

    private fun loadAlwaysEnabledTimestampsLocked(): Map<String, Long> {
        val raw = prefs.getString(KEY_ALWAYS_ENABLED_AT_JSON, null) ?: return emptyMap()
        return try {
            val obj = JSONObject(raw)
            val out = LinkedHashMap<String, Long>()
            val it = obj.keys()
            while (it.hasNext()) {
                val k = it.next()
                val v = obj.optLong(k, 0L)
                if (v > 0L) out[k] = v
            }
            out
        } catch (_: Throwable) {
            emptyMap()
        }
    }

    private fun appendFocusBlockWindowLocked(startMs: Long, endMs: Long, apps: Set<String>) {
        val list = loadFocusBlockWindowsLocked().toMutableList()
        list.add(BlockedTimeCalculator.FocusBlockWindow(startMs, endMs, apps))
        val cutoff = System.currentTimeMillis() - RECORD_RETENTION_MS
        val kept = list.filter { it.endMs >= cutoff }.takeLast(1000)
        val arr = JSONArray()
        for (w in kept) {
            arr.put(JSONObject().apply {
                put("startMs", w.startMs)
                put("endMs", w.endMs)
                val appsArr = JSONArray()
                for (a in w.apps) appsArr.put(a)
                put("apps", appsArr)
            })
        }
        prefs.edit().putString(KEY_FOCUS_WINDOWS_JSON, arr.toString()).apply()
    }

    private fun loadFocusBlockWindowsLocked(): List<BlockedTimeCalculator.FocusBlockWindow> {
        val raw = prefs.getString(KEY_FOCUS_WINDOWS_JSON, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val s = o.optLong("startMs", 0L)
                    val e = o.optLong("endMs", 0L)
                    val aArr = o.optJSONArray("apps") ?: continue
                    val apps = linkedSetOf<String>()
                    for (j in 0 until aArr.length()) {
                        val p = aArr.optString(j, "").trim()
                        if (p.isNotEmpty()) apps.add(p)
                    }
                    if (e > s && apps.isNotEmpty()) {
                        add(BlockedTimeCalculator.FocusBlockWindow(s, e, apps))
                    }
                }
            }
        } catch (_: Throwable) {
            emptyList()
        }
    }

    private fun appendTempPassLogLocked(pkg: String, startMs: Long, endMs: Long) {
        val list = loadTempPassLogLocked().toMutableList()
        list.add(BlockedTimeCalculator.TempPassWindow(pkg, startMs, endMs))
        val cutoff = System.currentTimeMillis() - RECORD_RETENTION_MS
        val kept = list.filter { it.endMs >= cutoff }.takeLast(1000)
        val arr = JSONArray()
        for (p in kept) {
            arr.put(JSONObject().apply {
                put("packageName", p.packageName)
                put("startMs", p.startMs)
                put("endMs", p.endMs)
            })
        }
        prefs.edit().putString(KEY_TEMP_PASS_LOG_JSON, arr.toString()).apply()
    }

    private fun loadTempPassLogLocked(): List<BlockedTimeCalculator.TempPassWindow> {
        val raw = prefs.getString(KEY_TEMP_PASS_LOG_JSON, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val pkg = o.optString("packageName", "").trim()
                    val s = o.optLong("startMs", 0L)
                    val e = o.optLong("endMs", 0L)
                    if (pkg.isNotEmpty() && e > s) {
                        add(BlockedTimeCalculator.TempPassWindow(pkg, s, e))
                    }
                }
            }
        } catch (_: Throwable) {
            emptyList()
        }
    }

    private fun saveBlockedDayAggregateLocked(date: String, apps: Map<String, BlockedAppDayEntry>) {
        if (apps.isEmpty()) return
        val obj = JSONObject()
        for ((pkg, entry) in apps) {
            obj.put(pkg, JSONObject().apply {
                put("label", entry.label)
                put("minutes", entry.minutes)
                if (entry.usedPassMinutes > 0) {
                    put("usedPassMinutes", entry.usedPassMinutes)
                }
            })
        }
        prefs.edit().putString("$KEY_BLOCKED_DAY_PREFIX$date", obj.toString()).apply()
    }

    private fun loadBlockedDayAggregateLocked(date: String): Map<String, BlockedAppDayEntry> {
        val raw = prefs.getString("$KEY_BLOCKED_DAY_PREFIX$date", null) ?: return emptyMap()
        return try {
            val obj = JSONObject(raw)
            val out = LinkedHashMap<String, BlockedAppDayEntry>()
            val it = obj.keys()
            while (it.hasNext()) {
                val pkg = it.next()
                val item = obj.optJSONObject(pkg) ?: continue
                val mins = item.optInt("minutes", 0).coerceAtLeast(0)
                val usedMins = item.optInt("usedPassMinutes", 0).coerceAtLeast(0)
                if (mins > 0 || usedMins > 0) {
                    out[pkg] = BlockedAppDayEntry(
                        label = item.optString("label", pkg).ifBlank { pkg },
                        minutes = mins,
                        usedPassMinutes = usedMins,
                    )
                }
            }
            out
        } catch (_: Throwable) {
            emptyMap()
        }
    }

    private fun appendClosedBlockWindowsLocked(
        additions: List<BlockedTimeCalculator.ClosedBlockWindow>,
        nowMs: Long = System.currentTimeMillis(),
    ) {
        val list = loadClosedBlockWindowsLocked().toMutableList()
        list.addAll(additions)
        val cutoff = nowMs - RECORD_RETENTION_MS
        val kept = list.filter { it.endMs >= cutoff }.takeLast(2000)
        val arr = JSONArray()
        for (w in kept) {
            arr.put(JSONObject().apply {
                put("packageName", w.packageName)
                put("startMs", w.startMs)
                put("endMs", w.endMs)
            })
        }
        prefs.edit().putString(KEY_CLOSED_BLOCK_WINDOWS_JSON, arr.toString()).apply()
    }

    private fun loadClosedBlockWindowsLocked(): List<BlockedTimeCalculator.ClosedBlockWindow> {
        val raw = prefs.getString(KEY_CLOSED_BLOCK_WINDOWS_JSON, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val pkg = o.optString("packageName", "").trim()
                    val s = o.optLong("startMs", 0L)
                    val e = o.optLong("endMs", 0L)
                    if (pkg.isNotEmpty() && e > s) {
                        add(BlockedTimeCalculator.ClosedBlockWindow(pkg, s, e))
                    }
                }
            }
        } catch (_: Throwable) {
            emptyList()
        }
    }

    private fun pruneOldBlockedLogsLocked(nowMs: Long) {
        val cutoff = com.focentia.app.usage.AppUsageCalculator.computeLocalDayWindow(nowMs, 90).date
        val editor = prefs.edit()
        var dirty = false
        for (key in prefs.all.keys) {
            if (key.startsWith(KEY_BLOCKED_DAY_PREFIX)) {
                val d = key.removePrefix(KEY_BLOCKED_DAY_PREFIX)
                if (d.length == 10 && d < cutoff) {
                    editor.remove(key)
                    dirty = true
                }
            } else if (key.startsWith(KEY_BLOCKED_FINALIZED_PREFIX)) {
                val d = key.removePrefix(KEY_BLOCKED_FINALIZED_PREFIX)
                if (d.length == 10 && d < cutoff) {
                    editor.remove(key)
                    dirty = true
                }
            }
        }
        if (dirty) editor.apply()
    }

    companion object {
        private const val PREFS_NAME = "focentia_blocker_store"
        private const val KEY_CONFIG_JSON = "blocker_config_json"
        private const val KEY_FOCUS_JSON = "focus_state_json"
        private const val KEY_LAST_OPENED_A11Y_MS = "last_opened_a11y_ms"
        private const val KEY_TEMP_PASS_JSON = "temp_pass_state_json"
        private const val KEY_TEMP_PASSES_JSON = "temp_passes_map_json"
        private const val KEY_ALWAYS_ENABLED_AT_JSON = "always_enabled_at_json"
        private const val KEY_SCHEDULE_ENABLED_AT_JSON = "schedule_enabled_at_json"
        private const val KEY_BLOCKED_FIRST_SEEN_MS = "blocked_first_seen_ms"
        private const val KEY_FOCUS_WINDOWS_JSON = "focus_block_windows_json"
        private const val KEY_TEMP_PASS_LOG_JSON = "temp_pass_log_json"
        private const val KEY_CLOSED_BLOCK_WINDOWS_JSON = "closed_block_windows_json"
        private const val KEY_BLOCKED_DAY_PREFIX = "blocked_day_"
        private const val KEY_BLOCKED_FINALIZED_PREFIX = "blocked_day_finalized_"
        private const val RECORD_RETENTION_MS = 90L * 24L * 60L * 60L * 1000L
        const val TEMP_PASS_DURATION_MS = 5L * 60L * 1000L
        const val TEMP_PASS_WARNING_BEFORE_MS = 2L * 60L * 1000L
        const val TEMP_PASS_WARNING_ONE_MIN_MS = 1L * 60L * 1000L
    }
}

data class TempPassState(
    val packageName: String,
    val appLabel: String,
    val grantedAtElapsedMs: Long,
    val endsAtElapsedMs: Long,
    val endsAtWallMs: Long,
    val bootCount: Int = -1,
    val warningShownForEndsAtElapsedMs: Long = 0L,
    val warnedOneMinForEndsAtElapsedMs: Long = 0L,
)

object BlockerJsonCodec {

    fun configToJson(cfg: BlockerConfig): JSONObject {
        val obj = JSONObject()
        obj.put("enabled", cfg.enabled)
        obj.put("focusModeEnabled", cfg.focusModeEnabled)
        obj.put("focusApps", JSONArray(cfg.focusApps.toList()))
        obj.put("alwaysApps", JSONArray(cfg.alwaysApps.toList()))

        val schedArr = JSONArray()
        for (s in cfg.schedules) {
            schedArr.put(
                JSONObject().apply {
                    put("id", s.id)
                    put("name", s.name)
                    put("enabled", s.enabled)
                    put("days", JSONArray(s.days.sorted()))
                    put("startMin", s.startMin)
                    put("endMin", s.endMin)
                    put("apps", JSONArray(s.apps.toList()))
                    put("useFocusApps", s.useFocusApps)
                }
            )
        }
        obj.put("schedules", schedArr)
        obj.put("unblockDuringBreaks", cfg.unblockDuringBreaks)
        obj.put("strictMode", cfg.strictMode)
        obj.put("language", if (cfg.language == "bn") "bn" else "en")

        cfg.theme?.let { t ->
            obj.put(
                "theme",
                JSONObject().apply {
                    put("background", t.background)
                    put("foreground", t.foreground)
                    put("muted", t.muted)
                    put("primary", t.primary)
                    put("onPrimary", t.onPrimary)
                }
            )
        }
        return obj
    }

    fun configFromJson(obj: JSONObject): BlockerConfig {
        val enabled = obj.optBoolean("enabled", false)
        val focusModeEnabled = obj.optBoolean("focusModeEnabled", true)
        val focusApps = readStringSet(obj.optJSONArray("focusApps"))
        val alwaysApps = readStringSet(obj.optJSONArray("alwaysApps"))
        // Forced permanently on (More Options UI removed per owner decision; keys retained silently).
        val unblockDuringBreaks = true
        val strictMode = true
        val language = if (obj.optString("language", "en") == "bn") "bn" else "en"

        val schedules = mutableListOf<BlockSchedule>()
        val schedArr = obj.optJSONArray("schedules")
        if (schedArr != null) {
            for (i in 0 until schedArr.length()) {
                val sObj = schedArr.optJSONObject(i) ?: continue
                val id = sObj.optString("id", "").trim()
                if (id.isEmpty()) continue
                val days = readIsoDays(sObj.optJSONArray("days"))
                val startMin = sObj.optInt("startMin", 420).coerceIn(0, 1439)
                val endMin = sObj.optInt("endMin", 1260).coerceIn(0, 1439)
                val apps = readStringSet(sObj.optJSONArray("apps"))
                val useFocusApps = sObj.optBoolean("useFocusApps", true)
                schedules.add(
                    BlockSchedule(
                        id = id,
                        name = sObj.optString("name", "").trim(),
                        enabled = sObj.optBoolean("enabled", true),
                        days = days,
                        startMin = startMin,
                        endMin = endMin,
                        apps = apps,
                        useFocusApps = useFocusApps,
                    )
                )
            }
        }

        val themeObj = obj.optJSONObject("theme")
        val theme = if (themeObj != null) {
            BlockTheme(
                background = themeObj.optString("background", "").takeIf { it.isNotBlank() },
                foreground = themeObj.optString("foreground", "").takeIf { it.isNotBlank() },
                muted = themeObj.optString("muted", "").takeIf { it.isNotBlank() },
                primary = themeObj.optString("primary", "").takeIf { it.isNotBlank() },
                onPrimary = themeObj.optString("onPrimary", "").takeIf { it.isNotBlank() },
            )
        } else {
            null
        }

        return BlockerConfig(
            enabled = enabled,
            focusModeEnabled = focusModeEnabled,
            focusApps = focusApps,
            alwaysApps = alwaysApps,
            schedules = schedules,
            unblockDuringBreaks = unblockDuringBreaks,
            strictMode = strictMode,
            language = language,
            theme = theme,
        )
    }

    fun focusToJson(state: FocusState): JSONObject = JSONObject().apply {
        put("active", state.active)
        put("phase", state.phase)
        put("endsAtMillis", state.endsAtMillis)
        put("startedAtMillis", state.startedAtMillis)
    }

    fun focusFromJson(obj: JSONObject): FocusState {
        val rawPhase = obj.optString("phase", FocusState.PHASE_FOCUS)
        val phase = if (rawPhase == FocusState.PHASE_BREAK) FocusState.PHASE_BREAK else FocusState.PHASE_FOCUS
        return FocusState(
            active = obj.optBoolean("active", false),
            phase = phase,
            endsAtMillis = obj.optLong("endsAtMillis", 0L).coerceAtLeast(0L),
            startedAtMillis = obj.optLong("startedAtMillis", 0L).coerceAtLeast(0L),
        )
    }

    private fun readStringSet(arr: JSONArray?): Set<String> {
        if (arr == null) return emptySet()
        val set = linkedSetOf<String>()
        for (i in 0 until arr.length()) {
            val v = arr.optString(i, "").trim()
            if (v.isNotEmpty()) set.add(v)
        }
        return set
    }

    private fun readIsoDays(arr: JSONArray?): Set<Int> {
        if (arr == null || arr.length() == 0) return ALL_DAYS
        val set = linkedSetOf<Int>()
        for (i in 0 until arr.length()) {
            val d = arr.optInt(i, -1)
            if (d in 1..7) set.add(d)
        }
        return if (set.isEmpty()) ALL_DAYS else set
    }
}
