import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { afterEach, describe, expect, it } from "vitest";
import { findLatestTodoList, selectLatestTodoList } from "./select";
import { useSessionStore } from "@/stores/session-store";
import type { StreamItem, TodoEntry, TodoListItem } from "@/types/stream";

const SERVER_ID = "server-1";
const AGENT_ID = "agent-1";
const TIMESTAMP = new Date("2026-03-08T10:00:00.000Z");

function makeTodoList(id: string, items: TodoEntry[]): TodoListItem {
  return {
    kind: "todo_list",
    id,
    timestamp: TIMESTAMP,
    provider: "codex",
    items,
  };
}

function makeUserMessage(id: string): StreamItem {
  return {
    kind: "user_message",
    id,
    text: "hello",
    timestamp: TIMESTAMP,
  };
}

function setStream(input: { tail?: StreamItem[]; head?: StreamItem[] }): void {
  useSessionStore.getState().initializeSession(SERVER_ID, null as unknown as DaemonClient);
  useSessionStore.getState().setAgentStreamState(SERVER_ID, AGENT_ID, input);
}

afterEach(() => {
  useSessionStore.getState().clearSession(SERVER_ID);
});

describe("findLatestTodoList", () => {
  it("returns null for missing or todo-free timelines", () => {
    expect(findLatestTodoList(undefined)).toBeNull();
    expect(findLatestTodoList([])).toBeNull();
    expect(findLatestTodoList([makeUserMessage("u1")])).toBeNull();
  });

  it("returns the last todo list when several exist", () => {
    const older = makeTodoList("t1", [{ text: "Task 1", completed: false }]);
    const newer = makeTodoList("t2", [{ text: "Task 1", completed: true }]);

    expect(findLatestTodoList([older, makeUserMessage("u1"), newer])).toBe(newer);
  });
});

describe("selectLatestTodoList", () => {
  it("returns null when the session or agent stream is missing", () => {
    expect(
      selectLatestTodoList(useSessionStore.getState(), {
        serverId: SERVER_ID,
        agentId: AGENT_ID,
      }),
    ).toBeNull();

    setStream({ tail: [makeUserMessage("u1")] });
    expect(
      selectLatestTodoList(useSessionStore.getState(), {
        serverId: SERVER_ID,
        agentId: "other-agent",
      }),
    ).toBeNull();
  });

  it("prefers the live head over the canonical tail", () => {
    const tailTodo = makeTodoList("t1", [{ text: "Task 1", completed: false }]);
    const headTodo = makeTodoList("t2", [{ text: "Task 1", completed: true }]);
    setStream({ tail: [tailTodo], head: [makeUserMessage("u1"), headTodo] });

    expect(
      selectLatestTodoList(useSessionStore.getState(), {
        serverId: SERVER_ID,
        agentId: AGENT_ID,
      }),
    ).toBe(headTodo);
  });

  it("falls back to the tail when the head has no todo list", () => {
    const tailTodo = makeTodoList("t1", [{ text: "Task 1", completed: false }]);
    setStream({ tail: [makeUserMessage("u1"), tailTodo], head: [makeUserMessage("u2")] });

    expect(
      selectLatestTodoList(useSessionStore.getState(), {
        serverId: SERVER_ID,
        agentId: AGENT_ID,
      }),
    ).toBe(tailTodo);
  });
});
