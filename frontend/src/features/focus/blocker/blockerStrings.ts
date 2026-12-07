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

export function toBanglaDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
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

export function formatDaysBn(days: number[]): string {
  const unique = Array.from(
    new Set(days.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))
  ).sort((a, b) => a - b);
  if (unique.length === 7 || unique.length === 0) return "প্রতিদিন";
  return unique.map((d) => ISO_DAY_SHORT_BN[d] || "").filter(Boolean).join(", ");
}

export function formatSchedulePreviewBn(
  days: number[],
  startMin: number,
  endMin: number
): string {
  const dayText = formatDaysBn(days);
  const startText = formatTimeBn(startMin);
  const endText = formatTimeBn(endMin);
  const overnight = endMin <= startMin ? " (পরদিন)" : "";
  return `${dayText} ${startText} – ${endText}${overnight}`;
}

export const SCHEDULE_QUICK_PRESETS = [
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
] as const;

export const BLOCKER_STRINGS = {
  pageTitle: "ডিস্ট্র্যাকশন ব্লকার",
  pageSubtitle: "ফোকাস বা নির্ধারিত সময়ে মনোযোগ নষ্ট করা অ্যাপ বন্ধ রাখো",
  backLabel: "ফিরে যাও",
  savedToast: "সেভ হয়েছে",

  // Web-only state
  webOnlyTitle: "অ্যাপ ব্লকিং শুধু Android অ্যাপে কাজ করে",
  webOnlyDesc:
    "অন্য অ্যাপ ব্লক করতে Focentia-র Android অ্যাপ ইনস্টল করে ব্যবহার করো।",

  // Hero status card
  masterTitle: "অ্যাপ ব্লকিং",
  statusOff: "বন্ধ",
  statusOnNoApps: "চালু • এখনো কোনো অ্যাপ বাছাই করোনি",
  statusHealthy: "সব ঠিক আছে ✓",
  statusNeedPermission: "চালু করতে অনুমতি দরকার",
  statusEnableButton: "চালু করো",
  watchdogBanner: "ব্লকিং বন্ধ আছে — ঠিক করতে ট্যাপ করো",

  // App picker card & sheet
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

  // Mode cards
  modeFocusTitle: "🎯 ফোকাসের সময়",
  modeFocusToggle: "Start Focus চাপলে ব্লক হবে",
  modeFocusDesc: "ফোকাস বা স্টপওয়াচ চলাকালীন বাছাই করা অ্যাপ ব্লক থাকবে।",
  modeFocusPickApps: "অ্যাপ বাছাই",

  modeScheduleTitle: "🕒 শিডিউল",
  modeScheduleEmpty: "এখনো কোনো শিডিউল নেই — নির্দিষ্ট সময়ের জন্য যোগ করো।",
  modeScheduleAdd: "+ নতুন শিডিউল",
  modeScheduleFocusAppsTag: "ফোকাসের অ্যাপগুলোই",

  modeAlwaysTitle: "🔒 সবসময় ব্লক",
  modeAlwaysDesc: "এই অ্যাপগুলো ২৪/৭ ব্লক থাকবে, ফোকাস চালু না থাকলেও।",
  modeAlwaysEmpty: "কোনো অ্যাপ সবসময় ব্লকের তালিকায় নেই।",
  modeAlwaysAdd: "+ অ্যাপ যোগ করো",
  modeAlwaysRemoveAria: "তালিকা থেকে সরাও",

  // Advanced options
  moreOptionsTitle: "আরও অপশন",
  unblockBreakLabel: "ব্রেকের সময় অ্যাপ খুলতে দাও",
  unblockBreakDesc: "পমোডোরো ব্রেক চলাকালে ফোকাস অ্যাপগুলো সাময়িকভাবে খোলা যাবে।",
  strictModeLabel: "কড়া মোড (Strict) — ব্লকের সময় বাইপাস নেই",
  strictModeDesc: "ব্লক স্ক্রিন থেকে ফোকাস শেষ করা যাবে না এবং সরাসরি হোম স্ক্রিনে পাঠাবে।",
  keepAliveTipsLink: "Keep-alive টিপস",

  // Setup sheet (3-tap flow)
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

  // Keep-alive tips sheet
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

  // Schedule sheet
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

  // FocusPage chips
  focusChipEnableBlocker: "ডিস্ট্র্যাকশন ব্লক চালু করো ›",
} as const;

export function formatFocusChipBlocked(count: number): string {
  return `🔒 ${toBanglaDigits(count)}টি অ্যাপ ব্লক`;
}

export function formatHeroActiveSummary(count: number): string {
  if (count <= 0) return BLOCKER_STRINGS.statusOnNoApps;
  return `চালু • ${toBanglaDigits(count)}টি অ্যাপ ব্লক হচ্ছে`;
}
