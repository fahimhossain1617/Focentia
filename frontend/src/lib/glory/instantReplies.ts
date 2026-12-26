import type { AppState } from '@/types';

export type ActionId =
  | 'open_today'
  | 'open_planner'
  | 'open_focus'
  | 'open_timelog'
  | 'open_notes'
  | 'open_mind'
  | 'open_pdf'
  | 'open_learning'
  | 'open_diary'
  | 'open_settings'
  | 'open_blocker'
  | 'open_social_time'
  | 'open_notch_settings'
  | 'open_reminders'
  | 'start_focus_25'
  | 'new_task'
  | 'new_note'
  | 'change_theme'
  | 'change_language'
  | 'new_chat';

export interface InstantAppContext {
  state?: Partial<AppState>;
  isFocusRunning?: boolean;
  focusRemainingSeconds?: number;
  limitLeftPercent?: number;
  isNativeAndroid?: boolean;
  lang?: 'bn' | 'en';
}

export type InstantIntent = {
  id: string;
  patterns: { bn: string[]; banglish: string[]; en: string[] };
  replies: { bn: string[]; en: string[] };
  actions?: { labelBn: string; labelEn: string; run: ActionId }[];
  dynamic?: (ctx: InstantAppContext) => Record<string, string | number>;
  orbEmotion?: string;
  buttonOnly?: boolean;
  requiresNoPendingQuestion?: boolean;
};

export interface InstantReplyMatch {
  intentId: string;
  reply: string;
  lang: 'bn' | 'en';
  actions: { labelBn: string; labelEn: string; run: ActionId }[];
  orbEmotion: string;
  buttonOnly: boolean;
  source: 'local';
}

const lastVariantByIntent = new Map<string, number>();

export function resetInstantReplyVariantHistory(): void {
  lastVariantByIntent.clear();
}

export function normalizeForInstantMatch(raw: string): string {
  return (raw || '')
    .normalize('NFC')
    .toLowerCase()
    .trim()
    .replace(/['’]/g, '')
    .replace(/[.,!?;:"()[\]{}।—–\-_/\\|~`@#$%^&*+=<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function collapseRepeats(text: string): string {
  return text.replace(/(.)\1{2,}/g, '$1').replace(/([a-z])\1+/g, (m, ch) => {
    // Preserve common valid English double letters (ll, oo, ee, ss, tt, ff) when length === 2
    if (m.length === 2 && 'loestf'.includes(ch)) return m;
    return ch;
  });
}

function collapseAllRepeats(text: string): string {
  return text.replace(/(.)\1+/g, '$1');
}

function stripOptionalVocative(text: string): string {
  return text
    .replace(/\b(?:glory|bro|vai|bhai|friend|buddy|please|pls)\b/gi, ' ')
    .replace(/(?:^|\s)(?:গ্লোরি|ভাই|ভাইয়া|বন্ধু|প্লিজ|একটু)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toBnDigits(input: string | number): string {
  const digits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(input).replace(/\d/g, (d) => digits[Number(d)] ?? d);
}

function formatFocusRemaining(seconds: number, isBn: boolean): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (isBn) {
    return secs > 0
      ? `${toBnDigits(mins)} মিনিট ${toBnDigits(secs)} সেকেন্ড`
      : `${toBnDigits(mins)} মিনিট`;
  }
  return secs > 0 ? `${mins}m ${secs}s` : `${mins} min`;
}

function formatDhakaDateTime(isBn: boolean): { time: string; date: string } {
  const now = new Date();
  const time = new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-US', {
    timeZone: 'Asia/Dhaka',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now);
  const date = new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-US', {
    timeZone: 'Asia/Dhaka',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(now);
  return { time, date };
}

function getTodayIsoDhaka(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

// ============================================================================
// EDITABLE INSTANT REPLY INTENTS (0 TOKENS)
// ============================================================================
export const INSTANT_INTENTS: InstantIntent[] = [
  // ── 1. GREETINGS & SMALL TALK ─────────────────────────────────────────────
  {
    id: 'hello',
    patterns: {
      bn: ['হাই', 'হ্যালো', 'হ্যালোও', 'হেলো', 'হেলোও', 'হায়', 'কেমন চলছে', 'কী খবর', 'কি খবর', 'কী অবস্থা', 'কি অবস্থা'],
      banglish: ['hi', 'hello', 'helo', 'halo', 'ki khobor', 'ki obostha', 'kemon cholche'],
      en: ['hi', 'hello', 'hey', 'heya', 'hiya', 'good afternoon', 'good evening'],
    },
    replies: {
      bn: [
        'হাই! বলো, আজ কী নিয়ে কাজ করব?',
        'হ্যালো! বলো, আজ কোন কাজটা আগে ধরব?',
        'হাই! আমি শুনছি, আজ কীভাবে সাহায্য করতে পারি?',
      ],
      en: [
        'Hi! What shall we work on today?',
        'Hello! What would you like to focus on today?',
        'Hey! Ready whenever you are—what are we working on?',
      ],
    },
    orbEmotion: 'happy',
  },
  {
    id: 'salam',
    patterns: {
      bn: ['আসসালামু আলাইকুম', 'আসসালামুআলাইকুম', 'সালাম'],
      banglish: ['assalamu alaikum', 'assalamualaikum', 'salam', 'assalamualaikom'],
      en: ['assalamu alaikum', 'salam'],
    },
    replies: {
      bn: [
        'ওয়ালাইকুম আসসালাম। কেমন আছো?',
        'ওয়ালাইকুম আসসালাম। দিনটা কেমন যাচ্ছে তোমার?',
        'ওয়ালাইকুম আসসালাম। ভালো আছো তো?',
      ],
      en: [
        'Wa alaikum assalam. How are you?',
        'Wa alaikum assalam. How is your day going?',
        'Wa alaikum assalam. Hope you are doing well.',
      ],
    },
    orbEmotion: 'happy',
  },
  {
    id: 'morning',
    patterns: {
      bn: ['সুপ্রভাত', 'শুভ সকাল'],
      banglish: ['shuvo shokal', 'suprobhat', 'shuprobhat'],
      en: ['good morning', 'morning'],
    },
    replies: {
      bn: [
        'সুপ্রভাত! আজকের প্ল্যানটা দেখে নেবে?',
        'শুভ সকাল! আজকের কাজগুলো একনজরে দেখে শুরু করবে?',
        'সুপ্রভাত! আজকের দিনটা কীভাবে সাজাতে চাও?',
      ],
      en: [
        "Good morning! Want to see today's plan?",
        'Good morning! Ready to check your tasks for today?',
        'Morning! What is your top priority today?',
      ],
    },
    orbEmotion: 'happy',
  },
  {
    id: 'night',
    patterns: {
      bn: ['শুভ রাত্রি', 'শুভরাত্রি', 'শুভ রাত'],
      banglish: ['shuvo ratri', 'shuvo rat', 'ghumaite jai'],
      en: ['good night', 'goodnight', 'night'],
    },
    replies: {
      bn: [
        'শুভ রাত্রি। ভালো করে ঘুমাও।',
        'শুভ রাত্রি। আজকের জন্য যথেষ্ট হয়েছে, এখন বিশ্রাম নাও।',
        'শুভ রাত্রি। নিশ্চিন্তে ঘুমাও, কাল আবার দেখা হবে।',
      ],
      en: [
        'Good night. Sleep well.',
        'Good night. Rest well and recharge for tomorrow.',
        'Good night. Take care and get some good rest.',
      ],
    },
    orbEmotion: 'sleepy',
  },
  {
    id: 'how_are_you',
    patterns: {
      bn: ['কেমন আছো', 'কেমন আছেন', 'কেমন আছিস', 'তুমি কেমন আছো', 'ভালো আছো'],
      banglish: ['kemon acho', 'kmn aso', 'kemon aso', 'kmn acho', 'kemon achen', 'tumi kemon acho', 'valo acho', 'bhalo acho'],
      en: ['how are you', 'how r u', 'how are you doing', 'how is it going', 'whats up', 'sup'],
    },
    replies: {
      bn: [
        'আমি ভালো আছি। তুমি কেমন আছো?',
        'আমি একদম ঠিক আছি। তোমার দিন কেমন যাচ্ছে?',
        'ভালো আছি। তুমি কেমন আছো, পড়াশোনা বা কাজ কেমন চলছে?',
      ],
      en: [
        "I'm doing well. How are you?",
        "I'm doing great! How is your day going?",
        "All good here. How are you doing today?",
      ],
    },
    orbEmotion: 'happy',
  },
  {
    id: 'user_fine',
    patterns: {
      bn: ['ভালো আছি', 'আমি ভালো আছি', 'আলহামদুলিল্লাহ ভালো', 'ভালো'],
      banglish: ['valo achi', 'bhalo achi', 'ami valo achi', 'alhamdulillah valo'],
      en: ['im fine', 'i am fine', 'im good', 'i am good', 'doing good', 'doing well', 'all good'],
    },
    replies: {
      bn: [
        'শুনে ভালো লাগল। কোনো কাজে সাহায্য লাগবে?',
        'দারুণ! আজ কোন কাজটা নিয়ে এগোতে চাও?',
        'ভালো। বলো, এখন কোনো সাহায্য লাগবে কি?',
      ],
      en: [
        'Good to hear. Need help with anything?',
        'Glad to hear that. What would you like to work on?',
        'Nice! Let me know if you need help with anything.',
      ],
    },
    orbEmotion: 'happy',
  },
  {
    id: 'thanks',
    patterns: {
      bn: ['ধন্যবাদ', 'অনেক ধন্যবাদ', 'থ্যাংকস', 'থ্যাংক ইউ'],
      banglish: ['dhonnobad', 'onek dhonnobad', 'tnx'],
      en: ['thanks', 'thank you', 'thx', 'ty'],
    },
    replies: {
      bn: [
        'স্বাগতম।',
        'কোনো ব্যাপার না, পাশে আছি।',
        'স্বাগতম! আর কিছু লাগলে বলো।',
      ],
      en: [
        "You're welcome.",
        'Anytime! Happy to help.',
        "You're welcome. Let me know if you need anything else.",
      ],
    },
    orbEmotion: 'proud',
  },
  {
    id: 'bye',
    patterns: {
      bn: ['বাই', 'আল্লাহ হাফেজ', 'বিদায়', 'বিদায়', 'পরে কথা হবে'],
      banglish: ['bye', 'allah hafez', 'tata', 'pore kotha hobe'],
      en: ['bye', 'goodbye', 'see you', 'see you later'],
    },
    replies: {
      bn: [
        'আবার কথা হবে। ভালো থেকো।',
        'আল্লাহ হাফেজ। নিজের যত্ন নিও।',
        'পরে কথা হবে। ভালো থেকো!',
      ],
      en: [
        'Talk soon. Take care.',
        'Goodbye! Take care of yourself.',
        'See you later. Stay well.',
      ],
    },
    orbEmotion: 'happy',
  },
  {
    id: 'praise',
    patterns: {
      bn: ['তুমি ভালো', 'তুমি অনেক ভালো', 'তুমি সেরা', 'দারুণ', 'খুব ভালো'],
      banglish: ['tumi valo', 'tumi bhalo', 'tumi sera', 'darun'],
      en: ['good job', 'well done', 'you are great', 'you are awesome', 'nice job'],
    },
    replies: {
      bn: [
        'ধন্যবাদ, শুনে ভালো লাগল।',
        'অনেক ধন্যবাদ! চেষ্টা করছি তোমার কাজ সহজ করতে।',
        'শুনে খুব ভালো লাগল। আর কোনো সাহায্য লাগবে?',
      ],
      en: [
        'Thank you, glad to hear that.',
        'Thanks! Always here to help you stay on track.',
        'Appreciate that! What should we tackle next?',
      ],
    },
    orbEmotion: 'proud',
  },
  {
    id: 'ack',
    patterns: {
      bn: ['হুম', 'হু', 'আচ্ছা', 'ঠিক আছে', 'হ্যাঁ', 'না', 'বুঝলাম'],
      banglish: ['ok', 'okay', 'hmm', 'hm', 'accha', 'thik ache', 'bujhlam'],
      en: ['ok', 'okay', 'yes', 'no', 'yup', 'nope', 'got it', 'alright', 'sure'],
    },
    replies: {
      bn: [
        'ঠিক আছে। কিছু লাগলে বলো।',
        'আচ্ছা। পরের কোনো কাজে সাহায্য লাগলে জানিও।',
      ],
      en: [
        'Got it. Let me know if you need anything.',
        'Alright. Tell me whenever you want to do something next.',
      ],
    },
    orbEmotion: 'idle',
    requiresNoPendingQuestion: true,
  },

  // ── 2. ABOUT GLORY & FOCENTIA ─────────────────────────────────────────────
  {
    id: 'who',
    patterns: {
      bn: ['তুমি কে', 'কে তুমি', 'তোমার নাম কী', 'তোমার নাম কি', 'তোমার পরিচয়', 'তোমার পরিচয়', 'গ্লোরি কে'],
      banglish: ['tumi ke', 'tomar nam ki', 'tomar porichoy', 'glory ke'],
      en: ['who are you', 'whats your name', 'what is your name', 'who is glory', 'introduce yourself'],
    },
    replies: {
      bn: [
        'আমি Glory, Focentia-র AI সহকারী। পড়াশোনা আর কাজ গুছিয়ে রাখতে সাহায্য করি।',
        'আমি Glory—Focentia অ্যাপের সহকারী। তোমার প্ল্যান, ফোকাস টাইমার আর নোট গোছাতে সাহায্য করি।',
      ],
      en: [
        "I'm Glory, Focentia's AI assistant. I help you organise study and work.",
        "I'm Glory, your assistant inside Focentia for planning, focus sessions, and notes.",
      ],
    },
    orbEmotion: 'happy',
  },
  {
    id: 'creator',
    patterns: {
      bn: ['তোমাকে কে বানিয়েছে', 'তোমাকে কে বানিয়েছে', 'কে বানিয়েছে', 'কে বানিয়েছে', 'তোমাকে কে তৈরি করেছে'],
      banglish: ['tomake ke banaise', 'ke banaise', 'ke banise', 'ke toiri koreche'],
      en: ['who made you', 'who created you', 'who built you'],
    },
    replies: {
      bn: [
        'আমাকে Focentia-র জন্য বানানো হয়েছে।',
        'Focentia টিম আমাকে তৈরি করেছে তোমার পড়াশোনা আর দৈনন্দিন কাজ সহজ করার জন্য।',
      ],
      en: [
        'I was built for Focentia.',
        'I was created for Focentia to help you organise your study and daily work.',
      ],
    },
    orbEmotion: 'idle',
  },
  {
    id: 'human',
    patterns: {
      bn: ['তুমি কি মানুষ', 'তুমি কী মানুষ', 'তুমি কি রোবট', 'তুমি কি এআই'],
      banglish: ['tumi ki manush', 'tumi ki robot', 'tumi ki ai'],
      en: ['are you human', 'are you a person', 'are you a robot', 'are you ai'],
    },
    replies: {
      bn: [
        'না, আমি মানুষ না, একটা AI। ভুলও হতে পারে।',
        'আমি মানুষ নই, আমি একটা AI সহকারী। তাই মাঝেমধ্যে ভুল হতে পারে।',
      ],
      en: [
        "No, I'm an AI, not a person. I can make mistakes.",
        "I'm not human—I'm an AI assistant, so I can make mistakes sometimes.",
      ],
    },
    orbEmotion: 'curious',
  },
  {
    id: 'can_do',
    patterns: {
      bn: ['তুমি কী কী পারো', 'তুমি কি কি পারো', 'তুমি কী করতে পারো', 'তুমি কি করতে পারো', 'তোমার কাজ কী'],
      banglish: ['tumi ki ki paro', 'tumi ki korte paro', 'tomar kaj ki'],
      en: ['what can you do', 'what do you do', 'how can you help', 'your features'],
    },
    replies: {
      bn: [
        'প্ল্যান বানানো, টাস্ক যোগ করা, ফোকাস টাইমার, নোট গোছানো, রোডম্যাপ, রিমাইন্ডার, PDF পড়া, অ্যাপ ব্লক করা। কোনটা দিয়ে শুরু করব?',
        'আমি তোমার প্ল্যানার সাজানো, ফোকাস টাইমার চালানো, নোট তৈরি ও গোছানো, টাইম লগ, রোডম্যাপ আর অ্যাপ ব্লক করতে সাহায্য করতে পারি। কোনটা দিয়ে শুরু করবে?',
      ],
      en: [
        'Plans, tasks, focus timer, notes, roadmaps, reminders, PDF reading and app blocking. Where shall we start?',
        'I can help you plan tasks, run focus timers, organise notes, log study time, build roadmaps, and block distracting apps. What would you like to try?',
      ],
    },
    orbEmotion: 'proud',
  },
  {
    id: 'about_app',
    patterns: {
      bn: ['focentia কী', 'focentia কি', 'ফোসেন্টিয়া কী', 'ফোসেন্টিয়া কী', 'এই অ্যাপ কী'],
      banglish: ['focentia ki', 'ei app ki', 'app ta ki'],
      en: ['what is focentia', 'about focentia', 'what is this app'],
    },
    replies: {
      bn: [
        'Focentia হলো পড়াশোনা আর কাজের অ্যাপ: প্ল্যানার, ফোকাস টাইমার, নোট, ডায়েরি আর টাইম লগ এক জায়গায়।',
        'Focentia একটি লোকাল-ফার্স্ট স্টাডি ও প্রোডাক্টিভিটি অ্যাপ—এখানে প্ল্যানার, ফোকাস টাইমার, নোটস, মাইন্ড স্পেস, ডায়েরি ও টাইম লগ সব একসাথে আছে।',
      ],
      en: [
        'Focentia is a study and productivity app: planner, focus timer, notes, diary and time log in one place.',
        'Focentia brings your planner, focus timer, notes, mind space, private diary, and study time log together in one local-first app.',
      ],
    },
    orbEmotion: 'happy',
  },
  {
    id: 'privacy',
    patterns: {
      bn: ['আমার ডেটা কি নিরাপদ', 'আমার তথ্য কি নিরাপদ', 'প্রাইভেসি কেমন', 'ডেটা কি সেফ'],
      banglish: ['amar data ki nirapod', 'data ki safe', 'privacy kemon'],
      en: ['is my data safe', 'is my data private', 'how is my privacy', 'privacy policy'],
    },
    replies: {
      bn: [
        'তোমার ডেটা আগে ডিভাইসে থাকে, সিঙ্কের আগে এনক্রিপ্ট হয়। তবে Glory-কে পাঠানো মেসেজ আর ফাইল উত্তর তৈরির জন্য Google Gemini-তে যায়।',
        'তোমার অ্যাপের ডেটা ডিভাইসেই সংরক্ষিত থাকে এবং ক্লাউডে যাওয়ার আগে এনক্রিপ্ট হয়। শুধু Glory-কে পাঠানো বার্তা ও ফাইল প্রসেসিংয়ের জন্য Google Gemini-তে যায়।',
      ],
      en: [
        'Your data stays on your device first and is encrypted before sync. Messages and files you send to Glory go to Google Gemini to create replies.',
        'Your data is stored locally first and encrypted before sync. Only messages and files you send in Glory chat are sent to Google Gemini for processing.',
      ],
    },
    orbEmotion: 'caring',
  },

  // ── 3. APP BUTTONS (SHORT LINE + REAL BUTTON) ────────────────────────────
  {
    id: 'btn_home',
    patterns: {
      bn: ['হোম খুলো', 'হোমে যাব', 'হোম বাটন দাও', 'ড্যাশবোর্ড খুলো', 'ড্যাশবোর্ড বাটন দাও'],
      banglish: ['home khulo', 'home button dao', 'dashboard khulo', 'dashboard e jabo'],
      en: ['open home', 'go to home', 'home button', 'open dashboard', 'dashboard button', 'where is home'],
    },
    replies: {
      bn: ['এই নাও।', 'হোম খোলার বাটন দিলাম।'],
      en: ['Here you go.', 'Here is the Home button.'],
    },
    actions: [{ labelBn: 'হোম খুলো', labelEn: 'Open Home', run: 'open_today' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'btn_planner',
    patterns: {
      bn: ['প্ল্যানার খুলো', 'প্ল্যানার বাটন দাও', 'প্ল্যানারের বাটন দাও', 'প্ল্যানার আইকন', 'প্ল্যানার আইকন দাও', 'প্ল্যানারে যাব', 'প্ল্যানার কোথায়', 'প্ল্যানার কোথায়'],
      banglish: ['planner khulo', 'planner button dao', 'planner icon dao', 'planner icon', 'planner e jabo', 'planner kothay'],
      en: ['open planner', 'go to planner', 'planner button', 'planner icon', 'give me the planner button', 'give me the planner icon', 'give me a planner icon', 'show planner button', 'where is planner'],
    },
    replies: {
      bn: ['এই নাও।', 'প্ল্যানার খোলার বাটন দিলাম।'],
      en: ['Here you go.', 'Here is the Planner button.'],
    },
    actions: [{ labelBn: 'প্ল্যানার খুলো', labelEn: 'Open Planner', run: 'open_planner' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'btn_focus',
    patterns: {
      bn: ['ফোকাস খুলো', 'ফোকাস টাইমার খুলো', 'ফোকাস বাটন দাও', 'ফোকাসের বাটন দাও', 'ফোকাস আইকন', 'ফোকাসে যাব', 'ফোকাস কোথায়', 'ফোকাস কোথায়'],
      banglish: ['focus khulo', 'focus button dao', 'fokaser baton dao', 'focus er button dao', 'focus icon', 'focus e jabo', 'focus kothay', 'timer khulo'],
      en: ['open focus', 'open focus timer', 'focus button', 'focus icon', 'give me a focus button', 'give me the focus button', 'timer button', 'where is focus'],
    },
    replies: {
      bn: ['এই নাও।', 'ফোকাস টাইমারের বাটন দিলাম।'],
      en: ['Here you go.', 'Here is the Focus Timer button.'],
    },
    actions: [{ labelBn: 'ফোকাস টাইমার খুলো', labelEn: 'Open Focus Timer', run: 'open_focus' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'btn_timelog',
    patterns: {
      bn: ['টাইম লগ খুলো', 'টাইম লগ বাটন দাও', 'টাইম লগের বাটন দাও', 'টাইম লগে যাব', 'টাইম লগ কোথায়', 'টাইম লগ কোথায়'],
      banglish: ['time log khulo', 'timelog khulo', 'time log button dao', 'time log kothay'],
      en: ['open time log', 'open timelog', 'time log button', 'where is time log'],
    },
    replies: {
      bn: ['এই নাও।', 'টাইম লগের বাটন দিলাম।'],
      en: ['Here you go.', 'Here is the Time Log button.'],
    },
    actions: [{ labelBn: 'টাইম লগ খুলো', labelEn: 'Open Time Log', run: 'open_timelog' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'btn_notes',
    patterns: {
      bn: ['নোটস খুলো', 'নোট খুলো', 'নোটস বাটন দাও', 'নোটের বাটন দাও', 'নোটসের বাটন দাও', 'নোটস আইকন', 'নোটসে যাব', 'নোটস কোথায়', 'নোটস কোথায়'],
      banglish: ['notes khulo', 'note khulo', 'notes button dao', 'noter baton dao', 'notes er button dao', 'notes kothay'],
      en: ['open notes', 'open notes and files', 'notes button', 'notes icon', 'give me a notes button', 'give me the notes button', 'where is notes'],
    },
    replies: {
      bn: ['এই নাও।', 'নোটস ও ফাইলসের বাটন দিলাম।'],
      en: ['Here you go.', 'Here is the Notes & Files button.'],
    },
    actions: [{ labelBn: 'নোটস ও ফাইলস খুলো', labelEn: 'Open Notes & Files', run: 'open_notes' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'btn_pdf',
    patterns: {
      bn: ['পিডিএফ খুলো', 'পিডিএফ রিডার খুলো', 'পিডিএফ বাটন দাও', 'পিডিএফ আইকন'],
      banglish: ['pdf khulo', 'pdf button dao', 'pdf reader khulo'],
      en: ['open pdf', 'open pdf reader', 'pdf button', 'pdf icon', 'give me pdf button'],
    },
    replies: {
      bn: ['এই নাও।', 'PDF রিডারের বাটন দিলাম।'],
      en: ['Here you go.', 'Here is the PDF Reader button.'],
    },
    actions: [{ labelBn: 'PDF রিডার খুলো', labelEn: 'Open PDF Reader', run: 'open_pdf' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'btn_mind',
    patterns: {
      bn: ['মাইন্ড খুলো', 'মাইন্ড স্পেস খুলো', 'মাইন্ড বাটন দাও', 'মাইন্ডে যাব', 'মাইন্ড কোথায়'],
      banglish: ['mind khulo', 'mind space khulo', 'my mind khulo', 'mind button dao'],
      en: ['open my mind', 'open mind space', 'my mind button', 'where is my mind'],
    },
    replies: {
      bn: ['এই নাও।', 'মাইন্ড স্পেসের বাটন দিলাম।'],
      en: ['Here you go.', 'Here is the My Mind button.'],
    },
    actions: [{ labelBn: 'মাইন্ড স্পেস খুলো', labelEn: 'Open My Mind', run: 'open_mind' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'btn_learning',
    patterns: {
      bn: ['লার্নিং হাব খুলো', 'লার্নিং খুলো', 'লার্নিং বাটন দাও', 'লার্নিংয়ে যাব'],
      banglish: ['learning hub khulo', 'learning khulo', 'learning button dao'],
      en: ['open learning hub', 'learning hub button', 'where is learning hub'],
    },
    replies: {
      bn: ['এই নাও।', 'লার্নিং হাবের বাটন দিলাম।'],
      en: ['Here you go.', 'Here is the Learning Hub button.'],
    },
    actions: [{ labelBn: 'লার্নিং হাব খুলো', labelEn: 'Open Learning Hub', run: 'open_learning' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'btn_reminders',
    patterns: {
      bn: ['রিমাইন্ডার খুলো', 'রিমাইন্ডার বাটন দাও', 'রিমাইন্ডারে যাব'],
      banglish: ['reminders khulo', 'reminder khulo', 'reminder button dao'],
      en: ['open reminders', 'reminders button', 'where are reminders'],
    },
    replies: {
      bn: ['এই নাও।', 'প্ল্যানারে রিমাইন্ডার সেট করতে পারবে।'],
      en: ['Here you go.', 'You can manage reminders in Planner.'],
    },
    actions: [{ labelBn: 'রিমাইন্ডার খুলো', labelEn: 'Open Reminders', run: 'open_reminders' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'btn_blocker',
    patterns: {
      bn: ['ব্লকার খুলো', 'অ্যাপ ব্লকার খুলো', 'ব্লকার বাটন দাও', 'অ্যাপ ব্লকার কোথায়', 'অ্যাপ ব্লকার কোথায়'],
      banglish: ['blocker khulo', 'app blocker khulo', 'blocker button dao', 'blocker kothay'],
      en: ['open blocker', 'open distraction blocker', 'blocker button', 'where is blocker'],
    },
    replies: {
      bn: ['এই নাও।', 'ডিস্ট্র্যাকশন ব্লকারের বাটন দিলাম।'],
      en: ['Here you go.', 'Here is the Distraction Blocker button.'],
    },
    actions: [{ labelBn: 'ব্লকার খুলো', labelEn: 'Open Blocker', run: 'open_blocker' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'howto_blocker',
    patterns: {
      bn: ['কীভাবে ব্লক করব', 'কিভাবে ব্লক করব', 'অ্যাপ ব্লক করব কীভাবে', 'অ্যাপ ব্লক করব কিভাবে', 'অ্যাপ ব্লক করে কীভাবে'],
      banglish: ['kivabe block korbo', 'app block korbo kivabe', 'how to block apps'],
      en: ['how to block', 'how do i block apps', 'how to use distraction blocker'],
    },
    replies: {
      bn: [
        '১) Focus বা Blocker স্ক্রিনে যাও।\n২) "Always block", "Schedule" বা "During focus" বেছে অ্যাপ সিলেক্ট করো।\n৩) Usage Access ও Overlay পারমিশন দিয়ে চালু করো।',
      ],
      en: [
        '1) Open Focus / Distraction Blocker.\n2) Pick apps under Always block, Schedule, or During focus.\n3) Grant Usage Access & Overlay permission to activate.',
      ],
    },
    actions: [{ labelBn: 'ব্লকার খুলো', labelEn: 'Open Blocker', run: 'open_blocker' }],
    orbEmotion: 'focused',
  },
  {
    id: 'btn_settings',
    patterns: {
      bn: ['সেটিংস খুলো', 'সেটিংস বাটন দাও', 'সেটিংসে যাব', 'সেটিংস কোথায়', 'সেটিংস কোথায়'],
      banglish: ['settings khulo', 'settings button dao', 'settings e jabo', 'settings kothay'],
      en: ['open settings', 'go to settings', 'settings button', 'where is settings'],
    },
    replies: {
      bn: ['এই নাও।', 'সেটিংসের বাটন দিলাম।'],
      en: ['Here you go.', 'Here is the Settings button.'],
    },
    actions: [{ labelBn: 'সেটিংস খুলো', labelEn: 'Open Settings', run: 'open_settings' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'btn_notch_settings',
    patterns: {
      bn: ['নচ সেটিংস খুলো', 'নচ সেটিংস', 'নচ বাটন দাও'],
      banglish: ['notch settings khulo', 'notch settings', 'notch button dao'],
      en: ['open notch settings', 'notch settings', 'notch settings button'],
    },
    replies: {
      bn: ['এই নাও।', 'সেটিংসে গিয়ে নচ কন্ট্রোল করতে পারবে।'],
      en: ['Here you go.', 'You can configure Notch inside Settings.'],
    },
    actions: [{ labelBn: 'নচ সেটিংস খুলো', labelEn: 'Open Notch Settings', run: 'open_notch_settings' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'btn_social_time',
    patterns: {
      bn: ['সোশ্যাল টাইম খুলো', 'সোশ্যাল টাইম বাটন দাও', 'সোশ্যাল টাইম কোথায়'],
      banglish: ['social time khulo', 'social time button dao', 'social time kothay'],
      en: ['open social time', 'social time button', 'where is social time'],
    },
    replies: {
      bn: ['এই নাও।', 'হোম ড্যাশবোর্ডে সোশ্যাল টাইম দেখতে পাবে।'],
      en: ['Here you go.', 'You can view Social Time on Home.'],
    },
    actions: [{ labelBn: 'সোশ্যাল টাইম দেখো', labelEn: 'Open Social Time', run: 'open_social_time' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'btn_account_safety',
    patterns: {
      bn: ['লগআউট করব', 'লগ আউট', 'অ্যাকাউন্ট ডিলিট', 'ডেটা মুছব', 'পেমেন্ট করব'],
      banglish: ['logout korbo', 'account delete', 'data wipe'],
      en: ['logout', 'log out', 'delete account', 'wipe data', 'payment'],
    },
    replies: {
      bn: ['নিরাপত্তার জন্য এই কাজটি আমি নিজে করি না। নিচের বাটন থেকে সেটিংসে গিয়ে নিজে করতে পারবে।'],
      en: ['For your safety, I do not run this automatically. You can open Settings below to do it yourself.'],
    },
    actions: [{ labelBn: 'সেটিংস খুলো', labelEn: 'Open Settings', run: 'open_settings' }],
    buttonOnly: true,
    orbEmotion: 'caring',
  },
  {
    id: 'ctrl_start_focus_25',
    patterns: {
      bn: ['২৫ মিনিট ফোকাস বাটন দাও', '২৫ মিনিটের ফোকাস শুরু করো'],
      banglish: ['25 min focus button dao', 'start 25 min focus button'],
      en: ['start 25 min focus button', '25 min focus button'],
    },
    replies: {
      bn: ['এই নাও।'],
      en: ['Here you go.'],
    },
    actions: [{ labelBn: '২৫ মিনিট ফোকাস শুরু', labelEn: 'Start 25 min focus', run: 'start_focus_25' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'ctrl_new_task',
    patterns: {
      bn: ['নতুন টাস্ক বাটন দাও', 'নতুন টাস্ক খুলো'],
      banglish: ['new task button dao', 'notun task button'],
      en: ['new task button', 'add task button'],
    },
    replies: {
      bn: ['এই নাও।'],
      en: ['Here you go.'],
    },
    actions: [{ labelBn: 'নতুন টাস্ক', labelEn: 'New task', run: 'new_task' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'ctrl_new_note',
    patterns: {
      bn: ['নতুন নোট বাটন দাও', 'নতুন নোট খুলো'],
      banglish: ['new note button dao', 'notun note button'],
      en: ['new note button', 'add note button'],
    },
    replies: {
      bn: ['এই নাও।'],
      en: ['Here you go.'],
    },
    actions: [{ labelBn: 'নতুন নোট', labelEn: 'New note', run: 'new_note' }],
    buttonOnly: true,
    orbEmotion: 'focused',
  },
  {
    id: 'ctrl_theme',
    patterns: {
      bn: ['থিম বদলাও', 'থিম পরিবর্তন করো', 'ডার্ক মোড দাও', 'লাইট মোড দাও'],
      banglish: ['theme change koro', 'theme bodlao', 'change theme'],
      en: ['change theme', 'switch theme', 'toggle theme', 'change theme button'],
    },
    replies: {
      bn: ['এই নাও।', 'নিচের বাটনে চাপলেই থিম বদলে যাবে।'],
      en: ['Here you go.', 'Tap below to switch the theme.'],
    },
    actions: [{ labelBn: 'থিম বদলাও', labelEn: 'Change theme', run: 'change_theme' }],
    buttonOnly: true,
    orbEmotion: 'happy',
  },
  {
    id: 'ctrl_language',
    patterns: {
      bn: ['ভাষা বদলাও', 'ভাষা পরিবর্তন করো', 'ইংরেজি করো', 'বাংলা করো'],
      banglish: ['bhasha bodlao', 'language change koro', 'change language'],
      en: ['change language', 'switch language', 'language button'],
    },
    replies: {
      bn: ['এই নাও।', 'নিচের বাটনে চাপলেই ভাষা বদলে যাবে।'],
      en: ['Here you go.', 'Tap below to switch language.'],
    },
    actions: [{ labelBn: 'ভাষা বদলাও', labelEn: 'Change language', run: 'change_language' }],
    buttonOnly: true,
    orbEmotion: 'happy',
  },
  {
    id: 'ctrl_new_chat',
    patterns: {
      bn: ['নতুন চ্যাট', 'নতুন চ্যাট শুরু করো', 'নিউ চ্যাট'],
      banglish: ['notun chat', 'new chat koro'],
      en: ['new chat', 'start new chat', 'new chat button'],
    },
    replies: {
      bn: ['এই নাও।'],
      en: ['Here you go.'],
    },
    actions: [{ labelBn: 'নতুন চ্যাট', labelEn: 'New chat', run: 'new_chat' }],
    buttonOnly: true,
    orbEmotion: 'happy',
  },

  // ── 4. ANSWERS FROM REAL APP DATA (0 TOKENS) ──────────────────────────────
  {
    id: 'pending_tasks',
    patterns: {
      bn: ['কয়টা কাজ বাকি', 'কয়টা কাজ বাকি', 'কতগুলো টাস্ক বাকি', 'বাকি টাস্ক', 'কতগুলো কাজ বাকি'],
      banglish: ['koyta kaj baki', 'koyta task baki', 'pending tasks'],
      en: ['pending tasks', 'how many tasks left', 'tasks left', 'my pending tasks'],
    },
    replies: {
      bn: ['তোমার {count}টা টাস্ক বাকি আছে।'],
      en: ['You have {count} pending task(s).'],
    },
    actions: [{ labelBn: 'প্ল্যানার খুলো', labelEn: 'Open Planner', run: 'open_planner' }],
    dynamic: (ctx) => {
      const tasks = Array.isArray(ctx.state?.tasks) ? ctx.state!.tasks : [];
      const count = tasks.filter((t) => t.status !== 'completed').length;
      return { count: ctx.lang === 'en' ? count : toBnDigits(count) };
    },
    orbEmotion: 'focused',
  },
  {
    id: 'today_plan',
    patterns: {
      bn: ['আজকের প্ল্যান কী', 'আজকের প্ল্যান', 'আজ কী কী কাজ আছে', 'আজকের টাস্ক কী', 'আজকের রুটিন'],
      banglish: ['ajker plan ki', 'ajker kaj ki', 'ajker task ki'],
      en: ["today's plan", 'todays plan', 'what is my plan today', 'today tasks', 'my tasks today'],
    },
    replies: {
      bn: ['{planText}'],
      en: ['{planText}'],
    },
    actions: [{ labelBn: 'প্ল্যানার খুলো', labelEn: 'Open Planner', run: 'open_planner' }],
    dynamic: (ctx) => {
      const tasks = Array.isArray(ctx.state?.tasks) ? ctx.state!.tasks : [];
      const today = getTodayIsoDhaka();
      const todayTasks = tasks
        .filter((t) => (t.targetDate || t.date) === today && t.status !== 'completed')
        .slice(0, 5);
      if (todayTasks.length === 0) {
        return {
          planText:
            ctx.lang === 'en'
              ? 'No tasks scheduled for today. Want to add one?'
              : 'আজ কোনো টাস্ক নেই। যোগ করবে?',
        };
      }
      const list = todayTasks.map((t, i) => `${ctx.lang === 'en' ? i + 1 : toBnDigits(i + 1)}. ${t.title}`).join('\n');
      return {
        planText:
          ctx.lang === 'en'
            ? `Today's tasks:\n${list}`
            : `আজকের কাজগুলো:\n${list}`,
      };
    },
    orbEmotion: 'focused',
  },
  {
    id: 'focus_status',
    patterns: {
      bn: ['ফোকাস টাইমারের অবস্থা', 'ফোকাস চলছে', 'টাইমার কতক্ষণ বাকি'],
      banglish: ['focus status', 'timer koto baki', 'focus cholche'],
      en: ['focus status', 'timer status', 'how much focus time left'],
    },
    replies: {
      bn: ['{focusText}'],
      en: ['{focusText}'],
    },
    actions: [{ labelBn: 'ফোকাস টাইমার খুলো', labelEn: 'Open Focus Timer', run: 'open_focus' }],
    dynamic: (ctx) => {
      const isBn = ctx.lang !== 'en';
      if (ctx.isFocusRunning) {
        const rem = formatFocusRemaining(ctx.focusRemainingSeconds || 0, isBn);
        return {
          focusText: isBn
            ? `ফোকাস টাইমার চলছে—বাকি আছে ${rem}।`
            : `Focus timer is running—${rem} remaining.`,
        };
      }
      return {
        focusText: isBn
          ? 'এখন কোনো ফোকাস টাইমার চলছে না।'
          : 'No focus timer is running right now.',
      };
    },
    orbEmotion: 'focused',
  },
  {
    id: 'time_date',
    patterns: {
      bn: ['এখন কয়টা বাজে', 'এখন কয়টা বাজে', 'সময় কত', 'সময় কত', 'আজ কী তারিখ', 'আজ কত তারিখ'],
      banglish: ['ekhon koyta baje', 'aj koto tarikh', 'time koto'],
      en: ['what time is it', 'current time', 'whats the date', 'what is today date', 'date and time'],
    },
    replies: {
      bn: ['এখন সময় {time}, {date}।'],
      en: ['It is {time} on {date} (Asia/Dhaka).'],
    },
    dynamic: (ctx) => formatDhakaDateTime(ctx.lang !== 'en'),
    orbEmotion: 'idle',
  },
  {
    id: 'limit_left',
    patterns: {
      bn: ['কতটুকু লিমিট বাকি', 'লিমিট কত বাকি', 'আমার লিমিট কত'],
      banglish: ['koto limit baki', 'limit koto baki', 'amar limit koto'],
      en: ['how much limit left', 'limit left', 'my quota', 'daily limit'],
    },
    replies: {
      bn: ['আজ তোমার {percent}% লিমিট বাকি আছে।'],
      en: ['You have {percent}% of your daily limit left.'],
    },
    dynamic: (ctx) => {
      const pct = Math.max(0, Math.min(100, Math.round(ctx.limitLeftPercent ?? 100)));
      return { percent: ctx.lang === 'en' ? pct : toBnDigits(pct) };
    },
    orbEmotion: 'idle',
  },
];

// ============================================================================
// MATCHING ENGINE (STRICT WHOLE-MESSAGE, ZERO SUBSTRING BUGS)
// ============================================================================
const NEGATION_RE =
  /\b(don'?t|do\s+not|not|never|cancel|avoid|stop\s+opening)\b|(?:^|\s)(?:না|নয়|নই|খুলো\s*না|খুলবা\s*না|করো\s*না|লাগবে\s*না|দরকার\s*নেই|koro\s*na|khulo\s*na|lagbe\s*na|chai\s*na)(?=\s|$)/i;

const FOLLOW_UP_RE =
  /^(?:why|how|explain|more|details?|elaborate|কেন|কীভাবে|কিভাবে|আরেকটু\s*বলো|আরো\s*বলো|বিস্তারিত\s*বলো|karon|aro\s*bolo|bujhie\s*bolo)$/i;

const MULTI_CLAUSE_RE =
  /\b(explain|calculate|solve|write|summarize|summarise|translate|compare|teach)\b|ব্যাখ্যা|সমাধান|সারসংক্ষেপ|লিখে\s*দাও/i;

function pickVariant(intentId: string, variants: string[], forceDifferent: boolean = false): string {
  if (variants.length === 0) return '';
  if (variants.length === 1) return variants[0];
  const lastIdx = lastVariantByIntent.get(intentId);
  let nextIdx = forceDifferent && lastIdx !== undefined ? (lastIdx + 1) % variants.length : 0;
  if (!forceDifferent && lastIdx !== undefined) {
    nextIdx = (lastIdx + 1) % variants.length;
  }
  lastVariantByIntent.set(intentId, nextIdx);
  return variants[nextIdx];
}

function interpolateTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) =>
    key in vars ? String(vars[key]) : `{${key}}`
  );
}

export function matchInstantReply(params: {
  rawMessage: string;
  detectedLang: 'bn' | 'en';
  hasAttachments?: boolean;
  lastAssistantAskedQuestion?: boolean;
  forceDifferentVariant?: boolean;
  appContext?: InstantAppContext;
}): InstantReplyMatch | null {
  if (params.hasAttachments) return null;

  const norm = normalizeForInstantMatch(params.rawMessage);
  if (!norm) return null;

  // Follow-ups depending on prior answer always go to Gemini
  if (FOLLOW_UP_RE.test(norm)) return null;

  // Negation or multi-request explanatory clauses go to Gemini
  if (MULTI_CLAUSE_RE.test(norm)) return null;

  const collapsed = collapseRepeats(norm);
  const fullyCollapsed = collapseAllRepeats(norm);
  const withoutVocative = stripOptionalVocative(norm);
  const collapsedNoVoc = collapseRepeats(withoutVocative);
  const fullyCollapsedNoVoc = collapseAllRepeats(withoutVocative);

  const candidates = Array.from(
    new Set([norm, collapsed, fullyCollapsed, withoutVocative, collapsedNoVoc, fullyCollapsedNoVoc].filter(Boolean))
  );

  // Check negation unless it's a standalone "no" / "না" acknowledgment
  const isStandaloneNo = candidates.some((c) => c === 'no' || c === 'না' || c === 'nope');
  if (!isStandaloneNo && NEGATION_RE.test(norm)) {
    return null;
  }

  for (const intent of INSTANT_INTENTS) {
    if (intent.requiresNoPendingQuestion && params.lastAssistantAskedQuestion) {
      continue;
    }

    const allPatterns = [
      ...intent.patterns.bn,
      ...intent.patterns.banglish,
      ...intent.patterns.en,
    ].map((p) => normalizeForInstantMatch(p));

    const matched = candidates.some((cand) =>
      allPatterns.some((pat) => cand === pat || collapseRepeats(cand) === collapseRepeats(pat))
    );

    if (!matched) continue;

    // Blocker on web/desktop notice
    if (intent.id === 'btn_blocker' && params.appContext && params.appContext.isNativeAndroid === false) {
      const lang = params.detectedLang;
      return {
        intentId: intent.id,
        reply:
          lang === 'bn'
            ? 'ব্লকিং শুধু Android অ্যাপে কাজ করে।'
            : 'App blocking works in the Android app only.',
        lang,
        actions: [],
        orbEmotion: 'caring',
        buttonOnly: false,
        source: 'local',
      };
    }

    const lang = params.detectedLang;
    const pool = lang === 'bn' ? intent.replies.bn : intent.replies.en;
    const rawTemplate = pickVariant(intent.id, pool, params.forceDifferentVariant);
    const vars = intent.dynamic
      ? intent.dynamic({ ...(params.appContext || {}), lang })
      : {};
    const reply = interpolateTemplate(rawTemplate, vars);

    return {
      intentId: intent.id,
      reply,
      lang,
      actions: intent.actions || [],
      orbEmotion: intent.orbEmotion || 'idle',
      buttonOnly: Boolean(intent.buttonOnly),
      source: 'local',
    };
  }

  return null;
}
