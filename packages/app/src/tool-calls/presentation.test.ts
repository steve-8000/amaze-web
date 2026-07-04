import type { ToolCallDetail } from "@getpaseo/protocol/agent-types";
import { describe, expect, it } from "vitest";

import { buildToolCallPresentation, type ToolCallPresentationIcon } from "./presentation";

const fakeIcons = {
  brain: (() => null) as ToolCallPresentationIcon,
  eye: (() => null) as ToolCallPresentationIcon,
  wrench: (() => null) as ToolCallPresentationIcon,
};

function fakeResolveIcon(
  toolName: string,
  detail: ToolCallDetail | undefined,
): ToolCallPresentationIcon {
  if (detail?.type === "plan") {
    return fakeIcons.brain;
  }
  if (detail?.type === "read") {
    return fakeIcons.eye;
  }
  if (toolName === "exec_command") {
    return fakeIcons.wrench;
  }
  return fakeIcons.wrench;
}

describe("tool-call presentation", () => {
  it("builds badge, detail, icon, and file-open policy in one model", () => {
    const presentation = buildToolCallPresentation({
      toolName: "read_file",
      status: "completed",
      error: null,
      detail: {
        type: "read",
        filePath: "/tmp/repo/src/index.ts",
        content: "console.log('hi');",
      },
      resolveIcon: fakeResolveIcon,
    });

    expect(presentation).toMatchObject({
      displayName: "Read",
      summary: "/tmp/repo/src/index.ts",
      icon: fakeIcons.eye,
      isLoadingDetails: false,
      hasDetails: true,
      canOpenDetails: true,
      openFilePath: "/tmp/repo/src/index.ts",
      shouldExpandInlineDetails: false,
      isPlan: false,
    });
  });

  it.each([
    [
      "read detail",
      {
        type: "read",
        filePath: "/tmp/repo/src/index.ts",
      } as ToolCallDetail,
    ],
    [
      "search detail",
      {
        type: "search",
        query: "needle",
      } as ToolCallDetail,
    ],
    [
      "fetch detail",
      {
        type: "fetch",
        url: "https://example.com",
      } as ToolCallDetail,
    ],
  ])("collapses %s even when the tool name would otherwise expand", (_label, detail) => {
    const presentation = buildToolCallPresentation({
      toolName: "exec_command",
      status: "completed",
      error: null,
      detail,
      resolveIcon: fakeResolveIcon,
    });

    expect(presentation.shouldExpandInlineDetails).toBe(false);
  });

  it("collapses todo done operation details", () => {
    const presentation = buildToolCallPresentation({
      toolName: "todo",
      status: "completed",
      error: null,
      detail: {
        type: "unknown",
        input: { op: "done" },
        output: null,
      },
      resolveIcon: fakeResolveIcon,
    });

    expect(presentation.shouldExpandInlineDetails).toBe(false);
  });

  it.each([
    [
      "shell detail",
      {
        type: "shell",
        command: "npm test",
      } as ToolCallDetail,
    ],
    [
      "edit detail",
      {
        type: "edit",
        filePath: "/tmp/repo/src/index.ts",
      } as ToolCallDetail,
    ],
    [
      "write detail",
      {
        type: "write",
        filePath: "/tmp/repo/src/index.ts",
      } as ToolCallDetail,
    ],
  ])("expands %s even when the tool name would otherwise collapse", (_label, detail) => {
    const presentation = buildToolCallPresentation({
      toolName: "read_file",
      status: "completed",
      error: null,
      detail,
      resolveIcon: fakeResolveIcon,
    });

    expect(presentation.shouldExpandInlineDetails).toBe(true);
  });

  it.each([
    ["task", "task"],
    ["ast_edit", "ast_edit"],
  ])("expands mutating tool names like %s", (_label, toolName) => {
    const presentation = buildToolCallPresentation({
      toolName,
      status: "completed",
      error: null,
      detail: {
        type: "unknown",
        input: null,
        output: null,
      },
      resolveIcon: fakeResolveIcon,
    });

    expect(presentation.shouldExpandInlineDetails).toBe(true);
  });

  it("expands failed read-only calls", () => {
    const presentation = buildToolCallPresentation({
      toolName: "read_file",
      status: "failed",
      error: null,
      detail: {
        type: "read",
        filePath: "/tmp/repo/src/index.ts",
      },
      resolveIcon: fakeResolveIcon,
    });

    expect(presentation.shouldExpandInlineDetails).toBe(true);
  });

  it.each([
    ["Circle read-only search", "mcp__circle_search", false],
    ["Circle read-only graph", "mcp__circle_graph", false],
    ["Circle mutating index", "mcp__circle_index", true],
    ["Circle mutating delete", "mcp__circle_delete", true],
  ])("treats %s according to the Circle policy", (_label, toolName, expected) => {
    const presentation = buildToolCallPresentation({
      toolName,
      status: "completed",
      error: null,
      detail: {
        type: "unknown",
        input: null,
        output: null,
      },
      resolveIcon: fakeResolveIcon,
    });

    expect(presentation.shouldExpandInlineDetails).toBe(expected);
  });
});
