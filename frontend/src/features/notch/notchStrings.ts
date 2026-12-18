export interface NotchStrings {
  navLabel: string;
  pageTitle: string;
  pageDesc: string;
  webOnlyTitle: string;
  webOnlyDesc: string;
  enableTitle: string;
  enableDesc: string;
  needOverlayToast: string;

  sectionAppearance: string;
  showGloryTitle: string;
  showGloryDesc: string;
  gloryMoveTitle: string;
  gloryMoveDesc: string;
  showTasksTitle: string;
  showTasksDesc: string;
  showFocusTitle: string;
  showFocusDesc: string;

  sizeTitle: string;
  sizeDesc: string;
  sizeLow: string;
  sizeSmall: string;
  sizeMedium: string;
  sizeHigh: string;

  positionTitle: string;
  positionDesc: string;
  previewBtn: string;
  previewActive: string;
  previewPillIdle: string;
  previewStateNormal: string;
  previewStateChip: string;
  previewStateSideText: string;
  previewStateTimer: string;

  appearanceTitle: string;
  appearanceDesc: string;
  appearanceFollow: string;
  appearanceLight: string;
  appearanceDark: string;

  weatherTitle: string;
  weatherDesc: string;
  weatherPlaceholder: string;
  weatherSaveBtn: string;
  weatherClearBtn: string;
  weatherSavedToast: string;
  weatherClearedToast: string;
  weatherCreditNote: string;

  permissionsTitle: string;
  allowBtn: string;
  grantedBadge: string;
  requiredBadge: string;
  optionalBadge: string;

  permOverlayTitle: string;
  permOverlayDesc: string;
  permNotifTitle: string;
  permNotifDesc: string;

  restrictedTitle: string;
  restrictedSteps: string;
  openAppInfoBtn: string;

  // New Notch Style & Side Notch strings
  styleSectionTitle: string;
  placementLabel: string;
  placementTop: string;
  placementSide: string;
  displayStyleLabel: string;
  displayStyleFull: string;
  displayStyleButtonOnly: string;
  dockSideLabel: string;
  dockLeft: string;
  dockRight: string;
  sidePosTitle: string;
  sidePosDesc: string;
  buttonSizeTitle: string;
  idleFadeTitle: string;
  idleFadeDesc: string;
  idleFadeDelayLabel: string;
  pcPageDesc: string;
  pcEnableDesc: string;
  previewFadedLabel: string;
}

const EN: NotchStrings = {
  navLabel: "Notch",
  pageTitle: "Focentia Notch",
  pageDesc: "A calm glassy floating pill near the camera cutout for home, tasks, focus, and timer.",
  webOnlyTitle: "Available in the Android app",
  webOnlyDesc: "Install the Focentia Android app to use the floating Notch overlay over other apps.",
  enableTitle: "Enable Notch",
  enableDesc: "Show a compact floating pill below your status bar",
  needOverlayToast: "Allow 'Display over other apps' first to turn on Notch.",

  sectionAppearance: "Display & Features",
  showGloryTitle: "Show Glory face",
  showGloryDesc: "Display Glory's face and focus progress ring in the pill",
  gloryMoveTitle: "Glory movement",
  gloryMoveDesc: "Lively glances, blinking, breathing, and mood reactions",
  showTasksTitle: "Show tasks",
  showTasksDesc: "View, add, and complete today's tasks inside the notch",
  showFocusTitle: "Show focus & timer",
  showFocusDesc: "Control active focus sessions, countdown, and stopwatch",

  sizeTitle: "Pill size",
  sizeDesc: "Choose the width and height of the floating notch pill",
  sizeLow: "Low",
  sizeSmall: "Small",
  sizeMedium: "Medium",
  sizeHigh: "High",

  positionTitle: "Vertical position",
  positionDesc: "Adjust how far below the status bar the pill sits",
  previewBtn: "Preview on screen",
  previewActive: "Previewing...",
  previewPillIdle: "Ready?",
  previewStateNormal: "Normal",
  previewStateChip: "Usage chip",
  previewStateSideText: "Side text",
  previewStateTimer: "Timer",

  appearanceTitle: "Notch appearance",
  appearanceDesc: "Choose light or dark glass for the floating notch",
  appearanceFollow: "Follow app",
  appearanceLight: "Always light",
  appearanceDark: "Always dark",

  weatherTitle: "Weather city",
  weatherDesc: "Optional city for Home weather (no location permission needed)",
  weatherPlaceholder: "Type a city (e.g. Dhaka, Chattogram, London)",
  weatherSaveBtn: "Save",
  weatherClearBtn: "Hide",
  weatherSavedToast: "Weather city saved.",
  weatherClearedToast: "Weather hidden from Notch.",
  weatherCreditNote: "Uses MET Norway (refreshes at most hourly when opened; hidden offline).",

  permissionsTitle: "Permissions",
  allowBtn: "Allow",
  grantedBadge: "Allowed",
  requiredBadge: "Required",
  optionalBadge: "Optional",

  permOverlayTitle: "Display over other apps",
  permOverlayDesc: "Needed to float the notch pill above other apps.",
  permNotifTitle: "Notifications",
  permNotifDesc: "Shows a quiet ongoing notice so Android keeps the notch running.",

  restrictedTitle: "Setting greyed out on sideloaded install?",
  restrictedSteps: "App info > menu > Allow restricted settings",
  openAppInfoBtn: "Open App info",

  styleSectionTitle: "Notch style",
  placementLabel: "Placement",
  placementTop: "Top notch",
  placementSide: "Side notch",
  displayStyleLabel: "Display style",
  displayStyleFull: "Full",
  displayStyleButtonOnly: "Button only",
  dockSideLabel: "Dock side",
  dockLeft: "Left",
  dockRight: "Right",
  sidePosTitle: "Vertical position",
  sidePosDesc: "Set where the side button sits along the screen edge",
  buttonSizeTitle: "Button size",
  idleFadeTitle: "Fade when idle",
  idleFadeDesc: "Reduces opacity after a few seconds so it stays out of the way",
  idleFadeDelayLabel: "Idle fade delay",
  pcPageDesc: "A calm glassy notch at the top center or screen edge for home, tasks, focus, and timer.",
  pcEnableDesc: "Show the interactive notch on your desktop workspace",
  previewFadedLabel: "Idle fade",
};

const BN: NotchStrings = {
  navLabel: "নচ (Notch)",
  pageTitle: "Focentia নচ",
  pageDesc: "ক্যামেরা কাটআউটের নিচে হোম, টাস্ক, ফোকাস ও টাইমারের মসৃণ গ্লাসি ফ্লোটিং পিল।",
  webOnlyTitle: "Android অ্যাপে উপলব্ধ",
  webOnlyDesc: "অন্য অ্যাপের উপরে ফ্লোটিং নচ ব্যবহার করতে Focentia-র Android অ্যাপটি ইনস্টল করুন।",
  enableTitle: "নচ চালু করুন",
  enableDesc: "স্ট্যাটাস বারের নিচে ছোট ফ্লোটিং পিল দেখান",
  needOverlayToast: "নচ চালু করতে আগে 'Display over other apps' অনুমতি দিন।",

  sectionAppearance: "প্রদর্শন ও ফিচার",
  showGloryTitle: "Glory-র মুখ দেখান",
  showGloryDesc: "পিলে Glory-র মুখ ও ফোকাস প্রগ্রেস রিং দেখান",
  gloryMoveTitle: "Glory-র নড়াচড়া",
  gloryMoveDesc: "চোখ পিটপিট, এদিক-ওদিক তাকানো, শ্বাস ও মুডের অভিব্যক্তি",
  showTasksTitle: "টাস্ক দেখান",
  showTasksDesc: "নচের ভেতর থেকেই আজকের কাজ দেখুন, যোগ করুন ও সম্পন্ন করুন",
  showFocusTitle: "ফোকাস ও টাইমার দেখান",
  showFocusDesc: "ফোকাস সেশন, কাউন্টডাউন ও স্টপওয়াচ নিয়ন্ত্রণ করুন",

  sizeTitle: "পিলের সাইজ",
  sizeDesc: "ফ্লোটিং নচ পিলের প্রস্থ ও উচ্চতা বেছে নাও",
  sizeLow: "খুব ছোট",
  sizeSmall: "ছোট",
  sizeMedium: "মাঝারি",
  sizeHigh: "বড়",

  positionTitle: "উপর-নিচ অবস্থান",
  positionDesc: "স্ট্যাটাস বার থেকে নচটি কতটা নিচে থাকবে তা ঠিক করুন",
  previewBtn: "স্ক্রিনে প্রিভিউ দেখুন",
  previewActive: "প্রিভিউ চলছে...",
  previewPillIdle: "চলো শুরু করি",
  previewStateNormal: "স্বাভাবিক",
  previewStateChip: "ইউজেজ চিপ",
  previewStateSideText: "সাইড টেক্সট",
  previewStateTimer: "টাইমার",

  appearanceTitle: "নচের থিম (Appearance)",
  appearanceDesc: "ফ্লোটিং নচের গ্লাস লাইট নাকি ডার্ক হবে তা বেছে নিন",
  appearanceFollow: "অ্যাপের সাথে",
  appearanceLight: "সবসময় লাইট",
  appearanceDark: "সবসময় ডার্ক",

  weatherTitle: "আবহাওয়ার শহর",
  weatherDesc: "হোম ট্যাবে আবহাওয়া দেখাতে শহর বেছে নিন বা লিখুন (লোকেশন অনুমতি লাগে না)",
  weatherPlaceholder: "শহরের নাম লিখুন (যেমন: Dhaka, Sylhet, London)",
  weatherSaveBtn: "সেভ",
  weatherClearBtn: "লুকান",
  weatherSavedToast: "আবহাওয়ার শহর সেভ হয়েছে।",
  weatherClearedToast: "নচ থেকে আবহাওয়া লুকানো হয়েছে।",
  weatherCreditNote: "তথ্যসূত্র: MET Norway (প্যানেল খুললে ঘণ্টায় সর্বোচ্চ একবার আপডেট হয়; অফলাইনে লুকানো থাকে)।",

  permissionsTitle: "অনুমতিসমূহ",
  allowBtn: "অনুমতি দিন",
  grantedBadge: "অনুমোদিত",
  requiredBadge: "প্রয়োজনীয়",
  optionalBadge: "ঐচ্ছিক",

  permOverlayTitle: "অন্য অ্যাপের উপরে দেখানো",
  permOverlayDesc: "অন্য অ্যাপের উপরে নচ পিল ভাসিয়ে রাখার জন্য প্রয়োজন।",
  permNotifTitle: "নোটিফিকেশন",
  permNotifDesc: "নচ সার্ভিস চালু রাখতে একটি নীরব চলমান নোটিশ দেখানোর জন্য।",

  restrictedTitle: "সাইডলোড ইনস্টলে সেটিংটি ধূসর (greyed out) দেখাচ্ছে?",
  restrictedSteps: "App info > মেনু (⋮) > Allow restricted settings",
  openAppInfoBtn: "App info খুলুন",

  styleSectionTitle: "নচের ধরন (Notch style)",
  placementLabel: "অবস্থান",
  placementTop: "টপ নচ",
  placementSide: "সাইড নচ",
  displayStyleLabel: "প্রদর্শন ধরন",
  displayStyleFull: "পূর্ণ (Full)",
  displayStyleButtonOnly: "শুধু বাটন",
  dockSideLabel: "ডক করার পাশ",
  dockLeft: "বাম পাশ",
  dockRight: "ডান পাশ",
  sidePosTitle: "উপর-নিচ অবস্থান",
  sidePosDesc: "স্ক্রিনের পাশে বাটনটি কোথায় থাকবে তা ঠিক করুন",
  buttonSizeTitle: "বাটনের সাইজ",
  idleFadeTitle: "নিষ্ক্রিয় থাকলে হালকা হবে",
  idleFadeDesc: "কয়েক সেকেন্ড পর অপাসিটি কমিয়ে দেবে যাতে অন্য কাজে বিরক্ত না করে",
  idleFadeDelayLabel: "অপাসিটি কমার সময়",
  pcPageDesc: "ডেক্সটপের উপরে বা পাশে হোম, টাস্ক, ফোকাস ও টাইমারের মসৃণ গ্লাসি নচ।",
  pcEnableDesc: "আপনার ডেক্সটপ ওয়ার্কস্পেসে ইন্টারেক্টিভ নচ দেখান",
  previewFadedLabel: "হালকা অবস্থা",
};

export function getNotchStrings(lang?: string): NotchStrings {
  return lang === "bn" ? BN : EN;
}
