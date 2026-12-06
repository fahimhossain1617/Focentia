export interface SocialPresetApp {
  packageName: string;
  label: string;
}

/**
 * Curated list of distracting social media / video apps for the one-tap preset.
 *
 * Intentionally excludes WhatsApp (`com.whatsapp`) and Telegram (`org.telegram.messenger`)
 * because many students rely on them for study groups; users can still select them manually.
 */
export const SOCIAL_MEDIA_PRESETS: readonly SocialPresetApp[] = [
  { packageName: "com.facebook.katana", label: "Facebook" },
  { packageName: "com.facebook.lite", label: "Facebook Lite" },
  { packageName: "com.facebook.orca", label: "Messenger" },
  { packageName: "com.facebook.mlite", label: "Messenger Lite" },
  { packageName: "com.instagram.android", label: "Instagram" },
  { packageName: "com.zhiliaoapp.musically", label: "TikTok" },
  // Regional package variant for TikTok in South/Southeast Asia
  { packageName: "com.ss.android.ugc.trill", label: "TikTok" },
  { packageName: "com.google.android.youtube", label: "YouTube" },
  { packageName: "com.snapchat.android", label: "Snapchat" },
  { packageName: "com.twitter.android", label: "X (Twitter)" },
  { packageName: "com.reddit.frontpage", label: "Reddit" },
  { packageName: "com.pinterest", label: "Pinterest" },
  { packageName: "com.discord", label: "Discord" },
  { packageName: "com.linkedin.android", label: "LinkedIn" },
  { packageName: "tv.twitch.android.app", label: "Twitch" },
  // Likee uses `video.like` on some older builds and `com.likee.android` on newer ones
  { packageName: "com.likee.android", label: "Likee" },
] as const;

export const SOCIAL_PRESET_PACKAGE_SET: ReadonlySet<string> = new Set(
  SOCIAL_MEDIA_PRESETS.map((item) => item.packageName)
);
