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
      backgroundColor: "#F3F7FC",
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
      iconColor: "#3B82F6",
    },
  },
};

export default config;
