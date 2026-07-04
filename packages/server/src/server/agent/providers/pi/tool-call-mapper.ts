import { z } from "zod";

import type { ToolCallDetail } from "../../agent-sdk-types.js";

interface BashToolInput {
  command: string;
  timeout?: number;
  cwd?: string;
}

interface ReadToolInput {
  path: string;
  offset?: number;
  limit?: number;
}

interface EditToolInput {
  path: string;
  edits: Array<{
    oldText: string;
    newText: string;
  }>;
}

/**
 * omp `edit` hashline/apply_patch payload: the whole patch travels in a single
 * `input` string (`_input` is a provider-emitted alias). The target file path
 * is embedded in the patch header. See oh-my-pi
 * `edit/hashline/params.ts:9-17` and `edit/index.ts:341-347`.
 */
interface HashlineEditToolInput {
  input: string;
}

interface WriteToolInput {
  path: string;
  content: string;
}

interface FindToolInput {
  pattern: string;
  path?: string;
  limit?: number;
}

interface GrepToolInput {
  pattern: string;
  path?: string;
  /** omp grep scope: single path or array (oh-my-pi tools/grep.ts:74-86). */
  paths?: string | string[];
  glob?: string;
  ignoreCase?: boolean;
  literal?: boolean;
  context?: number;
  limit?: number;
}

interface LsToolInput {
  path?: string;
  limit?: number;
}

/** omp glob tool input (oh-my-pi tools/glob.ts:40-49). */
interface GlobToolInput {
  paths: string[];
  limit?: number;
}

/** omp web_search tool input (oh-my-pi web/search/index.ts:32-39). */
interface WebSearchToolInput {
  query: string;
}

/** omp task tool item (oh-my-pi task/types.ts:83-121). */
interface TaskToolItemInput {
  assignment?: string;
  id?: string;
  description?: string;
  role?: string;
}

/** omp task tool input: flat or batch form (oh-my-pi task/types.ts:113-141). */
interface TaskToolInput extends TaskToolItemInput {
  agent?: string;
  context?: string;
  tasks?: TaskToolItemInput[];
}

/** omp irc tool input (oh-my-pi tools/irc.ts:52-61). */
interface IrcToolInput {
  op: "send" | "wait" | "inbox" | "list";
  to?: string;
  message?: string;
  from?: string;
  peek?: boolean;
}

/** omp eval tool input (oh-my-pi tools/eval.ts:99-103). */
interface EvalToolInput {
  language: string;
  code: string;
  title?: string;
}

/** omp browser tool input (oh-my-pi tools/browser.ts:38-56). */
interface BrowserToolInput {
  action: "open" | "close" | "run";
  name?: string;
  url?: string;
  code?: string;
}

/** omp ast_grep tool input (oh-my-pi tools/ast-grep.ts:38-41). */
interface AstGrepToolInput {
  pat: string;
  paths?: string | string[];
}

/** omp ast_edit tool input (oh-my-pi tools/ast-edit.ts:39-47). */
interface AstEditToolInput {
  ops: Array<{ pat: string; out: string }>;
  paths?: string | string[];
}

/** omp todo tool input (oh-my-pi tools/todo.ts:59-68). */
interface TodoToolInput {
  op: string;
}

/** omp lsp tool input (oh-my-pi lsp/types.ts:8-19). */
interface LspToolInput {
  action: string;
  file?: string;
  line?: number;
  symbol?: string;
  query?: string;
}

/** omp manage_skill tool input (oh-my-pi tools/manage-skill.ts:14-17). */
interface ManageSkillToolInput {
  action: string;
  name: string;
}

/** omp generate_image tool input (oh-my-pi tools/image-gen.ts:73-75). */
interface GenerateImageToolInput {
  subject: string;
}

interface PiToolResultObject {
  output?: string;
  stdout?: string;
  text?: string;
  content?: PiToolResultContent[];
  exitCode?: number;
  code?: number;
  details?: PiToolResultDetails;
}

interface PiToolResultDetails {
  diff?: string;
  mode?: string;
  server?: string;
  tool?: string;
  mcpResult?: unknown;
}

interface PiToolResultTextContent {
  type: "text";
  text: string;
}

interface PiToolResultUnknownContent {
  type: string;
}

type PiToolResultContent = PiToolResultTextContent | PiToolResultUnknownContent;
export type PiToolResult = string | PiToolResultObject | null;

interface PiBashToolCall {
  kind: "bash";
  toolName: "bash";
  args: BashToolInput;
}

interface PiReadToolCall {
  kind: "read";
  toolName: "read";
  args: ReadToolInput;
}

interface PiEditToolCall {
  kind: "edit";
  toolName: "edit";
  args: EditToolInput;
}

interface PiHashlineEditToolCall {
  kind: "edit_hashline";
  toolName: "edit";
  args: HashlineEditToolInput;
}

interface PiWriteToolCall {
  kind: "write";
  toolName: "write";
  args: WriteToolInput;
}

interface PiFindToolCall {
  kind: "find";
  toolName: "find";
  args: FindToolInput;
}

interface PiGrepToolCall {
  kind: "grep";
  toolName: "grep";
  args: GrepToolInput;
}

interface PiLsToolCall {
  kind: "ls";
  toolName: "ls";
  args: LsToolInput;
}

interface PiGlobToolCall {
  kind: "glob";
  toolName: "glob";
  args: GlobToolInput;
}

interface PiWebSearchToolCall {
  kind: "web_search";
  toolName: "web_search";
  args: WebSearchToolInput;
}

interface PiTaskToolCall {
  kind: "task";
  toolName: "task";
  args: TaskToolInput;
}

interface PiIrcToolCall {
  kind: "irc";
  toolName: "irc";
  args: IrcToolInput;
}

interface PiEvalToolCall {
  kind: "eval";
  toolName: "eval";
  args: EvalToolInput;
}

interface PiBrowserToolCall {
  kind: "browser";
  toolName: "browser";
  args: BrowserToolInput;
}

interface PiAstGrepToolCall {
  kind: "ast_grep";
  toolName: "ast_grep";
  args: AstGrepToolInput;
}

interface PiAstEditToolCall {
  kind: "ast_edit";
  toolName: "ast_edit";
  args: AstEditToolInput;
}

interface PiTodoToolCall {
  kind: "todo";
  toolName: "todo";
  args: TodoToolInput;
}

interface PiLspToolCall {
  kind: "lsp";
  toolName: "lsp";
  args: LspToolInput;
}

interface PiManageSkillToolCall {
  kind: "manage_skill";
  toolName: "manage_skill";
  args: ManageSkillToolInput;
}

interface PiGenerateImageToolCall {
  kind: "generate_image";
  toolName: "generate_image";
  args: GenerateImageToolInput;
}

interface PiUnknownToolCall {
  kind: "unknown";
  toolName: string;
  args: unknown;
}

export type PiTrackedToolCall =
  | PiBashToolCall
  | PiReadToolCall
  | PiEditToolCall
  | PiHashlineEditToolCall
  | PiWriteToolCall
  | PiFindToolCall
  | PiGrepToolCall
  | PiLsToolCall
  | PiGlobToolCall
  | PiWebSearchToolCall
  | PiTaskToolCall
  | PiIrcToolCall
  | PiEvalToolCall
  | PiBrowserToolCall
  | PiAstGrepToolCall
  | PiAstEditToolCall
  | PiTodoToolCall
  | PiLspToolCall
  | PiManageSkillToolCall
  | PiGenerateImageToolCall
  | PiUnknownToolCall;

interface ToolCallOutputSummary {
  output?: string;
  exitCode?: number | null;
}

export interface PiTodoTimelineItem {
  text: string;
  completed: boolean;
  inProgress?: boolean;
}

const PiToolResultTextContentSchema = z.object({
  type: z.literal("text"),
  text: z.string(),
});

const PiToolResultUnknownContentSchema = z
  .object({
    type: z.string(),
  })
  .passthrough();

const PiToolResultContentSchema = z.union([
  PiToolResultTextContentSchema,
  PiToolResultUnknownContentSchema,
]);

const PiToolResultDetailsSchema = z
  .object({
    diff: z.string().optional(),
  })
  .passthrough();

const PiToolResultObjectSchema = z
  .object({
    output: z.string().optional(),
    stdout: z.string().optional(),
    text: z.string().optional(),
    content: z.array(PiToolResultContentSchema).optional(),
    exitCode: z.number().optional(),
    code: z.number().optional(),
    details: PiToolResultDetailsSchema.optional(),
  })
  .passthrough();

const PiToolResultSchema = z.union([z.string(), PiToolResultObjectSchema, z.null()]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function truncateLine(value: string, max = 120): string {
  const firstLine = value.split("\n", 1)[0]?.trim() ?? "";
  return firstLine.length > max ? `${firstLine.slice(0, max - 1)}…` : firstLine;
}

function clampText(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * Structured details attached to an omp tool result (`result.details`),
 * exposed as a plain record so tool-specific mappers can pick their fields
 * defensively.
 */
function resultDetailsRecord(result: PiToolResult): Record<string, unknown> | undefined {
  if (!result || typeof result === "string") {
    return undefined;
  }
  return isRecord(result.details) ? result.details : undefined;
}

const BashToolInputSchema: z.ZodType<BashToolInput> = z.object({
  command: z.string(),
  timeout: z.number().optional(),
  cwd: z.string().optional(),
});

const ReadToolInputSchema: z.ZodType<ReadToolInput> = z.object({
  path: z.string(),
  offset: z.number().optional(),
  limit: z.number().optional(),
});

const EditToolInputSchema: z.ZodType<EditToolInput> = z.object({
  path: z.string(),
  edits: z.array(
    z.object({
      oldText: z.string(),
      newText: z.string(),
    }),
  ),
});

const LegacyEditToolInputSchema = z.object({
  path: z.string(),
  old_string: z.string().optional(),
  oldString: z.string().optional(),
  new_string: z.string().optional(),
  newString: z.string().optional(),
});

const HashlineEditToolInputSchema = z
  .object({
    input: z.string().optional(),
    _input: z.string().optional(),
  })
  .passthrough();

const WriteToolInputSchema: z.ZodType<WriteToolInput> = z.object({
  path: z.string(),
  content: z.string(),
});

const FindToolInputSchema: z.ZodType<FindToolInput> = z.object({
  pattern: z.string(),
  path: z.string().optional(),
  limit: z.number().optional(),
});

const StringOrStringArraySchema = z.union([z.string(), z.array(z.string())]);

const GrepToolInputSchema: z.ZodType<GrepToolInput> = z.object({
  pattern: z.string(),
  path: z.string().optional(),
  paths: StringOrStringArraySchema.optional(),
  glob: z.string().optional(),
  ignoreCase: z.boolean().optional(),
  literal: z.boolean().optional(),
  context: z.number().optional(),
  limit: z.number().optional(),
});

const LsToolInputSchema: z.ZodType<LsToolInput> = z.object({
  path: z.string().optional(),
  limit: z.number().optional(),
});

const GlobToolInputSchema: z.ZodType<GlobToolInput> = z.object({
  paths: z.array(z.string()).min(1),
  limit: z.number().optional(),
});

const WebSearchToolInputSchema: z.ZodType<WebSearchToolInput> = z.object({
  query: z.string(),
});

const TaskToolItemInputSchema = z
  .object({
    assignment: z.string().optional(),
    id: z.string().optional(),
    description: z.string().optional(),
    role: z.string().optional(),
  })
  .passthrough();

const TaskToolInputSchema: z.ZodType<TaskToolInput> = z
  .object({
    agent: z.string().optional(),
    assignment: z.string().optional(),
    id: z.string().optional(),
    description: z.string().optional(),
    role: z.string().optional(),
    context: z.string().optional(),
    tasks: z.array(TaskToolItemInputSchema).optional(),
  })
  .passthrough();

const IrcToolInputSchema: z.ZodType<IrcToolInput> = z.object({
  op: z.enum(["send", "wait", "inbox", "list"]),
  to: z.string().optional(),
  message: z.string().optional(),
  from: z.string().optional(),
  peek: z.boolean().optional(),
});

const EvalToolInputSchema: z.ZodType<EvalToolInput> = z.object({
  language: z.string(),
  code: z.string(),
  title: z.string().optional(),
});

const BrowserToolInputSchema: z.ZodType<BrowserToolInput> = z.object({
  action: z.enum(["open", "close", "run"]),
  name: z.string().optional(),
  url: z.string().optional(),
  code: z.string().optional(),
});

const AstGrepToolInputSchema: z.ZodType<AstGrepToolInput> = z.object({
  pat: z.string(),
  paths: StringOrStringArraySchema.optional(),
});

const AstEditToolInputSchema: z.ZodType<AstEditToolInput> = z.object({
  ops: z.array(z.object({ pat: z.string(), out: z.string() })).min(1),
  paths: StringOrStringArraySchema.optional(),
});

const TodoToolInputSchema: z.ZodType<TodoToolInput> = z.object({
  op: z.string(),
});

const LspToolInputSchema: z.ZodType<LspToolInput> = z.object({
  action: z.string(),
  file: z.string().optional(),
  line: z.number().optional(),
  symbol: z.string().optional(),
  query: z.string().optional(),
});

const ManageSkillToolInputSchema: z.ZodType<ManageSkillToolInput> = z.object({
  action: z.string(),
  name: z.string(),
});

const GenerateImageToolInputSchema: z.ZodType<GenerateImageToolInput> = z.object({
  subject: z.string(),
});

export function parseToolResult(rawResult: unknown): PiToolResult {
  const parsed = PiToolResultSchema.safeParse(rawResult);
  if (parsed.success) {
    return parsed.data;
  }
  return null;
}

export function extractTextFromToolResult(result: PiToolResult): string | undefined {
  if (typeof result === "string") {
    return result;
  }
  if (!result) {
    return undefined;
  }

  const directText = result.output ?? result.stdout ?? result.text;
  if (directText) {
    return directText;
  }
  if (!result.content) {
    return undefined;
  }

  const textParts: string[] = [];
  for (const block of result.content) {
    if (block.type === "text" && "text" in block) {
      textParts.push(block.text);
    }
  }

  return textParts.length > 0 ? textParts.join("\n") : undefined;
}

export function parseToolArgs(toolName: string, rawArgs: unknown): PiTrackedToolCall {
  if (toolName === "edit") {
    return parseEditToolArgs(rawArgs);
  }
  const schema = SIMPLE_TOOL_SCHEMAS[toolName as SimpleToolKind];
  if (schema) {
    const parsed = schema.safeParse(rawArgs);
    if (parsed.success) {
      return { kind: toolName as SimpleToolKind, toolName, args: parsed.data } as PiTrackedToolCall;
    }
  }
  return { kind: "unknown", toolName, args: rawArgs ?? null };
}

function stripMcpProxyPrefix(toolName: string, serverName: string): string {
  const prefix = `${serverName}_`;
  return toolName.startsWith(prefix) ? toolName.slice(prefix.length) : toolName;
}

export function resolveToolCallName(toolCall: PiTrackedToolCall, result?: PiToolResult): string {
  if (toolCall.toolName !== "mcp") {
    return toolCall.toolName;
  }

  if (result && typeof result !== "string") {
    const serverName = readNonEmptyString(result.details?.server);
    const toolName = readNonEmptyString(result.details?.tool);
    if (serverName && toolName) {
      return `${serverName}.${toolName}`;
    }
  }

  if (isRecord(toolCall.args)) {
    const requestedTool = readNonEmptyString(toolCall.args.tool);
    const requestedServer = readNonEmptyString(toolCall.args.server);
    if (requestedTool && requestedServer) {
      return `${requestedServer}.${stripMcpProxyPrefix(requestedTool, requestedServer)}`;
    }
    if (requestedTool) {
      const [serverName, ...toolParts] = requestedTool.split("_");
      if (serverName && toolParts.length > 0) {
        return `${serverName}.${toolParts.join("_")}`;
      }
    }
  }

  return toolCall.toolName;
}

export function mapToolDetail(toolCall: PiTrackedToolCall, result?: PiToolResult): ToolCallDetail {
  const parsedResult = result ?? null;
  return (
    mapCoreToolDetail(toolCall, parsedResult) ??
    mapOmpToolDetail(toolCall, parsedResult) ?? {
      type: "unknown",
      input: toolCall.args,
      output: parsedResult,
    }
  );
}

/** Original Pi tool set (bash/read/edit/write/find/grep/ls); `null` = not one of them. */
function mapCoreToolDetail(
  toolCall: PiTrackedToolCall,
  parsedResult: PiToolResult,
): ToolCallDetail | null {
  switch (toolCall.kind) {
    case "bash": {
      const summary = resolveToolCallOutput(parsedResult);
      return {
        type: "shell",
        command: toolCall.args.command,
        cwd: toolCall.args.cwd,
        output: summary.output,
        exitCode: summary.exitCode,
      };
    }
    case "read": {
      const selector = splitReadPathSelector(toolCall.args.path);
      return {
        type: "read",
        filePath: selector.filePath,
        content: extractTextFromToolResult(parsedResult),
        offset: toolCall.args.offset ?? selector.offset,
        limit: toolCall.args.limit ?? selector.limit,
      };
    }
    case "edit": {
      const firstEdit = toolCall.args.edits[0];
      const unifiedDiff =
        parsedResult && typeof parsedResult !== "string" ? parsedResult.details?.diff : undefined;

      return {
        type: "edit",
        filePath: toolCall.args.path,
        oldString: firstEdit?.oldText,
        newString: firstEdit?.newText,
        unifiedDiff,
      };
    }
    case "edit_hashline":
      return mapHashlineEditToolDetail(toolCall.args, parsedResult);
    case "write":
      return {
        type: "write",
        filePath: toolCall.args.path,
        content: toolCall.args.content,
      };
    case "find":
      return mapFindToolDetail(toolCall.args, parsedResult);
    case "grep":
      return mapGrepToolDetail(toolCall.args, parsedResult);
    case "ls":
      return mapLsToolDetail(toolCall.args, parsedResult);
    default:
      return null;
  }
}

/** omp-specific tools; `null` = not one of them (caller falls back to unknown). */
function mapOmpToolDetail(
  toolCall: PiTrackedToolCall,
  parsedResult: PiToolResult,
): ToolCallDetail | null {
  switch (toolCall.kind) {
    case "glob":
      return mapGlobToolDetail(toolCall.args, parsedResult);
    case "web_search":
      return mapWebSearchToolDetail(toolCall.args, parsedResult);
    case "task":
      return mapTaskToolDetail(toolCall.args, parsedResult);
    case "irc":
      return mapIrcToolDetail(toolCall.args, parsedResult);
    case "eval": {
      const summary = resolveToolCallOutput(parsedResult);
      return {
        type: "shell",
        command: `[${toolCall.args.language}] ${toolCall.args.code}`,
        output: summary.output,
        exitCode: summary.exitCode,
      };
    }
    case "browser":
      return mapBrowserToolDetail(toolCall.args, parsedResult);
    case "ast_grep":
      return {
        type: "search",
        query: toolCall.args.pat,
        toolName: "search",
        content: extractTextFromToolResult(parsedResult),
      };
    case "ast_edit": {
      const ops = toolCall.args.ops;
      const label = `${ops.length} rewrite op${ops.length === 1 ? "" : "s"}: ${truncateLine(ops[0]?.pat ?? "")}`;
      return {
        type: "plain_text",
        label,
        text: extractTextFromToolResult(parsedResult),
      };
    }
    case "todo":
      return mapTodoToolDetail(toolCall.args, parsedResult);
    case "lsp":
      return mapLspToolDetail(toolCall.args, parsedResult);
    case "manage_skill":
      return {
        type: "plain_text",
        label: `${toolCall.args.action} ${toolCall.args.name}`,
        text: extractTextFromToolResult(parsedResult),
      };
    case "generate_image":
      return {
        type: "plain_text",
        label: truncateLine(toolCall.args.subject),
        text: extractTextFromToolResult(parsedResult),
      };
    default:
      return null;
  }
}

/**
 * Flatten an omp `todo` tool result (`TodoToolDetails.phases[].tasks[]`, see
 * oh-my-pi tools/todo.ts:25-46) into timeline todo items. Returns `null` for
 * any other tool or when the result does not carry a phased todo snapshot.
 * Accepts both raw tool results and already-parsed {@link PiToolResult}
 * values.
 */
export function extractTodoTimelineItems(
  toolName: string,
  result: unknown,
): PiTodoTimelineItem[] | null {
  if (toolName !== "todo") {
    return null;
  }
  if (!isRecord(result)) {
    return null;
  }
  const details = isRecord(result.details) ? result.details : result;
  const phases = details.phases;
  if (!Array.isArray(phases)) {
    return null;
  }

  const items: PiTodoTimelineItem[] = [];
  for (const phase of phases) {
    if (!isRecord(phase)) {
      continue;
    }
    const phaseName = readNonEmptyString(phase.name);
    const tasks = phase.tasks;
    if (!Array.isArray(tasks)) {
      continue;
    }
    for (const task of tasks) {
      if (!isRecord(task) || typeof task.content !== "string") {
        continue;
      }
      const status = typeof task.status === "string" ? task.status : "pending";
      items.push({
        text: phaseName ? `[${phaseName}] ${task.content}` : task.content,
        completed: status === "completed",
        ...(status === "in_progress" ? { inProgress: true } : {}),
      });
    }
  }
  return items;
}

function resolveToolCallOutput(result: PiToolResult): ToolCallOutputSummary {
  if (typeof result === "string") {
    return { output: result };
  }
  if (!result) {
    return {};
  }

  const summary: ToolCallOutputSummary = {
    output: extractTextFromToolResult(result),
  };
  if (typeof result.exitCode === "number") {
    summary.exitCode = result.exitCode;
    return summary;
  }
  if (typeof result.code === "number") {
    summary.exitCode = result.code;
    return summary;
  }
  summary.exitCode = null;
  return summary;
}

function normalizeLegacyEditArgs(rawArgs: unknown): EditToolInput | null {
  const parsed = LegacyEditToolInputSchema.safeParse(rawArgs);
  if (!parsed.success) {
    return null;
  }

  const oldText = parsed.data.old_string ?? parsed.data.oldString;
  const newText = parsed.data.new_string ?? parsed.data.newString;
  if (!oldText || newText === undefined) {
    return null;
  }

  return {
    path: parsed.data.path,
    edits: [{ oldText, newText }],
  };
}

function parseEditToolArgs(rawArgs: unknown): PiTrackedToolCall {
  const parsed = EditToolInputSchema.safeParse(rawArgs);
  if (parsed.success) {
    return { kind: "edit", toolName: "edit", args: parsed.data };
  }
  const legacyArgs = normalizeLegacyEditArgs(rawArgs);
  if (legacyArgs) {
    return { kind: "edit", toolName: "edit", args: legacyArgs };
  }
  const hashline = HashlineEditToolInputSchema.safeParse(rawArgs);
  if (hashline.success) {
    const input = hashline.data.input ?? hashline.data._input;
    if (typeof input === "string" && input.length > 0) {
      return { kind: "edit_hashline", toolName: "edit", args: { input } };
    }
  }
  return { kind: "unknown", toolName: "edit", args: rawArgs ?? null };
}

type SimpleToolKind =
  | "bash"
  | "read"
  | "write"
  | "find"
  | "grep"
  | "ls"
  | "glob"
  | "web_search"
  | "task"
  | "irc"
  | "eval"
  | "browser"
  | "ast_grep"
  | "ast_edit"
  | "todo"
  | "lsp"
  | "manage_skill"
  | "generate_image";
const SIMPLE_TOOL_SCHEMAS: {
  [K in SimpleToolKind]: { safeParse: (data: unknown) => { success: boolean; data?: unknown } };
} = {
  bash: BashToolInputSchema,
  read: ReadToolInputSchema,
  write: WriteToolInputSchema,
  find: FindToolInputSchema,
  grep: GrepToolInputSchema,
  ls: LsToolInputSchema,
  glob: GlobToolInputSchema,
  web_search: WebSearchToolInputSchema,
  task: TaskToolInputSchema,
  irc: IrcToolInputSchema,
  eval: EvalToolInputSchema,
  browser: BrowserToolInputSchema,
  ast_grep: AstGrepToolInputSchema,
  ast_edit: AstEditToolInputSchema,
  todo: TodoToolInputSchema,
  lsp: LspToolInputSchema,
  manage_skill: ManageSkillToolInputSchema,
  generate_image: GenerateImageToolInputSchema,
};

/**
 * omp `read` embeds line/mode selectors in the path itself
 * (`src/foo.ts:50-100`, `src/foo.ts:50+10`, `src/foo.ts:raw`,
 * `src/foo.ts:2-4:raw`; see oh-my-pi tools/read.ts:720-723). Strip trailing
 * selectors so the timeline shows the bare file path, recovering
 * offset/limit when the selector is a single numeric range.
 */
const READ_MODE_SELECTOR_RE = /:(?:raw|conflicts)$/i;
const READ_MULTI_RANGE_SELECTOR_RE = /:\d+(?:[-+]\d+)?(?:,\d+(?:[-+]\d+)?)+$/;
const READ_RANGE_SELECTOR_RE = /:(\d+)(?:(-)(\d+)?|\+(\d+))?$/;

function splitReadPathSelector(path: string): {
  filePath: string;
  offset?: number;
  limit?: number;
} {
  let filePath = path;
  let offset: number | undefined;
  let limit: number | undefined;

  // At most one mode selector and one range selector, in either order.
  for (let pass = 0; pass < 2; pass += 1) {
    if (READ_MODE_SELECTOR_RE.test(filePath)) {
      filePath = filePath.replace(READ_MODE_SELECTOR_RE, "");
      continue;
    }
    if (offset !== undefined) {
      break;
    }
    const multiRange = READ_MULTI_RANGE_SELECTOR_RE.exec(filePath);
    if (multiRange) {
      // Multiple ranges cannot be expressed as one offset/limit; just strip.
      filePath = filePath.slice(0, multiRange.index);
      offset = Number.NaN; // mark range as consumed without reporting one
      continue;
    }
    const range = READ_RANGE_SELECTOR_RE.exec(filePath);
    if (range?.[1]) {
      const start = Number(range[1]);
      offset = start;
      if (range[2] === "-" && range[3]) {
        const end = Number(range[3]);
        if (end >= start) {
          limit = end - start + 1;
        }
      } else if (range[4]) {
        limit = Number(range[4]);
      }
      filePath = filePath.slice(0, range.index);
      continue;
    }
    break;
  }

  if (!filePath) {
    return { filePath: path };
  }
  return {
    filePath,
    offset: offset !== undefined && Number.isFinite(offset) ? offset : undefined,
    limit,
  };
}

const HASHLINE_HEADER_RE = /^\[([^#\r\n]+)(?:#[0-9a-fA-F]{4})?\]/m;
const APPLY_PATCH_HEADER_RE = /^\*\*\* (?:Add|Update|Delete) File:\s*(.+)$/m;

function mapHashlineEditToolDetail(
  args: HashlineEditToolInput,
  result: PiToolResult,
): ToolCallDetail {
  const details = resultDetailsRecord(result);
  const headerPath =
    HASHLINE_HEADER_RE.exec(args.input)?.[1] ?? APPLY_PATCH_HEADER_RE.exec(args.input)?.[1]?.trim();
  const filePath = readNonEmptyString(headerPath) ?? readNonEmptyString(details?.path);
  if (!filePath) {
    return {
      type: "unknown",
      input: args,
      output: result,
    };
  }
  const unifiedDiff = readNonEmptyString(details?.diff);
  return {
    type: "edit",
    filePath,
    unifiedDiff,
  };
}

function mapFindToolDetail(args: FindToolInput, result: PiToolResult): ToolCallDetail {
  return {
    type: "search",
    query: args.pattern,
    toolName: "search",
    content: extractTextFromToolResult(result),
  };
}

function mapGrepToolDetail(args: GrepToolInput, result: PiToolResult): ToolCallDetail {
  return {
    type: "search",
    query: args.pattern,
    toolName: "grep",
    content: extractTextFromToolResult(result),
  };
}

function mapLsToolDetail(args: LsToolInput, result: PiToolResult): ToolCallDetail {
  return {
    type: "search",
    query: args.path ?? "ls",
    content: extractTextFromToolResult(result),
  };
}

function mapGlobToolDetail(args: GlobToolInput, result: PiToolResult): ToolCallDetail {
  // omp glob result details: files/fileCount/truncated (oh-my-pi tools/glob.ts:57-74).
  const details = resultDetailsRecord(result);
  const files = Array.isArray(details?.files)
    ? details.files.filter((entry): entry is string => typeof entry === "string")
    : [];
  return {
    type: "search",
    query: args.paths.join(" "),
    toolName: "glob",
    content: extractTextFromToolResult(result),
    filePaths: files.length > 0 ? files : undefined,
    numFiles: typeof details?.fileCount === "number" ? details.fileCount : undefined,
    truncated: details?.truncated === true ? true : undefined,
  };
}

function mapWebSearchToolDetail(args: WebSearchToolInput, result: PiToolResult): ToolCallDetail {
  // omp web_search result details: { response: SearchResponse } with
  // sources[{title,url}] (oh-my-pi web/search/render.ts:57-60, types.ts:81-115).
  const details = resultDetailsRecord(result);
  const response = isRecord(details?.response) ? details.response : undefined;
  const sources = Array.isArray(response?.sources) ? response.sources : [];
  const webResults: Array<{ title: string; url: string }> = [];
  for (const source of sources) {
    if (isRecord(source) && typeof source.title === "string" && typeof source.url === "string") {
      webResults.push({ title: source.title, url: source.url });
    }
  }
  return {
    type: "search",
    query: args.query,
    toolName: "web_search",
    content: readNonEmptyString(response?.answer) ?? extractTextFromToolResult(result),
    webResults: webResults.length > 0 ? webResults : undefined,
  };
}

const MAX_SUB_AGENT_LOG_CHARS = 4000;
const MAX_SUB_AGENT_OUTPUT_CHARS = 1500;
const MAX_RECENT_OUTPUT_LINES = 3;

/**
 * Build the sub_agent `log` from an omp task result. In-flight updates carry
 * `details.progress: AgentProgress[]` (oh-my-pi task/types.ts:349-418); the
 * final result carries `details.results: SingleResult[]` (task/types.ts:421-479).
 * Lines follow the `[Tool] summary` convention used by the Claude sidechain
 * tracker (claude/sidechain-tracker.ts:97-101).
 */
function buildTaskSubAgentLog(details: Record<string, unknown> | undefined): string {
  if (!details) {
    return "";
  }
  const results = Array.isArray(details.results) ? details.results.filter(isRecord) : [];
  const lines =
    results.length > 0
      ? buildTaskResultsLogLines(results)
      : buildTaskProgressLogLines(
          Array.isArray(details.progress) ? details.progress.filter(isRecord) : [],
        );
  return clampText(lines.join("\n"), MAX_SUB_AGENT_LOG_CHARS);
}

function buildTaskResultsLogLines(results: Record<string, unknown>[]): string[] {
  const lines: string[] = [];
  for (const entry of results) {
    const label = readNonEmptyString(entry.id) ?? readNonEmptyString(entry.agent) ?? "agent";
    const failure = readNonEmptyString(entry.error);
    lines.push(`[${label}] ${failure ? `failed: ${truncateLine(failure)}` : "completed"}`);
    const output = readNonEmptyString(entry.output);
    if (output) {
      lines.push(clampText(output, MAX_SUB_AGENT_OUTPUT_CHARS));
    }
  }
  return lines;
}

function buildTaskProgressLogLines(progress: Record<string, unknown>[]): string[] {
  const lines: string[] = [];
  for (const entry of progress) {
    const status = readNonEmptyString(entry.status);
    if (status) {
      const label = readNonEmptyString(entry.id) ?? readNonEmptyString(entry.agent) ?? "agent";
      lines.push(`[${label}] ${status}`);
    }
    const recentTools = Array.isArray(entry.recentTools) ? entry.recentTools.filter(isRecord) : [];
    for (const recent of recentTools) {
      const tool = readNonEmptyString(recent.tool);
      if (!tool) {
        continue;
      }
      const argsSummary = readNonEmptyString(recent.args);
      lines.push(argsSummary ? `[${tool}] ${truncateLine(argsSummary)}` : `[${tool}]`);
    }
    const currentTool = readNonEmptyString(entry.currentTool);
    if (currentTool) {
      const argsSummary = readNonEmptyString(entry.currentToolArgs);
      lines.push(
        argsSummary ? `[${currentTool}] ${truncateLine(argsSummary)}` : `[${currentTool}]`,
      );
    }
    const recentOutput = Array.isArray(entry.recentOutput)
      ? entry.recentOutput.filter((line): line is string => typeof line === "string")
      : [];
    for (const line of recentOutput.slice(-MAX_RECENT_OUTPUT_LINES)) {
      lines.push(truncateLine(line));
    }
  }
  return lines;
}

function mapTaskToolDetail(args: TaskToolInput, result: PiToolResult): ToolCallDetail {
  // omp task args: flat {agent?, assignment, role?, description?} or batch
  // {agent, context, tasks[]} (oh-my-pi task/types.ts:113-141).
  const tasks = Array.isArray(args.tasks) && args.tasks.length > 0 ? args.tasks : undefined;
  const first: TaskToolItemInput = tasks?.[0] ?? args;
  const subAgentType = readNonEmptyString(args.agent) ?? readNonEmptyString(first.role);
  const assignment = readNonEmptyString(first.assignment);
  let description =
    readNonEmptyString(first.description) ?? (assignment ? truncateLine(assignment) : undefined);
  if (description && tasks && tasks.length > 1) {
    description = `${description} (+${tasks.length - 1} more)`;
  }
  return {
    type: "sub_agent",
    subAgentType,
    description,
    log: buildTaskSubAgentLog(resultDetailsRecord(result)),
  };
}

function formatIrcMessage(message: Record<string, unknown>): string | undefined {
  const from = readNonEmptyString(message.from);
  const body = readNonEmptyString(message.body);
  if (!from && !body) {
    return undefined;
  }
  return `${from ?? "?"}: ${body ?? ""}`.trim();
}

function buildIrcSendSummary(
  args: IrcToolInput,
  details: Record<string, unknown> | undefined,
): { label: string; lines: string[] } {
  const message = readNonEmptyString(args.message);
  const label = `send → ${args.to ?? "?"}${message ? `: ${truncateLine(message)}` : ""}`;
  const receipts = Array.isArray(details?.receipts) ? details.receipts.filter(isRecord) : [];
  const lines = receipts.map((receipt) => {
    const to = readNonEmptyString(receipt.to) ?? "?";
    const outcome = readNonEmptyString(receipt.outcome) ?? "delivered";
    return `→ ${to}: ${outcome}`;
  });
  return { label, lines };
}

function buildIrcInboxSummary(details: Record<string, unknown> | undefined): {
  label: string;
  lines: string[];
} {
  const inbox = Array.isArray(details?.inbox) ? details.inbox.filter(isRecord) : undefined;
  const label = inbox ? `inbox — ${inbox.length} message${inbox.length === 1 ? "" : "s"}` : "inbox";
  const lines: string[] = [];
  for (const message of inbox ?? []) {
    const formatted = formatIrcMessage(message);
    if (formatted) {
      lines.push(formatted);
    }
  }
  return { label, lines };
}

function buildIrcListSummary(details: Record<string, unknown> | undefined): {
  label: string;
  lines: string[];
} {
  const peers = Array.isArray(details?.peers) ? details.peers.filter(isRecord) : undefined;
  const label = peers ? `list — ${peers.length} peer${peers.length === 1 ? "" : "s"}` : "list";
  const lines: string[] = [];
  for (const peer of peers ?? []) {
    const id = readNonEmptyString(peer.id);
    if (id) {
      const status = readNonEmptyString(peer.status);
      lines.push(status ? `${id} (${status})` : id);
    }
  }
  return { label, lines };
}

function buildIrcOpSummary(
  args: IrcToolInput,
  details: Record<string, unknown> | undefined,
): { label: string; lines: string[] } {
  switch (args.op) {
    case "send":
      return buildIrcSendSummary(args, details);
    case "wait":
      return { label: `wait${args.from ? ` from ${args.from}` : ""}`, lines: [] };
    case "inbox":
      return buildIrcInboxSummary(details);
    case "list":
      return buildIrcListSummary(details);
  }
}

function mapIrcToolDetail(args: IrcToolInput, result: PiToolResult): ToolCallDetail {
  // omp irc result details: receipts/waited/inbox/peers (oh-my-pi tools/irc.ts:76-85).
  const details = resultDetailsRecord(result);
  const { label, lines: textLines } = buildIrcOpSummary(args, details);

  // `wait` and `send await:true` both consume a reply into `waited`; null
  // means the wait timed out.
  if (details && "waited" in details && (args.op === "wait" || args.op === "send")) {
    const waited = details.waited;
    if (isRecord(waited)) {
      const formatted = formatIrcMessage(waited);
      if (formatted) {
        textLines.push(`← ${formatted}`);
      }
    } else if (waited === null && args.op === "wait") {
      textLines.push("timed out");
    }
  }

  const text = textLines.length > 0 ? textLines.join("\n") : extractTextFromToolResult(result);
  return {
    type: "plain_text",
    label,
    text: text ? clampText(text, MAX_SUB_AGENT_LOG_CHARS) : undefined,
  };
}

function mapBrowserToolDetail(args: BrowserToolInput, result: PiToolResult): ToolCallDetail {
  const url = readNonEmptyString(args.url);
  if (url) {
    return {
      type: "fetch",
      url,
      result: extractTextFromToolResult(result),
    };
  }
  const label = `${args.action}${args.name ? ` ${args.name}` : ""}`;
  return {
    type: "plain_text",
    label,
    text: extractTextFromToolResult(result),
  };
}

function mapTodoToolDetail(args: TodoToolInput, result: PiToolResult): ToolCallDetail {
  const items = extractTodoTimelineItems("todo", result);
  const text = items
    ?.map((item) => {
      let marker = "[ ]";
      if (item.completed) {
        marker = "[x]";
      } else if (item.inProgress) {
        marker = "[~]";
      }
      return `${marker} ${item.text}`;
    })
    .join("\n");
  return {
    type: "plain_text",
    label: `todo ${args.op}`,
    text: readNonEmptyString(text) ?? extractTextFromToolResult(result),
  };
}

function mapLspToolDetail(args: LspToolInput, result: PiToolResult): ToolCallDetail {
  const target =
    readNonEmptyString(args.symbol) ??
    readNonEmptyString(args.query) ??
    (args.file ? `${args.file}${typeof args.line === "number" ? `:${args.line}` : ""}` : undefined);
  return {
    type: "plain_text",
    label: target ? `${args.action} ${target}` : args.action,
    text: extractTextFromToolResult(result),
  };
}
