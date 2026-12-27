/**
 * Reusable learning prompt builders for Glory AI:
 * - Single public YouTube video lesson breakdowns
 * - Lecture audio structured notes
 * - Step-by-step coding tutor & complete-file project builder
 * - Visual teaching diagram JSON maps (tree, converging, roadmap)
 *
 * Pure TypeScript, zero node:* imports (Capacitor static export compatible).
 */

import type { GloryDiagramLayout } from '@/types/glory';

export interface YouTubeLessonPromptOptions {
  canonicalUrl: string;
  userRequest?: string;
  lang?: 'bn' | 'en';
  includeQuiz?: boolean;
  strippedPlaylist?: boolean;
}

export interface LectureAudioPromptOptions {
  fileName?: string;
  userRequest?: string;
  lang?: 'bn' | 'en';
}

export interface CodingTutorPromptOptions {
  topic: string;
  programmingLanguage?: string;
  level?: 'beginner' | 'intermediate' | 'advanced';
  isLargeProject?: boolean;
  lang?: 'bn' | 'en';
}

export interface VisualTeachingPromptOptions {
  topic: string;
  preferredLayout?: GloryDiagramLayout;
  lang?: 'bn' | 'en';
  isSmallTalkOrOneLine?: boolean;
}

export function buildYouTubeLessonPrompt(options: YouTubeLessonPromptOptions): string {
  const lang = options.lang || 'bn';
  const includeQuiz = options.includeQuiz !== false;
  const userGoal = options.userRequest?.trim();

  if (lang === 'en') {
    const lines = [
      `Teach me this single public YouTube video deeply: ${options.canonicalUrl}`,
      options.strippedPlaylist
        ? 'Note: A playlist parameter was stripped; analyze only this single video.'
        : '',
      userGoal ? `Specific focus: ${userGoal}` : '',
      '',
      'Strict truthfulness rule:',
      '- Only summarize what is actually accessible in the video audio/transcript/visuals.',
      '- If you cannot read or access the video content, DO NOT guess from the title. Say clearly that the video is unreadable and ask for the transcript, notes, or key points instead.',
      '',
      'Structure the lesson in this exact order:',
      '1. **Overview** — concise big-picture summary of what the video covers.',
      '2. **Topics in Order (with timestamps)** — list every topic taught in chronological order using timestamps (MM:SS or HH:MM:SS).',
      '3. **How Each Topic Was Taught** — briefly explain the instructor’s method/sequence for each topic.',
      '4. **Examples Used** — include the concrete examples, analogies, or demonstrations shown.',
      '5. **Basic to Advanced Explanation** — explain each core concept step by step from simple intuition to deeper mastery.',
      '6. **Key Takeaways** — sharp bullet summary worth remembering.',
      '7. **Memory Trick** — a sticky analogy, acronym, or mental picture.',
      '8. **Visual Concept Map** — include one fenced `diagram` JSON block (`layout`: "tree" | "converging" | "roadmap", `title`, `nodes`, `edges`, `memoryTrick`, `followUp`).',
      includeQuiz
        ? '9. **Optional Quick Quiz** — 3 short self-check questions (offer to check my answers).'
        : '',
    ];
    return lines.filter((l) => l !== '').join('\n');
  }

  const lines = [
    `এই একক পাবলিক YouTube ভিডিওটি গভীরভাবে বুঝিয়ে দাও: ${options.canonicalUrl}`,
    options.strippedPlaylist
      ? 'নোট: প্লেলিস্ট অংশ বাদ দেওয়া হয়েছে; শুধু এই একটি ভিডিও বিশ্লেষণ করো।'
      : '',
    userGoal ? `বিশেষ ফোকাস: ${userGoal}` : '',
    '',
    'কঠোর সততার নিয়ম:',
    '- ভিডিওতে সত্যিই যা পড়া/শোনা গেছে শুধু সেটুকুই লিখবে।',
    '- যদি ভিডিওটির কনটেন্ট বা ট্রান্সক্রিপ্ট পড়া না যায়, তাহলে টাইটেল দেখে কখনোই অনুমান করবে না। স্পষ্টভাবে জানাও যে ভিডিওটি পড়া যায়নি এবং ট্রান্সক্রিপ্ট বা নোট দাও বলতে অনুরোধ করো।',
    '',
    'নিচের ক্রমে সাজিয়ে শেখাও:',
    '১. **সারসংক্ষেপ (Overview)** — ভিডিওতে কী শেখানো হয়েছে তার সহজ চিত্র।',
    '২. **ক্রমানুসারে প্রতিটি টপিক (টাইমস্ট্যাম্পসহ)** — MM:SS বা HH:MM:SS টাইমস্ট্যাম্পসহ সব টপিক।',
    '৩. **প্রতিটি টপিক কীভাবে শেখানো হয়েছে** — শিক্ষকের উপস্থাপনার ধরন ও ধাপ।',
    '৪. **ব্যবহৃত উদাহরণ** — ভিডিওতে দেখানো বাস্তব উদাহরণ বা ডেমো।',
    '৫. **বেসিক থেকে অ্যাডভান্সড ব্যাখ্যা** — সহজ ধারণা থেকে গভীর বোঝাপড়া পর্যন্ত ধাপে ধাপে।',
    '৬. **মূল টেকঅ্যাওয়ে** — মনে রাখার মতো গুরুত্বপূর্ণ পয়েন্ট।',
    '৭. **মনে রাখার ট্রিক (Memory Trick)** — সহজ উপমা বা শর্টকাট।',
    '৮. **ভিজ্যুয়াল ম্যাপ** — একটি fenced `diagram` JSON ব্লক দাও (`layout`: "tree" | "converging" | "roadmap", `title`, `nodes`, `edges`, `memoryTrick`, `followUp`)।',
    includeQuiz
      ? '৯. **ঐচ্ছিক কুইজ** — ৩টি ছোট প্রশ্ন দাও (উত্তর দিলে যাচাই করে দেওয়ার প্রস্তাব রাখো)।'
      : '',
  ];
  return lines.filter((l) => l !== '').join('\n');
}

export function buildLectureAudioPrompt(options: LectureAudioPromptOptions): string {
  const lang = options.lang || 'bn';
  const fileLabel = options.fileName?.trim() || (lang === 'en' ? 'lecture audio' : 'লেকচার অডিও');
  const userGoal = options.userRequest?.trim();

  if (lang === 'en') {
    const lines = [
      `Convert this lecture recording (${fileLabel}) into clean, structured study notes.`,
      userGoal ? `Specific focus: ${userGoal}` : '',
      '',
      'Rules:',
      '- Organize point-by-point in the exact teaching order of the lecture.',
      '- Group under clear headings with key terms, formulas, definitions, and examples preserved.',
      '- If any phrase, number, or sentence is hard to hear, mark it strictly as `[unclear]` instead of inventing or guessing words.',
      '- At the end, offer two quick next steps: **Save as Note** or **Create PDF** (using the `glory_create_pdf` tool if I confirm).',
    ];
    return lines.filter((l) => l !== '').join('\n');
  }

  const lines = [
    `এই লেকচার রেকর্ডিং (${fileLabel}) থেকে পরিষ্কার ও গোছানো স্টাডি নোট তৈরি করো।`,
    userGoal ? `বিশেষ ফোকাস: ${userGoal}` : '',
    '',
    'নিয়মাবলি:',
    '- লেকচারে যেভাবে পড়ানো হয়েছে ঠিক সেই ক্রমে পয়েন্ট-বাই-পয়েন্ট সাজাও।',
    '- পরিষ্কার হেডিং ব্যবহার করো; মূল সংজ্ঞা, সূত্র, ও উদাহরণ অক্ষুণ্ণ রাখো।',
    '- কোনো শব্দ, সংখ্যা বা বাক্য অস্পষ্ট হলে বানিয়ে না লিখে সরাসরি `[অস্পষ্ট]` লিখে চিহ্নিত করো।',
    '- শেষে দুটি সহজ অপশন প্রস্তাব করো: **নোট হিসেবে সেভ করো** অথবা **PDF তৈরি করো** (সম্মতি দিলে `glory_create_pdf` ব্যবহার করো)।',
  ];
  return lines.filter((l) => l !== '').join('\n');
}

export function buildCodingTutorPrompt(options: CodingTutorPromptOptions): string {
  const lang = options.lang || 'bn';
  const progLang = options.programmingLanguage?.trim() || 'the appropriate language';
  const level = options.level || 'beginner';

  if (lang === 'en') {
    const base = [
      `Act as my interactive coding tutor (${level} level) for: ${options.topic}`,
      options.programmingLanguage ? `Language/Stack: ${progLang}` : '',
      '',
      'Follow this exact teaching flow:',
      '1. **Idea** — explain the core intuition simply before writing code.',
      '2. **Example Code** — clean, runnable, well-formatted code.',
      '3. **Line-by-Line** — walk through what each important line or block does.',
      '4. **Common Mistakes** — list realistic bugs or traps beginners hit and how to avoid them.',
      '5. **Practice** — give one small hands-on exercise to try myself.',
      '6. **Check the Answer** — invite me to share my code or answer so you can review and explain fixes.',
    ];
    if (options.isLargeProject) {
      base.push(
        '',
        'Large coding task rule:',
        '- First present a short, clear **file & architecture plan**.',
        '- Then output **complete, runnable files** without cutting off, truncating, or leaving `// ... rest of code` placeholders.'
      );
    }
    return base.filter((l) => l !== '').join('\n');
  }

  const base = [
    `আমার কোডিং টিউটর হিসেবে (${level} লেভেল) শেখাও: ${options.topic}`,
    options.programmingLanguage ? `ভাষা/স্ট্যাক: ${progLang}` : '',
    '',
    'ঠিক এই ধাপে ধাপে শেখাবে:',
    '১. **ধারণা (Idea)** — কোড লেখার আগে সহজভাবে মূল লজিক বুঝিয়ে দাও।',
    '২. **উদাহরণ কোড (Example Code)** — পরিষ্কার ও সরাসরি রানযোগ্য কোড দাও।',
    '৩. **লাইন-বাই-লাইন ব্যাখ্যা (Line-by-Line)** — প্রতিটি গুরুত্বপূর্ণ লাইন কী করছে তা বুঝিয়ে বলো।',
    '৪. **সাধারণ ভুল (Common Mistakes)** — সাধারণত কী কী ভুল হয় এবং কীভাবে এড়ানো যায়।',
    '৫. **অনুশীলন (Practice)** — নিজে চেষ্টা করার জন্য একটি ছোট কাজ দাও।',
    '৬. **উত্তর যাচাই (Check the Answer)** — আমাকে উত্তর বা কোড শেয়ার করতে বলো যাতে তুমি যাচাই করে দিতে পারো।',
  ];
  if (options.isLargeProject) {
    base.push(
      '',
      'বড় কোডিং কাজের নিয়ম:',
      '- প্রথমে সংক্ষিপ্ত ও পরিষ্কার **প্ল্যান ও ফাইল স্ট্রাকচার** দেখাও।',
      '- এরপর **সম্পূর্ণ রানযোগ্য ফাইল** দাও; কোথাও মাঝপথে কেটে দেবে না বা `// ... বাকি কোড` ধরনের প্লেসহোল্ডার রাখবে না।'
    );
  }
  return base.filter((l) => l !== '').join('\n');
}

export function buildVisualTeachingPrompt(options: VisualTeachingPromptOptions): string {
  // Never add heavy visual diagrams on small talk or one-line answers
  if (options.isSmallTalkOrOneLine) {
    return '';
  }

  const lang = options.lang || 'bn';
  const layoutHint = options.preferredLayout
    ? `"${options.preferredLayout}"`
    : '"tree" | "converging" | "roadmap"';

  if (lang === 'en') {
    return [
      `When teaching "${options.topic}", include a structured visual teaching map in a fenced \`diagram\` JSON code block using layout ${layoutHint}:`,
      '- Use exact keys: `{ "layout": "tree" | "converging" | "roadmap", "title": "...", "nodes": [{ "id": "...", "label": "...", "subtitle": "..." }], "edges": [{ "from": "...", "to": "...", "label": "..." }], "memoryTrick": "...", "followUp": "..." }`.',
      '- Keep labels short, crisp, and scannable.',
      '- Include one memorable `memoryTrick` and a helpful `followUp` offer.',
      '- Skip diagrams entirely for small talk, greetings, or simple one-line answers.',
    ].join('\n');
  }

  return [
    `"${options.topic}" শেখানোর সময় একটি fenced \`diagram\` JSON কোড ব্লকে ভিজ্যুয়াল ম্যাপ দাও (layout: ${layoutHint}):`,
    '- ঠিক এই কীগুলো ব্যবহার করো: `{ "layout": "tree" | "converging" | "roadmap", "title": "...", "nodes": [{ "id": "...", "label": "...", "subtitle": "..." }], "edges": [{ "from": "...", "to": "...", "label": "..." }], "memoryTrick": "...", "followUp": "..." }`।',
    '- নোডের লেবেল ছোট ও সহজে বোঝা যায় এমন রাখো।',
    '- মনে রাখার একটি `memoryTrick` এবং পরবর্তী ধাপের জন্য একটি `followUp` প্রস্তাব রাখো।',
    '- সাধারণ কুশলবিনিময়, ছোট চ্যাট বা এক লাইনের উত্তরে কখনো ডায়াগ্রাম দেবে না।',
  ].join('\n');
}
