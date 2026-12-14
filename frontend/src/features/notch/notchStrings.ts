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

  positionTitle: string;
  positionDesc: string;
  previewBtn: string;
  previewActive: string;
  previewPillTasks: string;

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
}

const EN: NotchStrings = {
  navLabel: "Notch",
  pageTitle: "Focentia Notch",
  pageDesc: "A calm floating pill near the camera cutout for tasks, focus, and timer.",
  webOnlyTitle: "Available in the Android app",
  webOnlyDesc: "Install the Focentia Android app to use the floating Notch overlay over other apps.",
  enableTitle: "Enable Notch",
  enableDesc: "Show a compact floating pill below your status bar",
  needOverlayToast: "Allow 'Display over other apps' first to turn on Notch.",

  sectionAppearance: "Display & Features",
  showGloryTitle: "Show Glory face",
  showGloryDesc: "Display Glory's face and focus progress ring in the pill",
  gloryMoveTitle: "Glory movement",
  gloryMoveDesc: "Subtle blinking, glances, and mood reactions",
  showTasksTitle: "Show tasks",
  showTasksDesc: "View and tick off today's tasks from the expanded notch",
  showFocusTitle: "Show focus & timer",
  showFocusDesc: "Control active focus sessions, countdown, and stopwatch",

  positionTitle: "Vertical position",
  positionDesc: "Adjust how far below the status bar the pill sits",
  previewBtn: "Preview on screen",
  previewActive: "Previewing...",
  previewPillTasks: "3 tasks",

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
};

const BN: NotchStrings = {
  navLabel: "নচ (Notch)",
  pageTitle: "Focentia নচ",
  pageDesc: "ক্যামেরা কাটআউটের নিচে টাস্ক, ফোকাস ও টাইমারের শান্ত ফ্লোটিং পিল।",
  webOnlyTitle: "Android অ্যাপে উপলব্ধ",
  webOnlyDesc: "অন্য অ্যাপের উপরে ফ্লোটিং নচ ব্যবহার করতে Focentia-র Android অ্যাপটি ইনস্টল করুন।",
  enableTitle: "নচ চালু করুন",
  enableDesc: "স্ট্যাটাস বারের নিচে ছোট ফ্লোটিং পিল দেখান",
  needOverlayToast: "নচ চালু করতে আগে 'Display over other apps' অনুমতি দিন।",

  sectionAppearance: "প্রদর্শন ও ফিচার",
  showGloryTitle: "Glory-র মুখ দেখান",
  showGloryDesc: "পিলে Glory-র মুখ ও ফোকাস প্রগ্রেস রিং দেখান",
  gloryMoveTitle: "Glory-র নড়াচড়া",
  gloryMoveDesc: "চোখ পিটপিট করা, এদিক-ওদিক তাকানো ও মুডের অভিব্যক্তি",
  showTasksTitle: "টাস্ক দেখান",
  showTasksDesc: "নচ বড় করে আজকের কাজগুলো দেখুন ও টিক দিন",
  showFocusTitle: "ফোকাস ও টাইমার দেখান",
  showFocusDesc: "ফোকাস সেশন, কাউন্টডাউন ও স্টপওয়াচ নিয়ন্ত্রণ করুন",

  positionTitle: "উপর-নিচ অবস্থান",
  positionDesc: "স্ট্যাটাস বার থেকে নচটি কতটা নিচে থাকবে তা ঠিক করুন",
  previewBtn: "স্ক্রিনে প্রিভিউ দেখুন",
  previewActive: "প্রিভিউ চলছে...",
  previewPillTasks: "৩ কাজ",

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
};

export function getNotchStrings(lang?: string): NotchStrings {
  return lang === "bn" ? BN : EN;
}
