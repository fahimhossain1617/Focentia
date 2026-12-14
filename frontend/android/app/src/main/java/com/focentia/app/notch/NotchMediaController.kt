package com.focentia.app.notch

import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import com.focentia.app.blocker.InstalledAppsProvider

data class LiveNotchMedia(
    val state: NotchMediaState,
    val artwork: Bitmap?,
    val appIcon: Drawable?,
)

/**
 * Event-driven MediaSessionManager listener with zero polling.
 * Keeps all media metadata and artwork strictly in memory (never written to disk, logs, or network).
 */
class NotchMediaController(
    private val context: Context,
    private val onMediaUpdated: (LiveNotchMedia?) -> Unit,
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val mediaSessionManager =
        context.getSystemService(Context.MEDIA_SESSION_SERVICE) as? MediaSessionManager
    private val listenerComponent =
        ComponentName(context, MediaSessionListenerService::class.java)

    private val trackedControllers = mutableMapOf<String, ControllerEntry>()
    private var isListening = false
    private var pauseExpiryRunnable: Runnable? = null

    private data class ControllerEntry(
        val controller: MediaController,
        val callback: MediaController.Callback,
        var state: NotchMediaState,
        var artwork: Bitmap?,
        var appIcon: Drawable?,
    )

    private val sessionsChangedListener =
        MediaSessionManager.OnActiveSessionsChangedListener { controllers ->
            mainHandler.post {
                syncControllers(controllers ?: emptyList())
            }
        }

    fun start() {
        if (isListening) return
        if (!NotchPermissionsHelper.hasNotificationListenerPermission(context)) {
            onMediaUpdated(null)
            return
        }
        val msm = mediaSessionManager ?: return
        try {
            msm.addOnActiveSessionsChangedListener(sessionsChangedListener, listenerComponent, mainHandler)
            isListening = true
            val current = msm.getActiveSessions(listenerComponent)
            syncControllers(current)
        } catch (_: SecurityException) {
            isListening = false
            onMediaUpdated(null)
        } catch (_: Throwable) {
            isListening = false
        }
    }

    fun stop() {
        pauseExpiryRunnable?.let { mainHandler.removeCallbacks(it) }
        pauseExpiryRunnable = null
        if (isListening) {
            try {
                mediaSessionManager?.removeOnActiveSessionsChangedListener(sessionsChangedListener)
            } catch (_: Throwable) {
            }
            isListening = false
        }
        for (entry in trackedControllers.values) {
            try {
                entry.controller.unregisterCallback(entry.callback)
            } catch (_: Throwable) {
            }
        }
        trackedControllers.clear()
        onMediaUpdated(null)
    }

    fun playPause() {
        val target = selectActiveController() ?: return
        val tc = target.controller.transportControls
        if (target.state.isPlaying) {
            tc.pause()
        } else {
            tc.play()
        }
    }

    fun skipPrevious() {
        val target = selectActiveController() ?: return
        if (target.state.canPrev) {
            target.controller.transportControls.skipToPrevious()
        }
    }

    fun skipNext() {
        val target = selectActiveController() ?: return
        if (target.state.canNext) {
            target.controller.transportControls.skipToNext()
        }
    }

    private fun selectActiveController(): ControllerEntry? {
        val now = System.currentTimeMillis()
        val chosen = NotchMusicTimeoutPolicy.selectPreferredSession(
            trackedControllers.values.map { it.state },
            now
        ) ?: return null
        return trackedControllers.values.firstOrNull {
            it.state.packageName == chosen.packageName && it.state.lastUpdatedWallMs == chosen.lastUpdatedWallMs
        }
    }

    private fun syncControllers(controllers: List<MediaController>) {
        val incomingTokens = controllers.map { it.sessionToken.toString() }.toSet()
        val removed = trackedControllers.keys.filter { it !in incomingTokens }
        for (key in removed) {
            trackedControllers.remove(key)?.let { entry ->
                try {
                    entry.controller.unregisterCallback(entry.callback)
                } catch (_: Throwable) {
                }
            }
        }

        for (ctrl in controllers) {
            if (ctrl.packageName == context.packageName) continue
            val tokenKey = ctrl.sessionToken.toString()
            if (trackedControllers.containsKey(tokenKey)) continue

            val initialNow = System.currentTimeMillis()
            val entry = buildControllerEntry(ctrl, initialNow)
            trackedControllers[tokenKey] = entry
            ctrl.registerCallback(entry.callback, mainHandler)
        }

        emitCurrentPreferred()
    }

    private fun buildControllerEntry(ctrl: MediaController, nowMs: Long): ControllerEntry {
        lateinit var entry: ControllerEntry
        val cb = object : MediaController.Callback() {
            override fun onPlaybackStateChanged(state: PlaybackState?) {
                updateEntryFromController(entry, System.currentTimeMillis())
                emitCurrentPreferred()
            }

            override fun onMetadataChanged(metadata: MediaMetadata?) {
                updateEntryFromController(entry, System.currentTimeMillis())
                emitCurrentPreferred()
            }

            override fun onSessionDestroyed() {
                trackedControllers.remove(ctrl.sessionToken.toString())
                emitCurrentPreferred()
            }
        }

        entry = ControllerEntry(
            controller = ctrl,
            callback = cb,
            state = NotchMediaState(),
            artwork = null,
            appIcon = safeAppIcon(ctrl.packageName),
        )
        updateEntryFromController(entry, nowMs)
        return entry
    }

    private fun updateEntryFromController(entry: ControllerEntry, nowMs: Long) {
        val ctrl = entry.controller
        val pb = ctrl.playbackState
        val meta = ctrl.metadata
        val pbState = pb?.state ?: PlaybackState.STATE_NONE

        val isStoppedOrDead = pb == null ||
            pbState == PlaybackState.STATE_NONE ||
            pbState == PlaybackState.STATE_STOPPED ||
            pbState == PlaybackState.STATE_ERROR
        val isPlaying = pbState == PlaybackState.STATE_PLAYING ||
            pbState == PlaybackState.STATE_BUFFERING

        val prevPausedSince = entry.state.pausedSinceWallMs
        val pausedSince = when {
            isStoppedOrDead -> 0L
            isPlaying -> 0L
            prevPausedSince > 0L -> prevPausedSince
            else -> nowMs
        }

        val title = meta?.getString(MediaMetadata.METADATA_KEY_TITLE)?.trim().orEmpty()
            .ifEmpty { meta?.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE)?.trim().orEmpty() }
            .ifEmpty { InstalledAppsProvider.getAppLabel(context.packageManager, ctrl.packageName) }
        val artist = meta?.getString(MediaMetadata.METADATA_KEY_ARTIST)?.trim().orEmpty()
            .ifEmpty { meta?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)?.trim().orEmpty() }

        val rawArt = meta?.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)
            ?: meta?.getBitmap(MediaMetadata.METADATA_KEY_ART)
        entry.artwork = downscaleArtwork(rawArt)

        val actions = pb?.actions ?: 0L
        val canPrev = (actions and PlaybackState.ACTION_SKIP_TO_PREVIOUS) != 0L
        val canNext = (actions and PlaybackState.ACTION_SKIP_TO_NEXT) != 0L
        val canPlayPause = (actions and (PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE)) != 0L

        entry.state = NotchMediaState(
            active = !isStoppedOrDead,
            isPlaying = isPlaying,
            title = title,
            artist = artist,
            packageName = ctrl.packageName,
            appName = InstalledAppsProvider.getAppLabel(context.packageManager, ctrl.packageName),
            canPrev = canPrev,
            canPlayPause = canPlayPause,
            canNext = canNext,
            pausedSinceWallMs = pausedSince,
            lastUpdatedWallMs = nowMs,
        )
    }

    private fun emitCurrentPreferred() {
        pauseExpiryRunnable?.let { mainHandler.removeCallbacks(it) }
        pauseExpiryRunnable = null

        val now = System.currentTimeMillis()
        val chosenState = NotchMusicTimeoutPolicy.selectPreferredSession(
            trackedControllers.values.map { it.state },
            now
        )

        if (chosenState == null) {
            onMediaUpdated(null)
            return
        }

        val entry = trackedControllers.values.firstOrNull {
            it.state.packageName == chosenState.packageName &&
                it.state.lastUpdatedWallMs == chosenState.lastUpdatedWallMs
        }

        if (entry == null) {
            onMediaUpdated(null)
            return
        }

        if (!chosenState.isPlaying) {
            val remMs = NotchMusicTimeoutPolicy.remainingPauseHoldMs(chosenState, now)
            if (remMs > 0L) {
                val r = Runnable { emitCurrentPreferred() }
                pauseExpiryRunnable = r
                mainHandler.postDelayed(r, remMs + 50L)
            }
        }

        onMediaUpdated(LiveNotchMedia(entry.state, entry.artwork, entry.appIcon))
    }

    private fun safeAppIcon(pkg: String): Drawable? {
        return try {
            context.packageManager.getApplicationIcon(pkg)
        } catch (_: Throwable) {
            null
        }
    }

    private fun downscaleArtwork(bmp: Bitmap?): Bitmap? {
        if (bmp == null || bmp.isRecycled) return null
        val maxPx = 160
        if (bmp.width <= maxPx && bmp.height <= maxPx) return bmp
        return try {
            val scale = minOf(maxPx.toFloat() / bmp.width, maxPx.toFloat() / bmp.height)
            val w = (bmp.width * scale).toInt().coerceAtLeast(1)
            val h = (bmp.height * scale).toInt().coerceAtLeast(1)
            Bitmap.createScaledBitmap(bmp, w, h, true)
        } catch (_: Throwable) {
            null
        }
    }
}
