import type { AppState, LearningLog, Note, NoteBlock, RoutineTemplate, Task } from '@/types';
import type { ActionRequest } from '@/types/aiAgent';
import { roadmapService } from '@/services/roadmapService';
import { noteService } from '@/services/noteService';
import { localDb } from '@/services/localDbService';
import { dedupePlannerTaskItems } from '@/lib/ai/plannerDedupe';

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

export function isReadOnlyGloryTool(name: string): boolean {
  return (
    name === 'planner_list_tasks' ||
    name === 'timelog_list_subjects' ||
    name === 'notes_search' ||
    (name === 'focus_control' && false) // handled per-arg below
  );
}

export function toolCallNeedsConfirmation(call: GloryToolCallInput): boolean {
  const { name, args } = call;
  if (name === 'planner_delete_task' || name === 'timelog_delete_log' || name === 'notes_delete' || name === 'mind_delete_item') {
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
  if (name === 'notes_save' && args?.operation === 'overwrite') {
    return true;
  }
  if (name === 'edit_note' && args?.confirmOverwrite === true) {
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
  const { id, name, args } = call;

  if (name === 'show_action_button' || name === 'open_page') {
    const rawTarget = name === 'show_action_button' ? args?.target : args?.page;
    const resolved = resolveButtonTarget(rawTarget, isBn, args?.label, {
      noteId: args?.noteId ? String(args.noteId) : undefined,
      title: args?.title ? String(args.title) : undefined,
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
    const proposed = rawTasks.map((t: any, idx: number) => {
      const startTime = typeof t?.time === 'string' && t.time.trim() ? t.time.trim() : undefined;
      const endTime = typeof t?.endTime === 'string' && t.endTime.trim() ? t.endTime.trim() : undefined;
      return {
        title: String(t?.title || (isBn ? `টাস্ক ${idx + 1}` : `Task ${idx + 1}`)).trim(),
        targetDate: resolveTargetDate(t?.targetDate || t?.date, deviceToday),
        ...(startTime ? { time: startTime } : {}),
        ...(endTime ? { endTime } : {}),
        estimatedMinutes: Number(t?.estimatedMinutes) || 30,
        priority: (['low', 'medium', 'high', 'urgent'].includes(t?.priority) ? t.priority : 'medium') as 'low' | 'medium' | 'high' | 'urgent',
        category: String(t?.category || 'Study'),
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
    return {
      id,
      type: 'delete_task',
      title: isBn
        ? `টাস্ক মুছে ফেলবেন: ${args?.title || args?.taskId || ''}`
        : `Delete task: ${args?.title || args?.taskId || ''}`,
      parameters: args,
      confirmationRequired: true,
      isDestructive: true,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  }

  if (name === 'notes_delete') {
    return {
      id,
      type: 'delete_note',
      title: isBn
        ? `নোট মুছে ফেলবেন: ${args?.title || args?.noteId || ''}`
        : `Delete note: ${args?.title || args?.noteId || ''}`,
      parameters: args,
      confirmationRequired: true,
      isDestructive: true,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
  }

  if (name === 'notes_save' && args?.operation === 'overwrite') {
    return {
      id,
      type: 'create_note',
      title: isBn ? `নোট ওভাররাইট করবেন: ${args?.title}` : `Overwrite note: ${args?.title}`,
      parameters: args,
      confirmationRequired: true,
      isDestructive: true,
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
      const folderName = String(folder?.name || 'AI Organized').trim();
      const notes = Array.isArray(folder?.notes) ? folder.notes : [];
      for (let ni = 0; ni < notes.length; ni++) {
        const note = notes[ni];
        totalNotes++;
        const blocksCount = Array.isArray(note?.blocks) ? note.blocks.length : 0;
        previewItems.push({
          id: `tree_${fi}_${ni}`,
          title: `[${folderName}] ${String(note?.title || 'Note')} (${blocksCount})`,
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
): { createdIds: number[]; undoRecord: GloryUndoRecord } {
  const createdIds: number[] = [];
  const folders = Array.isArray(rawFolders) ? rawFolders : [];
  for (const folder of folders) {
    const category = findMatchingNoteCategory(repos.state.notes || [], folder?.name);
    const notes = Array.isArray(folder?.notes) ? folder.notes : [];
    for (const note of notes) {
      const title = String(note?.title || (isBn ? 'সংরক্ষিত নোট' : 'Saved Note')).trim();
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
        content: String(b?.content || ''),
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
}> {
  const { id, name, args } = call;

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
    const proposed = rawTasks.map((t: any, idx: number) => ({
      title: String(t?.title || (isBn ? `টাস্ক ${idx + 1}` : `Task ${idx + 1}`)).trim(),
      targetDate: resolveTargetDate(t?.targetDate || t?.date, deviceToday),
      time: typeof t?.time === 'string' && t.time.trim() ? t.time.trim() : undefined,
      endTime: typeof t?.endTime === 'string' && t.endTime.trim() ? t.endTime.trim() : undefined,
      estimatedMinutes: Number(t?.estimatedMinutes) || 30,
      priority: (['low', 'medium', 'high', 'urgent'].includes(t?.priority) ? t.priority : 'medium') as 'low' | 'medium' | 'high' | 'urgent',
      category: String(t?.category || 'Study'),
    }));
    const deduped = dedupePlannerTaskItems(proposed, repos.state.tasks || []);
    const toCreate = deduped.filter((item) => !item.alreadyAdded);
    const createdIds: number[] = [];
    toCreate.forEach((t, idx) => {
      const taskId = Date.now() + idx + Math.floor(Math.random() * 1000);
      const mins = Number(t.estimatedMinutes) || 30;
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
    const target = (repos.state.tasks || []).find(
      (t) => String(t.id) === String(args?.taskId) || (args?.title && (t.title || t.name)?.toLowerCase() === String(args.title).toLowerCase())
    );
    if (!target) {
      return { executed: false, result: { error: 'Task not found' } };
    }
    const prev = { status: target.status, targetDate: target.targetDate, time: target.time, priority: target.priority };
    repos.updateTask(target.id, {
      ...(args?.status ? { status: args.status } : {}),
      ...(args?.targetDate ? { targetDate: resolveTargetDate(args.targetDate, deviceToday) } : {}),
      ...(args?.time ? { time: args.time } : {}),
      ...(args?.priority ? { priority: args.priority } : {}),
    });
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { updatedId: target.id },
      featureUsed: 'planner',
      undoRecord: {
        id,
        labelEn: `Updated "${target.title}"`,
        labelBn: `"${target.title}" আপডেট হয়েছে`,
        undo: () => repos.updateTask(target.id, prev),
      },
    };
  }

  if (name === 'planner_delete_task') {
    const target = (repos.state.tasks || []).find(
      (t) => String(t.id) === String(args?.taskId) || (args?.title && (t.title || t.name)?.toLowerCase() === String(args.title).toLowerCase())
    );
    if (!target) return { executed: false, result: { error: 'Task not found' } };
    repos.deleteTask(target.id);
    markToolIdExecuted(id);
    return { executed: true, result: { deletedId: target.id }, featureUsed: 'planner' };
  }

  if (name === 'planner_save_routine_template') {
    const weekday = typeof args?.weekday === 'number' ? Math.max(0, Math.min(6, args.weekday)) : 0;
    const template: RoutineTemplate = {
      id: `rt_${Date.now()}`,
      weekday: weekday as any,
      tasks: (Array.isArray(args?.tasks) ? args.tasks : []).map((t: any, idx: number) => ({
        id: `rt_t_${idx}_${Date.now()}`,
        title: String(t?.title || `Task ${idx + 1}`),
        startTime: String(t?.time || '09:00'),
        endTime: String(t?.endTime || '09:30'),
        priority: 'medium' as const,
        order: idx,
      })),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    repos.saveRoutineTemplate(template);
    markToolIdExecuted(id);
    return { executed: true, result: { templateId: template.id }, featureUsed: 'planner' };
  }

  if (name === 'focus_start') {
    const mins = Number(args?.durationMinutes) || 25;
    const goal = String(args?.goal || (isBn ? 'ডিপ ওয়ার্ক সেশন' : 'Deep Work Session'));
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
    return { executed: true, result: { started: true, durationMinutes: mins, goal } };
  }

  if (name === 'timelog_add_subject') {
    const folderId = repos.addLearningFolder(String(args?.name || 'Study'));
    markToolIdExecuted(id);
    return { executed: true, result: { folderId } };
  }

  if (name === 'timelog_log_minutes') {
    const subject = String(args?.subject || 'Study');
    const existing = (repos.state.learningFolders || []).find(
      (f) => f.name?.toLowerCase() === subject.toLowerCase()
    );
    const folderId = existing ? existing.id : repos.addLearningFolder(subject);
    const practiceMinutes = Number(args?.practiceMinutes) || 0;
    const watchMinutes = Number(args?.watchMinutes) || 0;
    const log = repos.addLearningLog({
      folderId,
      date: deviceToday,
      watchMinutes,
      practiceMinutes: practiceMinutes || 30,
      practiceDetails: String(args?.notes || `Studied ${subject}`),
      topics: subject,
      blockers: '',
      importantTopics: '',
    });
    markToolIdExecuted(id);
    return {
      executed: true,
      result: { logId: log.id, folderId },
      undoRecord: {
        id,
        labelEn: `Logged ${subject}`,
        labelBn: `${subject} লগ হয়েছে`,
        undo: () => repos.deleteLearningLog(log.id),
      },
    };
  }

  if (name === 'notes_create_folder') {
    const folder = findMatchingNoteCategory(repos.state.notes || [], String(args?.name || 'General'));
    markToolIdExecuted(id);
    return { executed: true, result: { category: folder }, featureUsed: 'notes' };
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
    const rawContentText = String(args?.content || '').trim();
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
        content: String(b?.content || ''),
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
    const target = (repos.state.notes || []).find(
      (n) => String(n.id) === String(args?.noteId) || (args?.title && n.title?.toLowerCase() === String(args.title).toLowerCase())
    );
    if (!target) return { executed: false, result: { error: 'Note not found' } };
    repos.deleteNote(target.id);
    markToolIdExecuted(id);
    return { executed: true, result: { deletedNoteId: target.id }, featureUsed: 'notes' };
  }

  if (name === 'mind_add_item') {
    const kind = args?.kind === 'idea' ? 'idea_capture' : args?.kind === 'problem' ? 'problem_solver' : 'free_flow';
    const steps = Array.isArray(args?.steps) && args.steps.length > 0
      ? `\n\nSteps:\n${args.steps.map((s: string, i: number) => `${i + 1}. ${s}`).join('\n')}`
      : '';
    const content = `${args?.title ? `[${args.title}]\n` : ''}${String(args?.content || '')}${steps}`;
    repos.addMindItem(content, kind as any);
    markToolIdExecuted(id);
    return { executed: true, result: { saved: true, kind } };
  }

  if (name === 'learning_create_roadmap') {
    const subject = String(args?.subject || args?.title || 'Study Plan');
    const folderId = repos.addLearningFolder(subject);
    const milestones = Array.isArray(args?.milestones) ? args.milestones : [];
    const roadmap = {
      id: `rm_${Date.now()}`,
      folderId,
      title: String(args?.title || subject),
      subject,
      targetLevel: String(args?.targetLevel || 'beginner'),
      stages: milestones.map((m: any, idx: number) => ({
        id: `st_${idx + 1}`,
        stageNumber: idx + 1,
        title: String(m?.title || `Stage ${idx + 1}`),
        description: String(m?.description || ''),
        topics: (Array.isArray(m?.steps) ? m.steps : []).map((st: string, sIdx: number) => ({
          id: `tp_${idx + 1}_${sIdx + 1}`,
          title: String(st),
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
    return { executed: true, result: { roadmapId: roadmap.id, folderId } };
  }

  if (name === 'reminders_manage') {
    if (args?.action === 'list') {
      const upcoming = (repos.state.tasks || []).filter((t) => t.reminderEnabled).slice(0, 15);
      return { executed: true, result: { reminders: upcoming.map((t) => ({ id: t.id, title: t.title, date: t.targetDate, time: t.time })) } };
    }
    if (args?.action === 'create') {
      const taskId = Date.now() + Math.floor(Math.random() * 1000);
      const taskDate = resolveTargetDate(args?.date, deviceToday);
      const title = String(args?.title || (isBn ? 'রিমাইন্ডার' : 'Reminder'));
      repos.addTask({
        id: taskId,
        name: title,
        title,
        targetDate: taskDate,
        date: taskDate,
        time: String(args?.time || '09:00'),
        reminderEnabled: true,
        reminderTime: String(args?.time || '09:00'),
        status: 'not_started',
        priority: 'medium',
        tier: 'now',
      });
      markToolIdExecuted(id);
      return {
        executed: true,
        result: { reminderTaskId: taskId },
        featureUsed: 'planner',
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
    return { executed: true, result: { updated: true } };
  }

  return { executed: false, result: { unsupported: name } };
}
