import type { AppCategory } from "./types";

export interface BlockerPresetCategory {
  id: Exclude<AppCategory, "other">;
  label: string;
  packages: ReadonlySet<string>;
}

export const SOCIAL_PACKAGES = new Set<string>([
  "com.facebook.katana",
  "com.facebook.lite",
  "com.facebook.orca",
  "com.facebook.mlite",
  "com.instagram.android",
  "com.instagram.lite",
  "com.instagram.barcelona",
  "com.zhiliaoapp.musically",
  "com.ss.android.ugc.trill",
  "com.zhiliaoapp.musically.go",
  "com.whatsapp",
  "com.whatsapp.w4b",
  "com.snapchat.android",
  "com.twitter.android",
  "com.twitter.android.lite",
  "com.reddit.frontpage",
  "org.telegram.messenger",
  "org.telegram.messenger.web",
  "org.thunderdog.challegram",
  "com.pinterest",
  "com.discord",
  "com.linkedin.android",
  "com.imo.android.imoim",
  "com.viber.voip",
  "jp.naver.line.android",
  "com.likee.android",
  "video.like",
]);

export const VIDEO_PACKAGES = new Set<string>([
  "com.google.android.youtube",
  "com.google.android.apps.youtube.kids",
  "com.google.android.apps.youtube.music",
  "com.vanced.android.youtube",
  "app.revanced.android.youtube",
  "app.rvx.android.youtube",
  "com.netflix.mediaclient",
  "com.amazon.avod.thirdpartyclient",
  "in.startv.hotstar",
  "com.bongo.bongobd",
  "com.chorki.android",
  "com.hoichoi.android",
  "tv.twitch.android.app",
  "com.zhiliaoapp.musically",
  "com.ss.android.ugc.trill",
  "com.zhiliaoapp.musically.go",
  "com.instagram.android",
]);

export const GAME_PACKAGES = new Set<string>([
  "com.dts.freefireth",
  "com.dts.freefiremax",
  "com.tencent.ig",
  "com.pubg.imobile",
  "com.pubg.krmobile",
  "com.supercell.clashofclans",
  "com.supercell.clashroyale",
  "com.supercell.brawlstars",
  "com.mobile.legends",
  "com.activision.callofduty.shooter",
  "com.roblox.client",
  "com.mojang.minecraftpe",
  "com.kiloo.subwaysurf",
  "com.imangi.templerun2",
  "com.ludo.king",
  "com.king.candycrushsaga",
]);

export const BROWSER_PACKAGES = new Set<string>([
  "com.android.chrome",
  "com.chrome.beta",
  "org.mozilla.firefox",
  "org.mozilla.fenix",
  "com.microsoft.emmx",
  "com.opera.browser",
  "com.opera.mini.native",
  "com.brave.browser",
  "com.duckduckgo.mobile.android",
  "com.sec.android.app.sbrowser",
  "com.UCMobile.intl",
  "com.mi.globalbrowser",
  "com.kiwibrowser.browser",
]);

export const PRESET_CATEGORIES: readonly BlockerPresetCategory[] = [
  { id: "social", label: "সোশ্যাল মিডিয়া", packages: SOCIAL_PACKAGES },
  { id: "video", label: "ভিডিও/রিলস", packages: VIDEO_PACKAGES },
  { id: "game", label: "গেমস", packages: GAME_PACKAGES },
  { id: "browser", label: "ব্রাউজার", packages: BROWSER_PACKAGES },
];
