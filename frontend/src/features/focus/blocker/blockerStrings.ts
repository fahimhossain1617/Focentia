import type { AppCategory } from "./types";

export type BlockerLang = "en" | "bn";

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"] as const;

/** ISO weekday short names: index 1..7 */
export const ISO_DAY_SHORT_BN: Record<number, string> = {
  1: "সোম",
  2: "মঙ্গল",
  3: "বুধ",
  4: "বৃহঃ",
  5: "শুক্র",
  6: "শনি",
  7: "রবি",
};

export const ISO_DAY_SHORT_EN: Record<number, string> = {
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
  7: "Sun",
};

export function toBanglaDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatNumberByLang(value: number | string, lang: BlockerLang = "en"): string {
  return lang === "bn" ? toBanglaDigits(value) : String(value);
}

export function getIsoDayShort(isoDay: number, lang: BlockerLang = "en"): string {
  return lang === "bn" ? (ISO_DAY_SHORT_BN[isoDay] || "") : (ISO_DAY_SHORT_EN[isoDay] || "");
}

export function formatTimeBn(minutesFromMidnight: number): string {
  const safe = Math.max(0, Math.min(1439, Math.floor(minutesFromMidnight)));
  const h24 = Math.floor(safe / 60);
  const m = safe % 60;
  let period = "রাত";
  if (h24 >= 4 && h24 <= 11) period = "সকাল";
  else if (h24 >= 12 && h24 <= 15) period = "দুপুর";
  else if (h24 >= 16 && h24 <= 18) period = "বিকাল";

  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const hh = toBanglaDigits(h12);
  const mm = toBanglaDigits(String(m).padStart(2, "0"));
  return `${period} ${hh}:${mm}`;
}

export function formatTimeEn(minutesFromMidnight: number): string {
  const safe = Math.max(0, Math.min(1439, Math.floor(minutesFromMidnight)));
  const h24 = Math.floor(safe / 60);
  const m = safe % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

export function formatTimeByLang(minutesFromMidnight: number, lang: BlockerLang = "en"): string {
  return lang === "bn" ? formatTimeBn(minutesFromMidnight) : formatTimeEn(minutesFromMidnight);
}

export function formatDaysByLang(days: number[], lang: BlockerLang = "en"): string {
  const unique = Array.from(
    new Set(days.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))
  ).sort((a, b) => a - b);
  if (unique.length === 7 || unique.length === 0) {
    return lang === "bn" ? "প্রতিদিন" : "Every day";
  }
  const map = lang === "bn" ? ISO_DAY_SHORT_BN : ISO_DAY_SHORT_EN;
  return unique.map((d) => map[d] || "").filter(Boolean).join(", ");
}

export function formatDaysBn(days: number[]): string {
  return formatDaysByLang(days, "bn");
}

export function formatSchedulePreview(
  days: number[],
  startMin: number,
  endMin: number,
  lang: BlockerLang = "en"
): string {
  const dayText = formatDaysByLang(days, lang);
  const startText = formatTimeByLang(startMin, lang);
  const endText = formatTimeByLang(endMin, lang);
  const overnight = endMin <= startMin ? (lang === "bn" ? " (পরদিন)" : " (next day)") : "";
  return `${dayText} · ${startText} – ${endText}${overnight}`;
}

export function formatSchedulePreviewBn(
  days: number[],
  startMin: number,
  endMin: number
): string {
  return formatSchedulePreview(days, startMin, endMin, "bn");
}

export interface ScheduleQuickPreset {
  id: string;
  chipLabel: string;
  name: string;
  startMin: number;
  endMin: number;
  days: readonly number[];
}

export function getScheduleQuickPresets(lang: BlockerLang = "en"): readonly ScheduleQuickPreset[] {
  if (lang === "bn") {
    return [
      {
        id: "daytime",
        chipLabel: "সকাল ৭ – রাত ৯",
        name: "দিনের পড়াশোনা",
        startMin: 7 * 60,
        endMin: 21 * 60,
        days: [1, 2, 3, 4, 5, 6, 7],
      },
      {
        id: "school",
        chipLabel: "স্কুল/কলেজ টাইম",
        name: "স্কুল/কলেজ টাইম",
        startMin: 8 * 60,
        endMin: 15 * 60,
        days: [1, 2, 3, 4, 7],
      },
      {
        id: "night_study",
        chipLabel: "রাতের পড়া",
        name: "রাতের পড়া",
        startMin: 19 * 60,
        endMin: 23 * 60,
        days: [1, 2, 3, 4, 5, 6, 7],
      },
    ];
  }

  return [
    {
      id: "daytime",
      chipLabel: "7 AM – 9 PM",
      name: "Daytime Focus",
      startMin: 7 * 60,
      endMin: 21 * 60,
      days: [1, 2, 3, 4, 5, 6, 7],
    },
    {
      id: "school",
      chipLabel: "School / College",
      name: "School / College",
      startMin: 8 * 60,
      endMin: 15 * 60,
      days: [1, 2, 3, 4, 7],
    },
    {
      id: "night_study",
      chipLabel: "Evening Study",
      name: "Evening Study",
      startMin: 19 * 60,
      endMin: 23 * 60,
      days: [1, 2, 3, 4, 5, 6, 7],
    },
  ];
}

export const SCHEDULE_QUICK_PRESETS = getScheduleQuickPresets("en");

export function getPresetCategoryLabel(
  id: Exclude<AppCategory, "other">,
  lang: BlockerLang = "en"
): string {
  if (lang === "bn") {
    switch (id) {
      case "social":
        return "সোশ্যাল মিডিয়া";
      case "video":
        return "ভিডিও/রিলস";
      case "game":
        return "গেমস";
      case "browser":
        return "ব্রাউজার";
    }
  }
  switch (id) {
    case "social":
      return "Social Media";
    case "video":
      return "Video & Reels";
    case "game":
      return "Games";
    case "browser":
      return "Browsers";
  }
}

export interface BlockerStringsSet {
  pageTitle: string;
  pageSubtitle: string;
  backLabel: string;
  closeLabel: string;
  savedToast: string;

  webOnlyTitle: string;
  webOnlyDesc: string;

  masterTitle: string;
  statusOff: string;
  statusOnNoApps: string;
  statusHealthy: string;
  statusNeedPermission: string;
  statusEnableButton: string;
  watchdogBanner: string;

  whichAppsTitle: string;
  whichAppsEmpty: string;
  pickerTitle: string;
  pickerTabFocus: string;
  pickerTabAlways: string;
  pickerSearchPlaceholder: string;
  pickerSavePrefix: string;
  pickerLoading: string;
  pickerEmpty: string;
  pickerNoMatch: string;
  pickerError: string;
  pickerRetry: string;
  pickerSelectedSection: string;
  pickerAllSection: string;

  modeFocusTitle: string;
  modeFocusToggle: string;
  modeFocusDesc: string;
  modeFocusPickApps: string;

  modeScheduleTitle: string;
  modeScheduleEmpty: string;
  modeScheduleAdd: string;
  modeScheduleFocusAppsTag: string;

  modeAlwaysTitle: string;
  modeAlwaysDesc: string;
  modeAlwaysEmpty: string;
  modeAlwaysAdd: string;
  modeAlwaysRemoveAria: string;

  moreOptionsTitle: string;
  unblockBreakLabel: string;
  unblockBreakDesc: string;
  strictModeLabel: string;
  strictModeDesc: string;
  keepAliveTipsLink: string;

  setupTitle: string;
  setupSubtitle: string;
  setupDoneTitle: string;
  setupDoneSubtitle: string;
  setupLater: string;
  setupStep1Title: string;
  setupStep1BadgeRequired: string;
  setupStep1Button: string;
  setupStep1Disclosure: string;
  setupStep1DisclosureConfirm: string;
  setupStep1Cancel: string;
  setupRestrictedToggle: string;
  setupRestrictedBody: string;
  setupRestrictedButton: string;

  setupStep2Title: string;
  setupStep2BadgeRec: string;
  setupStep2Desc: string;
  setupStep2Button: string;

  setupStep3Title: string;
  setupStep3BadgeOpt: string;
  setupStep3Desc: string;
  setupStep3Button: string;

  keepAliveTitle: string;
  keepAliveSubtitle: string;
  keepAliveSteps: readonly string[];
  keepAliveBatteryBtn: string;
  keepAliveOemBtn: string;
  keepAliveClose: string;

  scheduleNewTitle: string;
  scheduleEditTitle: string;
  scheduleNameLabel: string;
  scheduleNamePlaceholder: string;
  scheduleStartLabel: string;
  scheduleEndLabel: string;
  scheduleDaysLabel: string;
  scheduleAppsLabel: string;
  scheduleAppsUseFocus: string;
  scheduleAppsCustom: string;
  schedulePickCustomApps: string;
  scheduleSave: string;
  scheduleDelete: string;
  scheduleCancel: string;
  scheduleErrorNoDay: string;
  scheduleDefaultLabel: string;

  focusChipEnableBlocker: string;
}

const BLOCKER_STRINGS_EN: BlockerStringsSet = {
  pageTitle: "Distraction Blocker",
  pageSubtitle: "Block distracting apps during focus sessions or scheduled hours",
  backLabel: "Go back",
  closeLabel: "Close",
  savedToast: "Saved",

  webOnlyTitle: "App Blocking is available on the Android app",
  webOnlyDesc:
    "Install the Focentia Android app to automatically block distracting apps during focus sessions and schedules.",

  masterTitle: "App Blocking",
  statusOff: "Off",
  statusOnNoApps: "On • No apps selected yet",
  statusHealthy: "Ready ✓",
  statusNeedPermission: "Permission needed to enable",
  statusEnableButton: "Enable",
  watchdogBanner: "App Blocker is paused — tap to fix",

  whichAppsTitle: "Which apps should be blocked?",
  whichAppsEmpty: "No apps selected yet — tap to choose",
  pickerTitle: "Choose Apps",
  pickerTabFocus: "Focus Apps",
  pickerTabAlways: "Always Block",
  pickerSearchPlaceholder: "Search apps...",
  pickerSavePrefix: "Save",
  pickerLoading: "Loading installed apps...",
  pickerEmpty: "No apps found.",
  pickerNoMatch: "No matching apps — try another name.",
  pickerError: "Couldn't load the app list.",
  pickerRetry: "Try Again",
  pickerSelectedSection: "Selected Apps",
  pickerAllSection: "All Apps",

  modeFocusTitle: "During Focus",
  modeFocusToggle: "Block when Focus starts",
  modeFocusDesc: "Selected apps stay blocked while your Focus timer or Stopwatch is running.",
  modeFocusPickApps: "Choose Apps",

  modeScheduleTitle: "Schedules",
  modeScheduleEmpty: "No schedules yet — add one to block apps automatically at set times.",
  modeScheduleAdd: "+ New Schedule",
  modeScheduleFocusAppsTag: "Focus apps",

  modeAlwaysTitle: "Always Block",
  modeAlwaysDesc: "These apps stay blocked 24/7, even when no focus session is running.",
  modeAlwaysEmpty: "No apps are in your Always Block list.",
  modeAlwaysAdd: "+ Add Apps",
  modeAlwaysRemoveAria: "Remove from list",

  moreOptionsTitle: "More Options",
  unblockBreakLabel: "Allow apps during breaks",
  unblockBreakDesc: "Temporarily allow Focus apps while you're on a Pomodoro break.",
  strictModeLabel: "Strict Mode — no bypass while blocked",
  strictModeDesc: "Disables ending focus from the block screen and sends you straight to Home.",
  keepAliveTipsLink: "Keep-alive tips",

  setupTitle: "Enable App Blocking",
  setupSubtitle: "Turn on Step 1 below and Focentia will start blocking distractions.",
  setupDoneTitle: "All Set! ✓",
  setupDoneSubtitle: "App Blocking is now active and protecting your focus.",
  setupLater: "Later",
  setupStep1Title: "Turn on App Blocking service",
  setupStep1BadgeRequired: "Required",
  setupStep1Button: "Enable",
  setupStep1Disclosure:
    "Focentia only checks which app is currently open. It never reads screen text, passwords, or messages.",
  setupStep1DisclosureConfirm: "Got it, enable now",
  setupStep1Cancel: "Cancel",
  setupRestrictedToggle: "Having trouble? Toggle greyed out?",
  setupRestrictedBody:
    "If the toggle is disabled: open Focentia App info → ⋮ (top right) → 'Allow restricted settings' → then turn it on again.",
  setupRestrictedButton: "Open App info",

  setupStep2Title: "Disable battery restrictions",
  setupStep2BadgeRec: "Recommended",
  setupStep2Desc: "Prevents Android from pausing the blocker in the background.",
  setupStep2Button: "Allow",

  setupStep3Title: "Notifications",
  setupStep3BadgeOpt: "Optional",
  setupStep3Desc: "Shows an active blocking status while you focus.",
  setupStep3Button: "Allow",

  keepAliveTitle: "Keep-alive tips",
  keepAliveSubtitle:
    "On Xiaomi, Oppo, Vivo, Realme, or Samsung phones, enable these settings so blocking stays reliable:",
  keepAliveSteps: [
    "1. Enable Autostart / Auto-launch for Focentia.",
    "2. Set Battery saver to 'No restrictions' or 'Unrestricted'.",
    "3. Lock Focentia in your Recents screen if your phone supports it.",
  ],
  keepAliveBatteryBtn: "Disable battery optimization",
  keepAliveOemBtn: "Open device Autostart / Battery settings",
  keepAliveClose: "Got it",

  scheduleNewTitle: "New Schedule",
  scheduleEditTitle: "Edit Schedule",
  scheduleNameLabel: "Schedule name (optional)",
  scheduleNamePlaceholder: "e.g., Morning Study",
  scheduleStartLabel: "Start time",
  scheduleEndLabel: "End time",
  scheduleDaysLabel: "Days of the week",
  scheduleAppsLabel: "Apps to block",
  scheduleAppsUseFocus: "Use Focus apps",
  scheduleAppsCustom: "Custom apps",
  schedulePickCustomApps: "Choose apps",
  scheduleSave: "Save",
  scheduleDelete: "Delete",
  scheduleCancel: "Cancel",
  scheduleErrorNoDay: "Please select at least one day.",
  scheduleDefaultLabel: "Schedule",

  focusChipEnableBlocker: "Enable Distraction Blocker ›",
};

const BLOCKER_STRINGS_BN: BlockerStringsSet = {
  pageTitle: "ডিস্ট্র্যাকশন ব্লকার",
  pageSubtitle: "ফোকাস বা নির্ধারিত সময়ে মনোযোগ নষ্ট করা অ্যাপ বন্ধ রাখো",
  backLabel: "ফিরে যাও",
  closeLabel: "বন্ধ করুন",
  savedToast: "সেভ হয়েছে",

  webOnlyTitle: "অ্যাপ ব্লকিং শুধু Android অ্যাপে কাজ করে",
  webOnlyDesc:
    "অন্য অ্যাপ ব্লক করতে Focentia-র Android অ্যাপ ইনস্টল করে ব্যবহার করো।",

  masterTitle: "অ্যাপ ব্লকিং",
  statusOff: "বন্ধ",
  statusOnNoApps: "চালু • এখনো কোনো অ্যাপ বাছাই করোনি",
  statusHealthy: "সব ঠিক আছে ✓",
  statusNeedPermission: "চালু করতে অনুমতি দরকার",
  statusEnableButton: "চালু করো",
  watchdogBanner: "ব্লকিং বন্ধ আছে — ঠিক করতে ট্যাপ করো",

  whichAppsTitle: "কোন অ্যাপ ব্লক করবে?",
  whichAppsEmpty: "কোনো অ্যাপ বাছাই করা হয়নি — ট্যাপ করে বাছাই করো",
  pickerTitle: "অ্যাপ বাছাই করো",
  pickerTabFocus: "ফোকাস অ্যাপ",
  pickerTabAlways: "সবসময় ব্লক",
  pickerSearchPlaceholder: "অ্যাপ খুঁজুন...",
  pickerSavePrefix: "সেভ করো",
  pickerLoading: "অ্যাপের তালিকা লোড হচ্ছে...",
  pickerEmpty: "কোনো অ্যাপ পাওয়া যায়নি।",
  pickerNoMatch: "খুঁজে পাওয়া যায়নি — অন্য নাম দিয়ে চেষ্টা করো।",
  pickerError: "অ্যাপের তালিকা আনা যায়নি।",
  pickerRetry: "আবার চেষ্টা করো",
  pickerSelectedSection: "বাছাই করা অ্যাপ",
  pickerAllSection: "সব অ্যাপ",

  modeFocusTitle: "ফোকাসের সময়",
  modeFocusToggle: "ফোকাস শুরু করলেই ব্লক হবে",
  modeFocusDesc: "ফোকাস বা স্টপওয়াচ চলাকালীন বাছাই করা অ্যাপ ব্লক থাকবে।",
  modeFocusPickApps: "অ্যাপ বাছাই",

  modeScheduleTitle: "শিডিউল",
  modeScheduleEmpty: "এখনো কোনো শিডিউল নেই — নির্দিষ্ট সময়ের জন্য যোগ করো।",
  modeScheduleAdd: "+ নতুন শিডিউল",
  modeScheduleFocusAppsTag: "ফোকাসের অ্যাপগুলোই",

  modeAlwaysTitle: "সবসময় ব্লক",
  modeAlwaysDesc: "এই অ্যাপগুলো ২৪/৭ ব্লক থাকবে, ফোকাস চালু না থাকলেও।",
  modeAlwaysEmpty: "কোনো অ্যাপ সবসময় ব্লকের তালিকায় নেই।",
  modeAlwaysAdd: "+ অ্যাপ যোগ করো",
  modeAlwaysRemoveAria: "তালিকা থেকে সরাও",

  moreOptionsTitle: "আরও অপশন",
  unblockBreakLabel: "ব্রেকের সময় অ্যাপ খুলতে দাও",
  unblockBreakDesc: "পমোডোরো ব্রেক চলাকালে ফোকাস অ্যাপগুলো সাময়িকভাবে খোলা যাবে।",
  strictModeLabel: "কড়া মোড (Strict) — ব্লকের সময় বাইপাস নেই",
  strictModeDesc: "ব্লক স্ক্রিন থেকে ফোকাস শেষ করা যাবে না এবং সরাসরি হোম স্ক্রিনে পাঠাবে।",
  keepAliveTipsLink: "Keep-alive টিপস",

  setupTitle: "ব্লকিং চালু করো",
  setupSubtitle: "নিচের ১ নম্বর ধাপটি চালু করলেই ব্লকিং কাজ শুরু করবে।",
  setupDoneTitle: "সব প্রস্তুত! ✓",
  setupDoneSubtitle: "অ্যাপ ব্লকিং এখন পুরোপুরি সক্রিয় আছে।",
  setupLater: "পরে",
  setupStep1Title: "অ্যাপ ব্লকিং চালু করুন",
  setupStep1BadgeRequired: "আবশ্যিক",
  setupStep1Button: "চালু করো",
  setupStep1Disclosure:
    "Focentia শুধু দেখে কোন অ্যাপ খোলা আছে। স্ক্রিনের লেখা, পাসওয়ার্ড বা মেসেজ কখনো পড়ে না।",
  setupStep1DisclosureConfirm: "বুঝেছি, চালু করি",
  setupStep1Cancel: "বাতিল",
  setupRestrictedToggle: "সমস্যা হচ্ছে? টগল ধূসর?",
  setupRestrictedBody:
    "টগল ধূসর হলে: Focentia App info খুলো → ⋮ (উপরে ডানে) → 'Restricted settings অনুমতি দাও' → আবার চালু করো",
  setupRestrictedButton: "App info খুলো",

  setupStep2Title: "ব্যাটারি সীমা বন্ধ করুন",
  setupStep2BadgeRec: "প্রস্তাবিত",
  setupStep2Desc: "ফোন বা ব্যাকগ্রাউন্ডে থাকলে যেন সিস্টেম ব্লকার বন্ধ না করে।",
  setupStep2Button: "অনুমতি দাও",

  setupStep3Title: "নোটিফিকেশন",
  setupStep3BadgeOpt: "ঐচ্ছিক",
  setupStep3Desc: "ফোকাস চলাকালীন স্ট্যাটাস দেখাতে সাহায্য করে।",
  setupStep3Button: "অনুমতি দাও",

  keepAliveTitle: "Keep-alive টিপস",
  keepAliveSubtitle:
    "Xiaomi, Oppo, Vivo, Realme বা Samsung ফোনে ব্যাকগ্রাউন্ড সার্ভিস সচল রাখতে নিচের সেটিংস চালু রাখো:",
  keepAliveSteps: [
    "১. অটো-স্টার্ট (Autostart / Auto-launch) অপশন চালু করো।",
    "২. ব্যাটারি সেভারে 'No restrictions' বা 'Unrestricted' নির্বাচন করো।",
    "৩. Recents স্ক্রিনে Focentia কার্ডে লক আইকন থাকলে লক করে রাখো।",
  ],
  keepAliveBatteryBtn: "ব্যাটারি অপটিমাইজেশন বন্ধ করো",
  keepAliveOemBtn: "ডিভাইস অটো-স্টার্ট / ব্যাটারি খুলো",
  keepAliveClose: "বুঝেছি",

  scheduleNewTitle: "নতুন শিডিউল",
  scheduleEditTitle: "শিডিউল পরিবর্তন",
  scheduleNameLabel: "শিডিউলের নাম (ঐচ্ছিক)",
  scheduleNamePlaceholder: "যেমন: সকালের পড়া",
  scheduleStartLabel: "শুরুর সময়",
  scheduleEndLabel: "শেষের সময়",
  scheduleDaysLabel: "সপ্তাহের দিন",
  scheduleAppsLabel: "কোন অ্যাপ ব্লক হবে",
  scheduleAppsUseFocus: "ফোকাসের অ্যাপগুলোই",
  scheduleAppsCustom: "আলাদা অ্যাপ বাছাই",
  schedulePickCustomApps: "অ্যাপ বাছাই করো",
  scheduleSave: "সেভ করো",
  scheduleDelete: "মুছে ফেলো",
  scheduleCancel: "বাতিল",
  scheduleErrorNoDay: "অন্তত একটি দিন বাছাই করো।",
  scheduleDefaultLabel: "শিডিউল",

  focusChipEnableBlocker: "ডিস্ট্র্যাকশন ব্লক চালু করো ›",
};

export function getBlockerStrings(lang: BlockerLang = "en"): BlockerStringsSet {
  return lang === "bn" ? BLOCKER_STRINGS_BN : BLOCKER_STRINGS_EN;
}

/** Backwards-compatible default export (English default) */
export const BLOCKER_STRINGS = BLOCKER_STRINGS_EN;

export function formatFocusChipBlocked(count: number, lang: BlockerLang = "en"): string {
  if (lang === "bn") {
    return `${toBanglaDigits(count)}টি অ্যাপ ব্লক`;
  }
  return count === 1 ? "1 app blocked" : `${count} apps blocked`;
}

export function formatHeroActiveSummary(count: number, lang: BlockerLang = "en"): string {
  const s = getBlockerStrings(lang);
  if (count <= 0) return s.statusOnNoApps;
  if (lang === "bn") {
    return `চালু • ${toBanglaDigits(count)}টি অ্যাপ ব্লক হচ্ছে`;
  }
  return count === 1 ? "On • 1 app being blocked" : `On • ${count} apps being blocked`;
}

export function formatSelectedAppsCount(count: number, lang: BlockerLang = "en"): string {
  if (lang === "bn") return `${toBanglaDigits(count)}টি অ্যাপ বাছাই করা`;
  return count === 1 ? "1 app selected" : `${count} apps selected`;
}

export function formatAppsCountShort(count: number, lang: BlockerLang = "en"): string {
  if (lang === "bn") return `${toBanglaDigits(count)}টি অ্যাপ`;
  return count === 1 ? "1 app" : `${count} apps`;
}

export function formatItemCountShort(count: number, lang: BlockerLang = "en"): string {
  if (lang === "bn") return `${toBanglaDigits(count)}টি`;
  return String(count);
}
