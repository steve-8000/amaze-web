import type { TodoEntry } from "@/types/stream";

export interface TodoTrackPresentation {
  entries: TodoEntry[];
  completedCount: number;
  totalCount: number;
  nextTask: string;
}

/**
 * Derives the collapsed-strip presentation for a todo list.
 *
 * Returns `null` when the strip should stay hidden: no entries, or every
 * entry is already completed.
 */
export function buildTodoTrackPresentation(
  entries: readonly TodoEntry[],
): TodoTrackPresentation | null {
  if (entries.length === 0) {
    return null;
  }

  let completedCount = 0;
  let nextTask: string | null = null;
  for (const entry of entries) {
    if (entry.completed) {
      completedCount += 1;
    } else if (nextTask === null) {
      nextTask = entry.text;
    }
  }

  if (nextTask === null) {
    return null;
  }

  return {
    entries: [...entries],
    completedCount,
    totalCount: entries.length,
    nextTask,
  };
}
