import type { CapacitorConfig } from "@capacitor/cli";
import type { KeyboardResize } from "@capacitor/keyboard";

const config: CapacitorConfig = {
  appId: "com.focentia.app",
  appName: "Focentia",
  webDir: "out",
  server: {
    androidScheme: "https",
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: "#F3F6FB",
      androidSplashResourceName: "splash",
      androidScaleType: "CENTER_CROP",
      showSpinner: false,
    },
    SystemBars: {
      insetsHandling: "css",
      style: "LIGHT",
      initialViewportFitValueHint: "cover",
    },
    StatusBar: {
      overlaysWebView: true,
      style: "LIGHT",
    },
    Keyboard: {
      resize: "body" as unknown as KeyboardResize,
    },
    LocalNotifications: {
      smallIcon: "ic_stat_focentia",
      iconColor: "#223A5E",
    },
  },
};

export default config;
