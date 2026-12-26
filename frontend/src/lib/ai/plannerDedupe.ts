import type { Task } from '@/types';

export interface ProposedPlannerTask {
  title: string;
  targetDate: string;
  time?: string;
  endTime?: string;
  estimatedMinutes?: number;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  category?: string;
  alreadyAdded?: boolean;
  existingTaskId?: number;
}

/**
 * Normalize a task title for case/whitespace/punctuation-insensitive duplicate detection
 * across English, Bangla, and mixed titles.
 */
export function normalizeTaskTitleForDedupe(title: string): string {
  return (title || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[।.,;:!?"'()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTimeKey(time?: string): string {
  const clean = (time || '').trim();
  if (!clean) return '';
  // Normalize HH:MM zero padding (e.g., 9:00 -> 09:00)
  const m = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (m) {
    return `${m[1].padStart(2, '0')}:${m[2]}`;
  }
  return clean.toLowerCase();
}

export function buildPlannerDedupeKey(
  title: string,
  targetDate: string,
  time?: string
): string {
  return `${normalizeTaskTitleForDedupe(title)}|${(targetDate || '').trim()}|${normalizeTimeKey(time)}`;
}

/**
 * Merge and deduplicate proposed planner tasks by (normalizedTitle, targetDate, time).
 * - Preserves genuinely distinct sessions with different times on the same date.
 * - Flags any task already present in the user's Planner with `alreadyAdded = true`.
 */
export function dedupePlannerTaskItems(
  proposedItems: ProposedPlannerTask[],
  existingTasks: Task[] = []
): ProposedPlannerTask[] {
  const existingByKey = new Map<string, Task>();
  for (const existing of existingTasks) {
    if (!existing) continue;
    const key = buildPlannerDedupeKey(existing.title || existing.name || '', existing.targetDate || existing.date || '', existing.time);
    if (!existingByKey.has(key)) {
      existingByKey.set(key, existing);
    }
  }

  const seenKeys = new Map<string, number>();
  const result: ProposedPlannerTask[] = [];

  for (const item of proposedItems) {
    const cleanTitle = (item.title || '').trim();
    const targetDate = (item.targetDate || '').trim();
    if (!cleanTitle || !targetDate) continue;

    const key = buildPlannerDedupeKey(cleanTitle, targetDate, item.time);
    const existingMatch = existingByKey.get(key);
    const normalizedItem: ProposedPlannerTask = {
      ...item,
      title: cleanTitle,
      targetDate,
      time: item.time ? item.time.trim() : undefined,
      endTime: item.endTime ? item.endTime.trim() : undefined,
      alreadyAdded: Boolean(item.alreadyAdded || existingMatch),
      existingTaskId: existingMatch?.id ?? item.existingTaskId,
    };

    const prevIndex = seenKeys.get(key);
    if (prevIndex !== undefined) {
      // Later detail/correction wins while preserving a single entry
      const prev = result[prevIndex];
      result[prevIndex] = {
        ...prev,
        ...normalizedItem,
        estimatedMinutes: normalizedItem.estimatedMinutes ?? prev.estimatedMinutes,
        endTime: normalizedItem.endTime ?? prev.endTime,
        priority: normalizedItem.priority ?? prev.priority,
        category: normalizedItem.category ?? prev.category,
      };
      continue;
    }

    seenKeys.set(key, result.length);
    result.push(normalizedItem);
  }

  return result;
}
