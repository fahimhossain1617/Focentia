package com.focentia.app;

import android.Manifest;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.GeolocationPermissions;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.appcompat.app.AppCompatDelegate;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsAnimationCompat;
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

    public static final String APP_THEME_PREFS = "focentia_app_prefs";
    public static final String APP_THEME_KEY = "app_theme";
    public static final int COLOR_LIGHT_BG = Color.parseColor("#F3F6FB");
    public static final int COLOR_DARK_BG = Color.parseColor("#0A0E1A");
    private volatile int lastSafeTopDp = 0;
    private volatile int lastSafeBottomDp = 0;

    private void pushSafeInsetsToWebView(WebView webView) {
        if (webView == null) return;
        int topDp = lastSafeTopDp;
        int bottomDp = lastSafeBottomDp;
        String js = "try{var r=document.documentElement.style;" +
            "r.setProperty('--ff-safe-top','" + topDp + "px');" +
            "r.setProperty('--ff-safe-bottom','" + bottomDp + "px');" +
            "}catch(e){}";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Apply persisted in-app theme BEFORE super.onCreate so splash & window match (default: light)
        SharedPreferences themePrefs = getSharedPreferences(APP_THEME_PREFS, Context.MODE_PRIVATE);
        String savedTheme = themePrefs.getString(APP_THEME_KEY, "light");
        boolean isDarkTheme = "dark".equals(savedTheme);
        int bgColor = isDarkTheme ? COLOR_DARK_BG : COLOR_LIGHT_BG;
        AppCompatDelegate.setDefaultNightMode(
            isDarkTheme ? AppCompatDelegate.MODE_NIGHT_YES : AppCompatDelegate.MODE_NIGHT_NO
        );
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                UiModeManager uiModeManager = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
                if (uiModeManager != null) {
                    uiModeManager.setApplicationNightMode(
                        isDarkTheme ? UiModeManager.MODE_NIGHT_YES : UiModeManager.MODE_NIGHT_NO
                    );
                }
            } catch (Throwable ignored) {
            }
        }
        if (getWindow() != null) {
            getWindow().setBackgroundDrawable(new ColorDrawable(bgColor));
            getWindow().setNavigationBarColor(bgColor);
            // Single keyboard resizer: WindowInsetsCompat.Type.ime() + WindowInsetsAnimationCompat
            // below resize the WebView cleanly in one motion across Android 10–16.
            getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING);
        }

        // Reconcile pending OTA / native upgrade state BEFORE Capacitor Bridge reads serverBasePath
        OtaUpdateManager.INSTANCE.reconcileBeforeBridgeCreate(this);
        ApkUpdateInstaller.INSTANCE.cleanupInstalledOrStaleApks(this);
        // Register local plugins before BridgeActivity.onCreate
        registerPlugin(FocentiaNativePlugin.class);
        registerPlugin(MediaNotchPlugin.class);
        registerPlugin(SocialTimePlugin.class);
        super.onCreate(savedInstanceState);
        if (getWindow() != null && getWindow().getDecorView() != null) {
            getWindow().getDecorView().setBackgroundColor(bgColor);
            getWindow().setNavigationBarColor(bgColor);
        }
        handleNotchRouteIntent(getIntent());

        // Arm 10-second rollback watchdog if booting into a newly applied OTA bundle
        OtaUpdateManager.INSTANCE.armBootWatchdogIfPending(this, this.bridge);

        // Configure WebView ergonomics (disable overscroll glow, allow ambient audio playback)
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.setBackgroundColor(bgColor);
            if (webView.getParent() instanceof View) {
                ((View) webView.getParent()).setBackgroundColor(bgColor);
            }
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
                    if (newProgress >= 90) {
                        pushSafeInsetsToWebView(view);
                    }
                }
            });

            final boolean[] imeAnimating = new boolean[] { false };
            ViewCompat.setOnApplyWindowInsetsListener(webView, (v, insets) -> {
                Insets bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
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
                lastSafeTopDp = topDp;
                lastSafeBottomDp = bottomDp;
                pushSafeInsetsToWebView(webView);

                // Apply IME bottom margin when not mid-animation (animation callback drives frame-by-frame)
                if (!imeAnimating[0] && v.getLayoutParams() instanceof ViewGroup.MarginLayoutParams) {
                    ViewGroup.MarginLayoutParams mlp = (ViewGroup.MarginLayoutParams) v.getLayoutParams();
                    int targetBottom = Math.max(0, ime.bottom);
                    if (mlp.bottomMargin != targetBottom) {
                        mlp.bottomMargin = targetBottom;
                        v.setLayoutParams(mlp);
                    }
                }
                return insets;
            });

            ViewCompat.setWindowInsetsAnimationCallback(
                webView,
                new WindowInsetsAnimationCompat.Callback(WindowInsetsAnimationCompat.Callback.DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
                    @Override
                    public void onPrepare(WindowInsetsAnimationCompat animation) {
                        if ((animation.getTypeMask() & WindowInsetsCompat.Type.ime()) != 0) {
                            imeAnimating[0] = true;
                        }
                    }

                    @Override
                    public WindowInsetsCompat onProgress(
                        WindowInsetsCompat insets,
                        java.util.List<WindowInsetsAnimationCompat> runningAnimations
                    ) {
                        Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                        if (webView.getLayoutParams() instanceof ViewGroup.MarginLayoutParams) {
                            ViewGroup.MarginLayoutParams mlp = (ViewGroup.MarginLayoutParams) webView.getLayoutParams();
                            int targetBottom = Math.max(0, ime.bottom);
                            if (mlp.bottomMargin != targetBottom) {
                                mlp.bottomMargin = targetBottom;
                                webView.setLayoutParams(mlp);
                            }
                        }
                        return insets;
                    }

                    @Override
                    public void onEnd(WindowInsetsAnimationCompat animation) {
                        if ((animation.getTypeMask() & WindowInsetsCompat.Type.ime()) != 0) {
                            imeAnimating[0] = false;
                            ViewCompat.requestApplyInsets(webView);
                        }
                    }
                }
            );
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
