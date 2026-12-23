import { Type, type FunctionDeclaration } from '@google/genai';

export type GloryErrorCode =
  | 'NO_KEY'
  | 'RATE_LIMIT'
  | 'QUOTA_EXCEEDED'
  | 'OFFLINE'
  | 'BAD_FILE'
  | 'UNKNOWN';

export type GloryStatusPhase = 'thinking' | 'reading' | 'acting' | 'writing';

export type GloryEvent =
  | { type: 'status'; phase: GloryStatusPhase }
  | { type: 'tool_call'; id: string; name: string; args: unknown }
  | { type: 'text'; delta: string }
  | { type: 'thought_summary'; delta: string }
  | { type: 'usage'; inputTokens: number; outputTokens: number; limitLeftPercent: number }
  | { type: 'error'; code: GloryErrorCode; message?: string; missingEnv?: string }
  | { type: 'done' };

export type GloryToolDomain =
  | 'planner'
  | 'focus'
  | 'timelog'
  | 'notes'
  | 'mind'
  | 'learning'
  | 'reminders'
  | 'blocker'
  | 'settings';

export interface GloryHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface GloryToolResultInput {
  id: string;
  name: string;
  result: unknown;
}

export interface GloryAttachmentInput {
  kind: 'image' | 'pdf' | 'drive';
  mimeType: string;
  name?: string;
  inlineBase64?: string;
  fileUri?: string;
  sizeBytes?: number;
}

export interface GloryChatRequest {
  message: string;
  history?: GloryHistoryTurn[];
  summary?: string;
  deviceDate?: string; // YYYY-MM-DD from device
  timeZone?: string; // defaults to Asia/Dhaka
  lang?: 'bn' | 'en';
  mode?: 'default' | 'deep';
  round?: number; // 1..6
  toolResults?: GloryToolResultInput[];
  attachments?: GloryAttachmentInput[];
  requestedDomains?: GloryToolDomain[];
}

export interface GloryQuotaStatus {
  limit: number;
  used: number;
  remaining: number;
  limitLeftPercent: number;
  isExhausted: boolean;
  quotaDate: string;
  resetAtIso: string;
  isGuest: boolean;
}

const TOOL_DECLARATIONS_BY_DOMAIN: Record<GloryToolDomain, FunctionDeclaration[]> = {
  planner: [
    {
      name: 'planner_list_tasks',
      description: 'List user planner tasks optionally filtered by date (YYYY-MM-DD) or status.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          date: { type: Type.STRING, description: 'Optional YYYY-MM-DD date filter' },
          status: { type: Type.STRING, description: 'Optional status filter: not_started, in_progress, completed' },
        },
      },
    },
    {
      name: 'planner_add_tasks',
      description: 'Add one or more tasks to the Planner. Each task must use its own stated YYYY-MM-DD date.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          tasks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                targetDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
                time: { type: Type.STRING, description: 'Optional HH:MM (24h)' },
                estimatedMinutes: { type: Type.INTEGER },
                priority: { type: Type.STRING, description: 'low | medium | high | urgent' },
                category: { type: Type.STRING },
              },
              required: ['title', 'targetDate'],
            },
          },
        },
        required: ['tasks'],
      },
    },
    {
      name: 'planner_update_task',
      description: 'Edit, move, or mark a planner task completed.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          taskId: { type: Type.STRING },
          title: { type: Type.STRING },
          targetDate: { type: Type.STRING },
          time: { type: Type.STRING },
          status: { type: Type.STRING, description: 'not_started | in_progress | completed' },
          priority: { type: Type.STRING },
        },
      },
    },
    {
      name: 'planner_delete_task',
      description: 'Delete a planner task (always requires user confirmation on device).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          taskId: { type: Type.STRING },
          title: { type: Type.STRING },
        },
      },
    },
    {
      name: 'planner_save_routine_template',
      description: 'Create or update a weekday routine template in Planner.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          weekday: { type: Type.INTEGER, description: '0 (Sun) - 6 (Sat)' },
          tasks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                time: { type: Type.STRING },
                estimatedMinutes: { type: Type.INTEGER },
              },
              required: ['title'],
            },
          },
        },
        required: ['name', 'tasks'],
      },
    },
  ],
  focus: [
    {
      name: 'focus_start',
      description: 'Start a Pomodoro, stopwatch, or custom focus timer session.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          mode: { type: Type.STRING, description: 'pomodoro | stopwatch | custom' },
          durationMinutes: { type: Type.INTEGER },
          goal: { type: Type.STRING },
        },
      },
    },
    {
      name: 'focus_control',
      description: 'Pause, stop (requires confirmation), or check status of the focus timer.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, description: 'pause | stop | status' },
        },
        required: ['action'],
      },
    },
  ],
  timelog: [
    {
      name: 'timelog_list_subjects',
      description: 'List subjects/folders in Time Log.',
      parameters: { type: Type.OBJECT, properties: {} },
    },
    {
      name: 'timelog_log_minutes',
      description: 'Log video/watch or practice minutes for a subject in Time Log.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          subject: { type: Type.STRING },
          practiceMinutes: { type: Type.INTEGER },
          watchMinutes: { type: Type.INTEGER },
          notes: { type: Type.STRING },
        },
        required: ['subject'],
      },
    },
    {
      name: 'timelog_add_subject',
      description: 'Add a new subject folder in Time Log.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          targetHours: { type: Type.NUMBER },
        },
        required: ['name'],
      },
    },
    {
      name: 'timelog_delete_log',
      description: 'Delete a time log entry (requires confirmation).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          logId: { type: Type.STRING },
          subject: { type: Type.STRING },
        },
      },
    },
  ],
  notes: [
    {
      name: 'notes_search',
      description: 'Search Notes & Files by keyword or category (never searches diary).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING },
          category: { type: Type.STRING },
        },
      },
    },
    {
      name: 'notes_create_folder',
      description: 'Create or reuse a folder/category in Notes & Files.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
        },
        required: ['name'],
      },
    },
    {
      name: 'notes_save',
      description: 'Create, append, move, or rename a note in Notes & Files using structured blocks.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          operation: { type: Type.STRING, description: 'create | append | move | rename | overwrite' },
          noteId: { type: Type.STRING },
          title: { type: Type.STRING },
          category: { type: Type.STRING },
          blocks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING, description: 'heading | paragraph | checklist | code | math' },
                content: { type: Type.STRING },
              },
              required: ['type', 'content'],
            },
          },
        },
        required: ['operation', 'title'],
      },
    },
    {
      name: 'notes_delete',
      description: 'Delete a note (requires confirmation).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          noteId: { type: Type.STRING },
          title: { type: Type.STRING },
        },
      },
    },
  ],
  mind: [
    {
      name: 'mind_add_item',
      description: 'Add a brain dump, problem breakdown, or clustered idea to My Mind.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          kind: { type: Type.STRING, description: 'free | idea | problem' },
          title: { type: Type.STRING },
          content: { type: Type.STRING },
          steps: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['kind', 'content'],
      },
    },
    {
      name: 'mind_delete_item',
      description: 'Delete an item from My Mind (requires confirmation).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          itemId: { type: Type.STRING },
          title: { type: Type.STRING },
        },
      },
    },
  ],
  learning: [
    {
      name: 'learning_create_roadmap',
      description: 'Create a structured learning roadmap with stages and milestones in Learning Hub.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          subject: { type: Type.STRING },
          targetLevel: { type: Type.STRING },
          milestones: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                steps: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['title'],
            },
          },
        },
        required: ['title', 'milestones'],
      },
    },
  ],
  reminders: [
    {
      name: 'reminders_manage',
      description: 'Create, list, or cancel (requires confirmation) reminders.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, description: 'create | list | cancel' },
          reminderId: { type: Type.STRING },
          title: { type: Type.STRING },
          date: { type: Type.STRING, description: 'YYYY-MM-DD' },
          time: { type: Type.STRING, description: 'HH:MM' },
        },
        required: ['action'],
      },
    },
  ],
  blocker: [
    {
      name: 'blocker_open_picker',
      description: 'Show the in-chat Android App Blocker picker or show blocker status. Never blocks silently.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: { type: Type.STRING, description: 'pick | status | unblock_request' },
          suggestedApps: { type: Type.ARRAY, items: { type: Type.STRING } },
          mode: { type: Type.STRING, description: 'always | schedule | focus' },
        },
        required: ['action'],
      },
    },
  ],
  settings: [
    {
      name: 'settings_update',
      description: 'Change app theme or language.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          theme: { type: Type.STRING, description: 'light | dark | system' },
          language: { type: Type.STRING, description: 'en | bn' },
        },
      },
    },
    {
      name: 'open_page',
      description: 'Offer a button or navigate to an app page (including diary for "Open Diary" button only).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          page: {
            type: Type.STRING,
            description: 'today | planner | focus | tasks | mind | diary | learning | blocker | settings',
          },
          label: { type: Type.STRING },
        },
        required: ['page'],
      },
    },
  ],
};

const DOMAIN_PATTERNS: Array<{ domain: GloryToolDomain; pattern: RegExp }> = [
  {
    domain: 'planner',
    pattern: /\b(plan|planner|task|tasks|schedule|routine|todo|due|priority|reschedule)\b|প্ল্যান|রুটিন|টাস্ক|তারিখ|কাজ\s*(যোগ|মুছ|সরা|বদল|শেষ)|আজকের\s*কাজ|আগামীকালের\s*কাজ/i,
  },
  {
    domain: 'focus',
    pattern: /\b(focus|pomodoro|timer|stopwatch|pause|deep work|minute|min)\b|ফোকাস|টাইমার|পোমোডোরো|স্টপওয়াচ|মিনিট/i,
  },
  {
    domain: 'timelog',
    pattern: /\b(time\s*log|timelog|log\s+\d+|log\s+(?:min|minute|minutes|hour|hours|practice|video|study)|logged\s+(?:time|minutes)|add\s+subject|list\s+subjects)\b|টাইম\s*লগ|মিনিট\s*লগ|লগ\s*কর|সাবজেক্ট\s*যোগ/i,
  },
  {
    domain: 'notes',
    pattern: /\b(note|notes|notes\s*&\s*files|folder|save\s+this|save\s+to\s+notes|organi[sz]e\s+this|checklist|append|rename\s+note)\b|নোট|ফোল্ডার|নোটস|সেভ\s*কর|সংরক্ষণ\s*কর|গুছিয়ে\s*রাখ|গুছিয়ে\s*রাখ|চেকলিস্ট/i,
  },
  {
    domain: 'mind',
    pattern: /\b(mind|brain dump|idea|ideas|problem|breakdown|cluster|thought)\b|মাইন্ড|আইডিয়া|আইডিয়া|সমস্যা|ব্রেইন\s*ডাম্প|চিন্তা/i,
  },
  {
    domain: 'learning',
    pattern: /\b(roadmap|milestone|learn|learning|syllabus|curriculum|study plan|deep research)\b|রোডম্যাপ|শেখ|সিলেবাস|লার্নিং|রিসার্চ/i,
  },
  {
    domain: 'reminders',
    pattern: /\b(remind|reminder|reminders|alarm|notify|notification)\b|রিমাইন্ডার|মনে\s*করি|নোটিফিকেশন|অ্যালার্ম/i,
  },
  {
    domain: 'blocker',
    pattern: /\b(block|blocker|unblock|youtube|facebook|instagram|tiktok|distract|apps?)\b|ব্লক|আনব্লক|ইউটিউব|ফেসবুক|ইনস্টাগ্রাম|অ্যাপ/i,
  },
  {
    domain: 'settings',
    pattern: /\b(dark\s*mode|light\s*mode|theme|switch\s+language|change\s+language|open\s+(?:planner|focus|notes|mind|diary|learning|settings|dashboard|blocker|time\s*log)|settings|diary|journal|logout|delete\s+account)\b|থিম|ডার্ক|লাইট|ভাষা\s*বদল|খুল|খোল|সেটিংস|ডায়ারি|ডায়েরি|ডায়েরি|অ্যাকাউন্ট|লগআউট/i,
  },
];

export function selectRelevantGloryDomains(
  message: string,
  explicit?: GloryToolDomain[]
): GloryToolDomain[] {
  const selected = new Set<GloryToolDomain>();
  if (Array.isArray(explicit)) {
    for (const d of explicit) {
      if (d in TOOL_DECLARATIONS_BY_DOMAIN) selected.add(d);
    }
  }
  const text = (message || '').trim();
  for (const { domain, pattern } of DOMAIN_PATTERNS) {
    if (pattern.test(text)) {
      selected.add(domain);
    }
  }
  // If user mentions a bare date number (e.g. "12th", "১২ তারিখ"), include planner.
  if (/\b\d{1,2}(?:st|nd|rd|th)\b|[০-৯]{1,2}\s*তারিখ/i.test(text)) {
    selected.add('planner');
  }
  // Always keep open_page available if user asks about diary so Glory can offer "Open Diary".
  if (/diary|journal|ডায়ারি|ডায়েরি|ডায়েরি/i.test(text)) {
    selected.add('settings');
  }
  return Array.from(selected);
}

export function getToolDeclarationsForDomains(domains: GloryToolDomain[]): FunctionDeclaration[] {
  const out: FunctionDeclaration[] = [];
  const seen = new Set<string>();
  for (const domain of domains) {
    const list = TOOL_DECLARATIONS_BY_DOMAIN[domain] || [];
    for (const fn of list) {
      if (fn.name && !seen.has(fn.name)) {
        seen.add(fn.name);
        out.push(fn);
      }
    }
  }
  return out;
}
