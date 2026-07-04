import { describe, expect, test } from "vitest";

import {
  extractTodoTimelineItems,
  mapToolDetail,
  parseToolArgs,
  parseToolResult,
  resolveToolCallName,
} from "./tool-call-mapper.js";

describe("Pi tool call mapper", () => {
  test("maps bash args and result to shell detail", () => {
    const toolCall = parseToolArgs("bash", { command: "echo hello" });
    const result = parseToolResult({ output: "hello\n", exitCode: 0 });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "shell",
      command: "echo hello",
      cwd: undefined,
      output: "hello\n",
      exitCode: 0,
    });
  });

  test("maps omp bash args with env/cwd/pty extras to shell detail", () => {
    const toolCall = parseToolArgs("bash", {
      command: "bun test",
      cwd: "packages/server",
      env: { CI: "1" },
      pty: false,
      timeout: 30,
    });
    const result = parseToolResult({
      content: [{ type: "text", text: "1 pass" }],
      exitCode: 0,
    });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "shell",
      command: "bun test",
      cwd: "packages/server",
      output: "1 pass",
      exitCode: 0,
    });
  });

  test("maps legacy edit args to edit detail with diff", () => {
    const toolCall = parseToolArgs("edit", {
      path: "app.ts",
      old_string: "before",
      new_string: "after",
    });
    const result = parseToolResult({ details: { diff: "-before\n+after" } });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "edit",
      filePath: "app.ts",
      oldString: "before",
      newString: "after",
      unifiedDiff: "-before\n+after",
    });
  });

  test("maps omp hashline edit input to edit detail with header path", () => {
    const toolCall = parseToolArgs("edit", {
      input: "[src/foo.ts#A1B2]\nSWAP 2.=2:\n+  return msg;\n",
    });
    const result = parseToolResult({
      content: [{ type: "text", text: "Edited src/foo.ts" }],
      details: { diff: "-  print(msg)\n+  return msg;", path: "src/foo.ts" },
    });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "edit",
      filePath: "src/foo.ts",
      unifiedDiff: "-  print(msg)\n+  return msg;",
    });
  });

  test("maps omp hashline edit via _input alias before any result arrives", () => {
    const toolCall = parseToolArgs("edit", {
      _input: "[lib/util.py#0FFC]\nDEL 3\n",
    });

    expect(mapToolDetail(toolCall, null)).toEqual({
      type: "edit",
      filePath: "lib/util.py",
      unifiedDiff: undefined,
    });
  });

  test("maps omp apply_patch edit input to edit detail", () => {
    const toolCall = parseToolArgs("edit", {
      input: "*** Update File: src/app/main.rs\n@@\n-old\n+new\n",
    });

    expect(mapToolDetail(toolCall, null)).toEqual({
      type: "edit",
      filePath: "src/app/main.rs",
      unifiedDiff: undefined,
    });
  });

  test("falls back to unknown for edit args without any recognizable shape", () => {
    const toolCall = parseToolArgs("edit", { nonsense: true });

    expect(mapToolDetail(toolCall, null)).toEqual({
      type: "unknown",
      input: { nonsense: true },
      output: null,
    });
  });

  test("strips omp read line-range selector into offset/limit", () => {
    const toolCall = parseToolArgs("read", { path: "src/foo.ts:50-100" });

    expect(mapToolDetail(toolCall, null)).toEqual({
      type: "read",
      filePath: "src/foo.ts",
      content: undefined,
      offset: 50,
      limit: 51,
    });
  });

  test("strips omp read plus-count and raw selectors", () => {
    expect(mapToolDetail(parseToolArgs("read", { path: "src/foo.ts:50+10" }), null)).toEqual({
      type: "read",
      filePath: "src/foo.ts",
      content: undefined,
      offset: 50,
      limit: 10,
    });
    expect(mapToolDetail(parseToolArgs("read", { path: "src/foo.ts:2-4:raw" }), null)).toEqual({
      type: "read",
      filePath: "src/foo.ts",
      content: undefined,
      offset: 2,
      limit: 3,
    });
    expect(mapToolDetail(parseToolArgs("read", { path: "notes.md:raw" }), null)).toEqual({
      type: "read",
      filePath: "notes.md",
      content: undefined,
      offset: undefined,
      limit: undefined,
    });
  });

  test("strips omp read multi-range selector without inventing offsets", () => {
    expect(mapToolDetail(parseToolArgs("read", { path: "src/foo.ts:5-16,960-973" }), null)).toEqual(
      {
        type: "read",
        filePath: "src/foo.ts",
        content: undefined,
        offset: undefined,
        limit: undefined,
      },
    );
  });

  test("keeps plain read paths untouched", () => {
    expect(mapToolDetail(parseToolArgs("read", { path: "package.json" }), null)).toEqual({
      type: "read",
      filePath: "package.json",
      content: undefined,
      offset: undefined,
      limit: undefined,
    });
  });

  test("maps omp grep args with paths array to search detail", () => {
    const toolCall = parseToolArgs("grep", {
      pattern: "TODO",
      paths: ["src", "tests"],
    });
    const result = parseToolResult({
      content: [{ type: "text", text: "src/a.ts:1: // TODO" }],
    });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "search",
      query: "TODO",
      toolName: "grep",
      content: "src/a.ts:1: // TODO",
    });
  });

  test("maps omp glob args and details to search detail", () => {
    const toolCall = parseToolArgs("glob", { paths: ["src/**/*.ts"], limit: 100 });
    const result = parseToolResult({
      content: [{ type: "text", text: "src/a.ts\nsrc/b.ts" }],
      details: { files: ["src/a.ts", "src/b.ts"], fileCount: 2, truncated: false },
    });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "search",
      query: "src/**/*.ts",
      toolName: "glob",
      content: "src/a.ts\nsrc/b.ts",
      filePaths: ["src/a.ts", "src/b.ts"],
      numFiles: 2,
      truncated: undefined,
    });
  });

  test("maps omp web_search response sources to search detail with web results", () => {
    const toolCall = parseToolArgs("web_search", { query: "bun test runner", limit: 5 });
    const result = parseToolResult({
      content: [{ type: "text", text: "Bun ships a built-in test runner." }],
      details: {
        response: {
          provider: "perplexity",
          answer: "Bun ships a built-in test runner.",
          sources: [
            { title: "Bun docs", url: "https://bun.sh/docs/cli/test", snippet: "bun test" },
            { title: "Release notes", url: "https://bun.sh/blog" },
          ],
        },
      },
    });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "search",
      query: "bun test runner",
      toolName: "web_search",
      content: "Bun ships a built-in test runner.",
      webResults: [
        { title: "Bun docs", url: "https://bun.sh/docs/cli/test" },
        { title: "Release notes", url: "https://bun.sh/blog" },
      ],
    });
  });

  test("maps omp flat task args and progress details to sub_agent detail", () => {
    const toolCall = parseToolArgs("task", {
      agent: "explore",
      role: "Codebase scout",
      assignment: "Find the provider registry.\nReport file:line evidence.",
    });
    const result = parseToolResult({
      details: {
        projectAgentsDir: null,
        results: [],
        totalDurationMs: 0,
        progress: [
          {
            index: 0,
            id: "CodeScout",
            agent: "explore",
            status: "running",
            task: "Find the provider registry.",
            recentTools: [{ tool: "read", args: "src/main.ts", endMs: 10 }],
            currentTool: "grep",
            currentToolArgs: "registerProvider",
            recentOutput: ["3 matches in src/registry.ts"],
            toolCount: 2,
            requests: 1,
            tokens: 100,
            cost: 0,
            durationMs: 50,
          },
        ],
      },
    });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "sub_agent",
      subAgentType: "explore",
      description: "Find the provider registry.",
      log: [
        "[CodeScout] running",
        "[read] src/main.ts",
        "[grep] registerProvider",
        "3 matches in src/registry.ts",
      ].join("\n"),
    });
  });

  test("maps omp batch task args and final results to sub_agent detail", () => {
    const toolCall = parseToolArgs("task", {
      agent: "task",
      context: "Shared background",
      tasks: [
        { id: "W1", assignment: "Fix the mapper." },
        { id: "W2", assignment: "Fix the renderer." },
      ],
    });
    const result = parseToolResult({
      details: {
        results: [
          {
            index: 0,
            id: "W1",
            agent: "task",
            task: "Fix the mapper.",
            exitCode: 0,
            output: "Mapper fixed.",
            stderr: "",
            truncated: false,
            durationMs: 100,
            tokens: 10,
            requests: 1,
          },
          {
            index: 1,
            id: "W2",
            agent: "task",
            task: "Fix the renderer.",
            exitCode: 1,
            output: "",
            stderr: "boom",
            truncated: false,
            durationMs: 100,
            tokens: 10,
            requests: 1,
            error: "renderer test failed",
          },
        ],
      },
    });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "sub_agent",
      subAgentType: "task",
      description: "Fix the mapper. (+1 more)",
      log: ["[W1] completed", "Mapper fixed.", "[W2] failed: renderer test failed"].join("\n"),
    });
  });

  test("maps running task without result to sub_agent detail with empty log", () => {
    const toolCall = parseToolArgs("task", { assignment: "Do the thing." });

    expect(mapToolDetail(toolCall, null)).toEqual({
      type: "sub_agent",
      subAgentType: undefined,
      description: "Do the thing.",
      log: "",
    });
  });

  test("maps omp irc send with receipts to plain_text detail", () => {
    const toolCall = parseToolArgs("irc", {
      op: "send",
      to: "Main",
      message: "JWT or session cookies?",
    });
    const result = parseToolResult({
      content: [{ type: "text", text: "Delivered to 1 peer(s)" }],
      details: {
        op: "send",
        to: "Main",
        receipts: [{ to: "Main", outcome: "injected" }],
      },
    });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "plain_text",
      label: "send → Main: JWT or session cookies?",
      text: "→ Main: injected",
    });
  });

  test("maps omp irc inbox and list results to plain_text summaries", () => {
    const inboxResult = parseToolResult({
      details: {
        op: "inbox",
        inbox: [
          { id: "m1", from: "W1PiCore", body: "ready" },
          { id: "m2", from: "Main", body: "go" },
        ],
      },
    });
    expect(mapToolDetail(parseToolArgs("irc", { op: "inbox" }), inboxResult)).toEqual({
      type: "plain_text",
      label: "inbox — 2 messages",
      text: "W1PiCore: ready\nMain: go",
    });

    const listResult = parseToolResult({
      details: {
        op: "list",
        peers: [
          { id: "Main", displayName: "main", kind: "main", status: "running" },
          { id: "W1PiCore", displayName: "W1", kind: "sub", status: "idle" },
        ],
      },
    });
    expect(mapToolDetail(parseToolArgs("irc", { op: "list" }), listResult)).toEqual({
      type: "plain_text",
      label: "list — 2 peers",
      text: "Main (running)\nW1PiCore (idle)",
    });
  });

  test("maps omp irc wait timeout and consumed reply", () => {
    const timedOut = parseToolResult({ details: { op: "wait", waited: null } });
    expect(mapToolDetail(parseToolArgs("irc", { op: "wait", from: "Main" }), timedOut)).toEqual({
      type: "plain_text",
      label: "wait from Main",
      text: "timed out",
    });

    const replied = parseToolResult({
      details: { op: "wait", waited: { id: "m3", from: "Main", body: "use JWT" } },
    });
    expect(mapToolDetail(parseToolArgs("irc", { op: "wait" }), replied)).toEqual({
      type: "plain_text",
      label: "wait",
      text: "← Main: use JWT",
    });
  });

  test("maps omp eval cell to shell detail with language marker", () => {
    const toolCall = parseToolArgs("eval", {
      language: "py",
      code: "import json\nprint(json.dumps({}))",
      title: "imports",
    });
    const result = parseToolResult({
      content: [{ type: "text", text: "{}" }],
    });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "shell",
      command: "[py] import json\nprint(json.dumps({}))",
      output: "{}",
      exitCode: null,
    });
  });

  test("maps omp browser open with url to fetch detail", () => {
    const toolCall = parseToolArgs("browser", {
      action: "open",
      name: "docs",
      url: "https://example.com",
    });
    const result = parseToolResult({ content: [{ type: "text", text: "opened tab docs" }] });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "fetch",
      url: "https://example.com",
      result: "opened tab docs",
    });
  });

  test("maps omp browser run without url to plain_text detail", () => {
    const toolCall = parseToolArgs("browser", {
      action: "run",
      name: "docs",
      code: "await tab.observe();",
    });
    const result = parseToolResult({ content: [{ type: "text", text: "42 elements" }] });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "plain_text",
      label: "run docs",
      text: "42 elements",
    });
  });

  test("maps omp ast_grep to search detail and ast_edit to plain_text detail", () => {
    const grepResult = parseToolResult({
      content: [{ type: "text", text: "src/a.ts:3 console.log(x)" }],
    });
    expect(
      mapToolDetail(
        parseToolArgs("ast_grep", { pat: "console.log($$$)", paths: ["src/**/*.ts"] }),
        grepResult,
      ),
    ).toEqual({
      type: "search",
      query: "console.log($$$)",
      toolName: "search",
      content: "src/a.ts:3 console.log(x)",
    });

    const editResult = parseToolResult({ content: [{ type: "text", text: "2 files changed" }] });
    expect(
      mapToolDetail(
        parseToolArgs("ast_edit", {
          ops: [{ pat: "oldApi($$$A)", out: "newApi($$$A)" }],
          paths: ["src"],
        }),
        editResult,
      ),
    ).toEqual({
      type: "plain_text",
      label: "1 rewrite op: oldApi($$$A)",
      text: "2 files changed",
    });
  });

  test("maps omp lsp call to plain_text detail with action target", () => {
    const toolCall = parseToolArgs("lsp", {
      action: "references",
      file: "src/foo.ts",
      line: 42,
      symbol: "mapToolDetail",
    });
    const result = parseToolResult({ content: [{ type: "text", text: "3 references" }] });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "plain_text",
      label: "references mapToolDetail",
      text: "3 references",
    });
  });

  test("maps omp todo snapshot to plain_text checklist", () => {
    const toolCall = parseToolArgs("todo", { op: "done", task: "wire config" });
    const result = parseToolResult({
      content: [{ type: "text", text: "ok" }],
      details: {
        op: "done",
        storage: "session",
        phases: [
          {
            name: "Setup",
            tasks: [
              { content: "install deps", status: "completed" },
              { content: "wire config", status: "in_progress" },
            ],
          },
        ],
      },
    });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "plain_text",
      label: "todo done",
      text: "[x] [Setup] install deps\n[~] [Setup] wire config",
    });
  });

  test("maps omp manage_skill and generate_image to plain_text summaries", () => {
    expect(
      mapToolDetail(
        parseToolArgs("manage_skill", { action: "create", name: "fp-rpc-pruning" }),
        parseToolResult({ content: [{ type: "text", text: "created" }] }),
      ),
    ).toEqual({
      type: "plain_text",
      label: "create fp-rpc-pruning",
      text: "created",
    });

    expect(
      mapToolDetail(parseToolArgs("generate_image", { subject: "A lighthouse at dusk" }), null),
    ).toEqual({
      type: "plain_text",
      label: "A lighthouse at dusk",
      text: undefined,
    });
  });

  test("preserves unknown tool input and parsed output", () => {
    const toolCall = parseToolArgs("custom_tool", { value: 42 });
    const result = parseToolResult({ text: "custom result" });

    expect(mapToolDetail(toolCall, result)).toEqual({
      type: "unknown",
      input: { value: 42 },
      output: { text: "custom result" },
    });
  });

  test("keeps unknown fallback for malformed args of known omp tools", () => {
    expect(mapToolDetail(parseToolArgs("glob", { paths: [] }), null)).toEqual({
      type: "unknown",
      input: { paths: [] },
      output: null,
    });
    expect(mapToolDetail(parseToolArgs("irc", { op: "shout" }), null)).toEqual({
      type: "unknown",
      input: { op: "shout" },
      output: null,
    });
  });

  test("normalizes Pi MCP proxy calls from requested tool args while running", () => {
    const toolCall = parseToolArgs("mcp", {
      tool: "paseo_list_models",
      args: '{"provider":"pi"}',
    });

    expect(resolveToolCallName(toolCall, null)).toBe("paseo.list_models");
  });

  test("normalizes Pi MCP proxy calls from result details when completed", () => {
    const toolCall = parseToolArgs("mcp", {
      tool: "paseo_list_models",
      args: '{"provider":"pi"}',
    });
    const result = parseToolResult({
      content: [{ type: "text", text: "(empty result)" }],
      details: {
        mode: "call",
        server: "paseo",
        tool: "list_models",
      },
    });

    expect(resolveToolCallName(toolCall, result)).toBe("paseo.list_models");
  });
});

describe("extractTodoTimelineItems", () => {
  const todoResult = {
    content: [{ type: "text", text: "ok" }],
    details: {
      op: "start",
      storage: "session",
      phases: [
        {
          name: "Setup",
          tasks: [
            { content: "install deps", status: "completed" },
            { content: "wire config", status: "in_progress" },
          ],
        },
        {
          name: "Ship",
          tasks: [
            { content: "release", status: "pending" },
            { content: "old idea", status: "abandoned" },
          ],
        },
      ],
    },
  };

  test("flattens omp TodoToolDetails phases into timeline items", () => {
    expect(extractTodoTimelineItems("todo", todoResult)).toEqual([
      { text: "[Setup] install deps", completed: true },
      { text: "[Setup] wire config", completed: false, inProgress: true },
      { text: "[Ship] release", completed: false },
      { text: "[Ship] old idea", completed: false },
    ]);
  });

  test("accepts bare details objects without the result wrapper", () => {
    expect(
      extractTodoTimelineItems("todo", {
        phases: [{ name: "", tasks: [{ content: "solo task", status: "pending" }] }],
      }),
    ).toEqual([{ text: "solo task", completed: false }]);
  });

  test("returns null for other tools and unusable shapes", () => {
    expect(extractTodoTimelineItems("bash", todoResult)).toBeNull();
    expect(extractTodoTimelineItems("todo", null)).toBeNull();
    expect(extractTodoTimelineItems("todo", "text result")).toBeNull();
    expect(extractTodoTimelineItems("todo", { details: { phases: "nope" } })).toBeNull();
  });

  test("skips malformed phases and tasks instead of throwing", () => {
    expect(
      extractTodoTimelineItems("todo", {
        details: {
          phases: [
            "junk",
            {
              name: "Real",
              tasks: [{ content: "keep me", status: "pending" }, { status: "pending" }],
            },
            { name: "NoTasks" },
          ],
        },
      }),
    ).toEqual([{ text: "[Real] keep me", completed: false }]);
  });
});
