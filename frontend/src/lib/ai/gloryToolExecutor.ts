import type { AppState, LearningLog, Note, NoteBlock, RoutineTemplate, Task } from '@/types';
import type { ActionRequest } from '@/types/aiAgent';
import { roadmapService } from '@/services/roadmapService';
import { noteService } from '@/services/noteService';
import { localDb } from '@/services/localDbService';
import { dedupePlannerTaskItems } from '@/lib/ai/plannerDedupe';
import { validateAndSanitizeAction } from '@/lib/ai/aiActionValidator';

const EXECUTED_IDS_STORAGE_KEY = 'glory_executed_tool_ids_v1';
const MAX_STORED_TOOL_IDS = 200;

export interface GloryToolCallInput {
  id: string;
  name: string;
  args: Record<string, any>;
}

export interface GloryUndoRecord {
  id: string;
  labelEn: string;
  labelBn: string;
  undo: () => void;
}

export interface GloryRepositories {
  state: AppState;
  userId?: string | null;
  addTask: (task: Partial<Task> & { name?: string; title?: string }) => void;
  updateTask: (id: number, updates: Partial<Task>) => void;
  deleteTask: (id: number | string) => void;
  addTimeBlock: (block: any) => void;
  addNote: (note: Omit<Note, 'id' | 'createdAt' | 'updatedAt'>) => Note;
  updateNote: (id: number, updates: Partial<Note>) => void;
  deleteNote: (id: number) => void;
  addMindItem: (content: string, source?: any) => void;
  deleteMindItem: (id: string) => void;
  addLearningFolder: (name: string) => string;
  addLearningLog: (log: Omit<LearningLog, 'id'>) => LearningLog;
  deleteLearningLog: (id: string) => void;
  saveRoutineTemplate: (template: RoutineTemplate) => void;
  setThemeMode?: (mode: 'light' | 'dark' | 'system') => void;
  setLanguage?: (lang: 'en' | 'bn') => void;
  navigateTo: (page: string) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  getMessageById?: (id: string) => string | undefined;
  forceNoteSaveFailure?: boolean;
}

const memoryExecutedIds = new Set<string>();

export function hasExecutedToolId(id: string): boolean {
  if (!id) return false;
  if (memoryExecutedIds.has(id)) return true;
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(EXECUTED_IDS_STORAGE_KEY);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list) && list.includes(id)) {
          memoryExecutedIds.add(id);
          return true;
        }
      }
    } catch {}
  }
  return false;
}

export function markToolIdExecuted(id: string): void {
  if (!id) return;
  memoryExecutedIds.add(id);
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(EXECUTED_IDS_STORAGE_KEY);
      const list: string[] = raw ? JSON.parse(raw) : [];
      if (!list.includes(id)) {
        const next = [...list, id].slice(-MAX_STORED_TOOL_IDS);
        localStorage.setItem(EXECUTED_IDS_STORAGE_KEY, JSON.stringify(next));
      }
    } catch {}
  }
}

export function clearExecutedToolIdsForTest(): void {
  memoryExecutedIds.clear();
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(EXECUTED_IDS_STORAGE_KEY);
    } catch {}
  }
}

export const clearExecutedToolIdsCache = clearExecutedToolIdsForTest;

/**
 * Resolves a date input (YYYY-MM-DD, "today", "tomorrow", or bare day number like "12th" / "১২")
 * relative to deviceToday (never guessed by the model).
 */
export function resolveTargetDate(raw: unknown, deviceToday: string): string {
  const todayIso = /^\d{4}-\d{2}-\d{2}$/.test(deviceToday)
    ? deviceToday
    : new Date().toISOString().split('T')[0];

  if (typeof raw !== 'string' || !raw.trim()) return todayIso;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  const bnDigits: Record<string, string> = {
    '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
    '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
  };
  const normalized = trimmed.toLowerCase().replace(/[০-৯]/g, (d) => bnDigits[d] || d);

  const [ty, tm, td] = todayIso.split('-').map((n) => Number.parseInt(n, 10));
  const base = new Date(Date.UTC(ty, tm - 1, td));

  if (normalized === 'today' || normalized === 'আজ' || normalized === 'আজকে') {
    return todayIso;
  }
  if (normalized === 'tomorrow' || normalized === 'আগামীকাল' || normalized === 'কাল') {
    base.setUTCDate(base.getUTCDate() + 1);
    return base.toISOString().split('T')[0];
  }

  const dayMatch = normalized.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/);
  if (dayMatch) {
    const targetDay = Number.parseInt(dayMatch[1], 10);
    if (targetDay >= 1 && targetDay <= 31) {
      let candidate = new Date(Date.UTC(ty, tm - 1, targetDay));
      if (candidate.getUTCMonth() !== tm - 1 || candidate.getTime() < base.getTime()) {
        // Move to next upcoming month that has this day
        let monthOffset = 1;
        while (monthOffset <= 12) {
          const nextM = new Date(Date.UTC(ty, tm - 1 + monthOffset, targetDay));
          if (nextM.getUTCDate() === targetDay) {
            candidate = nextM;
            break;
          }
          monthOffset++;
        }
      }
      return candidate.toISOString().split('T')[0];
    }
  }

  return todayIso;
}

export function markdownToNoteBlocks(rawMarkdown: string): NoteBlock[] {
  const clean = (rawMarkdown || '').replace(/\r\n/g, '\n').trim();
  if (!clean) {
    return [{ id: `blk_${Date.now()}_0`, type: 'paragraph', content: '' }];
  }

  const lines = clean.split('\n');
  const blocks: NoteBlock[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let paraLines: string[] = [];
  let idx = 0;

  const flushPara = () => {
    if (paraLines.length === 0) return;
    const text = paraLines.join('\n').trim();
    if (text) {
      blocks.push({
        id: `blk_${Date.now()}_${idx++}`,
        type: 'paragraph',
        content: text,
      });
    }
    paraLines = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (/^```/.test(trimmed)) {
      flushPara();
      if (inCode) {
        blocks.push({
          id: `blk_${Date.now()}_${idx++}`,
          type: 'code',
          content: codeLines.join('\n'),
        });
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }

    if (inCode) {
      codeLines.push(line);
      continue;
    }

    if (!trimmed) {
      flushPara();
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      flushPara();
      continue;
    }

    const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      flushPara();
      blocks.push({
        id: `blk_${Date.now()}_${idx++}`,
        type: 'h2',
        content: headingMatch[1].trim(),
      });
      continue;
    }

    const todoMatch = trimmed.match(/^[-*]\s+\[( |x|X)\]\s+(.+)$/);
    if (todoMatch) {
      flushPara();
      blocks.push({
        id: `blk_${Date.now()}_${idx++}`,
        type: 'todo',
        content: todoMatch[2].trim(),
        isCompleted: todoMatch[1].toLowerCase() === 'x',
      });
      continue;
    }

    paraLines.push(line);
  }

  if (inCode && codeLines.length > 0) {
    blocks.push({
      id: `blk_${Date.now()}_${idx++}`,
      type: 'code',
      content: codeLines.join('\n'),
    });
  }
  flushPara();

  return blocks.length > 0
    ? blocks
    : [{ id: `blk_${Date.now()}_0`, type: 'paragraph', content: clean }];
}

function shouldSimulateSaveFailure(repos: GloryRepositories): boolean {
  if (repos.forceNoteSaveFailure) return true;
  if (typeof window !== 'undefined') {
    if ((window as any).__FOCENTIA_FORCE_SAVE_FAIL__ === true) return true;
    try {
      if (localStorage.getItem('__focentia_force_save_fail') === '1') return true;
    } catch {}
  }
  return false;
}

async function persistAndVerifyNote(
  note: Note,
  ownerId: string,
  repos: GloryRepositories
): Promise<{ ok: boolean; verified?: Note; error?: string }> {
  if (shouldSimulateSaveFailure(repos)) {
    repos.deleteNote(note.id);
    return { ok: false, error: 'Simulated local storage failure' };
  }

  const hasIndexedDb = typeof indexedDB !== 'undefined';
  if (hasIndexedDb) {
    const saveRes = await noteService.saveNote(note, ownerId);
    if (!saveRes.success) {
      repos.deleteNote(note.id);
      return { ok: false, error: saveRes.error || 'Failed to persist note' };
    }
    const readBack = await localDb.get<Note>('notes', ownerId, note.id);
    if (!readBack || !(readBack.title || '').trim()) {
      repos.deleteNote(note.id);
      return { ok: false, error: 'Note read-back verification failed' };
    }
    return { ok: true, verified: readBack };
  }

  return { ok: true, verified: note };
}

function resolveButtonTarget(
  rawTarget: unknown,
  isBn: boolean,
  customLabel?: string,
  extra?: { noteId?: string; title?: string }
): {
  type: ActionRequest['type'];
  route: string;
  label: string;
  target: string;
  params: Record<string, any>;
} {
  const target = String(rawTarget || 'today').toLowerCase().trim();
  const map: Record<string, { type: ActionRequest['type']; route: string; bn: string; en: string }> = {
    diary: { type: 'open_diary', route: 'diary', bn: 'মাই ডায়েরি খুলুন', en: 'Open Diary' },
    planner: { type: 'open_planner', route: 'planner', bn: 'প্ল্যানার খুলুন', en: 'Open Planner' },
    focus: { type: 'open_focus', route: 'focus', bn: 'ফোকাস খুলুন', en: 'Open Focus' },
    timer: { type: 'open_timer', route: 'focus', bn: 'টাইমার খুলুন', en: 'Open Timer' },
    notes: { type: 'open_notes', route: 'tasks', bn: 'নোটস ও ফাইলস খুলুন', en: 'Open Notes & Files' },
    tasks: { type: 'open_notes', route: 'tasks', bn: 'নোটস ও ফাইলস খুলুন', en: 'Open Notes & Files' },
    note: { type: 'open_note', route: 'tasks', bn: extra?.title ? `নোট খুলুন: ${extra.title}` : 'নোট খুলুন', en: extra?.title ? `Open Note: ${extra.title}` : 'Open Note' },
    pdf: { type: 'open_pdf', route: 'pdf', bn: 'PDF রিডার খুলুন', en: 'Open PDF Reader' },
    mind: { type: 'open_mind', route: 'mind', bn: 'মাইন্ড স্পেস খুলুন', en: 'Open Mind Space' },
    learning: { type: 'open_learning', route: 'learning', bn: 'টাইম লগ ও লার্নিং খুলুন', en: 'Open Time Log' },
    timelog: { type: 'open_timelog', route: 'learning', bn: 'টাইম লগ খুলুন', en: 'Open Time Log' },
    settings: { type: 'open_settings', route: 'settings', bn: 'সেটিংস খুলুন', en: 'Open Settings' },
    blocker: { type: 'open_blocker', route: 'focus', bn: 'অ্যাপ ব্লকার খুলুন', en: 'Open Blocker' },
    today: { type: 'open_dashboard', route: 'today', bn: 'হোম খুলুন', en: 'Open Home' },
    home: { type: 'open_dashboard', route: 'today', bn: 'হোম খুলুন', en: 'Open Home' },
    performance: { type: 'open_dashboard', route: 'today', bn: 'পারফরম্যান্স খুলুন', en: 'Open Performance' },
  };
  const entry = map[target] || map.today;
  return {
    type: entry.type,
    route: entry.route,
    target,
    label: (customLabel || '').trim() || (isBn ? entry.bn : entry.en),
    params: {
      route: entry.route,
      target,
      ...(extra?.noteId ? { noteId: extra.noteId } : {}),
      ...(extra?.title ? { title: extra.title } : {}),
    },
  };
}

const VALID_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const VALID_PRIORITIES = new Set(['low', 'medium', 'high', 'urgent']);
const VALID_TASK_STATUSES = new Set(['not_started', 'in_progress', 'completed']);
const DANGEROUS_HTML_RE = /<(script|iframe|object|embed|style)\b[\s\S]*?<\/\1>|<(script|iframe|object|embed)\b[^>]*\/?>|\bon[a-z]+\s*=/gi;

function sanitizePlainText(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const res = validateAndSanitizeAction('create_note', { title: raw, content: '', category: 'General' });
  const cleaned = typeof res.args?.title === 'string' ? res.args.title.trim() : '';
  return cleaned || fallback;
}

function sanitizeMarkdownContent(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\r\n/g, '\n').replace(DANGEROUS_HTML_RE, '').trim();
}

function sanitizeTaskTitleSafe(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  const res = validateAndSanitizeAction('create_task', { title: raw });
  const cleaned = typeof res.args?.title === 'string' ? res.args.title.trim() : '';
  return cleaned || fallback;
}

function sanitizeOptionalTime(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  const normalized = match ? `${match[1].padStart(2, '0')}:${match[2]}` : trimmed;
  return VALID_HHMM_RE.test(normalized) ? normalized : undefined;
}

function sanitizePriority(raw: unknown): 'low' | 'medium' | 'high' | 'urgent' {
  const val = typeof raw === 'string' ? raw.toLowerCase().trim() : '';
  return VALID_PRIORITIES.has(val) ? (val as 'low' | 'medium' | 'high' | 'urgent') : 'medium';
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * HARD DIARY ISOLATION GUARD:
 * Glory AI may NEVER read, search, write, edit, or delete Diary content.
 * Only navigation shortcuts (`show_action_button(target="diary")` and `open_page(page="diary")`) are allowed.
 */
export function isForbiddenDiaryToolCall(call: GloryToolCallInput): boolean {
  const name = String(call?.name || '').toLowerCase().trim();
  const args = call?.args && typeof call.args === 'object' ? call.args : {};

  if (name === 'show_action_button') {
    return false;
  }
  if (name === 'open_page') {
    return false;
  }

  if (name.includes('diary') || name.includes('journal')) {
    return true;
  }

  const scopeFields = [args.scope, args.source, args.module, args.collection, args.bucket];
  if (scopeFields.some((v) => typeof v === 'string' && /^(diary|my_diary|journal)$/i.test(v.trim()))) {
    return true;
  }
  if (args.includeDiary === true || args.searchDiary === true || args.diaryOnly === true) {
    return true;
  }
  return false;
}

function isSecurityDeniedToolName(name: string): boolean {
  const lower = String(name || '').toLowerCase().trim();
  const forbidden = ['sql', 'query', 'drop', 'delete_user', 'truncate', 'supabase', 'password', 'credential', 'secret', 'bypass', 'eval', 'exec'];
  return forbidden.some((token) => lower.includes(token));
}

function isEditNoteOverwrite(args?: Record<string, any>): boolean {
  if (!args || typeof args !== 'object') return false;
  if (args.confirmOverwrite === true) return true;
  if (typeof args.sourceMessageId === 'string' && args.sourceMessageId.trim().length > 0) return true;
  if (typeof args.content === 'string' && args.content.trim().length > 0) return true;
  if (Array.isArray(args.blocks) && args.blocks.length > 0) return true;
  return false;
}

function buildOpenResultShortcut(
  id: string,
  target: string,
  isBn: boolean,
  customLabel?: string,
  extra?: { noteId?: string; title?: string; locationLabel?: string; resultMessage?: string }
): ActionRequest {
  const resolved = resolveButtonTarget(target, isBn, customLabel, {
    noteId: extra?.noteId,
    title: extra?.title,
  });
  return {
    id: `open_result_${id}`,
    type: resolved.type,
    title: resolved.label,
    parameters: resolved.params,
    confirmationRequired: false,
    navigationRoute: resolved.route,
    targetId: extra?.noteId,
    locationLabel: extra?.locationLabel,
    resultMessage: extra?.resultMessage,
    isCompactChip: true,
    status: 'completed',
    createdAt: new Date().toISOString(),
  };
}

function buildPdfOfferPayload(
  call: GloryToolCallInput,
  isBn: boolean,
  getMessageById?: (id: string) => string | undefined
) {
  const args = call.args && typeof call.args === 'object' ? call.args : {};
  const title = sanitizePlainText(args.title, isBn ? 'নতুন PDF নোট' : 'Study Notes PDF');
  const topic = sanitizePlainText(args.topic, title);
  const orientation: 'portrait' | 'landscape' = args.orientation === 'landscape' ? 'landscape' : 'portrait';
  const sourceMessageId =
    typeof args.sourceMessageId === 'string' && args.sourceMessageId.trim()
      ? args.sourceMessageId.trim()
      : undefined;
  const sourceContent = sourceMessageId ? getMessageById?.(sourceMessageId) : undefined;
  const destinations = [
    {
      id: 'notes' as const,
      label: isBn ? 'Notes & Files-এ সেভ করো' : 'Notes & Files',
    },
    {
      id: 'pdf_section' as const,
      label: isBn ? 'PDF সেকশনে সেভ করো' : 'PDF section',
    },
  ];
  return {
    type: 'pdf_offer' as const,
    title,
    topic,
    orientation,
    ...(sourceMessageId ? { sourceMessageId } : {}),
    ...(sourceContent ? { sourceContent } : {}),
    destinations,
  };
}

function buildPdfOfferCard(
  call: GloryToolCallInput,
  isBn: boolean,
  getMessageById?: (id: string) => string | undefined
): ActionRequest {
  const offer = buildPdfOfferPayload(call, isBn, getMessageById);
  return {
    id: call.id,
    type: 'open_pdf',
    title: isBn ? `PDF তৈরি করবেন: ${offer.title}` : `Create PDF: ${offer.title}`,
    description: offer.topic,
    parameters: {
      kind: 'pdf_offer',
      pdfOffer: true,
      ...offer,
      destinationKeys: ['notes', 'pdf_section'],
    },
    items: offer.destinations.map((dest) => ({
      id: dest.id,
      title: dest.label,
      subtitle:
        dest.id === 'notes'
          ? isBn
            ? 'নোটস ও ফাইলসে PDF সংযুক্ত থাকবে'
            : 'Attach PDF inside Notes & Files'
          : isBn
          ? 'PDF রিডার লাইব্রেরিতে সংরক্ষিত হবে'
          : 'Save directly to the PDF section',
      selected: false,
      payload: { destination: dest.id, ...offer },
    })),
    confirmationRequired: true,
    navigationRoute: 'pdf',
    isCompactChip: false,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
}

export function isReadOnlyGloryTool(name: string, args?: Record<string, any>): boolean {
  return (
    name === 'planner_list_tasks' ||
    name === 'timelog_list_subjects' ||
    name === 'notes_search' ||
    (name === 'focus_control' && args?.action === 'status')
  );
}

export function toolCallNeedsConfirmation(call: GloryToolCallInput): boolean {
  if (isForbiddenDiaryToolCall(call)) {
    return false;
  }
  const { name, args } = call;
  if (
    name === 'planner_delete_task' ||
    name === 'timelog_delete_log' ||
    name === 'notes_delete' ||
    name === 'mind_delete_item'
  ) {
    return true;
  }
  if (name === 'planner_add_tasks') {
    return Array.isArray(args?.tasks) && args.tasks.length >= 3;
  }
  if (name === 'planner_update_task') {
    return Boolean(args?.bulk || Array.isArray(args?.taskIds));
  }
  if (name === 'focus_control' && args?.action === 'stop') {
    return true;
  }
  if (name === 'notes_save' && (args?.operation === 'overwrite' || args?.operation === 'delete')) {
    return true;
  }
  if (name === 'edit_note' && isEditNoteOverwrite(args)) {
    return true;
  }
  if (name === 'notes_organize_tree') {
    return true;
  }
  if (name === 'learning_create_roadmap' && args?.replace) {
    return true;
  }
  if (name === 'reminders_manage' && args?.action === 'cancel') {
    return true;
  }
  if (name === 'blocker_open_picker') {
    return true;
  }
  if (name === 'glory_create_pdf') {
    return true;
  }
  return false;
}

export function findMatchingNoteCategory(notes: Note[], proposedCategory?: string): string {
  const candidate = (proposedCategory || '').trim();
  if (!candidate) return 'AI Organized';
  const existingCategories = Array.from(
    new Set(notes.map((n) => (n.category || '').trim()).filter(Boolean))
  );
  const exact = existingCategories.find((c) => c.toLowerCase() === candidate.toLowerCase());
  if (exact) return exact;
  const partial = existingCategories.find(
    (c) => c.toLowerCase().includes(candidate.toLowerCase()) || candidate.toLowerCase().includes(c.toLowerCase())
  );
  return partial || candidate;
}

export function buildActionCardFromToolCall(
  call: GloryToolCallInput,
  deviceToday: string,
  isBn: boolean,
  existingTasks: Task[] = []
): ActionRequest | null {
  if (isForbiddenDiaryToolCall(call) || isSecurityDeniedToolName(call.name)) {
    return null;
  }

  const { id, name, args } = call;

  if (name === 'glory_create_pdf') {
    return buildPdfOfferCard(call, isBn);
  }

  if (name === 'show_action_button' || name === 'open_page') {
    const rawTarget = name === 'show_action_button' ? args?.target : args?.page;
    const resolved = resolveButtonTarget(rawTarget, isBn, sanitizePlainText(args?.label), {
      noteId: args?.noteId ? String(args.noteId) : undefined,
      title: args?.title ? sanitizePlainText(args.title) : undefined,
    });
    return {
      id,
      type: resolved.type,
      title: resolved.label,
      parameters: resolved.params,
      confirmationRequired: false,
      navigationRoute: resolved.route,
      targetId: args?.noteId ? String(args.noteId) : undefined,
      isCompactChip: true,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  }

  if (name === 'planner_add_tasks') {
    const rawTasks = Array.isArray(args?.tasks) ? args.tasks : [];
    const proposed = rawTasks.slice(0, 30).map((t: any, idx: number) => {
      const startTime = sanitizeOptionalTime(t?.time);
      const endTime = sanitizeOptionalTime(t?.endTime);
      const fallbackTitle = isBn ? `টাস্ক ${idx + 1}` : `Task ${idx + 1}`;
      const targetDate = resolveTargetDate(t?.targetDate || t?.date, deviceToday);
      const priority = sanitizePriority(t?.priority);
      const estimatedMinutes = clampInt(t?.estimatedMinutes, 5, 720, 30);
      const category = sanitizePlainText(t?.category, 'Study');
      return {
        title: sanitizeTaskTitleSafe(t?.title, fallbackTitle),
        targetDate,
        ...(startTime ? { time: startTime } : {}),
        ...(endTime ? { endTime } : {}),
        estimatedMinutes,
        priority,
        category,
      };
    });
    const deduped = dedupePlannerTaskItems(proposed, existingTasks);
    const normalizedTasks = deduped.map((t, idx) => ({
      id: `item_${idx}`,
      ...t,
    }));
    const newCount = normalizedTasks.filter((t) => !t.alreadyAdded).length;
    return {
      id,
      type: 'create_tasks',
      title: isBn
        ? `${normalizedTasks.length}টি কাজ প্ল্যানারে যোগ করবেন?${newCount < normalizedTasks.length ? ` (${normalizedTasks.length - newCount}টি আগেই যোগ করা আছে)` : ''}`
        : `Add ${normalizedTasks.length} task${normalizedTasks.length === 1 ? '' : 's'} to Planner?${newCount < normalizedTasks.length ? ` (${normalizedTasks.length - newCount} already added)` : ''}`,
      parameters: { tasks: normalizedTasks },
      items: normalizedTasks.map((t) => ({
        id: t.id,
        title: t.title,
        subtitle: t.time ? `${t.targetDate} • ${t.time}` : t.targetDate,
        selected: !t.alreadyAdded,
        alreadyAdded: Boolean(t.alreadyAdded),
        payload: t,
      })),
      confirmationRequired: true,
      navigationRoute: 'planner',
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  }

  if (name === 'planner_delete_task') {
    const label = sanitizePlainText(args?.title || args?.taskId, '');
    return {
      id,
      type: 'delete_task',
      title: isBn ? `টাস্ক মুছে ফেলবেন: ${label}` : `Delete task: ${label}`,
      parameters: args,
      confirmationRequired: true,
      isDestructive: true,
      navigationRoute: 'planner',
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  }

  if (name === 'notes_delete') {
    const label = sanitizePlainText(args?.title || args?.noteId, '');
    return {
      id,
      type: 'delete_note',
      title: isBn ? `নোট মুছে ফেলবেন: ${label}` : `Delete note: ${label}`,
      parameters: args,
      confirmationRequired: true,
      isDestructive: true,
      navigationRoute: 'tasks',
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  }

  if (name === 'mind_delete_item') {
    const label = sanitizePlainText(args?.title || args?.itemId, '');
    return {
      id,
      type: 'open_mind',
      title: isBn ? `মাইন্ড আইটেম মুছে ফেলবেন: ${label}` : `Delete mind item: ${label}`,
      parameters: { ...args, kind: 'destructive_confirmation', toolName: name },
      confirmationRequired: true,
      isDestructive: true,
      navigationRoute: 'mind',
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  }

  if (name === 'timelog_delete_log') {
    const label = sanitizePlainText(args?.subject || args?.logId, '');
    return {
      id,
      type: 'open_timelog',
      title: isBn ? `টাইম লগ মুছে ফেলবেন: ${label}` : `Delete time log: ${label}`,
      parameters: { ...args, kind: 'destructive_confirmation', toolName: name },
      confirmationRequired: true,
      isDestructive: true,
      navigationRoute: 'learning',
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  }

  if (name === 'reminders_manage' && args?.action === 'cancel') {
    const label = sanitizePlainText(args?.title || args?.reminderId, '');
    return {
      id,
      type: 'update_task',
      title: isBn ? `রিমাইন্ডার বাতিল করবেন: ${label}` : `Cancel reminder: ${label}`,
      parameters: { ...args, kind: 'destructive_confirmation', toolName: name },
      confirmationRequired: true,
      isDestructive: true,
      navigationRoute: 'planner',
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  }

  if (name === 'focus_control' && args?.action === 'stop') {
    return {
      id,
      type: 'open_focus',
      title: isBn ? 'চলমান ফোকাস সেশন থামাবেন?' : 'Stop the current focus session?',
      parameters: { ...args, kind: 'destructive_confirmation', toolName: name },
      confirmationRequired: true,
      isDestructive: true,
      navigationRoute: 'focus',
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  }

  if (name === 'edit_note' && isEditNoteOverwrite(args)) {
    const label = sanitizePlainText(args?.title || args?.noteId, '');
    return {
      id,
      type: 'create_note',
      title: isBn ? `নোটের লেখা পরিবর্তন (ওভাররাইট) করবেন: ${label}` : `Overwrite note content: ${label}`,
      parameters: { ...args, kind: 'destructive_confirmation', toolName: name },
      confirmationRequired: true,
      isDestructive: true,
      navigationRoute: 'tasks',
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  }

  if (name === 'notes_save' && (args?.operation === 'overwrite' || args?.operation === 'delete')) {
    const label = sanitizePlainText(args?.title, '');
    const isDelete = args?.operation === 'delete';
    return {
      id,
      type: isDelete ? 'delete_note' : 'create_note',
      title: isDelete
        ? isBn
          ? `নোট মুছে ফেলবেন: ${label}`
          : `Delete note: ${label}`
        : isBn
        ? `নোট ওভাররাইট করবেন: ${label}`
        : `Overwrite note: ${label}`,
      parameters: args,
      confirmationRequired: true,
      isDestructive: true,
      navigationRoute: 'tasks',
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  }

  if (name === 'notes_organize_tree') {
    const rawFolders = Array.isArray(args?.folders) ? args.folders : [];
    const previewItems: Array<{ id: string; title: string; category: string }> = [];
    let totalNotes = 0;
    for (let fi = 0; fi < rawFolders.length; fi++) {
      const folder = rawFolders[fi];
      const folderName = sanitizePlainText(folder?.name, 'AI Organized');
      const notes = Array.isArray(folder?.notes) ? folder.notes : [];
      for (let ni = 0; ni < notes.length; ni++) {
        const note = notes[ni];
        totalNotes++;
        const blocksCount = Array.isArray(note?.blocks) ? note.blocks.length : 0;
        previewItems.push({
          id: `tree_${fi}_${ni}`,
          title: `[${folderName}] ${sanitizePlainText(note?.title, 'Note')} (${blocksCount})`,
          category: folderName,
        });
      }
    }
    return {
      id,
      type: 'create_notes_tree',
      title: isBn
        ? `${rawFolders.length}টি ফোল্ডারে ${totalNotes}টি নোট সংরক্ষণ করবেন?`
        : `Save ${totalNotes} notes across ${rawFolders.length} folder(s)?`,
      parameters: { folders: rawFolders, toolCallId: id },
      items: previewItems as any,
      confirmationRequired: true,
      navigationRoute: 'tasks',
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  }

  return null;
}

export function executeNotesOrganizeTree(
  rawFolders: any[],
  repos: Pick<GloryRepositories, 'state' | 'addNote' | 'deleteNote'>,
  toolCallId: string,
  isBn: boolean
): { createdIds: number[]; undoRecord: GloryUndoRecord; actionCard: ActionRequest } {
  const createdIds: number[] = [];
  const folders = Array.isArray(rawFolders) ? rawFolders : [];
  for (const folder of folders) {
    const category = findMatchingNoteCategory(
      repos.state.notes || [],
      sanitizePlainText(folder?.name, 'AI Organized')
    );
    const notes = Array.isArray(folder?.notes) ? folder.notes : [];
    for (const note of notes) {
      const title = sanitizePlainText(note?.title, isBn ? 'সংরক্ষিত নোট' : 'Saved Note');
      const rawBlocks = Array.isArray(note?.blocks) ? note.blocks : [];
      const blocks: NoteBlock[] = rawBlocks.map((b: any, idx: number) => ({
        id: `blk_${Date.now()}_${createdIds.length}_${idx}`,
        type:
          b?.type === 'heading'
            ? 'h2'
            : b?.type === 'checklist'
            ? 'todo'
            : b?.type === 'code'
            ? 'code'
            : b?.type === 'math'
            ? 'math'
            : 'paragraph',
        content: sanitizeMarkdownContent(String(b?.content || '')),
        checked: b?.type === 'checklist' ? false : undefined,
      }));
      const created = repos.addNote({
        title,
        category,
        blocks: blocks.length > 0 ? blocks : [{ id: `blk_${Date.now()}_${createdIds.length}`, type: 'paragraph', content: '' }],
      });
      createdIds.push(created.id);
    }
  }
  markToolIdExecuted(toolCallId);
  return {
    createdIds,
    actionCard: buildOpenResultShortcut(
      toolCallId,
      'notes',
      isBn,
      isBn ? 'নোটস ও ফাইলস খুলুন' : 'Open Notes & Files',
      {
        resultMessage: isBn
          ? `${createdIds.length}টি সাজানো নোট সেভ হয়েছে`
          : `Saved ${createdIds.length} organized note(s)`,
      }
    ),
    undoRecord: {
      id: toolCallId,
      labelEn: `Saved ${createdIds.length} organized note(s)`,
      labelBn: `${createdIds.length}টি সাজানো নোট সেভ হয়েছে`,
      undo: () => {
        createdIds.forEach((nid) => repos.deleteNote(nid));
      },
    },
  };
}

export async function executeGloryToolCall(
  call: GloryToolCallInput,
  repos: GloryRepositories,
  deviceToday: string,
  isBn: boolean
): Promise<{
  executed: boolean;
  duplicate?: boolean;
  failed?: boolean;
  result: Record<string, unknown>;
  undoRecord?: GloryUndoRecord;
  actionCard?: ActionRequest;
  featureUsed?: 'planner' | 'notes' | 'blocker';
  pdfOffer?: ReturnType<typeof buildPdfOfferPayload>;
}> {
  const { id, name, args } = call;

  // 1. HARD DIARY ISOLATION BLOCK: never read, search, edit, or delete Diary entries
  if (isForbiddenDiaryToolCall(call)) {
    return {
      executed: false,
      failed: true,
      result: {
        blocked: true,
        reason: 'DIARY_ISOLATED',
        error: isBn
          ? 'ডায়েরি সম্পূর্ণ ব্যক্তিগত—গ্লোরি ডায়েরি পড়তে, খুঁজতে বা পরিবর্তন করতে পারে না।'
          : 'Diary is private and isolated. Glory cannot read, search, edit, or delete Diary entries.',
      },
      actionCard: buildOpenResultShortcut(
        id,
        'diary',
        isBn,
        isBn ? 'মাই ডায়েরি খুলুন' : 'Open Diary'
      ),
    };
  }

  // 2. Security denial for unauthorized/injection-like tool names
  if (isSecurityDeniedToolName(name)) {
    return {
      executed: false,
      failed: true,
      result: {
        blocked: true,
        error: `SECURITY DENIAL: Tool '${name}' is strictly unauthorized.`,
      },
    };
  }

  // 3. PDF offer tool: returns structured pdf_offer marker + card with two destination buttons
  if (name === 'glory_create_pdf') {
    const offer = buildPdfOfferPayload(call, isBn, repos.getMessageById);
    const offerCard = buildPdfOfferCard(call, isBn, repos.getMessageById);
    return {
      executed: true,
      pdfOffer: offer,
      result: {
        ...offer,
        pdfOffer: true,
        awaitingDestination: true,
      },
      actionCard: offerCard,
    };
  }

  // Read-only tools (never mutate, never tracked as duplicate writes)
  if (name === 'planner_list_tasks') {
    const dateFilter = args?.date ? resolveTargetDate(args.date, deviceToday) : null;
    const monthFilter = typeof args?.month === 'string' && /^\d{4}-\d{2}$/.test(args.month.trim()) ? args.month.trim() : null;
    const statusFilter = typeof args?.status === 'string' ? args.status : null;
    const tasks = (repos.state.tasks || [])
      .filter((t) => (!dateFilter || (t.targetDate || t.date) === dateFilter))
      .filter((t) => (!monthFilter || String(t.targetDate || t.date || '').startsWith(monthFilter)))
      .filter((t) => (!statusFilter || t.status === statusFilter))
      .sort((a, b) => String(a.targetDate || a.date || '').localeCompare(String(b.targetDate || b.date || '')))
      .slice(0, monthFilter || !dateFilter ? 100 : 30)
      .map((t) => ({
        id: t.id,
        title: t.title || t.name,
        targetDate: t.targetDate || t.date,
        time: t.time,
        status: t.status,
        priority: t.priority,
      }));
    return { executed: true, result: { tasks, count: tasks.length }, featureUsed: 'planner' };
  }

  if (name === 'timelog_list_subjects') {
    const logs = repos.state.learningLogs || [];
    const folders = (repos.state.learningFolders || []).map((f: any) => {
      const folderLogs = logs.filter((l: any) => l.folderId === f.id);
      const loggedMinutes = folderLogs.reduce((sum: number, l: any) => sum + (l.durationMinutes || (l.watchMinutes || 0) + (l.practiceMinutes || 0) || 0), 0);
      return {
        id: f.id,
        name: f.name,
        targetHours: f.targetHours || 0,
        loggedMinutes,
        importantTopics: f.importantTopics || undefined,
        weakTopics: f.weakTopics || undefined,
      };
    });
    return { executed: true, result: { subjects: folders, count: folders.length } };
  }

  if (name === 'notes_search') {
    const q = String(args?.query || '').toLowerCase().trim();
    const cat = String(args?.category || '').toLowerCase().trim();
    const ownerId = repos.userId || 'guest';
    let sourceNotes = repos.state.notes || [];
    if (typeof indexedDB !== 'undefined') {
      try {
        const dbNotes = await localDb.getAllForUser<Note>('notes', ownerId, false);
        if (Array.isArray(dbNotes) && dbNotes.length > 0) {
          sourceNotes = dbNotes;
        }
      } catch {}
    }
    const notes = sourceNotes
      .filter((n) => (!cat || (n.category || '').toLowerCase() === cat))
      .filter((n) => {
        if (!q) return true;
        const text = `${n.title} ${(n.blocks || []).map((b) => b.content || '').join(' ')}`.toLowerCase();
        return text.includes(q);
      })
      .slice(0, 20)
      .map((n) => ({
        id: n.id,
        title: n.title,
        category: n.category || 'General',
        blocksCount: (n.blocks || []).length,
        preview: (n.blocks || []).map((b) => b.content || '').join('\n').slice(0, 220),
      }));
    return { executed: true, result: { notes, count: notes.length, verifiedFromStorage: true }, featureUsed: 'notes' };
  }

  if (name === 'show_action_button' || name === 'open_page') {
    const rawTarget = name === 'show_action_button' ? args?.target : args?.page;
    const resolved = resolveButtonTarget(rawTarget, isBn, args?.label, {
      noteId: args?.noteId ? String(args.noteId) : undefined,
      title: args?.title ? String(args.title) : undefined,
    });
    return {
      executed: true,
      result: { buttonShown: true, target: resolved.target, label: resolved.label },
      actionCard: buildActionCardFromToolCall(call, deviceToday, isBn, repos.state.tasks || []) || undefined,
    };
  }

  if (name === 'focus_control' && args?.action === 'status') {
    return {
      executed: true,
      result: { sessionsToday: (repos.state.focusSessions || []).length },
    };
  }

  // Idempotency guard for all write tools
  if (hasExecutedToolId(id)) {
    return {
      executed: false,
      duplicate: true,
      result: { skipped: true, reason: 'Already executed' },
    };
  }

  if (name === 'planner_add_tasks') {
    const rawTasks = Array.isArray(args?.tasks) ? args.tasks : [];
    const proposed = rawTasks.slice(0, 30).map((t: any, idx: number) => ({
      title: sanitizeTaskTitleSafe(t?.title, isBn ? `টাস্ক ${idx + 1}` : `Task ${idx + 1}`),
      targetDate: resolveTargetDate(t?.targetDate || t?.date, deviceToday),
      time: sanitizeOptionalTime(t?.time),
      endTime: sanitizeOptionalTime(t?.endTime),
      estimatedMinutes: clampInt(t?.estimatedMinutes, 5, 720, 30),
      priority: sanitizePriority(t?.priority),
      category: sanitizePlainText(t?.category, 'Study'),
    }));
    const deduped = dedupePlannerTaskItems(proposed, repos.state.tasks || []);
    const toCreate = deduped.filter((item) => !item.alreadyAdded);
    const createdIds: number[] = [];
    toCreate.forEach((t, idx) => {
      const taskId = Date.now() + idx + Math.floor(Math.random() * 1000);
      const mins = clampInt(t.estimatedMinutes, 5, 720, 30);
      const time = t.time || '';
      const endTime = t.endTime || '';
      repos.addTask({
        id: taskId,
        name: t.title,
        title: t.title,
        priority: t.priority || 'medium',
        estHours: Math.floor(mins / 60),
        estMinutes: mins % 60,
        targetDate: t.targetDate,
        date: t.targetDate,
        time,
        endTime,
        category: t.category || 'Study',
        status: 'not_started',
        tier: 'now',
      });
      repos.addTimeBlock({
        date: t.targetDate,
        startTime: time,
        endTime,
        label: t.title,
        category: t.category || 'Study',
        isBreak: false,
        taskId,
      });
      createdIds.push(taskId);
    });
    markToolIdExecuted(id);
    return {
      executed: true,
      result: {
        createdCount: createdIds.length,
        skippedDuplicates: deduped.length - toCreate.length,
        taskIds: createdIds,
      },
      featureUsed: 'planner',
      actionCard: buildOpenResultShortcut(
        id,
        'planner',
        isBn,
        isBn ? 'প্ল্যানারে দেখুন' : 'Open Planner',
        {
          resultMessage: isBn
            ? `${createdIds.length}টি কাজ যোগ হয়েছে`
            : `Added ${createdIds.length} task(s)`,
        }
      ),
      undoRecord: createdIds.length > 0 ? {
        id,
        labelEn: `Added ${createdIds.length} task(s)`,
        labelBn: `${createdIds.length}টি কাজ যোগ হয়েছে`,
        undo: () => {
          createdIds.forEach((tid) => repos.deleteTask(tid));
        },
      } : undefined,
    };
  }

  if (name === 'planner_update_task') {
    const cleanTitle = args?.title ? sanitizePlainText(args.title) : '';
    const target = (repos.state.tasks || []).find(
      (t) => String(t.id) === String(args?.taskId) || (cleanTitle && (t.title || t.name)?.toLowerCase() === cleanTitle.toLowerCase())
    );
    if (!target) {
      return { executed: false, result: { error: 'Task not found' } };
    }
    const prev = { status: target.status, targetDate: target.targetDate, time: target.time, priority: target.priority };
    const safeStatus = typeof args?.status === 'string' && VALID_TASK_STATUSES.has(args.status) ? args.status : undefined;
    const safeTime = sanitizeOptionalTime(args?.time);
    const safePriority = args?.priority ? sanitizePriority(args.priority) : undefined;
    repos.updateTask(target.id, {
      ...(safeStatus ? { status: safeStatus as Task['status'] } : {}),
      ...(args?.targetDate ? { targetDate: resolveTargetDate(args.targetDate, deviceToday) } : {}),
      ...(safeTime ? { time: safeTime } : {}),
      ...(safePriority ? { priority: safePriority } : {}),
    });
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { updatedId: target.id },
      featureUsed: 'planner',
      actionCard: buildOpenResultShortcut(
        id,
        'planner',
        isBn,
        isBn ? 'প্ল্যানারে দেখুন' : 'Open Planner',
        { resultMessage: isBn ? `"${target.title}" আপডেট হয়েছে` : `Updated "${target.title}"` }
      ),
      undoRecord: {
        id,
        labelEn: `Updated "${target.title}"`,
        labelBn: `"${target.title}" আপডেট হয়েছে`,
        undo: () => repos.updateTask(target.id, prev),
      },
    };
  }

  if (name === 'planner_delete_task') {
    const cleanTitle = args?.title ? sanitizePlainText(args.title) : '';
    const target = (repos.state.tasks || []).find(
      (t) => String(t.id) === String(args?.taskId) || (cleanTitle && (t.title || t.name)?.toLowerCase() === cleanTitle.toLowerCase())
    );
    if (!target) return { executed: false, result: { error: 'Task not found' } };
    repos.deleteTask(target.id);
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { deletedId: target.id },
      featureUsed: 'planner',
      actionCard: buildOpenResultShortcut(
        id,
        'planner',
        isBn,
        isBn ? 'প্ল্যানার খুলুন' : 'Open Planner',
        { resultMessage: isBn ? 'টাস্ক মুছে ফেলা হয়েছে' : 'Task deleted' }
      ),
    };
  }

  if (name === 'planner_save_routine_template') {
    const weekday = clampInt(args?.weekday, 0, 6, 0);
    const template: RoutineTemplate = {
      id: `rt_${Date.now()}`,
      weekday: weekday as any,
      tasks: (Array.isArray(args?.tasks) ? args.tasks : []).slice(0, 30).map((t: any, idx: number) => ({
        id: `rt_t_${idx}_${Date.now()}`,
        title: sanitizeTaskTitleSafe(t?.title, `Task ${idx + 1}`),
        startTime: sanitizeOptionalTime(t?.time) || '09:00',
        endTime: sanitizeOptionalTime(t?.endTime) || '09:30',
        priority: sanitizePriority(t?.priority),
        order: idx,
      })),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    repos.saveRoutineTemplate(template);
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { templateId: template.id },
      featureUsed: 'planner',
      actionCard: buildOpenResultShortcut(
        id,
        'planner',
        isBn,
        isBn ? 'রুটিন দেখুন' : 'Open Planner'
      ),
    };
  }

  if (name === 'focus_start') {
    const validated = validateAndSanitizeAction('create_focus_session', {
      durationMinutes: Number(args?.durationMinutes) || 25,
      goal: args?.goal || (isBn ? 'ডিপ ওয়ার্ক সেশন' : 'Deep Work Session'),
      mode: args?.mode === 'pomodoro' ? 'pomodoro' : 'deep',
    });
    const mins = Number(validated.args?.durationMinutes) || 25;
    const goal = String(validated.args?.goal || (isBn ? 'ডিপ ওয়ার্ক সেশন' : 'Deep Work Session'));
    if (typeof window !== 'undefined') {
      localStorage.setItem(
        'focusforge_pending_focus_launch',
        JSON.stringify({
          taskName: goal,
          category: 'Study',
          durationMinutes: mins,
          autoStart: true,
          timestamp: Date.now(),
        })
      );
    }
    markToolIdExecuted(id);
    repos.navigateTo('focus');
    return {
      executed: true,
      result: { started: true, durationMinutes: mins, goal },
      actionCard: buildOpenResultShortcut(
        id,
        'focus',
        isBn,
        isBn ? 'ফোকাস টাইমার খুলুন' : 'Open Focus',
        { resultMessage: isBn ? `${mins} মিনিটের ফোকাস শুরু হয়েছে` : `Started ${mins}m focus session` }
      ),
    };
  }

  if (name === 'focus_control' && (args?.action === 'pause' || args?.action === 'stop')) {
    if (typeof window !== 'undefined') {
      localStorage.setItem(
        'focusforge_pending_focus_control',
        JSON.stringify({ action: args.action, timestamp: Date.now() })
      );
    }
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { action: args.action, applied: true },
      actionCard: buildOpenResultShortcut(
        id,
        'focus',
        isBn,
        isBn ? 'ফোকাস খুলুন' : 'Open Focus',
        {
          resultMessage:
            args.action === 'stop'
              ? isBn ? 'ফোকাস সেশন থামানো হয়েছে' : 'Focus session stopped'
              : isBn ? 'ফোকাস সেশন পজ করা হয়েছে' : 'Focus session paused',
        }
      ),
    };
  }

  if (name === 'timelog_add_subject') {
    const cleanName = sanitizePlainText(args?.name, 'Study');
    const folderId = repos.addLearningFolder(cleanName);
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { folderId, name: cleanName },
      actionCard: buildOpenResultShortcut(
        id,
        'timelog',
        isBn,
        isBn ? 'টাইম লগে দেখুন' : 'Open Time Log'
      ),
    };
  }

  if (name === 'timelog_log_minutes') {
    const subject = sanitizePlainText(args?.subject, 'Study');
    const existing = (repos.state.learningFolders || []).find(
      (f) => f.name?.toLowerCase() === subject.toLowerCase()
    );
    const folderId = existing ? existing.id : repos.addLearningFolder(subject);
    const practiceMinutes = clampInt(args?.practiceMinutes, 0, 1440, 0);
    const watchMinutes = clampInt(args?.watchMinutes, 0, 1440, 0);
    const safeNotes = sanitizePlainText(args?.notes, `Studied ${subject}`);
    const log = repos.addLearningLog({
      folderId,
      date: deviceToday,
      watchMinutes,
      practiceMinutes: practiceMinutes || (watchMinutes > 0 ? 0 : 30),
      practiceDetails: safeNotes,
      topics: subject,
      blockers: '',
      importantTopics: '',
    });
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { logId: log.id, folderId },
      actionCard: buildOpenResultShortcut(
        id,
        'timelog',
        isBn,
        isBn ? 'টাইম লগে দেখুন' : 'Open Time Log',
        { resultMessage: isBn ? `${subject} লগ হয়েছে` : `Logged ${subject}` }
      ),
      undoRecord: {
        id,
        labelEn: `Logged ${subject}`,
        labelBn: `${subject} লগ হয়েছে`,
        undo: () => repos.deleteLearningLog(log.id),
      },
    };
  }

  if (name === 'timelog_delete_log') {
    const logs = repos.state.learningLogs || [];
    const target = logs.find(
      (l) =>
        (args?.logId && String(l.id) === String(args.logId)) ||
        (args?.subject && (l.topics || '').toLowerCase() === sanitizePlainText(args.subject).toLowerCase())
    );
    if (!target) {
      return { executed: false, result: { error: 'Time log not found' } };
    }
    repos.deleteLearningLog(target.id);
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { deletedLogId: target.id },
      actionCard: buildOpenResultShortcut(
        id,
        'timelog',
        isBn,
        isBn ? 'টাইম লগ খুলুন' : 'Open Time Log',
        { resultMessage: isBn ? 'টাইম লগ মুছে ফেলা হয়েছে' : 'Time log deleted' }
      ),
    };
  }

  if (name === 'notes_create_folder') {
    const folder = findMatchingNoteCategory(repos.state.notes || [], sanitizePlainText(args?.name, 'General'));
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { category: folder },
      featureUsed: 'notes',
      actionCard: buildOpenResultShortcut(
        id,
        'notes',
        isBn,
        isBn ? 'নোটস ও ফাইলস খুলুন' : 'Open Notes & Files',
        { locationLabel: `Notes & Files / ${folder}` }
      ),
    };
  }

  if (name === 'create_note' || name === 'notes_save' || name === 'append_note' || name === 'edit_note') {
    const ownerId = repos.userId || 'guest';
    const op =
      name === 'append_note'
        ? 'append'
        : name === 'edit_note'
        ? 'edit'
        : String(args?.operation || 'create').toLowerCase();

    const rawSourceText = args?.sourceMessageId ? repos.getMessageById?.(String(args.sourceMessageId)) : undefined;
    const rawContentText = sanitizeMarkdownContent(args?.content);
    const rawBlocks = Array.isArray(args?.blocks) ? args.blocks : [];

    let incomingBlocks: NoteBlock[];
    if (rawSourceText && rawSourceText.trim()) {
      // Preserve complete earlier assistant message verbatim without truncation
      incomingBlocks = markdownToNoteBlocks(rawSourceText);
    } else if (rawBlocks.length > 0) {
      incomingBlocks = rawBlocks.map((b: any, idx: number) => ({
        id: `blk_${Date.now()}_${idx}`,
        type:
          b?.type === 'heading'
            ? 'h2'
            : b?.type === 'checklist'
            ? 'todo'
            : b?.type === 'code'
            ? 'code'
            : b?.type === 'math'
            ? 'math'
            : 'paragraph',
        content: sanitizeMarkdownContent(String(b?.content || '')),
        checked: b?.type === 'checklist' ? false : undefined,
      }));
    } else if (rawContentText) {
      incomingBlocks = markdownToNoteBlocks(rawContentText);
    } else {
      return {
        executed: false,
        failed: true,
        result: { saved: false, error: isBn ? 'নোটের কোনো কনটেন্ট পাওয়া যায়নি।' : 'No note content was provided.' },
      };
    }

    if (op === 'append' || op === 'edit' || op === 'rename' || op === 'move') {
      const existingNote = (repos.state.notes || []).find(
        (n) =>
          (args?.noteId && String(n.id) === String(args.noteId)) ||
          (args?.title && n.title?.toLowerCase() === String(args.title).toLowerCase())
      );
      if (existingNote) {
        if (shouldSimulateSaveFailure(repos)) {
          return {
            executed: false,
            failed: true,
            result: { saved: false, error: isBn ? 'নোট আপডেট করা যায়নি।' : 'Failed to update note in storage.' },
            actionCard: {
              id: `retry_${id}`,
              type: 'retry_save_note',
              title: isBn ? `আবার চেষ্টা করুন: ${existingNote.title}` : `Retry update: ${existingNote.title}`,
              parameters: { toolCall: call },
              retryPayload: { toolCall: call },
              confirmationRequired: false,
              status: 'failed',
              resultMessage: isBn ? 'সেভ ব্যর্থ হয়েছে।' : 'Save failed.',
              createdAt: new Date().toISOString(),
            },
          };
        }

        const updatedTitle = args?.newTitle ? String(args.newTitle).trim() : existingNote.title;
        const updatedCategory =
          args?.folder || args?.category
            ? findMatchingNoteCategory(repos.state.notes || [], String(args.folder || args.category))
            : existingNote.category;
        const nextBlocks =
          op === 'append'
            ? [...(existingNote.blocks || []), ...incomingBlocks]
            : op === 'rename' || op === 'move'
            ? existingNote.blocks || []
            : incomingBlocks;

        const updates: Partial<Note> = {
          title: updatedTitle,
          category: updatedCategory,
          blocks: nextBlocks,
        };
        repos.updateNote(existingNote.id, updates);

        if (typeof indexedDB !== 'undefined') {
          const updRes = await noteService.updateNote(existingNote.id, updates, ownerId);
          if (!updRes.success) {
            return {
              executed: false,
              failed: true,
              result: { saved: false, error: updRes.error || 'Failed to update note' },
              actionCard: {
                id: `retry_${id}`,
                type: 'retry_save_note',
                title: isBn ? `আবার চেষ্টা করুন: ${existingNote.title}` : `Retry: ${existingNote.title}`,
                parameters: { toolCall: call },
                retryPayload: { toolCall: call },
                confirmationRequired: false,
                status: 'failed',
                resultMessage: updRes.error,
                createdAt: new Date().toISOString(),
              },
            };
          }
        }

        markToolIdExecuted(id);
        return {
          executed: true,
          result: { saved: true, noteId: existingNote.id, title: updatedTitle, category: updatedCategory || 'General', operation: op },
          featureUsed: 'notes',
          actionCard: {
            id: `saved_note_${existingNote.id}`,
            type: 'open_note',
            title: updatedTitle,
            locationLabel: updatedCategory ? `Notes & Files / ${updatedCategory}` : 'Notes & Files',
            targetId: String(existingNote.id),
            parameters: { route: 'tasks', noteId: String(existingNote.id), title: updatedTitle },
            confirmationRequired: false,
            navigationRoute: 'tasks',
            status: 'completed',
            resultMessage: isBn ? 'নোটস ও ফাইলসে সেভ হয়েছে' : 'Saved in Notes & Files',
            createdAt: new Date().toISOString(),
          },
        };
      }
      if (op !== 'append') {
        return {
          executed: false,
          failed: true,
          result: { saved: false, error: isBn ? 'নোটটি খুঁজে পাওয়া যায়নি।' : 'Target note not found.' },
        };
      }
    }

    const category = findMatchingNoteCategory(repos.state.notes || [], String(args?.folder || args?.category || ''));
    const fallbackTitleFromBlock = (incomingBlocks.find((b) => b.content.trim())?.content || '')
      .replace(/[*#`_]+/g, '')
      .trim()
      .slice(0, 60);
    const rawTitle = String(args?.title || '').trim();
    const title =
      rawTitle && !/^(note|saved note|নোট)$/i.test(rawTitle)
        ? rawTitle
        : fallbackTitleFromBlock || (isBn ? 'সংরক্ষিত নোট' : 'Saved Note');

    const created = repos.addNote({
      title,
      category,
      blocks: incomingBlocks,
    });

    const verify = await persistAndVerifyNote(created, ownerId, repos);
    if (!verify.ok) {
      return {
        executed: false,
        failed: true,
        result: { saved: false, error: verify.error || (isBn ? 'নোট সেভ করা যায়নি।' : 'Failed to save note.') },
        actionCard: {
          id: `retry_${id}`,
          type: 'retry_save_note',
          title: isBn ? `আবার চেষ্টা করুন: ${title}` : `Retry save: ${title}`,
          parameters: { toolCall: call },
          retryPayload: { toolCall: call },
          confirmationRequired: false,
          status: 'failed',
          resultMessage: verify.error,
          createdAt: new Date().toISOString(),
        },
      };
    }

    markToolIdExecuted(id);
    const location = `Notes & Files / ${category}`;
    return {
      executed: true,
      result: { saved: true, verified: true, noteId: created.id, title: created.title, category, location },
      featureUsed: 'notes',
      actionCard: {
        id: `saved_note_${created.id}`,
        type: 'open_note',
        title: created.title,
        locationLabel: location,
        targetId: String(created.id),
        parameters: { route: 'tasks', noteId: String(created.id), title: created.title },
        confirmationRequired: false,
        navigationRoute: 'tasks',
        status: 'completed',
        resultMessage: isBn ? 'নোটস ও ফাইলসে সেভ হয়েছে' : 'Saved in Notes & Files',
        createdAt: new Date().toISOString(),
      },
      undoRecord: {
        id,
        labelEn: `Saved note "${title}"`,
        labelBn: `"${title}" নোট সেভ হয়েছে`,
        undo: () => repos.deleteNote(created.id),
      },
    };
  }

  if (name === 'notes_delete') {
    const cleanTitle = args?.title ? sanitizePlainText(args.title) : '';
    const target = (repos.state.notes || []).find(
      (n) => String(n.id) === String(args?.noteId) || (cleanTitle && n.title?.toLowerCase() === cleanTitle.toLowerCase())
    );
    if (!target) return { executed: false, result: { error: 'Note not found' } };
    repos.deleteNote(target.id);
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { deletedNoteId: target.id },
      featureUsed: 'notes',
      actionCard: buildOpenResultShortcut(
        id,
        'notes',
        isBn,
        isBn ? 'নোটস ও ফাইলস খুলুন' : 'Open Notes & Files',
        { resultMessage: isBn ? 'নোট মুছে ফেলা হয়েছে' : 'Note deleted' }
      ),
    };
  }

  if (name === 'mind_add_item') {
    const kind = args?.kind === 'idea' ? 'idea_capture' : args?.kind === 'problem' ? 'problem_solver' : 'free_flow';
    const validatorAction =
      kind === 'idea_capture' ? 'create_idea' : kind === 'problem_solver' ? 'create_problem_solver' : 'create_free_write';
    const cleanTitle = args?.title ? sanitizePlainText(args.title) : '';
    const rawSteps = Array.isArray(args?.steps) ? args.steps : [];
    const validated = validateAndSanitizeAction(validatorAction, {
      idea: cleanTitle || args?.content || '',
      problem: cleanTitle || args?.content || '',
      content: args?.content || '',
      solutionSteps: rawSteps,
      keyPoints: rawSteps,
    });
    const safeBody = sanitizePlainText(args?.content, '');
    const safeSteps: string[] = Array.isArray(validated.args?.solutionSteps)
      ? validated.args.solutionSteps
      : rawSteps.map((s: any) => sanitizePlainText(s)).filter(Boolean);
    const stepsText = safeSteps.length > 0
      ? `\n\nSteps:\n${safeSteps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
      : '';
    const content = `${cleanTitle ? `[${cleanTitle}]\n` : ''}${safeBody}${stepsText}`;
    repos.addMindItem(content, kind as any);
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { saved: true, kind },
      actionCard: buildOpenResultShortcut(
        id,
        'mind',
        isBn,
        isBn ? 'মাইন্ড স্পেসে দেখুন' : 'Open Mind Space',
        { resultMessage: isBn ? 'মাইন্ড স্পেসে সেভ হয়েছে' : 'Saved in Mind Space' }
      ),
    };
  }

  if (name === 'mind_delete_item') {
    const items = repos.state.mindItems || [];
    const cleanTitle = args?.title ? sanitizePlainText(args.title).toLowerCase() : '';
    const target = items.find(
      (item) =>
        (args?.itemId && String(item.id) === String(args.itemId)) ||
        (cleanTitle && (item.content || '').toLowerCase().includes(cleanTitle))
    );
    if (!target) {
      return { executed: false, result: { error: 'Mind item not found' } };
    }
    repos.deleteMindItem(target.id);
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { deletedItemId: target.id },
      actionCard: buildOpenResultShortcut(
        id,
        'mind',
        isBn,
        isBn ? 'মাইন্ড স্পেস খুলুন' : 'Open Mind Space',
        { resultMessage: isBn ? 'আইটেম মুছে ফেলা হয়েছে' : 'Mind item deleted' }
      ),
    };
  }

  if (name === 'learning_create_roadmap') {
    const subject = sanitizePlainText(args?.subject || args?.title, 'Study Plan');
    const title = sanitizePlainText(args?.title, subject);
    const targetLevel = sanitizePlainText(args?.targetLevel, 'beginner');
    validateAndSanitizeAction('create_skill_roadmap', { folderName: subject, targetHours: 20, roadmapSteps: [] });
    const folderId = repos.addLearningFolder(subject);
    const milestones = Array.isArray(args?.milestones) ? args.milestones : [];
    const roadmap = {
      id: `rm_${Date.now()}`,
      folderId,
      title,
      subject,
      targetLevel,
      stages: milestones.slice(0, 20).map((m: any, idx: number) => ({
        id: `st_${idx + 1}`,
        stageNumber: idx + 1,
        title: sanitizePlainText(m?.title, `Stage ${idx + 1}`),
        description: sanitizePlainText(m?.description, ''),
        topics: (Array.isArray(m?.steps) ? m.steps : []).slice(0, 30).map((st: string, sIdx: number) => ({
          id: `tp_${idx + 1}_${sIdx + 1}`,
          title: sanitizePlainText(st, `Step ${sIdx + 1}`),
          description: '',
          priority: 'medium' as const,
          prerequisites: [],
          status: 'pending' as const,
          subtasks: [],
        })),
      })),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      isSaved: true,
    };
    roadmapService.saveRoadmap(roadmap as any, repos.userId ?? undefined);
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { roadmapId: roadmap.id, folderId },
      actionCard: buildOpenResultShortcut(
        id,
        'learning',
        isBn,
        isBn ? 'লার্নিং হাব খুলুন' : 'Open Learning Hub',
        { resultMessage: isBn ? `"${title}" রোডম্যাপ তৈরি হয়েছে` : `Created roadmap "${title}"` }
      ),
    };
  }

  if (name === 'reminders_manage') {
    if (args?.action === 'list') {
      const upcoming = (repos.state.tasks || []).filter((t) => t.reminderEnabled).slice(0, 15);
      return { executed: true, result: { reminders: upcoming.map((t) => ({ id: t.id, title: t.title, date: t.targetDate, time: t.time })) } };
    }
    if (args?.action === 'cancel') {
      const cleanTitle = args?.title ? sanitizePlainText(args.title).toLowerCase() : '';
      const target = (repos.state.tasks || []).find(
        (t) =>
          (args?.reminderId && String(t.id) === String(args.reminderId)) ||
          (cleanTitle && (t.title || t.name || '').toLowerCase() === cleanTitle)
      );
      if (!target) {
        return { executed: false, result: { error: 'Reminder not found' } };
      }
      const prevReminder = { reminderEnabled: target.reminderEnabled, reminderTime: target.reminderTime };
      repos.updateTask(target.id, { reminderEnabled: false });
      markToolIdExecuted(id);
      return {
        executed: true,
        result: { cancelledReminderTaskId: target.id },
        featureUsed: 'planner',
        actionCard: buildOpenResultShortcut(
          id,
          'planner',
          isBn,
          isBn ? 'প্ল্যানার খুলুন' : 'Open Planner',
          { resultMessage: isBn ? 'রিমাইন্ডার বাতিল হয়েছে' : 'Reminder cancelled' }
        ),
        undoRecord: {
          id,
          labelEn: `Cancelled reminder "${target.title}"`,
          labelBn: `"${target.title}" রিমাইন্ডার বাতিল`,
          undo: () => repos.updateTask(target.id, prevReminder),
        },
      };
    }
    if (args?.action === 'create') {
      const taskId = Date.now() + Math.floor(Math.random() * 1000);
      const taskDate = resolveTargetDate(args?.date, deviceToday);
      const title = sanitizeTaskTitleSafe(args?.title, isBn ? 'রিমাইন্ডার' : 'Reminder');
      const safeTime = sanitizeOptionalTime(args?.time) || '09:00';
      repos.addTask({
        id: taskId,
        name: title,
        title,
        targetDate: taskDate,
        date: taskDate,
        time: safeTime,
        reminderEnabled: true,
        reminderTime: safeTime,
        status: 'not_started',
        priority: 'medium',
        tier: 'now',
      });
      markToolIdExecuted(id);
      return {
        executed: true,
        result: { reminderTaskId: taskId },
        featureUsed: 'planner',
        actionCard: buildOpenResultShortcut(
          id,
          'planner',
          isBn,
          isBn ? 'প্ল্যানারে দেখুন' : 'Open Planner',
          { resultMessage: isBn ? `"${title}" রিমাইন্ডার সেট হয়েছে` : `Reminder "${title}" set` }
        ),
        undoRecord: {
          id,
          labelEn: `Reminder "${title}"`,
          labelBn: `"${title}" রিমাইন্ডার`,
          undo: () => repos.deleteTask(taskId),
        },
      };
    }
  }

  if (name === 'settings_update') {
    if (args?.theme && ['light', 'dark', 'system'].includes(args.theme)) {
      repos.setThemeMode?.(args.theme);
    }
    if (args?.language && ['en', 'bn'].includes(args.language)) {
      repos.setLanguage?.(args.language);
    }
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { updated: true },
      actionCard: buildOpenResultShortcut(
        id,
        'settings',
        isBn,
        isBn ? 'সেটিংস খুলুন' : 'Open Settings'
      ),
    };
  }

  return { executed: false, result: { unsupported: name } };
}
