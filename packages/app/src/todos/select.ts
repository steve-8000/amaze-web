import equal from "fast-deep-equal";
import { useStoreWithEqualityFn } from "zustand/traditional";
import { useSessionStore, type SessionState } from "@/stores/session-store";
import type { StreamItem, TodoListItem } from "@/types/stream";

/** Minimal slice of the session store the todo selectors read. */
export interface TodoSelectorState {
  sessions: Record<string, SessionState>;
}

export interface SelectLatestTodoListParams {
  serverId: string;
  agentId: string;
}

export function findLatestTodoList(items: readonly StreamItem[] | undefined): TodoListItem | null {
  if (!items) {
    return null;
  }
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item && item.kind === "todo_list") {
      return item;
    }
  }
  return null;
}

/**
 * Selects the most recent todo list in an agent's timeline. The live head
 * holds items newer than the canonical tail, so it wins when both contain
 * a todo list.
 */
export function selectLatestTodoList(
  state: TodoSelectorState,
  params: SelectLatestTodoListParams,
): TodoListItem | null {
  const session = state.sessions[params.serverId];
  if (!session) {
    return null;
  }
  return (
    findLatestTodoList(session.agentStreamHead.get(params.agentId)) ??
    findLatestTodoList(session.agentStreamTail.get(params.agentId))
  );
}

export function useLatestTodoList(params: SelectLatestTodoListParams): TodoListItem | null {
  return useStoreWithEqualityFn(
    useSessionStore,
    (state) => selectLatestTodoList(state, params),
    equal,
  );
}
