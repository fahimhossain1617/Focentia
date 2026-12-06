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
      backgroundColor: "#090c19",
      androidSplashResourceName: "splash",
      androidScaleType: "CENTER_CROP",
      showSpinner: false,
    },
    StatusBar: {
      overlaysWebView: false,
      style: "DARK",
      backgroundColor: "#090c19",
    },
    Keyboard: {
      resize: "body" as unknown as KeyboardResize,
      resizeOnFullScreen: true,
    },
    LocalNotifications: {
      iconColor: "#3B82F6",
    },
  },
};

export default config;
