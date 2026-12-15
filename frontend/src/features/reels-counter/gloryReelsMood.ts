import type { SocialPlatformKey } from "./types";

export type GloryReelsMoodType =
  | "happy"
  | "curious"
  | "sad"
  | "worried"
  | "side_eye"
  | "stern"
  | "cute_angry";

export type GloryReelsTier =
  | "tier_0_9"
  | "tier_10_19"
  | "tier_20_29"
  | "tier_30_39"
  | "tier_40_59"
  | "tier_60_plus"
  | "time_60m"
  | "time_120m";

export const GLORY_REELS_MOOD_CONFIG = {
  REELS_TIER_CURIOUS: 10,
  REELS_TIER_SAD: 20,
  REELS_TIER_ROTATE: 30,
  REELS_TIER_STERN: 40,
  REELS_TIER_CUTE_ANGRY: 60,
  SOCIAL_TIME_WORRIED_MS: 60 * 60 * 1000, // 60 min
  SOCIAL_TIME_ANGRY_MS: 120 * 60 * 1000, // 120 min
  MESSAGE_COOLDOWN_MS: 2 * 60 * 1000, // 2 minutes
  MESSAGE_DISPLAY_MS: 4000, // ~4 seconds
  REELS_STEP_RETRIGGER: 10, // every +10 reels
  USAGE_TOAST_INTERVAL_MINUTES: 20, // 20m, 40m, 60m...
  ROTATING_MOODS_30_39: ["sad", "worried", "side_eye"] as const,
} as const;

export interface GloryMoodMessageEntry {
  key: string;
  en: string;
  bn: string;
}

/**
 * Short (~35-45 char) caring elder-brother Glory messages per tier.
 * Written natively in English and natural Bangladeshi Bangla ("তুমি" tone).
 */
export const GLORY_REELS_MESSAGES: Record<
  Exclude<GloryReelsTier, "tier_0_9" | "tier_10_19">,
  readonly GloryMoodMessageEntry[]
> = {
  tier_20_29: [
    {
      key: "reels.mood.t20.1",
      en: "That's a lot of reels. Take a break?",
      bn: "অনেক রিলস দেখে ফেললে, একটু থামো?",
    },
    {
      key: "reels.mood.t20.2",
      en: "20+ reels already. Water break?",
      bn: "২০টার বেশি রিলস! একটু পানি খাও।",
    },
    {
      key: "reels.mood.t20.3",
      en: "Easy on the scrolling, alright?",
      bn: "স্ক্রলিং একটু কমাও, প্লিজ?",
    },
  ],
  tier_30_39: [
    {
      key: "reels.mood.t30.1",
      en: "Your focus is melting away.",
      bn: "তোমার মনোযোগ কিন্তু গলে যাচ্ছে।",
    },
    {
      key: "reels.mood.t30.2",
      en: "Still scrolling? Come back soon.",
      bn: "এখনো স্ক্রল করছো? ফিরে আসো।",
    },
    {
      key: "reels.mood.t30.3",
      en: "Too many reels. You can stop now.",
      bn: "এত রিলস ভালো না, তুমি পারবে থামতে।",
    },
    {
      key: "reels.mood.t30.4",
      en: "One last reel, then back to work?",
      bn: "এটাই শেষ রিলস, তারপর কাজে ফিরবে?",
    },
  ],
  tier_40_59: [
    {
      key: "reels.mood.t40.1",
      en: "Enough scrolling. Back to study?",
      bn: "আর না, পড়াশোনায় ফিরে চলো।",
    },
    {
      key: "reels.mood.t40.2",
      en: "Your goals are waiting for you.",
      bn: "তোমার লক্ষ্যগুলো অপেক্ষা করছে।",
    },
    {
      key: "reels.mood.t40.3",
      en: "Put the feed down. You got this.",
      bn: "ফিড বন্ধ করো, তুমি পারবে ফিরে আসতে।",
    },
  ],
  tier_60_plus: [
    {
      key: "reels.mood.t60.1",
      en: "Okay, stop now! Save your day.",
      bn: "ব্যস, এখনই থামো! দিনটা বাঁচাও।",
    },
    {
      key: "reels.mood.t60.2",
      en: "Way too many reels. Close it now.",
      bn: "অনেক হয়েছে! এবার অ্যাপটা বন্ধ করো।",
    },
    {
      key: "reels.mood.t60.3",
      en: "I'm serious — back to your work!",
      bn: "সত্যি বলছি, এবার কাজে ফিরে যাও!",
    },
  ],
  time_60m: [
    {
      key: "reels.mood.time60.1",
      en: "Over 1h on socials. Time to pause.",
      bn: "সোশ্যালে ১ ঘণ্টার বেশি! একটু থামো।",
    },
    {
      key: "reels.mood.time60.2",
      en: "An hour gone scrolling. Rest eyes.",
      bn: "এক ঘণ্টা চলে গেল, চোখকে বিশ্রাম দাও।",
    },
    {
      key: "reels.mood.time60.3",
      en: "1h+ social time. Back to focus?",
      bn: "১ ঘণ্টার বেশি হলো, ফোকাসে ফিরবে?",
    },
  ],
  time_120m: [
    {
      key: "reels.mood.time120.1",
      en: "2+ hours on socials! Close it now.",
      bn: "২ ঘণ্টার বেশি সোশ্যাল! এখনই বন্ধ করো।",
    },
    {
      key: "reels.mood.time120.2",
      en: "Too much social time today. Stop!",
      bn: "আজ অনেক সময় নষ্ট হলো, এবার থামো!",
    },
    {
      key: "reels.mood.time120.3",
      en: "2h+ gone. Protect your focus now.",
      bn: "২ ঘণ্টা পার! নিজের ফোকাস বাঁচাও।",
    },
  ],
};

export interface GloryReelsMoodInput {
  totalReelsToday: number;
  perPlatformReels?: Partial<Record<SocialPlatformKey, number>>;
  totalSocialTimeTodayMs: number;
  nowMs?: number;
  lang?: "en" | "bn";
}

export interface GloryReelsMoodState {
  lastTier: GloryReelsTier;
  lastRotatingMood: GloryReelsMoodType | null;
  lastMessageKey: string | null;
  lastMessageAtMs: number;
  lastTriggeredReelsBucket: number;
  rotationCursor: number;
}

export interface GloryReelsMoodResult {
  mood: GloryReelsMoodType;
  tier: GloryReelsTier;
  message: string | null;
  messageKey: string | null;
  displayDurationMs: number;
  nextState: GloryReelsMoodState;
}

export function createInitialGloryReelsMoodState(): GloryReelsMoodState {
  return {
    lastTier: "tier_0_9",
    lastRotatingMood: null,
    lastMessageKey: null,
    lastMessageAtMs: -Infinity,
    lastTriggeredReelsBucket: -1,
    rotationCursor: 0,
  };
}

const TIER_SEVERITY: Record<GloryReelsTier, number> = {
  tier_0_9: 0,
  tier_10_19: 1,
  tier_20_29: 2,
  tier_30_39: 3,
  time_60m: 3,
  tier_40_59: 4,
  tier_60_plus: 5,
  time_120m: 5,
};

function resolveReelsTier(totalReelsToday: number): GloryReelsTier {
  const c = GLORY_REELS_MOOD_CONFIG;
  if (totalReelsToday >= c.REELS_TIER_CUTE_ANGRY) return "tier_60_plus";
  if (totalReelsToday >= c.REELS_TIER_STERN) return "tier_40_59";
  if (totalReelsToday >= c.REELS_TIER_ROTATE) return "tier_30_39";
  if (totalReelsToday >= c.REELS_TIER_SAD) return "tier_20_29";
  if (totalReelsToday >= c.REELS_TIER_CURIOUS) return "tier_10_19";
  return "tier_0_9";
}

function resolveEffectiveTier(
  totalReelsToday: number,
  totalSocialTimeTodayMs: number
): GloryReelsTier {
  const reelsTier = resolveReelsTier(totalReelsToday);
  const c = GLORY_REELS_MOOD_CONFIG;

  let timeTier: GloryReelsTier | null = null;
  if (totalSocialTimeTodayMs > c.SOCIAL_TIME_ANGRY_MS) {
    timeTier = "time_120m";
  } else if (totalSocialTimeTodayMs > c.SOCIAL_TIME_WORRIED_MS) {
    timeTier = "time_60m";
  }

  if (timeTier && TIER_SEVERITY[timeTier] >= TIER_SEVERITY[reelsTier]) {
    // Prefer reels tier if reels already reached 60+ or 30-39 at equal severity
    if (reelsTier === "tier_60_plus" && timeTier === "time_120m") return reelsTier;
    if (reelsTier === "tier_30_39" && timeTier === "time_60m") return reelsTier;
    return timeTier;
  }
  return reelsTier;
}

function pickRotatingMood30to39(
  prevState: GloryReelsMoodState
): { mood: GloryReelsMoodType; nextCursor: number } {
  const pool = GLORY_REELS_MOOD_CONFIG.ROTATING_MOODS_30_39;
  let idx = prevState.rotationCursor % pool.length;
  let candidate: GloryReelsMoodType = pool[idx];
  if (candidate === prevState.lastRotatingMood) {
    idx = (idx + 1) % pool.length;
    candidate = pool[idx];
  }
  return { mood: candidate, nextCursor: idx + 1 };
}

function pickNonRepeatingMessage(
  tier: Exclude<GloryReelsTier, "tier_0_9" | "tier_10_19">,
  lastMessageKey: string | null,
  seed: number
): GloryMoodMessageEntry {
  const pool = GLORY_REELS_MESSAGES[tier];
  const filtered = pool.filter((m) => m.key !== lastMessageKey);
  const candidates = filtered.length > 0 ? filtered : pool;
  const idx = Math.abs(seed) % candidates.length;
  return candidates[idx];
}

/**
 * Pure Glory mood & message evaluator for Reels Counter + Social Media usage.
 */
export function evaluateGloryReelsMood(
  input: GloryReelsMoodInput,
  prevState: GloryReelsMoodState = createInitialGloryReelsMoodState()
): GloryReelsMoodResult {
  const totalReels = Math.max(0, Math.floor(input.totalReelsToday || 0));
  const totalSocialMs = Math.max(0, Math.floor(input.totalSocialTimeTodayMs || 0));
  const nowMs = input.nowMs ?? Date.now();
  const lang: "en" | "bn" = input.lang === "bn" ? "bn" : "en";
  const c = GLORY_REELS_MOOD_CONFIG;

  const tier = resolveEffectiveTier(totalReels, totalSocialMs);
  const reelsBucket = Math.floor(totalReels / c.REELS_STEP_RETRIGGER);

  let mood: GloryReelsMoodType;
  let nextRotationCursor = prevState.rotationCursor;
  let nextLastRotatingMood = prevState.lastRotatingMood;

  switch (tier) {
    case "tier_0_9":
      mood = "happy";
      break;
    case "tier_10_19":
      mood = "curious";
      break;
    case "tier_20_29":
      mood = "sad";
      break;
    case "tier_30_39": {
      const picked = pickRotatingMood30to39(prevState);
      mood = picked.mood;
      nextRotationCursor = picked.nextCursor;
      nextLastRotatingMood = mood;
      break;
    }
    case "time_60m":
      mood = "worried";
      break;
    case "tier_40_59":
      mood = "stern";
      break;
    case "tier_60_plus":
    case "time_120m":
      mood = "cute_angry";
      break;
  }

  // Tiers 0-9 and 10-19 never emit a message
  if (tier === "tier_0_9" || tier === "tier_10_19") {
    return {
      mood,
      tier,
      message: null,
      messageKey: null,
      displayDurationMs: 0,
      nextState: {
        ...prevState,
        lastTier: tier,
        rotationCursor: nextRotationCursor,
        lastRotatingMood: nextLastRotatingMood,
      },
    };
  }

  const enteredNewTier = tier !== prevState.lastTier;
  const crossedTenReelsStep =
    totalReels >= c.REELS_TIER_SAD &&
    reelsBucket > prevState.lastTriggeredReelsBucket;
  const cooldownElapsed =
    nowMs - prevState.lastMessageAtMs >= c.MESSAGE_COOLDOWN_MS;

  const shouldShowMessage =
    cooldownElapsed && (enteredNewTier || crossedTenReelsStep);

  if (!shouldShowMessage) {
    return {
      mood,
      tier,
      message: null,
      messageKey: null,
      displayDurationMs: 0,
      nextState: {
        ...prevState,
        lastTier: tier,
        rotationCursor: nextRotationCursor,
        lastRotatingMood: nextLastRotatingMood,
      },
    };
  }

  const entry = pickNonRepeatingMessage(
    tier,
    prevState.lastMessageKey,
    totalReels + nextRotationCursor + Math.floor(totalSocialMs / 60000)
  );

  return {
    mood,
    tier,
    message: lang === "bn" ? entry.bn : entry.en,
    messageKey: entry.key,
    displayDurationMs: c.MESSAGE_DISPLAY_MS,
    nextState: {
      lastTier: tier,
      lastRotatingMood: nextLastRotatingMood,
      lastMessageKey: entry.key,
      lastMessageAtMs: nowMs,
      lastTriggeredReelsBucket: Math.max(
        prevState.lastTriggeredReelsBucket,
        reelsBucket
      ),
      rotationCursor: nextRotationCursor,
    },
  };
}
