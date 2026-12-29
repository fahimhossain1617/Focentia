package com.focentia.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.view.View;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.focentia.app.notch.MediaNotchPlugin;
import com.focentia.app.notch.NotchEventBridge;
import com.focentia.app.notch.NotchStore;
import com.focentia.app.ota.ApkUpdateInstaller;
import com.focentia.app.ota.OtaUpdateManager;
import com.focentia.app.usage.SocialTimePlugin;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.Arrays;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Reconcile pending OTA / native upgrade state BEFORE Capacitor Bridge reads serverBasePath
        OtaUpdateManager.INSTANCE.reconcileBeforeBridgeCreate(this);
        ApkUpdateInstaller.INSTANCE.cleanupInstalledOrStaleApks(this);
        // Register local plugins before BridgeActivity.onCreate
        registerPlugin(FocentiaNativePlugin.class);
        registerPlugin(MediaNotchPlugin.class);
        registerPlugin(SocialTimePlugin.class);
        super.onCreate(savedInstanceState);
        handleNotchRouteIntent(getIntent());

        // Arm 10-second rollback watchdog if booting into a newly applied OTA bundle
        OtaUpdateManager.INSTANCE.armBootWatchdogIfPending(this, this.bridge);

        // Configure WebView ergonomics (disable overscroll glow, allow ambient audio playback)
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
            WebSettings settings = webView.getSettings();
            if (settings != null) {
                settings.setMediaPlaybackRequiresUserGesture(false);
            }
            webView.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    if (request == null) {
                        super.onPermissionRequest(null);
                        return;
                    }
                    String[] resources = request.getResources();
                    boolean requestsAudio = resources != null
                        && Arrays.asList(resources).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
                    boolean requestsVideo = resources != null
                        && Arrays.asList(resources).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
                    if (requestsAudio && !requestsVideo
                        && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                            == PackageManager.PERMISSION_GRANTED) {
                        runOnUiThread(() -> request.grant(resources));
                        return;
                    }
                    super.onPermissionRequest(request);
                }
            });

            ViewCompat.setOnApplyWindowInsetsListener(webView, (v, insets) -> {
                Insets bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                int topPx = bars.top;
                if (topPx <= 0) {
                    Insets ignoring = insets.getInsetsIgnoringVisibility(
                        WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.displayCutout()
                    );
                    topPx = ignoring.top;
                }
                if (topPx <= 0 && !getWindow().getDecorView().getFitsSystemWindows()) {
                    int resId = getResources().getIdentifier("status_bar_height", "dimen", "android");
                    if (resId > 0) {
                        topPx = getResources().getDimensionPixelSize(resId);
                    }
                }
                float density = getResources().getDisplayMetrics().density;
                if (density <= 0f) density = 1f;
                int topDp = Math.round(topPx / density);
                int bottomDp = Math.round(bars.bottom / density);
                String js = "try{var r=document.documentElement.style;" +
                    "r.setProperty('--ff-safe-top','" + topDp + "px');" +
                    "r.setProperty('--ff-safe-bottom','" + bottomDp + "px');" +
                    "}catch(e){}";
                webView.post(() -> webView.evaluateJavascript(js, null));
                return insets;
            });
            ViewCompat.requestApplyInsets(webView);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (this.bridge != null && this.bridge.getWebView() != null) {
            ViewCompat.requestApplyInsets(this.bridge.getWebView());
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNotchRouteIntent(intent);
    }

    private void handleNotchRouteIntent(Intent intent) {
        if (intent == null) return;
        String route = intent.getStringExtra("notch_route");
        if (route != null && !route.trim().isEmpty()) {
            String trimmed = route.trim();
            new NotchStore(this).setPendingRoute(trimmed);
            NotchEventBridge.INSTANCE.notifyRouteRequested(trimmed);
            intent.removeExtra("notch_route");
        }
    }
}
