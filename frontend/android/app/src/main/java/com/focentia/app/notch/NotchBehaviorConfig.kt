package com.focentia.app.notch

/**
 * Single central configuration object for all Focentia Notch timings, thresholds,
 * intervals, and Glory idle/motion tuning constants.
 *
 * Adjust any constant here to tune behavior across the Notch without hunting
 * through multiple files.
 */
object NotchBehaviorConfig {

    // -------------------------------------------------------------------------
    // 1. Temporary Social Usage Chip
    // -------------------------------------------------------------------------
    /** How long the usage chip (e.g. "YT 1m", "YT 2h 10m") stays visible (10-20s range). */
    const val USAGE_CHIP_DISPLAY_MS = 12_000L

    /** Quick app-switch debounce: re-entering the same social app within this window won't spam the chip. */
    const val USAGE_CHIP_REENTRY_DEBOUNCE_MS = 12_000L

    /** Periodic re-show interval while staying continuously inside a tracked social app (10-20 min). */
    const val USAGE_CHIP_RESHOW_MIN_MS = 10L * 60_000L
    const val USAGE_CHIP_RESHOW_MAX_MS = 20L * 60_000L
    const val USAGE_CHIP_RESHOW_INTERVAL_MS = USAGE_CHIP_RESHOW_MIN_MS

    // -------------------------------------------------------------------------
    // 2. Glory Social Usage Mood Thresholds (Daily Totals)
    //    Rule: effectiveMinutes = maxOf(currentPlatformTodayMinutes, combinedSocialTodayMinutes)
    // -------------------------------------------------------------------------
    /** Under 3 hours (< 180m): calm, caring, happy face. 3h to <4.5h: strong cute-angry face with wide stern eyes. */
    const val USAGE_MOOD_WORRIED_MINUTES = 180

    /** 4.5-5h+ (>= 270m): clearly stronger reaction, shown firmly during chip/message, then reverts. */
    const val USAGE_MOOD_CUTE_ANGRY_MINUTES = 270

    /** Safety timeout so any temporary Glory face reaction ALWAYS reverts to normal. */
    const val TEMP_FACE_SAFETY_TIMEOUT_MS = 24_000L

    // -------------------------------------------------------------------------
    // 3. Water Reminder Interval (Randomized 30-40 minutes)
    // -------------------------------------------------------------------------
    const val WATER_INTERVAL_MIN_MS = 30L * 60_000L
    const val WATER_INTERVAL_MAX_MS = 40L * 60_000L
    const val WATER_MIN_GAP_FROM_OTHER_MS = 2L * 60_000L

    // -------------------------------------------------------------------------
    // 4. Central Notch Message Queue (Minimum Display Time >= 10s)
    // -------------------------------------------------------------------------
    /** Absolute minimum visible duration for EVERY notch message & temporary face reaction (10s). */
    const val MIN_MESSAGE_DISPLAY_MS = 10_000L

    /** Default comfortable reading hold for standard short messages (10-12s typical). */
    const val DEFAULT_MESSAGE_DISPLAY_MS = 11_000L

    /** Cap for word-count-extended reading duration and 10-20s usage chips. */
    const val MAX_MESSAGE_DISPLAY_MS = 20_000L

    /** Longer texts add ~1s per ~3 words (never below MIN_MESSAGE_DISPLAY_MS). */
    const val WORDS_PER_SECOND_READING = 3.0

    /** Default max queue TTL before an unshown low-priority queued message expires. */
    const val DEFAULT_QUEUE_TTL_MS = 45_000L

    // -------------------------------------------------------------------------
    // 5. Glory Idle Life Scheduler (Smooth, Varied, Non-Repetitive)
    // -------------------------------------------------------------------------
    /** Small micro-actions (blink, double blink, glance, eye roll, subtle tilt): random 3-8s. */
    const val IDLE_SMALL_MIN_MS = 3_000L
    const val IDLE_SMALL_MAX_MS = 8_000L

    /** Bigger actions (side-to-side drift, rare dizzy swirl): random 5-10 min. */
    const val IDLE_BIG_MIN_MS = 5L * 60_000L
    const val IDLE_BIG_MAX_MS = 10L * 60_000L

    /** Special "play" actions (juggling, typing, yawn, peek, hum): random 10-20 min. */
    const val IDLE_PLAY_MIN_MS = 10L * 60_000L
    const val IDLE_PLAY_MAX_MS = 20L * 60_000L

    /** Minimum cooldown between any two big or play actions. */
    const val IDLE_BIG_ACTION_COOLDOWN_MS = 20_000L

    /** Number of recent idle actions remembered to prevent repetition. */
    const val IDLE_RECENT_HISTORY_SIZE = 5

    /** Eyes lead, head follows after this natural delay (ms). */
    const val EYE_HEAD_FOLLOW_DELAY_MS = 55L

    /** Duration of special play animations (ms). */
    const val PLAY_ACTION_DURATION_MS = 6_800L

    /** Duration of side-to-side drift hold on each side (ms). */
    const val DRIFT_SIDE_HOLD_MIN_MS = 1_200L
    const val DRIFT_SIDE_HOLD_MAX_MS = 1_900L

    /** Duration of rare dizzy swirl before blink recovery (ms). */
    const val DIZZY_ACTION_DURATION_MS = 2_000L

    // -------------------------------------------------------------------------
    // 6. Time-of-Day Greetings, Idle Side Text & Long Phone Use Check-Ins
    // -------------------------------------------------------------------------
    /** Idle side-text conversation: first ~1m after idle begins, then every 2-3m (never > 3m). */
    const val SIDE_TEXT_FIRST_DELAY_MS = 60_000L
    const val SIDE_TEXT_MIN_INTERVAL_MS = 2L * 60_000L
    const val SIDE_TEXT_MAX_INTERVAL_MS = 3L * 60_000L
    const val SIDE_TEXT_MIN_GAP_FROM_OTHER_MS = 30_000L

    /** Morning greeting window: 05:00 to 10:59 local time (once per day on unlock). */
    const val MORNING_START_HOUR = 5
    const val MORNING_END_HOUR_EXCLUSIVE = 11

    /** Night greeting window: 00:00 to 03:59 local time (max 2 per night). */
    const val NIGHT_START_HOUR = 0
    const val NIGHT_END_HOUR_EXCLUSIVE = 4
    const val MAX_NIGHT_GREETINGS_PER_NIGHT = 2
    const val NIGHT_GREETING_MIN_GAP_MS = 45L * 60_000L

    /** Continuous screen-on counter resets after a real screen-off break of 15+ minutes. */
    const val LONG_USE_BREAK_RESET_MS = 15L * 60_000L

    /** Caring long-use check-in: first after 30-45m continuous use, then growing jitter gaps. */
    const val LONG_USE_FIRST_MIN_MS = 30L * 60_000L
    const val LONG_USE_FIRST_MAX_MS = 45L * 60_000L
    const val LONG_USE_GAP_STEP1_MIN_MS = 40L * 60_000L
    const val LONG_USE_GAP_STEP1_MAX_MS = 55L * 60_000L
    const val LONG_USE_GAP_STEP2_MIN_MS = 55L * 60_000L
    const val LONG_USE_GAP_STEP2_MAX_MS = 75L * 60_000L
    const val LONG_USE_GAP_STEP3_MIN_MS = 75L * 60_000L
    const val LONG_USE_GAP_STEP3_MAX_MS = 100L * 60_000L
    const val LONG_USE_STRONG_THRESHOLD_MS = 180L * 60_000L
    const val LONG_USE_HOURLY_CAP_WINDOW_MS = 60L * 60_000L
    const val LONG_USE_MAX_PER_HOUR = 1
    const val MAX_LONG_USE_ALERTS_PER_DAY = 6
    const val LONG_USE_FIRST_BASE_MS = 180L * 60_000L
    const val LONG_USE_SECOND_BASE_MS = 240L * 60_000L
    const val LONG_USE_JITTER_MS = 8L * 60_000L

    // -------------------------------------------------------------------------
    // 7. Gaze ("Looking at You")
    // -------------------------------------------------------------------------
    /** Downward gaze Y target while scrolling/typing inside Focentia or in tracked social apps. */
    const val GAZE_DOWN_IN_APP_Y = 0.56f
    const val GAZE_DOWN_SOCIAL_Y = 0.46f
    const val GAZE_EASE_DURATION_MS = 340L
}
