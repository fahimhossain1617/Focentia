import type { AppState } from '@/types';

export interface GloryQuickChip {
  id: string;
  label: string;
}

function toBnDigits(n: number): string {
  const digits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(n)
    .split('')
    .map((c) => digits[Number(c)] ?? c)
    .join('');
}

/**
 * Generates 3 contextual quick-suggestion chips locally with 0 AI tokens
 * from real app state (pending tasks, today's plan, last note subject, focus state, time of day).
 */
export function buildGloryQuickChips(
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

  const chips: GloryQuickChip[] = [];

  // Chip 1: Time-of-day or today's plan
  if (hour >= 18 || hour < 4) {
    chips.push({
      id: 'plan_tomorrow',
      label: isBn ? 'আগামীকালের প্ল্যান সাজাই' : "Plan tomorrow's tasks",
    });
  } else {
    chips.push({
      id: 'plan_day',
      label: isBn ? 'আজকের দিনটা সাজাই' : 'Plan my day',
    });
  }

  // Chip 2: Real pending tasks or last note subject
  if (todayPending.length > 0) {
    chips.push({
      id: 'pending_today',
      label: isBn
        ? `আজকের ${toBnDigits(todayPending.length)}টি কাজ বাকি আছে`
        : `${todayPending.length} task${todayPending.length > 1 ? 's' : ''} left today`,
    });
  } else if (pendingTasks.length > 0) {
    chips.push({
      id: 'pending_all',
      label: isBn
        ? `${toBnDigits(pendingTasks.length)}টি কাজ বাকি আছে`
        : `${pendingTasks.length} tasks are still pending`,
    });
  } else if (lastNote?.title) {
    const shortTitle = lastNote.title.trim().slice(0, 22);
    chips.push({
      id: 'last_note',
      label: isBn ? `"${shortTitle}" নোটটা গুছিয়ে দাও` : `Review note: ${shortTitle}`,
    });
  } else {
    chips.push({
      id: 'save_note',
      label: isBn ? 'একটা স্টাডি নোট সেভ করি' : 'Organize my study notes',
    });
  }

  // Chip 3: Focus running state or quick 25m focus
  if (isFocusRunning) {
    chips.push({
      id: 'focus_status',
      label: isBn ? 'ফোকাস সেশনের অবস্থা দেখো' : 'Check my focus timer',
    });
  } else {
    chips.push({
      id: 'start_focus',
      label: isBn ? '২৫ মিনিটের ফোকাস শুরু করি' : 'Start a 25 min focus',
    });
  }

  return chips.slice(0, 3);
}
