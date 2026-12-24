import type { AppState } from '@/types';

export interface GloryQuickChip {
  id: string;
  label: string;
  category?: 'planner' | 'focus' | 'notes' | 'mind' | 'learning' | 'blocker';
}

function toBnDigits(n: number): string {
  const digits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(n)
    .split('')
    .map((c) => digits[Number(c)] ?? c)
    .join('');
}

/**
 * Generates all contextual quick-suggestions locally with 0 AI tokens
 * from real app state (pending tasks, today's plan, last note subject, focus state, time of day).
 */
export function buildAllGlorySuggestions(
  state: Partial<AppState> | undefined,
  lang: 'bn' | 'en',
  isFocusRunning: boolean = false
): GloryQuickChip[] {
  const isBn = lang === 'bn';
  const tasks = Array.isArray(state?.tasks) ? state.tasks : [];
  const notes = Array.isArray(state?.notes) ? state.notes : [];
  const today = new Date().toISOString().split('T')[0];

  const pendingTasks = tasks.filter((t) => t.status !== 'completed');
  const todayPending = pendingTasks.filter((t) => (t.targetDate || t.date) === today);
  const lastNote = notes.length > 0 ? notes[notes.length - 1] : null;
  const hour = new Date().getHours();

  const list: GloryQuickChip[] = [];

  // 1. Plan today / tomorrow (ordered by time of day)
  const planToday: GloryQuickChip = {
    id: 'plan_today',
    category: 'planner',
    label: isBn ? 'আজকের দিনটা সাজিয়ে দাও' : 'Plan my day today',
  };
  const planTomorrow: GloryQuickChip = {
    id: 'plan_tomorrow',
    category: 'planner',
    label: isBn ? 'আগামীকালের প্ল্যান তৈরি করো' : "Plan tomorrow's schedule",
  };
  if (hour >= 18 || hour < 4) {
    list.push(planTomorrow, planToday);
  } else {
    list.push(planToday, planTomorrow);
  }

  // 2. Show pending tasks (contextual count)
  if (todayPending.length > 0) {
    list.push({
      id: 'pending_today',
      category: 'planner',
      label: isBn
        ? `আজকের বাকি ${toBnDigits(todayPending.length)}টি টাস্ক দেখাও`
        : `Show my ${todayPending.length} pending task${todayPending.length > 1 ? 's' : ''} today`,
    });
  } else if (pendingTasks.length > 0) {
    list.push({
      id: 'pending_all',
      category: 'planner',
      label: isBn
        ? `বাকি ${toBnDigits(pendingTasks.length)}টি টাস্ক দেখাও`
        : `Show my ${pendingTasks.length} pending tasks`,
    });
  } else {
    list.push({
      id: 'pending_all',
      category: 'planner',
      label: isBn ? 'বাকি টাস্কগুলো দেখাও' : 'Show pending tasks',
    });
  }

  // 3. Start 25 min focus (or check focus status if running)
  if (isFocusRunning) {
    list.push({
      id: 'focus_status',
      category: 'focus',
      label: isBn ? 'ফোকাস টাইমারের অবস্থা দেখাও' : 'Check focus timer status',
    });
  }
  list.push({
    id: 'start_focus_25',
    category: 'focus',
    label: isBn ? '২৫ মিনিটের ফোকাস শুরু করো' : 'Start 25 min focus',
  });

  // 4. Log study time
  list.push({
    id: 'log_study_time',
    category: 'focus',
    label: isBn ? 'আজকের পড়ার সময় লগ করো' : 'Log study time',
  });

  // 5. Make a note (contextual last note subject if available)
  if (lastNote?.title) {
    const shortTitle = lastNote.title.trim().slice(0, 22);
    list.push({
      id: 'make_note_subject',
      category: 'notes',
      label: isBn ? `"${shortTitle}" নিয়ে নতুন নোট বানাও` : `Make a note about ${shortTitle}`,
    });
  } else {
    list.push({
      id: 'make_note',
      category: 'notes',
      label: isBn ? 'একটা নতুন নোট তৈরি করো' : 'Make a note',
    });
  }

  // 6. Organise pasted text into notes
  list.push({
    id: 'organise_notes',
    category: 'notes',
    label: isBn ? 'পেস্ট করা লেখা নোটে গুছিয়ে দাও' : 'Organise pasted text into notes',
  });

  // 7. Brain dump
  list.push({
    id: 'brain_dump',
    category: 'mind',
    label: isBn ? 'মাথার চিন্তাগুলো ব্রেইন ডাম্প করো' : 'Save a brain dump in My Mind',
  });

  // 8. Break down a problem
  list.push({
    id: 'break_down_problem',
    category: 'mind',
    label: isBn ? 'একটা বড় সমস্যা ছোট ধাপে ভাগ করো' : 'Break down a problem into steps',
  });

  // 9. Create a learning roadmap
  list.push({
    id: 'learning_roadmap',
    category: 'learning',
    label: isBn ? 'একটা লার্নিং রোডম্যাপ বানাও' : 'Create a learning roadmap',
  });

  // 10. Set a reminder
  list.push({
    id: 'set_reminder',
    category: 'planner',
    label: isBn ? 'একটা রিমাইন্ডার সেট করো' : 'Set a reminder',
  });

  // 11. Block distracting apps
  list.push({
    id: 'block_apps',
    category: 'blocker',
    label: isBn ? 'মনোযোগ নষ্ট করা অ্যাপ ব্লক করো' : 'Block distracting apps',
  });

  // 12. Summarise a PDF
  list.push({
    id: 'summarise_pdf',
    category: 'notes',
    label: isBn ? 'একটা PDF সারসংক্ষেপ করো' : 'Summarise a PDF',
  });

  return list;
}

/**
 * Generates the default 3 contextual quick-suggestion chips locally with 0 AI tokens.
 */
export function buildGloryQuickChips(
  state: Partial<AppState> | undefined,
  lang: 'bn' | 'en',
  isFocusRunning: boolean = false
): GloryQuickChip[] {
  const all = buildAllGlorySuggestions(state, lang, isFocusRunning);
  // Pick 3 distinct high-signal chips: [0] time-aware plan, [2] pending tasks, [3] focus/status
  const picked: GloryQuickChip[] = [];
  if (all[0]) picked.push(all[0]);
  const pendingChip = all.find((c) => c.id === 'pending_today' || c.id === 'pending_all');
  if (pendingChip) picked.push(pendingChip);
  const focusChip = all.find((c) => c.id === (isFocusRunning ? 'focus_status' : 'start_focus_25'));
  if (focusChip) picked.push(focusChip);
  return picked.slice(0, 3);
}
