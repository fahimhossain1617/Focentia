import type { SocialPlatformKey } from "./types";

export type GlorySocialMoodType =
  | "idle"
  | "curious"
  | "worried"
  | "caring"
  | "sad"
  | "side_eye"
  | "stern"
  | "annoyed"
  | "cute_angry"
  | "drinking"
  | "encouraging"
  | "happy"
  | "proud";

export type SocialMessageType =
  | "open"
  | "reopen"
  | "session_break"
  | "daily_total"
  | "water"
  | "study_tip"
  | "time_tip"
  | "task_tip"
  | "high_social_tip"
  | "praise"
  | "posture"
  | "idle";

export const GLORY_SOCIAL_MOOD_CONFIG = {
  SESSION_WORRIED_MIN: 5,
  SESSION_SAD_MIN: 15,
  SESSION_STERN_MIN: 30,
  SESSION_ANGRY_MIN: 60,

  OPENS_SIDE_EYE: 15,
  OPENS_ANNOYED: 25,
  OPENS_CUTE_ANGRY: 40,

  SESSION_BREAK_MILESTONES_MIN: [5, 15, 30, 45, 60, 90, 120] as readonly number[],
  SESSION_BREAK_REPEAT_AFTER_120_MIN: 30,
  DAILY_TOTAL_MILESTONES_MIN: [30, 60, 120, 180] as readonly number[],

  RECENT_MESSAGE_MEMORY: 5,
  MESSAGE_DISPLAY_MS: 4200,
} as const;

export interface GloryMessageEntry {
  key: string;
  en: string;
  bn: string;
}

/**
 * Short (~35-45 chars), simple English and native Bangladeshi Bangla ("তুমি" tone)
 * in Glory's caring elder-brother voice. Pools have 6-8+ variants per category.
 */
export const GLORY_MESSAGE_POOLS: Record<
  | "study_tip"
  | "time_tip"
  | "task_tip"
  | "high_social_tip"
  | "praise"
  | "water"
  | "posture"
  | "break_5m"
  | "break_15m"
  | "break_30m"
  | "break_60m"
  | "daily_total",
  readonly GloryMessageEntry[]
> = {
  study_tip: [
    { key: "study.1", en: "Ready to study today?", bn: "আজ পড়তে বসেছ?" },
    { key: "study.2", en: "Phone down, book open?", bn: "ফোনটা রেখে বইটা খোলো?" },
    { key: "study.3", en: "Small steps add up.", bn: "অল্প অল্প করেই বড় কাজ হয়।" },
    { key: "study.4", en: "Ten focused minutes now?", bn: "এখন দশ মিনিট মন দিয়ে পড়বে?" },
    { key: "study.5", en: "Just open page one.", bn: "শুধু প্রথম পাতাটা খুলে বসো।" },
    { key: "study.6", en: "Your future self will thank you.", bn: "আজকের পড়াটাই কাল কাজে দেবে।" },
    { key: "study.7", en: "One chapter closer today.", bn: "আজ আরেকটা অধ্যায় এগোও।" },
    { key: "study.8", en: "Quiet desk, sharp mind.", bn: "শান্ত মনে পড়তে বসো তো।" },
  ],
  time_tip: [
    { key: "time.1", en: "Pick one small task. Start now.", bn: "একটা ছোট কাজ ধরো, এখনই।" },
    { key: "time.2", en: "One task at a time.", bn: "একটা একটা করে কাজ করো।" },
    { key: "time.3", en: "Use this hour well.", bn: "এই ঘণ্টাটা কাজে লাগাও।" },
    { key: "time.4", en: "Protect your next 20 minutes.", bn: "সামনের ২০ মিনিট কাজে দাও।" },
    { key: "time.5", en: "Done beats perfect today.", bn: "শুরু করাটাই সবচেয়ে বড় কাজ।" },
    { key: "time.6", en: "Keep your phone away a bit.", bn: "ফোনটা একটু দূরে রেখে দেখো।" },
    { key: "time.7", en: "What matters most right now?", bn: "এখন সবচেয়ে জরুরি কাজ কোনটা?" },
  ],
  task_tip: [
    { key: "task.1", en: "Finish this: {task}", bn: "এই কাজটা শেষ করো: {task}" },
    { key: "task.2", en: "Do {task} now. Then relax.", bn: "{task} করে ফেলো, তারপর বিশ্রাম।" },
    { key: "task.3", en: "Next up: {task}", bn: "এখন করার পালা: {task}" },
    { key: "task.4", en: "Start {task} for 5 minutes?", bn: "{task} মাত্র ৫ মিনিট শুরু করো?" },
    { key: "task.5", en: "Knock out {task} right now.", bn: "{task} এখনই সেরে ফেলো।" },
    { key: "task.6", en: "Ready for {task}?", bn: "{task} শুরু করবে এখন?" },
  ],
  high_social_tip: [
    { key: "social.1", en: "Less {app} today?", bn: "আজ {app} একটু কম, কেমন?" },
    { key: "social.2", en: "Take a breather from {app}.", bn: "{app} থেকে একটু বিরতি নাও।" },
    { key: "social.3", en: "{app} can wait. Focus now.", bn: "{app} পরে দেখো, এখন কাজে মন দাও।" },
    { key: "social.4", en: "Skip {app} for an hour?", bn: "এক ঘণ্টা {app} বাদ দেবে?" },
    { key: "social.5", en: "Save your time from {app}.", bn: "{app}-এ সময় একটু বাঁচাও।" },
    { key: "social.6", en: "Your day is bigger than {app}.", bn: "তোমার দিনটা {app}-এর চেয়ে বড়।" },
  ],
  praise: [
    { key: "praise.1", en: "Great focus session! Proud of you.", bn: "দারুণ ফোকাস করলে! গর্ব হচ্ছে।" },
    { key: "praise.2", en: "Nice work! You stayed locked in.", bn: "চমৎকার কাজ! মন ধরে রেখেছিলে।" },
    { key: "praise.3", en: "Well done. Take a short breath.", bn: "সাবাস! এবার একটু শ্বাস নাও।" },
    { key: "praise.4", en: "Solid effort just now.", bn: "খুব ভালো চেষ্টা ছিল এখন।" },
    { key: "praise.5", en: "You kept your word. Nice!", bn: "কথা রেখেছো, দারুণ লাগলো!" },
    { key: "praise.6", en: "That session really counted.", bn: "এই সেশনটা দারুণ কাজে দিলো।" },
  ],
  water: [
    { key: "water.1", en: "Drink water.", bn: "একটু পানি খাও।" },
    { key: "water.2", en: "Time for a sip of water.", bn: "এক ঢোক পানি খেয়ে নাও।" },
    { key: "water.3", en: "Quick water break.", bn: "পানি খাওয়ার সময় হলো।" },
    { key: "water.4", en: "Stay fresh. Drink some water.", bn: "সতেজ থাকো, একটু পানি খাও।" },
    { key: "water.5", en: "Have a glass of water now.", bn: "এখন এক গ্লাস পানি খেয়ে নাও।" },
    { key: "water.6", en: "Don't forget water.", bn: "পানি খেতে ভুলো না কিন্তু।" },
  ],
  posture: [
    { key: "posture.1", en: "Sit straight. Relax shoulders.", bn: "সোজা হয়ে বসো, কাঁধ ছাড়ো।" },
    { key: "posture.2", en: "Unclench jaw. Drop shoulders.", bn: "কাঁধ হালকা করো, সোজা বসো।" },
    { key: "posture.3", en: "Stretch your neck a bit.", bn: "ঘাড়টা একটু হালকা নাড়াও।" },
    { key: "posture.4", en: "Rest your eyes for 10 seconds.", bn: "চোখটা ১০ সেকেন্ড বিশ্রাম দাও।" },
    { key: "posture.5", en: "Check your back posture.", bn: "পিঠটা সোজা করে বসো তো।" },
    { key: "posture.6", en: "Take one deep, slow breath.", bn: "লম্বা করে একটা শ্বাস নাও।" },
  ],
  break_5m: [
    { key: "b5.1", en: "5 minutes in. Quick break soon?", bn: "৫ মিনিট হলো। একটু পরে বিরতি?" },
    { key: "b5.2", en: "{app} 5m now - {today} today", bn: "{app} ৫ মি. এখন - আজ {today}" },
    { key: "b5.3", en: "5m on {app}. Keep it short.", bn: "{app}-এ ৫ মি. হলো, ছোট রাখো।" },
    { key: "b5.4", en: "Just checking in. 5m gone.", bn: "খবর নিচ্ছি, ৫ মিনিট পার হলো।" },
    { key: "b5.5", en: "5m already. Wrap up soon?", bn: "৫ মিনিট শেষ, এবার গুটাবে?" },
    { key: "b5.6", en: "Easy pace. 5m on {app}.", bn: "{app}-এ ৫ মি. হলো, খেয়াল রেখো।" },
  ],
  break_15m: [
    { key: "b15.1", en: "{app} 15m now - {today} today", bn: "{app} ১৫ মি. এখন - আজ {today}" },
    { key: "b15.2", en: "15 minutes here. Stretch a bit?", bn: "১৫ মিনিট হলো, একটু উঠবে?" },
    { key: "b15.3", en: "Quarter hour gone on {app}.", bn: "{app}-এ ১৫ মিনিট চলে গেলো।" },
    { key: "b15.4", en: "15m in. Ready to close {app}?", bn: "১৫ মিনিট হলো, {app} বন্ধ করবে?" },
    { key: "b15.5", en: "15m passed. Back to your plan?", bn: "১৫ মিনিট পার, প্ল্যানে ফিরবে?" },
    { key: "b15.6", en: "Time flies. 15m on {app}.", bn: "সময় যাচ্ছে, {app}-এ ১৫ মি. হলো।" },
  ],
  break_30m: [
    { key: "b30.1", en: "30 minutes. Time to stop?", bn: "৩০ মিনিট হলো। এবার থামো?" },
    { key: "b30.2", en: "{app} {mins}m now - {today} today", bn: "{app} {mins} মি. এখন - আজ {today}" },
    { key: "b30.3", en: "Half an hour here. Close it?", bn: "আধা ঘণ্টা হলো, এবার বন্ধ করো?" },
    { key: "b30.4", en: "Your focus is slipping. Pause?", bn: "মনোযোগ সরে যাচ্ছে, থামবে?" },
    { key: "b30.5", en: "{mins}m on {app}. Take a break.", bn: "{app}-এ {mins} মি. হলো, বিরতি নাও।" },
    { key: "b30.6", en: "Enough scrolling for now?", bn: "এখনকার মতো স্ক্রলিং থাক?" },
  ],
  break_60m: [
    { key: "b60.1", en: "1 hour. Please take a break.", bn: "১ ঘণ্টা হয়ে গেছে। একটু বিরতি নাও।" },
    { key: "b60.2", en: "{app} {mins}m now - {today} today", bn: "{app} {mins} মি. এখন - আজ {today}" },
    { key: "b60.3", en: "Long session! Close {app} now.", bn: "অনেকক্ষণ হলো! এবার {app} বন্ধ করো।" },
    { key: "b60.4", en: "Save your day. Step away.", bn: "দিনটা বাঁচাও, এখন একটু থামো।" },
    { key: "b60.5", en: "Eyes need rest. Put phone down.", bn: "চোখকে বিশ্রাম দাও, ফোনটা রাখো।" },
    { key: "b60.6", en: "I'm serious - time to stop!", bn: "সত্যি বলছি, এবার থামা দরকার!" },
  ],
  daily_total: [
    { key: "dt.1", en: "{today} on socials today. Pause?", bn: "আজ সোশ্যালে {today} হলো। একটু থামো?" },
    { key: "dt.2", en: "Social time hit {today} today.", bn: "আজ সোশ্যাল টাইম {today} ছাড়ালো।" },
    { key: "dt.3", en: "{today} gone on socials today.", bn: "সোশ্যালে আজ {today} চলে গেছে।" },
    { key: "dt.4", en: "That's {today} today. Rest eyes.", bn: "আজ {today} হলো, চোখকে বিশ্রাম দাও।" },
    { key: "dt.5", en: "{today} on apps. Back to goals?", bn: "অ্যাপে {today} হলো, কাজে ফিরবে?" },
    { key: "dt.6", en: "Big day on socials: {today}.", bn: "আজ সোশ্যালে অনেক সময়: {today}।" },
  ],
};

export interface GlorySocialMoodInput {
  currentSessionMinutes: number;
  todayTotalSocialMinutes: number;
  todayOpens: number;
  messageType: SocialMessageType;
  platform?: SocialPlatformKey;
  lang?: "en" | "bn";
}

export interface GlorySocialMoodState {
  lastMood: GlorySocialMoodType | null;
  recentMessageKeys: string[];
  rotationCursor: number;
}

export interface GlorySocialMoodResult {
  mood: GlorySocialMoodType;
  message: string | null;
  messageKey: string | null;
  nextState: GlorySocialMoodState;
}

export function createInitialGlorySocialMoodState(): GlorySocialMoodState {
  return {
    lastMood: null,
    recentMessageKeys: [],
    rotationCursor: 0,
  };
}

function pickMoodFromPool(
  pool: readonly GlorySocialMoodType[],
  lastMood: GlorySocialMoodType | null,
  cursor: number
): { mood: GlorySocialMoodType; nextCursor: number } {
  if (pool.length === 1) {
    return { mood: pool[0], nextCursor: cursor + 1 };
  }
  let idx = Math.abs(cursor) % pool.length;
  let chosen = pool[idx];
  if (chosen === lastMood) {
    idx = (idx + 1) % pool.length;
    chosen = pool[idx];
  }
  return { mood: chosen, nextCursor: idx + 1 };
}

export function pickNonRepeatingEntry(
  pool: readonly GloryMessageEntry[],
  recentKeys: readonly string[],
  seed: number
): GloryMessageEntry {
  const recentSet = new Set(recentKeys.slice(-GLORY_SOCIAL_MOOD_CONFIG.RECENT_MESSAGE_MEMORY));
  const filtered = pool.filter((e) => !recentSet.has(e.key));
  const candidates = filtered.length > 0 ? filtered : pool;
  return candidates[Math.abs(seed) % candidates.length];
}

export function evaluateGlorySocialMood(
  input: GlorySocialMoodInput,
  prevState: GlorySocialMoodState = createInitialGlorySocialMoodState()
): GlorySocialMoodResult {
  const sessionMin = Math.max(0, Math.floor(input.currentSessionMinutes || 0));
  const todayOpens = Math.max(0, Math.floor(input.todayOpens || 0));
  const lang: "en" | "bn" = input.lang === "bn" ? "bn" : "en";
  const c = GLORY_SOCIAL_MOOD_CONFIG;

  // 1. Determine mood pool by message type + session duration + daily opens
  let moodPool: readonly GlorySocialMoodType[];
  switch (input.messageType) {
    case "water":
      moodPool = ["drinking"];
      break;
    case "praise":
      moodPool = ["proud", "happy"];
      break;
    case "study_tip":
    case "time_tip":
    case "task_tip":
    case "posture":
      moodPool = ["encouraging", "happy", "caring"];
      break;
    case "high_social_tip":
      moodPool = ["worried", "side_eye", "caring"];
      break;
    case "idle":
      moodPool = ["idle"];
      break;
    default: {
      // Usage-driven mood (open, reopen, session_break, daily_total)
      let sessionPool: readonly GlorySocialMoodType[];
      let sessionSeverity: number;
      if (sessionMin >= c.SESSION_ANGRY_MIN) {
        sessionPool = ["cute_angry"];
        sessionSeverity = 5;
      } else if (sessionMin >= c.SESSION_STERN_MIN) {
        sessionPool = ["stern", "side_eye"];
        sessionSeverity = 4;
      } else if (sessionMin >= c.SESSION_SAD_MIN) {
        sessionPool = ["sad", "worried"];
        sessionSeverity = 3;
      } else if (sessionMin >= c.SESSION_WORRIED_MIN) {
        sessionPool = ["worried", "caring"];
        sessionSeverity = 2;
      } else {
        sessionPool = ["curious", "idle"];
        sessionSeverity = 1;
      }

      let opensPool: readonly GlorySocialMoodType[] | null = null;
      let opensSeverity = 0;
      if (todayOpens >= c.OPENS_CUTE_ANGRY) {
        opensPool = ["cute_angry"];
        opensSeverity = 5;
      } else if (todayOpens >= c.OPENS_ANNOYED) {
        opensPool = ["annoyed", "stern"];
        opensSeverity = 4;
      } else if (todayOpens >= c.OPENS_SIDE_EYE) {
        opensPool = ["side_eye", "worried"];
        opensSeverity = 3;
      }

      moodPool = opensPool && opensSeverity > sessionSeverity ? opensPool : sessionPool;
      break;
    }
  }

  const pickedMood = pickMoodFromPool(moodPool, prevState.lastMood, prevState.rotationCursor);

  // 2. Pick optional message from pool
  let poolKey: keyof typeof GLORY_MESSAGE_POOLS | null = null;
  switch (input.messageType) {
    case "water":
      poolKey = "water";
      break;
    case "praise":
      poolKey = "praise";
      break;
    case "study_tip":
      poolKey = "study_tip";
      break;
    case "time_tip":
      poolKey = "time_tip";
      break;
    case "task_tip":
      poolKey = "task_tip";
      break;
    case "high_social_tip":
      poolKey = "high_social_tip";
      break;
    case "posture":
      poolKey = "posture";
      break;
    case "daily_total":
      poolKey = "daily_total";
      break;
    case "session_break":
      poolKey =
        sessionMin >= 60
          ? "break_60m"
          : sessionMin >= 30
          ? "break_30m"
          : sessionMin >= 15
          ? "break_15m"
          : "break_5m";
      break;
    default:
      poolKey = null;
  }

  if (!poolKey) {
    return {
      mood: pickedMood.mood,
      message: null,
      messageKey: null,
      nextState: {
        lastMood: pickedMood.mood,
        recentMessageKeys: prevState.recentMessageKeys,
        rotationCursor: pickedMood.nextCursor,
      },
    };
  }

  const entry = pickNonRepeatingEntry(
    GLORY_MESSAGE_POOLS[poolKey],
    prevState.recentMessageKeys,
    pickedMood.nextCursor + sessionMin + todayOpens
  );
  const nextRecent = [...prevState.recentMessageKeys, entry.key].slice(
    -c.RECENT_MESSAGE_MEMORY
  );

  return {
    mood: pickedMood.mood,
    message: lang === "bn" ? entry.bn : entry.en,
    messageKey: entry.key,
    nextState: {
      lastMood: pickedMood.mood,
      recentMessageKeys: nextRecent,
      rotationCursor: pickedMood.nextCursor,
    },
  };
}
