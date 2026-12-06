package com.focentia.app;

import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Register local FocentiaNative plugin before BridgeActivity.onCreate
        registerPlugin(FocentiaNativePlugin.class);
        super.onCreate(savedInstanceState);

        // Configure WebView ergonomics (disable overscroll glow, allow ambient audio playback)
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
            WebSettings settings = webView.getSettings();
            if (settings != null) {
                settings.setMediaPlaybackRequiresUserGesture(false);
            }
        }
    }
}
