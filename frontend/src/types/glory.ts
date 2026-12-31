import { Type, type FunctionDeclaration } from '@google/genai';

export type GloryErrorCode =
  | 'NO_KEY'
  | 'RATE_LIMIT'
  | 'QUOTA_EXCEEDED'
  | 'OFFLINE'
  | 'BAD_FILE'
  | 'UNKNOWN';

export type GloryStatusPhase = 'thinking' | 'reading' | 'acting' | 'writing';

export type GloryMode = 'default' | 'max';

export type GloryAttachmentKind = 'image' | 'pdf' | 'audio' | 'text' | 'drive' | 'youtube';

export interface GlorySourceLink {
  title: string;
  url: string;
  domain?: string;
}

export type GloryDiagramLayout = 'tree' | 'converging' | 'roadmap';

export interface GloryDiagramNode {
  id: string;
  label: string;
  subtitle?: string;
  group?: string;
  order?: number;
  accent?: boolean;
}

export interface GloryDiagramEdge {
  from: string;
  to: string;
  label?: string;
}

export interface DiagramSpec {
  layout: GloryDiagramLayout;
  title: string;
  subtitle?: string;
  nodes: GloryDiagramNode[];
  edges: GloryDiagramEdge[];
  memoryTrick?: string;
  followUp?: string;
}

export type PdfDestination = 'notes' | 'pdf_section';

export type PdfJobStage =
  | 'awaiting_destination'
  | 'queued'
  | 'outlining'
  | 'writing_sections'
  | 'rendering_pages'
  | 'saving'
  | 'done'
  | 'failed';

export interface PdfJob {
  id: string;
  title: string;
  topic: string;
  orientation: 'portrait' | 'landscape';
  destination?: PdfDestination;
  stage: PdfJobStage;
  progressPercent: number;
  completedSections: number;
  totalSections: number;
  renderedPages: number;
  totalPages: number;
  previewDataUrl?: string;
  pdfDataUrl?: string;
  fileName?: string;
  fileSize?: number;
  savedDestinations?: PdfDestination[];
  savedRecordId?: string | number;
  error?: string;
}

export type GloryEvent =
  | { type: 'status'; phase: GloryStatusPhase }
  | { type: 'meta'; mode: GloryMode; grounded?: boolean; groundingStatus?: 'ok' | 'unavailable'; fallbackUsed?: boolean }
  | { type: 'restart'; reason: 'fallback' | 'retry' }
  | { type: 'sources'; sources: GlorySourceLink[] }
  | { type: 'pdf_offer'; title: string; topic: string; sourceContent?: string }
  | { type: 'tool_call'; id: string; name: string; args: unknown }
  | { type: 'model_parts'; parts: unknown[] }
  | { type: 'text'; delta: string }
  | { type: 'thought_summary'; delta: string }
  | { type: 'usage'; inputTokens: number; outputTokens: number; thoughtsTokens?: number; limitLeftPercent: number }
  | { type: 'error'; code: GloryErrorCode; message?: string; missingEnv?: string; offerDefault?: boolean }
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
  id?: string;
  role: 'user' | 'assistant';
  content: string;
}

export interface GloryToolResultInput {
  id: string;
  name: string;
  result: unknown;
}

export interface GloryAttachmentInput {
  id?: string;
  kind: GloryAttachmentKind;
  mimeType: string;
  name?: string;
  inlineBase64?: string;
  fileUri?: string;
  textContent?: string;
  youtubeUrl?: string;
  expiresAt?: number;
  pageCount?: number;
  sizeBytes?: number;
  durationSec?: number;
}

export interface GloryComposerAttachment {
  id: string;
  kind: GloryAttachmentKind;
  name: string;
  size: number;
  mime: string;
  thumbnail?: string;
  blobRef?: string;
  textContent?: string;
  url?: string;
  uploadProgress?: number;
  error?: string;
  loading?: boolean;
  payload?: GloryAttachmentInput;
}

export interface GloryChatRequest {
  message: string;
  history?: GloryHistoryTurn[];
  summary?: string;
  deviceDate?: string; // YYYY-MM-DD from device
  timeZone?: string; // defaults to Asia/Dhaka
  lang?: 'bn' | 'en';
  mode?: GloryMode;
  round?: number; // 1..6
  youtubeUrl?: string;
  taskHint?: 'youtube' | 'audio' | 'coding' | 'pdf' | 'general';
  toolResults?: GloryToolResultInput[];
  modelParts?: unknown[];
  attachments?: GloryAttachmentInput[];
  requestedDomains?: GloryToolDomain[];
  needsTitle?: boolean;
  pendingOffer?: string;
  voiceChatMode?: boolean;
  notchMode?: boolean;
  assistantName?: 'Glory' | 'Figi';
}

export interface GloryQuotaStatus {
  limit: number;
  used: number;
  remaining: number;
  limitLeftPercent: number;
  isExhausted: boolean;
  isUnlimited?: boolean;
  quotaDate: string;
  resetAtIso: string;
  isGuest: boolean;
}

const TOOL_DECLARATIONS_BY_DOMAIN: Record<GloryToolDomain, FunctionDeclaration[]> = {
  planner: [
    {
      name: 'planner_list_tasks',
      description: 'List user planner tasks optionally filtered by date (YYYY-MM-DD), month (YYYY-MM), or status.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          date: { type: Type.STRING, description: 'Optional YYYY-MM-DD date filter' },
          month: { type: Type.STRING, description: 'Optional YYYY-MM month filter for full-month queries' },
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
                time: { type: Type.STRING, description: 'Optional HH:MM (24h). Omit if the user did not state a time.' },
                endTime: { type: Type.STRING, description: 'Optional HH:MM (24h). Omit unless the user explicitly stated an end time.' },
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
      name: 'create_note',
      description:
        'Create a new note in Notes & Files with a clear topic title. Prefer passing sourceMessageId of the assistant message to copy its full formatted answer verbatim without shortening.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'Clear descriptive note title (never generic like "Note")' },
          folder: { type: Type.STRING, description: 'Optional folder/category name' },
          category: { type: Type.STRING, description: 'Alias for folder/category name' },
          sourceMessageId: { type: Type.STRING, description: 'ID of an earlier assistant message whose answer should be copied verbatim' },
          content: { type: Type.STRING, description: 'Full markdown note content when not copying from sourceMessageId' },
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
        required: ['title'],
      },
    },
    {
      name: 'append_note',
      description: 'Append formatted content to an existing note in Notes & Files (by noteId or title).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          noteId: { type: Type.STRING },
          title: { type: Type.STRING },
          sourceMessageId: { type: Type.STRING },
          content: { type: Type.STRING },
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
      },
    },
    {
      name: 'edit_note',
      description: 'Edit, rename, move, or update an existing note in Notes & Files (requires confirmation if overwriting content).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          noteId: { type: Type.STRING },
          title: { type: Type.STRING },
          newTitle: { type: Type.STRING },
          folder: { type: Type.STRING },
          sourceMessageId: { type: Type.STRING },
          content: { type: Type.STRING },
          confirmOverwrite: { type: Type.BOOLEAN },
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
      },
    },
    {
      name: 'notes_save',
      description: 'Create, append, move, or rename a note in Notes & Files using structured blocks.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          operation: { type: Type.STRING, description: 'create | append | edit | move | rename | overwrite' },
          noteId: { type: Type.STRING },
          title: { type: Type.STRING },
          category: { type: Type.STRING },
          sourceMessageId: { type: Type.STRING },
          content: { type: Type.STRING },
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
      name: 'notes_organize_tree',
      description:
        'Organize pasted or messy text into a complete tree of folders, notes, and structured blocks in ONE single call. Preserves every detail verbatim without dropping or inventing anything.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          folders: {
            type: Type.ARRAY,
            description: 'Folders (categories) containing organized notes',
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING, description: 'Folder/category name' },
                notes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      blocks: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            type: {
                              type: Type.STRING,
                              description: 'heading | paragraph | checklist | code | math',
                            },
                            content: { type: Type.STRING },
                          },
                          required: ['type', 'content'],
                        },
                      },
                    },
                    required: ['title', 'blocks'],
                  },
                },
              },
              required: ['name', 'notes'],
            },
          },
        },
        required: ['folders'],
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
      description: 'Offer a navigation button or navigate to an app page (including diary for "Open Diary" button only).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          page: {
            type: Type.STRING,
            description: 'today | planner | focus | timer | notes | note | pdf | mind | diary | learning | timelog | blocker | settings',
          },
          label: { type: Type.STRING },
        },
        required: ['page'],
      },
    },
  ],
};

const ALWAYS_INCLUDED_TOOLS: FunctionDeclaration[] = [
  {
    name: 'show_action_button',
    description:
      'Render a tappable shortcut chip with the feature real icon inside the reply. Use whenever the user asks for a button, icon, shortcut, link, how to open/find/use a feature, or wants to open Diary. Never mutates data or starts a timer.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        target: {
          type: Type.STRING,
          description:
            'planner | focus | timer | notes | note | pdf | mind | diary | timelog | learning | blocker | settings | home | performance',
        },
        label: {
          type: Type.STRING,
          description: 'Short clear button label in the same language as the user latest message',
        },
        noteId: {
          type: Type.STRING,
          description: 'Optional note ID when target is "note"',
        },
        title: {
          type: Type.STRING,
          description: 'Optional note or item title when target is "note"',
        },
      },
      required: ['target', 'label'],
    },
  },
  {
    name: 'glory_create_pdf',
    description:
      'Offer to generate a neatly formatted A4 PDF (with Bangla text shaping, math, code, and diagrams) and ask the user whether to save it in Notes & Files or the PDF section. Always call this when the user asks to create, export, or make a PDF from chat, notes, audio, or a topic.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Clear document title in the user language',
        },
        topic: {
          type: Type.STRING,
          description: 'Short description of what the PDF should cover',
        },
        orientation: {
          type: Type.STRING,
          description: 'portrait (default) | landscape (only for wide tables/diagrams)',
        },
        sourceMessageId: {
          type: Type.STRING,
          description: 'Optional ID of an earlier assistant message to include in the PDF',
        },
      },
      required: ['title', 'topic'],
    },
  },
];

function tokenizeBangla(text: string): string[] {
  return text
    .normalize('NFC')
    .toLowerCase()
    .split(/[\s,.;:!?।'"()[\]{}<>/\\|~`@#$%^&*+=_-]+/)
    .filter(Boolean);
}

const BN_SUFFIXES = ['গুলো', 'গুলা', 'টা', 'টি', 'তে', 'কে', 'রা', 'ের', 'র', 'ে', 'ও'];

function hasBanglaToken(tokens: string[], targets: string[]): boolean {
  for (const raw of tokens) {
    if (!/[\u0980-\u09FF]/.test(raw)) continue;
    if (targets.includes(raw)) return true;
    for (const suf of BN_SUFFIXES) {
      if (raw.length > suf.length + 1 && raw.endsWith(suf)) {
        const stem = raw.slice(0, -suf.length);
        if (targets.includes(stem)) return true;
      }
    }
  }
  return false;
}

const DOMAIN_RULES: Array<{
  domain: GloryToolDomain;
  enPattern: RegExp;
  bnTokens: string[];
}> = [
  {
    domain: 'planner',
    enPattern: /\b(plan|planner|task|tasks|schedule|routine|todo|due|priority|reschedule)\b/i,
    bnTokens: ['প্ল্যান', 'প্ল্যানার', 'রুটিন', 'টাস্ক', 'তারিখ', 'শিডিউল', 'কাজ'],
  },
  {
    domain: 'focus',
    enPattern: /\b(focus|pomodoro|timer|stopwatch|pause|deep\s+work)\b/i,
    bnTokens: ['ফোকাস', 'টাইমার', 'পোমোডোরো', 'স্টপওয়াচ', 'স্টপওয়াচ'],
  },
  {
    domain: 'timelog',
    enPattern: /\b(time\s*log|timelog|skill|skills|log\s+\d+|log\s+(?:min|mins|minute|minutes|hour|hours|practice|video|study)|logged\s+(?:time|minutes)|add\s+subject|list\s+subjects)\b/i,
    bnTokens: ['টাইমলগ', 'লগ', 'সাবজেক্ট', 'স্কিল', 'স্কিলস'],
  },
  {
    domain: 'notes',
    enPattern: /\b(note|notes|notebook|notes\s*&\s*files|folder|folders|save\s+(?:it|this|answer|solution)|save\s+to\s+notes|write\s+(?:it|this|that)\s+(?:in|to|into)|organi[sz]e|structure\s+this|categorize|sort\s+this|checklist|append|edit\s+note|rename\s+note|did\s+you\s+save|saved)\b/i,
    bnTokens: ['নোট', 'নোটস', 'নোটবুক', 'খাতা', 'খাতায়', 'খাতায়', 'ফোল্ডার', 'সংরক্ষণ', 'সেভ', 'চেকলিস্ট', 'গুছিয়ে', 'গুছিয়ে', 'সাজিয়ে', 'সাজিয়ে', 'আলাদা', 'লিখে', 'তুলে'],
  },
  {
    domain: 'mind',
    enPattern: /\b(mind\s*space|brain\s*dump|idea|ideas|problem\s*breakdown|cluster\s+ideas)\b/i,
    bnTokens: ['মাইন্ড', 'আইডিয়া', 'আইডিয়া', 'ব্রেইনডাম্প'],
  },
  {
    domain: 'learning',
    enPattern: /\b(roadmap|milestone|milestones|syllabus|curriculum|study\s+plan|deep\s+research)\b/i,
    bnTokens: ['রোডম্যাপ', 'সিলেবাস', 'লার্নিং'],
  },
  {
    domain: 'reminders',
    enPattern: /\b(remind|reminder|reminders|alarm|notification|notifications)\b/i,
    bnTokens: ['রিমাইন্ডার', 'নোটিফিকেশন', 'অ্যালার্ম'],
  },
  {
    domain: 'blocker',
    enPattern: /\b(block|blocker|unblock|youtube|facebook|instagram|tiktok|distract|distracting|app|apps)\b/i,
    bnTokens: ['ব্লক', 'আনব্লক', 'ব্লকার', 'ইউটিউব', 'ফেসবুক', 'ইনস্টাগ্রাম', 'অ্যাপ'],
  },
  {
    domain: 'settings',
    enPattern: /\b(dark\s*mode|light\s*mode|theme|switch\s+language|change\s+language|open\s+(?:planner|focus|notes|mind|diary|learning|settings|dashboard|blocker|time\s*log|pdf)|button|icon|link|shortcut|where\s+is|settings|diary|journal|logout|delete\s+account)\b/i,
    bnTokens: ['থিম', 'ডার্ক', 'লাইট', 'সেটিংস', 'ডায়ারি', 'ডায়েরি', 'ডায়েরি', 'বাটন', 'আইকন', 'লিংক', 'অ্যাকাউন্ট', 'লগআউট'],
  },
];

export function selectRelevantGloryDomains(
  message: string,
  explicit?: GloryToolDomain[],
  extraContext?: string
): GloryToolDomain[] {
  const selected = new Set<GloryToolDomain>();
  if (Array.isArray(explicit)) {
    for (const d of explicit) {
      if (d in TOOL_DECLARATIONS_BY_DOMAIN) selected.add(d);
    }
  }
  const text = (message || '').trim();
  const contextText = (extraContext || '').trim();
  const combined = contextText ? `${text}\n${contextText}` : text;
  const bnTokens = tokenizeBangla(combined);

  for (const rule of DOMAIN_RULES) {
    if (rule.enPattern.test(combined) || hasBanglaToken(bnTokens, rule.bnTokens)) {
      selected.add(rule.domain);
    }
  }
  // If user confirms or asks to verify ("Yes", "করো", "হ্যাঁ দাও", "Did you do it?"), ensure notes & planner verification tools exist.
  if (
    /^(?:yes|yeah|yup|ok|okay|sure|do\s*it|please\s*do|go\s*ahead|হ্যাঁ|হ্যা|হুম|হু|করো|দাও|করে\s*দাও|হ্যাঁ\s*দাও|হ্যাঁ\s*করো|ঠিক\s*আছে)\b/i.test(text) ||
    /\b(?:did\s+you\s+(?:save|do|add)|is\s+it\s+saved|was\s+it\s+saved|check\s+if)\b|সবকিছু\s*কি|তুলে\s*দিছো|সেভ\s*হয়েছে|সেভ\s*হয়েছে|করেছো|করেছ/i.test(text)
  ) {
    selected.add('notes');
    selected.add('planner');
    selected.add('settings');
  }
  // If user mentions a bare date number (e.g. "12th", "১২ তারিখ"), include planner.
  if (/\b\d{1,2}(?:st|nd|rd|th)\b/i.test(combined) || /[০-৯]{1,2}\s*তারিখ/.test(combined)) {
    selected.add('planner');
  }
  // Always keep open_page available if user asks about diary so Glory can offer "Open Diary".
  if (/\b(diary|journal)\b/i.test(combined) || hasBanglaToken(bnTokens, ['ডায়ারি', 'ডায়েরি', 'ডায়েরি'])) {
    selected.add('settings');
  }
  return Array.from(selected);
}

export function getToolDeclarationsForDomains(
  domains: GloryToolDomain[],
  message?: string
): FunctionDeclaration[] {
  const out: FunctionDeclaration[] = [];
  const seen = new Set<string>();
  const text = (message || '').toLowerCase();

  for (const baseFn of ALWAYS_INCLUDED_TOOLS) {
    if (baseFn.name && !seen.has(baseFn.name)) {
      seen.add(baseFn.name);
      out.push(baseFn);
    }
  }

  for (const domain of domains) {
    let list = TOOL_DECLARATIONS_BY_DOMAIN[domain] || [];

    // Narrow down within domain when intent is clearly specific (saves prompt tokens)
    if (text && domain === 'planner') {
      const wantsDelete = /\b(delete|remove|cancel)\b|মুছ|ডিলিট|বাদ/.test(text);
      const wantsUpdate = /\b(edit|move|reschedule|complete|done|finish|mark)\b|বদল|সরা|শেষ|সম্পন্ন/.test(text);
      const wantsRoutine = /\b(routine|template|daily)\b|রুটিন/.test(text);
      if (!wantsDelete && !wantsUpdate && !wantsRoutine) {
        list = list.filter((f) => f.name === 'planner_add_tasks' || f.name === 'planner_list_tasks');
      }
    } else if (text && domain === 'focus') {
      const wantsStop = /\b(stop|end|pause|status|check)\b|থাম|বন্ধ|অবস্থা/.test(text);
      if (!wantsStop) {
        list = list.filter((f) => f.name === 'focus_start' || f.name === 'focus_status');
      }
    }

    for (const fn of list) {
      if (fn.name && !seen.has(fn.name)) {
        seen.add(fn.name);
        out.push(fn);
      }
    }
  }
  return out;
}
