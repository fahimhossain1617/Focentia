package com.focentia.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.webkit.ConsoleMessage;
import android.webkit.GeolocationPermissions;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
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
import java.util.List;

public class MainActivity extends BridgeActivity {
    private static final String VOICE_LOG_TAG = "FocentiaWebViewVoice";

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
            WebChromeClient existingClient = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? webView.getWebChromeClient()
                : null;
            final WebChromeClient delegateClient = existingClient != null
                ? existingClient
                : new BridgeWebChromeClient(this.bridge);

            webView.setWebChromeClient(new WebChromeClient() {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    if (request == null) {
                        return;
                    }
                    runOnUiThread(() -> {
                        if (isFinishing() || isDestroyed()) {
                            return;
                        }
                        String[] resources = request.getResources();
                        List<String> resourceList = resources != null
                            ? Arrays.asList(resources)
                            : java.util.Collections.emptyList();
                        boolean requestsAudio = resourceList.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
                        boolean requestsVideo = resourceList.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
                        boolean audioGranted = ContextCompat.checkSelfPermission(
                            MainActivity.this,
                            Manifest.permission.RECORD_AUDIO
                        ) == PackageManager.PERMISSION_GRANTED;

                        if (requestsAudio && audioGranted) {
                            boolean cameraGranted = !requestsVideo || ContextCompat.checkSelfPermission(
                                MainActivity.this,
                                Manifest.permission.CAMERA
                            ) == PackageManager.PERMISSION_GRANTED;
                            if (cameraGranted) {
                                try {
                                    request.grant(resources);
                                    Log.d(VOICE_LOG_TAG, "Granted WebView audio capture permission (" + resourceList + ")");
                                } catch (IllegalStateException e) {
                                    Log.w(VOICE_LOG_TAG, "Stale WebView PermissionRequest on grant: " + e.getMessage());
                                }
                                return;
                            }
                            Log.d(VOICE_LOG_TAG, "Audio+video requested without CAMERA grant; delegating to BridgeWebChromeClient");
                        } else if (requestsAudio) {
                            Log.w(VOICE_LOG_TAG, "OS RECORD_AUDIO not granted during WebView request; delegating");
                        }

                        try {
                            delegateClient.onPermissionRequest(request);
                        } catch (IllegalStateException e) {
                            Log.w(VOICE_LOG_TAG, "Delegate onPermissionRequest failed: " + e.getMessage());
                        }
                    });
                }

                @Override
                public void onPermissionRequestCanceled(PermissionRequest request) {
                    delegateClient.onPermissionRequestCanceled(request);
                }

                @Override
                public void onShowCustomView(View view, CustomViewCallback callback) {
                    delegateClient.onShowCustomView(view, callback);
                }

                @Override
                public void onHideCustomView() {
                    delegateClient.onHideCustomView();
                }

                @Override
                public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                    return delegateClient.onJsAlert(view, url, message, result);
                }

                @Override
                public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                    return delegateClient.onJsConfirm(view, url, message, result);
                }

                @Override
                public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, JsPromptResult result) {
                    return delegateClient.onJsPrompt(view, url, message, defaultValue, result);
                }

                @Override
                public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                    delegateClient.onGeolocationPermissionsShowPrompt(origin, callback);
                }

                @Override
                public void onGeolocationPermissionsHidePrompt() {
                    delegateClient.onGeolocationPermissionsHidePrompt();
                }

                @Override
                public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                    return delegateClient.onShowFileChooser(view, filePathCallback, fileChooserParams);
                }

                @Override
                public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                    return delegateClient.onConsoleMessage(consoleMessage);
                }

                @Override
                public void onProgressChanged(WebView view, int newProgress) {
                    delegateClient.onProgressChanged(view, newProgress);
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
