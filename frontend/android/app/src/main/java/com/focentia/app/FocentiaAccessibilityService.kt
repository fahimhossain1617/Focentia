package com.focentia.app

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent

/**
 * FocentiaAccessibilityService
 *
 * Empty placeholder AccessibilityService declared up front in AndroidManifest.xml.
 * Will be implemented in a future release for Focus Mode distraction detection
 * and short-form video (Reels/Shorts) scroll counting when explicitly enabled
 * by the user in Android Accessibility Settings.
 */
class FocentiaAccessibilityService : AccessibilityService() {

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Placeholder: no-op until Focus Mode / Reels counter logic is implemented
    }

    override fun onInterrupt() {
        // Placeholder: no-op
    }
}
