package com.focentia.app.blocker

import android.content.SharedPreferences
import java.security.SecureRandom
import java.util.Random

interface BagStateStore {
    fun loadRemaining(): List<Int>
    fun loadLastShown(): Int
    fun saveState(remaining: List<Int>, lastShown: Int)
}

class InMemoryBagStateStore : BagStateStore {
    private var remaining: List<Int> = emptyList()
    private var lastShown: Int = -1

    override fun loadRemaining(): List<Int> = remaining

    override fun loadLastShown(): Int = lastShown

    override fun saveState(remaining: List<Int>, lastShown: Int) {
        this.remaining = remaining.toList()
        this.lastShown = lastShown
    }
}

class SharedPreferencesBagStateStore(
    private val prefs: SharedPreferences,
    private val keyPrefix: String = "motivation_bag",
) : BagStateStore {

    private val remainingKey = "${keyPrefix}_remaining"
    private val lastShownKey = "${keyPrefix}_last"

    override fun loadRemaining(): List<Int> {
        val raw = prefs.getString(remainingKey, null) ?: return emptyList()
        if (raw.isBlank()) return emptyList()
        return raw.split(",")
            .mapNotNull { it.trim().toIntOrNull() }
    }

    override fun loadLastShown(): Int = prefs.getInt(lastShownKey, -1)

    override fun saveState(remaining: List<Int>, lastShown: Int) {
        val serialized = remaining.joinToString(",")
        prefs.edit()
            .putString(remainingKey, serialized)
            .putInt(lastShownKey, lastShown)
            .apply()
    }
}

/**
 * Shuffle-bag algorithm for motivational lines.
 * Ensures every line is shown once before repeating, and prevents consecutive
 * repeats across bag reshuffle boundaries.
 */
class MotivationBag(
    private val store: BagStateStore,
    private val random: Random = SecureRandom(),
) {

    @Synchronized
    fun nextIndex(poolSize: Int): Int {
        if (poolSize <= 0) return -1
        if (poolSize == 1) {
            store.saveState(emptyList(), 0)
            return 0
        }

        val lastShown = store.loadLastShown()
        val remaining = store.loadRemaining()
            .filter { it in 0 until poolSize }
            .distinct()
            .toMutableList()

        if (remaining.isEmpty()) {
            val fresh = (0 until poolSize).toMutableList()
            for (i in fresh.size - 1 downTo 1) {
                val j = random.nextInt(i + 1)
                val tmp = fresh[i]
                fresh[i] = fresh[j]
                fresh[j] = tmp
            }
            if (fresh[0] == lastShown) {
                val swapIdx = 1 + random.nextInt(fresh.size - 1)
                val tmp = fresh[0]
                fresh[0] = fresh[swapIdx]
                fresh[swapIdx] = tmp
            }
            remaining.addAll(fresh)
        }

        val chosen = remaining.removeAt(0)
        store.saveState(remaining, chosen)
        return chosen
    }

    @Synchronized
    fun nextLine(lines: List<String>): String {
        if (lines.isEmpty()) return ""
        val idx = nextIndex(lines.size)
        return if (idx in lines.indices) lines[idx] else lines[0]
    }
}
