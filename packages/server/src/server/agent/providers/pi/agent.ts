import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { Logger } from "pino";
import { z } from "zod";

import {
  type AgentCapabilityFlags,
  type AgentClient,
  type AgentFeature,
  type AgentLaunchContext,
  type AgentMetadata,
  type AgentMode,
  type AgentModelDefinition,
  type McpServerConfig,
  type AgentPermissionRequest,
  type AgentPermissionResponse,
  type AgentPersistenceHandle,
  type AgentPromptInput,
  type AgentRunOptions,
  type AgentRunResult,
  type AgentRuntimeInfo,
  type AgentSession,
  type AgentSessionConfig,
  type AgentSlashCommand,
  type AgentSlashCommandKind,
  type AgentStreamEvent,
  type AgentUsage,
  type FetchCatalogOptions,
  type ImportableProviderSession,
  type ImportProviderSessionContext,
  type ImportProviderSessionInput,
  type ListImportableSessionsOptions,
  type ProviderCatalog,
} from "../../agent-sdk-types.js";
import { importSessionFromPersistence } from "../../provider-session-import.js";
import { runProviderTurn } from "../provider-runner.js";
import {
  checkProviderLaunchAvailable,
  resolveProviderLaunch,
  type ProviderRuntimeSettings,
  type ResolvedProviderLaunch,
} from "../../provider-launch-config.js";
import type { ManagedProcessRegistry } from "../../../managed-processes/managed-processes.js";
import { renderPromptAttachmentAsText } from "../../prompt-attachments.js";
import { composeSystemPromptParts } from "../../system-prompt.js";
import {
  buildBinaryDiagnosticRows,
  buildCommandResolutionDiagnosticRows,
  formatProviderDiagnostic,
  formatProviderDiagnosticError,
  toDiagnosticErrorMessage,
} from "../diagnostic-utils.js";
import {
  getUserMessageText,
  streamPiHistory,
  type PiCapturedUserMessageEntry,
} from "./history-mapper.js";
import { PiCliRuntime } from "./cli-runtime.js";
import { revertPiConversation } from "./rewind.js";
import { listPiImportableSessions, readPiImportSessionConfig } from "./session-descriptor.js";
import type { PiRuntime, PiRuntimeSession } from "./runtime.js";
import type {
  PiAgentSessionEvent,
  PiAgentMessage,
  PiCommandsRpcType,
  PiImageContent,
  PiModel,
  PiRpcSlashCommand,
  PiRuntimeEvent,
  PiSessionStats,
  PiSessionState,
  PiSubagentLifecyclePayload,
  PiSubagentProgressPayload,
  PiThinkingLevel,
} from "./rpc-types.js";
import {
  extractTodoTimelineItems,
  mapToolDetail,
  parseToolArgs,
  parseToolResult,
  resolveToolCallName,
  type PiToolResult,
  type PiTrackedToolCall,
} from "./tool-call-mapper.js";

const PI_PROVIDER = "pi";
const DEFAULT_PI_THINKING_LEVEL: PiThinkingLevel = "medium";
const PI_BINARY_COMMAND = process.env.PI_COMMAND ?? process.env.PI_ACP_PI_COMMAND ?? "pi";
const PI_CATALOG_REQUEST_TIMEOUT_MS = 120_000;
const PASEO_PI_TREE_EXTENSION_COMMAND = "paseo_tree";
const PASEO_PI_CAPTURE_EXTENSION_COMMAND = "paseo_capture_entries";
const PASEO_PI_ENTRY_CAPTURE_MARKER = "PASEO_ENTRY_CAPTURE";
const PASEO_PI_COMMAND_RESULT_MARKER = "PASEO_COMMAND_RESULT";
const DEFAULT_PI_EXTENSION_RESULT_TIMEOUT_MS = 30_000;
const QUESTION_RESPONSE_HEADER = "Response";
const QUESTION_COMMENT_HEADER = "Comment";
const PI_ASK_USER_FREEFORM_SENTINEL = "✏️ Type custom response...";
const COMBINED_ASK_USER_METADATA = "ask_user_select_optional_comment";

export const PiProviderParamsSchema = z
  .object({
    sessionDir: z.string().min(1).optional(),
    extensionTimeoutMs: z.number().int().positive().default(DEFAULT_PI_EXTENSION_RESULT_TIMEOUT_MS),
    idleShutdownMs: z.number().int().positive().optional(),
  })
  .strict();

type PiProviderParams = z.infer<typeof PiProviderParamsSchema>;

const PI_HANDLED_BUILTIN_SLASH_COMMANDS: AgentSlashCommand[] = [
  {
    name: "compact",
    description: "Manually compact the session context",
    argumentHint: "[instructions]",
    kind: "command",
  },
  {
    name: "autocompact",
    description: "Toggle automatic context compaction",
    argumentHint: "[on|off|toggle]",
    kind: "command",
  },
];

function mapPiCommandKind(source: PiRpcSlashCommand["source"]): AgentSlashCommandKind {
  if (source === "skill") {
    return "skill";
  }
  return "command";
}

function normalizePiCommandAliases(aliases: string[] | undefined): string[] | undefined {
  if (!aliases) {
    return undefined;
  }
  const normalized = aliases.map((alias) => alias.trim()).filter((alias) => alias.length > 0);
  return normalized.length > 0 ? normalized : undefined;
}

function stripPiCommandUsagePrefix(commandName: string, usage: string | undefined): string {
  const trimmedUsage = usage?.trim() ?? "";
  if (!trimmedUsage) {
    return "";
  }
  const usageWithoutSlash = trimmedUsage.startsWith("/") ? trimmedUsage.slice(1) : trimmedUsage;
  if (usageWithoutSlash === commandName) {
    return "";
  }
  if (usageWithoutSlash.startsWith(`${commandName} `)) {
    return usageWithoutSlash.slice(commandName.length).trimStart();
  }
  return trimmedUsage;
}

function buildPiSlashCommandEntries(
  command: PiRpcSlashCommand,
  knownCommand?: AgentSlashCommand,
): AgentSlashCommand[] {
  const description = command.description ?? command.source;
  const kind = mapPiCommandKind(command.source);
  const aliases = normalizePiCommandAliases(command.aliases);
  const entries: AgentSlashCommand[] = [
    {
      name: command.name,
      description,
      argumentHint: command.input?.hint ?? knownCommand?.argumentHint ?? "",
      ...(aliases ? { aliases } : {}),
      kind,
    },
  ];
  for (const subcommand of command.subcommands ?? []) {
    const subcommandName = subcommand.name.trim();
    if (!subcommandName) {
      continue;
    }
    const fullCommandName = `${command.name} ${subcommandName}`;
    entries.push({
      name: fullCommandName,
      description: subcommand.description ?? description,
      argumentHint: stripPiCommandUsagePrefix(fullCommandName, subcommand.usage),
      kind,
    });
  }
  return entries;
}

const PI_CAPABILITIES: AgentCapabilityFlags = {
  supportsStreaming: true,
  supportsSessionPersistence: true,
  supportsSessionListing: true,
  supportsDynamicModes: true,
  supportsMcpServers: false,
  supportsReasoningStream: true,
  supportsToolInvocations: true,
  supportsRewindConversation: true,
  supportsRewindFiles: false,
  supportsRewindBoth: false,
};

const PI_THINKING_OPTIONS: ReadonlyArray<{
  id: PiThinkingLevel;
  label: string;
  description: string;
  isDefault?: boolean;
}> = [
  { id: "off", label: "Off", description: "No extra reasoning" },
  { id: "minimal", label: "Minimal", description: "Light reasoning" },
  { id: "low", label: "Low", description: "Faster reasoning" },
  { id: "medium", label: "Medium", description: "Balanced reasoning", isDefault: true },
  { id: "high", label: "High", description: "Deeper reasoning" },
  { id: "xhigh", label: "XHigh", description: "Maximum reasoning" },
] as const;

interface PiRpcAgentClientOptions {
  logger: Logger;
  runtimeSettings?: ProviderRuntimeSettings;
  providerParams?: unknown;
  commandsRpcType?: PiCommandsRpcType;
  runtime?: PiRuntime;
  managedProcesses?: ManagedProcessRegistry;
  providerId?: string;
}

interface PiPromptPayload {
  text: string;
  images?: PiImageContent[];
}

interface PiModelReference {
  provider?: string;
  id: string;
}

interface PiPersistenceMetadata {
  cwd?: string;
  model?: string;
  thinkingOptionId?: string;
  systemPrompt?: string;
}

interface StartTurnResult {
  turnId: string;
}

interface PiRespawnInput {
  sessionFile: string;
  model?: string;
  thinkingOptionId?: string;
}

interface PiRpcAgentSessionOptions {
  runtimeSession: PiRuntimeSession;
  config: AgentSessionConfig;
  initialState: PiSessionState;
  capabilities: AgentCapabilityFlags;
  cleanup?: () => void;
  extensionTimeoutMs?: number;
  /** Kill the Pi process after this many ms of inactivity; the session stays resumable (dormant). */
  idleShutdownMs?: number;
  /** Respawn a dormant session's process from its session file (lazy resume). */
  respawnRuntimeSession?: (input: PiRespawnInput) => Promise<PiRuntimeSession>;
}

interface PiResumeConfig {
  cwd: string;
  model?: string;
  thinkingOptionId?: string;
  config: AgentSessionConfig;
}

interface PiMcpServerConfig {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  auth?: false;
  oauth?: false;
}

interface PiMcpConfigFile {
  path: string;
  cleanup: () => void;
}

interface PiTempFile {
  path: string;
  cleanup: () => void;
}

interface PiCapturedEntry extends PiCapturedUserMessageEntry {
  parentId: string | null;
}

interface PendingPiUserMessage {
  text: string;
  turnId: string | undefined;
}

interface PendingExtensionResult {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface ActiveAskUserDialog {
  allowComment: boolean;
  allowFreeform: boolean;
  allowMultiple: boolean;
}

interface PendingCombinedAskUserResponse {
  comment: string;
  freeform: string | null;
}

interface ExtensionUiMappingOptions {
  combineOptionalComment?: boolean;
  allowFreeform?: boolean;
}

interface PiSlashCommandInvocation {
  commandName: string;
  args?: string;
}

type AutoCompactMode = boolean | "toggle" | "unknown";

function normalizePiModelLabel(label: string): string {
  const normalizedLabel = label.trim().replace(/[_\s]+/g, " ");
  const vendorSeparatorIndex = normalizedLabel.indexOf(": ");
  if (vendorSeparatorIndex === -1) {
    return normalizedLabel;
  }

  return normalizedLabel.slice(vendorSeparatorIndex + 2).trim();
}

export function transformPiModels(models: AgentModelDefinition[]): AgentModelDefinition[] {
  return models.map((model) => {
    if (!model.label.includes("/")) {
      return model;
    }

    const segments = model.label.split("/").filter((segment) => segment.length > 0);
    const rawLabel = segments.at(-1);
    if (!rawLabel) {
      return model;
    }

    return {
      ...model,
      label: normalizePiModelLabel(rawLabel),
      description: model.description ?? model.label,
    };
  });
}

function isPiThinkingLevel(value: string | null | undefined): value is PiThinkingLevel {
  return (
    value === "off" ||
    value === "minimal" ||
    value === "low" ||
    value === "medium" ||
    value === "high" ||
    value === "xhigh"
  );
}

function normalizePiThinkingOption(value: string | null | undefined): PiThinkingLevel | null {
  if (!value) {
    return null;
  }
  return isPiThinkingLevel(value) ? value : null;
}

function parseAutoCompactMode(value: string | undefined): AutoCompactMode {
  const mode = (value ?? "toggle").trim().toLowerCase();
  if (mode === "on" || mode === "true" || mode === "enable" || mode === "enabled") {
    return true;
  }
  if (mode === "off" || mode === "false" || mode === "disable" || mode === "disabled") {
    return false;
  }
  if (mode === "toggle") {
    return "toggle";
  }
  return "unknown";
}

function mapThinkingOption(option: (typeof PI_THINKING_OPTIONS)[number]) {
  const mappedOption = {
    id: option.id,
    label: option.label,
    description: option.description,
  };
  if (option.isDefault) {
    return {
      ...mappedOption,
      isDefault: true,
    };
  }
  return mappedOption;
}

function toAgentUsage(stats: PiSessionStats): AgentUsage | undefined {
  const inputTokens = stats.tokens?.input ?? 0;
  const cachedInputTokens = stats.tokens?.cacheRead ?? 0;
  const outputTokens = stats.tokens?.output ?? 0;
  const totalCostUsd = stats.cost ?? 0;
  const contextWindowMaxTokens = stats.contextUsage?.contextWindow ?? undefined;
  const contextWindowUsedTokens = stats.contextUsage?.tokens ?? undefined;

  if (
    inputTokens === 0 &&
    cachedInputTokens === 0 &&
    outputTokens === 0 &&
    totalCostUsd === 0 &&
    contextWindowMaxTokens === undefined &&
    contextWindowUsedTokens === undefined
  ) {
    return undefined;
  }

  return {
    inputTokens,
    cachedInputTokens,
    outputTokens,
    totalCostUsd,
    ...(typeof contextWindowMaxTokens === "number" ? { contextWindowMaxTokens } : {}),
    ...(typeof contextWindowUsedTokens === "number" ? { contextWindowUsedTokens } : {}),
  };
}

function convertPromptInput(prompt: AgentPromptInput): PiPromptPayload {
  if (typeof prompt === "string") {
    return { text: prompt };
  }

  const textParts: string[] = [];
  const images: PiImageContent[] = [];

  for (const block of prompt) {
    if (block.type === "text") {
      textParts.push(block.text);
      continue;
    }

    if (block.type === "image") {
      images.push({
        type: "image",
        data: block.data,
        mimeType: block.mimeType,
      });
      continue;
    }

    textParts.push(renderPromptAttachmentAsText(block));
  }

  const payload: PiPromptPayload = {
    text: textParts.join("\n\n"),
  };
  if (images.length > 0) {
    payload.images = images;
  }
  return payload;
}

function parseModelReference(modelId: string | null): PiModelReference | null {
  if (!modelId) {
    return null;
  }
  if (modelId.includes("/")) {
    const [provider, ...rest] = modelId.split("/");
    const id = rest.join("/");
    if (provider && id) {
      return { provider, id };
    }
  }
  if (modelId.includes(":")) {
    const [provider, ...rest] = modelId.split(":");
    const id = rest.join(":");
    if (provider && id) {
      return { provider, id };
    }
  }
  return { id: modelId };
}

function parsePersistenceMetadata(metadata: AgentMetadata | undefined): PiPersistenceMetadata {
  if (!metadata) {
    return {};
  }
  return {
    ...(typeof metadata.cwd === "string" ? { cwd: metadata.cwd } : {}),
    ...(typeof metadata.model === "string" ? { model: metadata.model } : {}),
    ...(typeof metadata.thinkingOptionId === "string"
      ? { thinkingOptionId: metadata.thinkingOptionId }
      : {}),
    ...(typeof metadata.systemPrompt === "string" ? { systemPrompt: metadata.systemPrompt } : {}),
  };
}

function buildResumeConfig(
  metadata: PiPersistenceMetadata,
  overrides: Partial<AgentSessionConfig> | undefined,
): PiResumeConfig {
  const overrideConfig = overrides ?? {};
  const cwd = overrideConfig.cwd ?? metadata.cwd ?? process.cwd();
  const model = overrideConfig.model ?? metadata.model;
  const thinkingOptionId = overrideConfig.thinkingOptionId ?? metadata.thinkingOptionId;
  return {
    cwd,
    model,
    thinkingOptionId,
    config: {
      ...overrideConfig,
      provider: PI_PROVIDER,
      cwd,
      model,
      thinkingOptionId,
      systemPrompt: overrideConfig.systemPrompt ?? metadata.systemPrompt,
    },
  };
}

function toPiMcpConfig(config: McpServerConfig): PiMcpServerConfig {
  if (config.type === "stdio") {
    return {
      command: config.command,
      ...(config.args ? { args: config.args } : {}),
      ...(config.env ? { env: config.env } : {}),
    };
  }

  return {
    url: config.url,
    ...(config.headers ? { headers: config.headers } : {}),
    auth: false,
    oauth: false,
  };
}

function createPiMcpConfigFile(servers: Record<string, McpServerConfig>): PiMcpConfigFile {
  const dir = mkdtempSync(join(tmpdir(), "paseo-pi-mcp-"));
  const filePath = join(dir, "mcp.json");
  const mcpServers: Record<string, PiMcpServerConfig> = {};
  for (const [name, serverConfig] of Object.entries(servers)) {
    mcpServers[name] = toPiMcpConfig(serverConfig);
  }
  writeFileSync(filePath, `${JSON.stringify({ mcpServers }, null, 2)}\n`, "utf8");
  return {
    path: filePath,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function createPiPaseoExtensionFile(): PiTempFile {
  const dir = mkdtempSync(join(tmpdir(), "paseo-pi-extension-"));
  const filePath = join(dir, "paseo-integration.mjs");
  writeFileSync(
    filePath,
    `
	function decodePayload(encoded) {
	  return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
	}

	function readTextContent(content) {
	  if (typeof content === "string") {
	    return content;
	  }
	  if (!Array.isArray(content)) {
	    return "";
	  }
	  return content
	    .filter((part) => part && part.type === "text" && typeof part.text === "string")
	    .map((part) => part.text)
	    .join("\\n\\n");
	}

	function getCapturedUserEntries(ctx) {
	  return ctx.sessionManager
	    .getEntries()
	    .filter((entry) => entry.type === "message" && entry.message?.role === "user")
	    .map((entry) => ({
	      id: entry.id,
	      parentId: entry.parentId ?? null,
	      text: readTextContent(entry.message.content),
	    }));
	}

	function emitEntryCapture(ctx, reason, requestId) {
	  ctx.ui.notify(
	    "${PASEO_PI_ENTRY_CAPTURE_MARKER} " +
	      JSON.stringify({ reason, requestId, entries: getCapturedUserEntries(ctx) }),
	    "info",
	  );
	}

	function emitCommandResult(ctx, requestId, result) {
	  ctx.ui.notify(
	    "${PASEO_PI_COMMAND_RESULT_MARKER} " + JSON.stringify({ requestId, ...result }),
	    result.ok ? "info" : "error",
	  );
	}
	
	export default function paseoIntegration(pi) {
	  pi.on("session_start", async (_event, ctx) => {
	    emitEntryCapture(ctx, "session_start");
	  });

	  pi.on("turn_end", async (_event, ctx) => {
	    emitEntryCapture(ctx, "turn_end");
	  });

	  pi.registerCommand("${PASEO_PI_CAPTURE_EXTENSION_COMMAND}", {
	    description: "Internal Paseo entry capture bridge",
	    handler: async (args, ctx) => {
	      const payload = decodePayload(args.trim());
	      emitEntryCapture(ctx, "command", payload.requestId);
	    },
	  });

	  pi.registerCommand("${PASEO_PI_TREE_EXTENSION_COMMAND}", {
	    description: "Internal Paseo tree navigation bridge",
	    handler: async (args, ctx) => {
	      const payload = decodePayload(args.trim());
	      try {
	        const result = await ctx.navigateTree(payload.targetId, { summarize: false });
	        emitEntryCapture(ctx, "tree_navigation");
	        emitCommandResult(ctx, payload.requestId, { ok: true, result });
	      } catch (error) {
	        const message = error instanceof Error ? error.message : String(error);
	        emitCommandResult(ctx, payload.requestId, { ok: false, error: message });
	        throw error;
	      }
	    },
	  });
	}
`.trimStart(),
    "utf8",
  );
  return {
    path: filePath,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function combineCleanup(cleanups: Array<(() => void) | undefined>): (() => void) | undefined {
  const activeCleanups = cleanups.filter((cleanup): cleanup is () => void => Boolean(cleanup));
  if (activeCleanups.length === 0) {
    return undefined;
  }
  return () => {
    for (const cleanup of activeCleanups) {
      cleanup();
    }
  };
}

function isPiMcpAdapterCommand(command: PiRpcSlashCommand): boolean {
  if (command.source !== "extension" || !/^mcp(?::\d+)?$/.test(command.name)) {
    return false;
  }
  if (!command.sourceInfo) {
    return true;
  }
  return JSON.stringify(command.sourceInfo).includes("pi-mcp-adapter");
}

function withPiMcpCapability(supportsMcpServers: boolean): AgentCapabilityFlags {
  return {
    ...PI_CAPABILITIES,
    supportsMcpServers,
  };
}

function isPiRequestAbortError(error: unknown): boolean {
  if (error instanceof Error && error.name === "AbortError") {
    return true;
  }

  return /\brequest was aborted\b|\babort(ed)?\b/i.test(toDiagnosticErrorMessage(error));
}

function resolveThinkingOptionId(
  cachedThinkingOptionId: string | null,
  sessionThinkingLevel: PiThinkingLevel,
): PiThinkingLevel | null {
  const currentThinking = cachedThinkingOptionId ?? sessionThinkingLevel;
  return normalizePiThinkingOption(currentThinking);
}

function modelToId(model: PiModel | null | undefined): string | null {
  return model?.provider && model.id ? `${model.provider}/${model.id}` : null;
}

function piAssistantText(message: Extract<PiAgentMessage, { role: "assistant" }>): string | null {
  const text = message.content
    .flatMap((part) => {
      if (part.type === "text") {
        return [part.text];
      }
      if (part.type === "thinking") {
        return [part.thinking];
      }
      return [];
    })
    .join("\n\n")
    .trim();
  return text.length > 0 ? text : null;
}

function formatPiErrorMessage(message: Extract<PiAgentMessage, { role: "assistant" }>): string {
  const headline = message.errorMessage?.trim() || "Pi turn failed";
  const details = [
    message.stopReason ? `stopReason=${message.stopReason}` : null,
    message.provider && message.model ? `model=${message.provider}/${message.model}` : null,
    message.responseModel ? `responseModel=${message.responseModel}` : null,
    message.responseId ? `responseId=${message.responseId}` : null,
  ].filter((detail): detail is string => detail !== null);
  const partialText = piAssistantText(message);
  if (partialText) {
    details.push(`partial=${JSON.stringify(partialText.slice(0, 500))}`);
  }
  return details.length > 0 ? `${headline} (${details.join(", ")})` : headline;
}

function latestPiErrorMessage(messages: PiAgentMessage[]): string | null {
  const latestAssistant = messages.findLast((message) => message.role === "assistant");
  if (!latestAssistant || !latestAssistant.errorMessage?.trim()) {
    return null;
  }
  return formatPiErrorMessage(latestAssistant);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Accumulated display state for subagents attached to one `task` tool call. */
interface PiSubagentDisplayState {
  subAgentType?: string;
  description?: string;
  logLines: string[];
  lastLineBySubagent: Map<string, string>;
}

function parseExtensionMarkerPayload(
  message: string,
  marker: string,
): Record<string, unknown> | null {
  const prefix = `${marker} `;
  if (!message.startsWith(prefix)) {
    return null;
  }
  try {
    const parsed = JSON.parse(message.slice(prefix.length)) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseCapturedEntries(value: unknown): PiCapturedEntry[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((entry): PiCapturedEntry[] => {
    if (!isRecord(entry)) {
      return [];
    }
    const id = optionalString(entry.id)?.trim();
    const text = optionalString(entry.text);
    if (!id || text === undefined) {
      return [];
    }
    const parentId = entry.parentId === null ? null : optionalString(entry.parentId)?.trim();
    return [
      {
        id,
        parentId: parentId || null,
        text,
      },
    ];
  });
}

function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function readActiveAskUserDialog(toolName: string, args: unknown): ActiveAskUserDialog | null {
  if (toolName !== "ask_user" || !isRecord(args)) {
    return null;
  }
  return {
    allowComment: optionalBoolean(args.allowComment) ?? false,
    allowFreeform: optionalBoolean(args.allowFreeform) ?? true,
    allowMultiple: optionalBoolean(args.allowMultiple) ?? false,
  };
}

function isOptionalInputPlaceholder(placeholder: string | undefined): boolean {
  return /\boptional\b|\bskip\b/i.test(placeholder ?? "");
}

function getInputQuestionTitle(title: string | undefined, placeholder: string | undefined): string {
  if (!isOptionalInputPlaceholder(placeholder)) {
    return title ?? "Enter a value";
  }
  if (/\bcomment\b/i.test(`${title ?? ""}\n${placeholder ?? ""}`)) {
    return "Optional comment";
  }
  return "Optional response";
}

function readStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function isPiAskUserFreeformOption(option: string): boolean {
  return option === PI_ASK_USER_FREEFORM_SENTINEL;
}

function mapExtensionUiRequestToPermission(
  event: Extract<PiRuntimeEvent, { type: "extension_ui_request" }>,
  options: ExtensionUiMappingOptions = {},
): AgentPermissionRequest | null {
  switch (event.method) {
    case "select": {
      const selectOptions = readStringArray(event.options);
      if (options.combineOptionalComment) {
        return buildCombinedAskUserQuestionPermission(event, {
          question: optionalString(event.title) ?? "Select an option",
          options: selectOptions,
          allowFreeform: options.allowFreeform === true,
        });
      }
      return buildExtensionUiQuestionPermission(event, {
        question: optionalString(event.title) ?? "Select an option",
        options: selectOptions,
        multiSelect: false,
      });
    }
    case "input": {
      const placeholder = optionalString(event.placeholder);
      const title = optionalString(event.title);
      const allowEmpty = isOptionalInputPlaceholder(placeholder);
      return buildExtensionUiQuestionPermission(event, {
        question: getInputQuestionTitle(title, placeholder),
        options: [],
        multiSelect: false,
        ...(placeholder ? { placeholder } : {}),
        ...(allowEmpty ? { allowEmpty: true, dismissLabel: "Skip" } : {}),
      });
    }
    case "editor":
      return buildExtensionUiQuestionPermission(event, {
        question: optionalString(event.title) ?? "Edit text",
        options: [],
        multiSelect: false,
      });
    case "confirm":
      return buildExtensionUiQuestionPermission(event, {
        question: [optionalString(event.title), optionalString(event.message)]
          .filter(Boolean)
          .join("\n\n"),
        options: ["Yes", "No"],
        multiSelect: false,
      });
    default:
      return null;
  }
}

function buildExtensionUiQuestionPermission(
  event: Extract<PiRuntimeEvent, { type: "extension_ui_request" }>,
  input: {
    question: string;
    options: string[];
    multiSelect: boolean;
    placeholder?: string;
    allowEmpty?: boolean;
    dismissLabel?: string;
  },
): AgentPermissionRequest {
  return {
    id: event.id,
    provider: PI_PROVIDER,
    name: `Pi ${event.method}`,
    kind: "question",
    title: input.question,
    input: {
      questions: [
        {
          question: input.question,
          header: QUESTION_RESPONSE_HEADER,
          options: input.options.map((label) => ({ label })),
          multiSelect: input.multiSelect,
          ...(input.placeholder ? { placeholder: input.placeholder } : {}),
          ...(input.allowEmpty ? { allowEmpty: true } : {}),
          ...(input.dismissLabel ? { dismissLabel: input.dismissLabel } : {}),
        },
      ],
    },
    metadata: {
      extensionUiMethod: event.method,
      answerHeader: QUESTION_RESPONSE_HEADER,
    },
  };
}

function buildCombinedAskUserQuestionPermission(
  event: Extract<PiRuntimeEvent, { type: "extension_ui_request" }>,
  input: {
    question: string;
    options: string[];
    allowFreeform: boolean;
  },
): AgentPermissionRequest {
  const visibleOptions = input.options.filter((option) => !isPiAskUserFreeformOption(option));
  const allowOther = input.allowFreeform || visibleOptions.length !== input.options.length;
  return {
    id: event.id,
    provider: PI_PROVIDER,
    name: "Pi ask_user",
    kind: "question",
    title: input.question,
    input: {
      questions: [
        {
          question: input.question,
          header: QUESTION_RESPONSE_HEADER,
          options: visibleOptions.map((label) => ({ label })),
          multiSelect: false,
          ...(allowOther ? { allowOther: true } : {}),
        },
        {
          question: "Optional comment",
          header: QUESTION_COMMENT_HEADER,
          options: [],
          multiSelect: false,
          placeholder: "Optional comment (press Enter to skip)...",
          allowEmpty: true,
        },
      ],
    },
    metadata: {
      extensionUiMethod: event.method,
      answerHeader: QUESTION_RESPONSE_HEADER,
      commentHeader: QUESTION_COMMENT_HEADER,
      combinedAskUser: COMBINED_ASK_USER_METADATA,
      selectOptions: visibleOptions,
      ...(allowOther ? { freeformSentinel: PI_ASK_USER_FREEFORM_SENTINEL } : {}),
    },
  };
}

function permissionAnswer(input: AgentMetadata | undefined, header: string): string | null {
  const answers = isRecord(input?.answers) ? input.answers : null;
  if (!answers) {
    return null;
  }
  const answer = answers[header];
  return typeof answer === "string" ? answer : null;
}

function firstPermissionAnswer(input: AgentMetadata | undefined): string | null {
  const answers = isRecord(input?.answers) ? input.answers : null;
  if (!answers) {
    return null;
  }
  const first = Object.values(answers).find((value) => typeof value === "string");
  return typeof first === "string" ? first : null;
}

function isCombinedAskUserPermission(request: AgentPermissionRequest): boolean {
  return request.metadata?.combinedAskUser === COMBINED_ASK_USER_METADATA;
}

function buildCombinedAskUserSelectionResponse(
  request: AgentPermissionRequest,
  response: AgentPermissionResponse,
): {
  uiResponse: { value?: string; cancelled?: boolean };
  pendingResponse: PendingCombinedAskUserResponse | null;
} {
  if (response.behavior === "deny") {
    return { uiResponse: { cancelled: true }, pendingResponse: null };
  }

  const answer = permissionAnswer(response.updatedInput, QUESTION_RESPONSE_HEADER);
  if (answer === null) {
    return { uiResponse: { cancelled: true }, pendingResponse: null };
  }

  const selectOptions = readStringArray(request.metadata?.selectOptions);
  const freeformSentinel = optionalString(request.metadata?.freeformSentinel);
  const isFreeform = Boolean(freeformSentinel) && !selectOptions.includes(answer);
  const comment = permissionAnswer(response.updatedInput, QUESTION_COMMENT_HEADER) ?? "";
  return {
    uiResponse: { value: isFreeform ? freeformSentinel : answer },
    pendingResponse: {
      comment,
      freeform: isFreeform ? answer : null,
    },
  };
}

function buildExtensionUiResponse(
  request: AgentPermissionRequest,
  response: AgentPermissionResponse,
): { value?: string; confirmed?: boolean; cancelled?: boolean } {
  if (response.behavior === "deny") {
    return { cancelled: true };
  }

  const method = optionalString(request.metadata?.extensionUiMethod);
  const answer = firstPermissionAnswer(response.updatedInput);
  if (answer === null) {
    return { cancelled: true };
  }

  if (method === "confirm") {
    return { confirmed: /^yes$/i.test(answer.trim()) };
  }
  return { value: answer };
}

function mapPiModel(model: PiModel): AgentModelDefinition {
  return {
    provider: PI_PROVIDER,
    id: `${model.provider}/${model.id}`,
    label: `${model.provider}/${model.name ?? model.id}`,
    description: `${model.provider}/${model.id}`,
    metadata: {
      provider: model.provider,
      modelId: model.id,
    },
    thinkingOptions: model.reasoning ? PI_THINKING_OPTIONS.map(mapThinkingOption) : undefined,
    defaultThinkingOptionId: model.reasoning ? DEFAULT_PI_THINKING_LEVEL : undefined,
  };
}

function createRuntime(
  logger: Logger,
  runtimeSettings?: ProviderRuntimeSettings,
  commandsRpcType?: PiCommandsRpcType,
  managedProcesses?: ManagedProcessRegistry,
  providerId?: string,
): PiRuntime {
  return new PiCliRuntime({
    logger,
    runtimeSettings,
    commandsRpcType,
    managedProcesses,
    providerId,
  });
}

export class PiRpcAgentSession implements AgentSession {
  readonly provider = PI_PROVIDER;
  readonly capabilities: AgentCapabilityFlags;

  private readonly subscribers = new Set<(event: AgentStreamEvent) => void>();
  private readonly activeToolCalls = new Map<string, PiTrackedToolCall>();
  private readonly pendingExtensionUiRequests = new Map<string, AgentPermissionRequest>();
  private activeAskUserDialog: ActiveAskUserDialog | null = null;
  private pendingCombinedAskUserResponse: PendingCombinedAskUserResponse | null = null;
  private activeTurnId: string | null = null;
  private lastKnownThinkingOptionId: string | null;
  currentLeafOverrideId: string | null | undefined;
  private readonly capturedUserEntries: PiCapturedEntry[] = [];
  private readonly capturedUserEntriesById = new Map<string, PiCapturedEntry>();
  private readonly seenUserEntryIds = new Set<string>();
  private readonly pendingUserMessages: PendingPiUserMessage[] = [];
  private readonly pendingExtensionResults = new Map<string, PendingExtensionResult>();
  private outOfBandCompactionEmit: ((event: AgentStreamEvent) => void) | null = null;
  private outOfBandCompactionStarted = false;
  private outOfBandCompactionCompleted = false;
  private cachedSlashCommands: PiRpcSlashCommand[] | null = null;
  private readonly subagentDisplayStates = new Map<string, PiSubagentDisplayState>();
  private readonly subagentToolCallIds = new Map<string, string>();
  private dormant = false;
  private idleTimer: NodeJS.Timeout | null = null;
  private respawnPromise: Promise<PiRuntimeSession> | null = null;
  private runtimeEventUnsubscribe: (() => void) | null = null;
  private state: PiSessionState;
  private closed = false;

  constructor(options: PiRpcAgentSessionOptions) {
    this.runtimeSessionRef = options.runtimeSession;
    this.config = options.config;
    this.state = options.initialState;
    this.capabilities = options.capabilities;
    this.cleanup = options.cleanup;
    this.lastKnownThinkingOptionId =
      normalizePiThinkingOption(options.config.thinkingOptionId) ??
      this.state.thinkingLevel ??
      null;
    this.extensionTimeoutMs = options.extensionTimeoutMs ?? DEFAULT_PI_EXTENSION_RESULT_TIMEOUT_MS;
    this.idleShutdownMs = options.idleShutdownMs;
    this.respawnRuntimeSessionFn = options.respawnRuntimeSession;

    this.attachRuntimeSession(options.runtimeSession);
  }

  private runtimeSessionRef: PiRuntimeSession;
  private readonly config: AgentSessionConfig;
  private readonly cleanup?: () => void;
  private readonly extensionTimeoutMs: number;
  private readonly idleShutdownMs?: number;
  private readonly respawnRuntimeSessionFn?: (input: PiRespawnInput) => Promise<PiRuntimeSession>;

  private get runtimeSession(): PiRuntimeSession {
    return this.runtimeSessionRef;
  }

  private attachRuntimeSession(runtimeSession: PiRuntimeSession): void {
    this.runtimeSessionRef = runtimeSession;
    this.runtimeEventUnsubscribe = runtimeSession.onEvent((event) => {
      this.handleRuntimeEvent(event);
    });
    // Best-effort: legacy pi builds without subagent frames reject or time out; ignore.
    void runtimeSession.setSubagentSubscription("progress").catch(() => undefined);
    this.scheduleIdleCheck();
  }

  /** Resolve the live runtime session, transparently respawning a dormant one. */
  private async requireRuntimeSession(): Promise<PiRuntimeSession> {
    if (this.closed) {
      throw new Error("Pi session is closed");
    }
    if (!this.dormant) {
      return this.runtimeSessionRef;
    }
    this.respawnPromise ??= this.respawnDormantSession().finally(() => {
      this.respawnPromise = null;
    });
    return this.respawnPromise;
  }

  private async withRuntimeSession<T>(fn: (session: PiRuntimeSession) => Promise<T>): Promise<T> {
    return fn(await this.requireRuntimeSession());
  }

  private async respawnDormantSession(): Promise<PiRuntimeSession> {
    const respawn = this.respawnRuntimeSessionFn;
    const sessionFile = this.state.sessionFile;
    if (!respawn || !sessionFile) {
      throw new Error("Pi RPC process exited and the session cannot be respawned");
    }
    const runtimeSession = await respawn({
      sessionFile,
      model: this.config.model,
      thinkingOptionId: this.config.thinkingOptionId,
    });
    this.dormant = false;
    this.attachRuntimeSession(runtimeSession);
    try {
      this.state = await runtimeSession.getState();
    } catch {
      // Keep the cached state; the next successful refresh overwrites it.
    }
    return runtimeSession;
  }

  private scheduleIdleCheck(): void {
    if (!this.idleShutdownMs || this.closed || this.dormant) {
      return;
    }
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.handleIdleDeadline();
    }, this.idleShutdownMs);
    this.idleTimer.unref?.();
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private handleIdleDeadline(): void {
    if (this.closed || this.dormant) {
      return;
    }
    if (!this.canEnterDormantState()) {
      this.scheduleIdleCheck();
      return;
    }
    this.enterDormantState({ closeRuntimeSession: true });
  }

  private canEnterDormantState(): boolean {
    return (
      this.activeTurnId === null &&
      this.pendingExtensionUiRequests.size === 0 &&
      this.pendingExtensionResults.size === 0 &&
      this.outOfBandCompactionEmit === null &&
      Boolean(this.state.sessionFile) &&
      this.respawnRuntimeSessionFn !== undefined
    );
  }

  /**
   * Shut down the Pi process while keeping this session object alive.
   * No lifecycle event is emitted: the agent stays "idle" and the next
   * RPC-needing call lazily respawns the process from the session file.
   */
  private enterDormantState(input: { closeRuntimeSession: boolean }): void {
    this.dormant = true;
    this.clearIdleTimer();
    this.runtimeEventUnsubscribe?.();
    this.runtimeEventUnsubscribe = null;
    if (input.closeRuntimeSession) {
      void this.runtimeSessionRef.close().catch(() => undefined);
    }
  }

  get id(): string | null {
    return this.state.sessionId;
  }

  async run(prompt: AgentPromptInput, options?: AgentRunOptions): Promise<AgentRunResult> {
    return runProviderTurn({
      prompt,
      runOptions: options,
      startTurn: (p, o) => this.startTurn(p, o),
      subscribe: (callback) => this.subscribe(callback),
      getSessionId: () => this.state.sessionId,
      reduceFinalText: ({ current, item }) =>
        item.type === "assistant_message" ? `${current}${item.text}` : current,
    });
  }

  async startTurn(prompt: AgentPromptInput, _options?: AgentRunOptions): Promise<StartTurnResult> {
    if (this.activeTurnId) {
      throw new Error("A Pi turn is already active");
    }

    const payload = convertPromptInput(prompt);
    const turnId = randomUUID();
    this.activeTurnId = turnId;

    void this.withRuntimeSession((session) => session.prompt(payload.text, payload.images)).catch(
      (error) => {
        const failedTurnId = this.activeTurnId ?? turnId;
        this.activeTurnId = null;
        if (isPiRequestAbortError(error)) {
          this.emit({
            type: "turn_canceled",
            provider: PI_PROVIDER,
            turnId: failedTurnId,
            reason: toDiagnosticErrorMessage(error),
          });
          return;
        }
        this.emit({
          type: "turn_failed",
          provider: PI_PROVIDER,
          turnId: failedTurnId,
          error: toDiagnosticErrorMessage(error),
        });
      },
    );

    return { turnId };
  }

  subscribe(callback: (event: AgentStreamEvent) => void): () => void {
    this.subscribers.add(callback);
    return () => {
      this.subscribers.delete(callback);
    };
  }

  async *streamHistory(): AsyncGenerator<AgentStreamEvent> {
    await this.requestEntryCapture("history");
    yield* streamPiHistory(
      PI_PROVIDER,
      await (await this.requireRuntimeSession()).getMessages(),
      this.capturedUserEntries,
    );
  }

  async getRuntimeInfo(): Promise<AgentRuntimeInfo> {
    await this.refreshState();
    return {
      provider: PI_PROVIDER,
      sessionId: this.state.sessionId,
      model: modelToId(this.state.model),
      thinkingOptionId: resolveThinkingOptionId(
        this.lastKnownThinkingOptionId,
        this.state.thinkingLevel,
      ),
      modeId: null,
    };
  }

  async getAvailableModes(): Promise<AgentMode[]> {
    return [];
  }

  async getCurrentMode(): Promise<string | null> {
    return null;
  }

  async setMode(modeId: string): Promise<void> {
    void modeId;
    throw new Error("Pi does not expose selectable modes");
  }

  getPendingPermissions(): AgentPermissionRequest[] {
    return [...this.pendingExtensionUiRequests.values()];
  }

  async respondToPermission(requestId: string, response: AgentPermissionResponse): Promise<void> {
    const request = this.pendingExtensionUiRequests.get(requestId);
    if (!request) {
      throw new Error(`No pending permission request with id '${requestId}'`);
    }
    this.pendingExtensionUiRequests.delete(requestId);

    if (isCombinedAskUserPermission(request)) {
      const combined = buildCombinedAskUserSelectionResponse(request, response);
      this.pendingCombinedAskUserResponse = combined.pendingResponse;
      this.runtimeSession.respondToExtensionUiRequest(requestId, combined.uiResponse);
    } else {
      this.runtimeSession.respondToExtensionUiRequest(
        requestId,
        buildExtensionUiResponse(request, response),
      );
    }
    this.emit({
      type: "permission_resolved",
      provider: PI_PROVIDER,
      requestId,
      resolution: response,
      turnId: this.currentTurnIdForEvent(),
    });
  }

  describePersistence(): AgentPersistenceHandle | null {
    return {
      provider: PI_PROVIDER,
      sessionId: this.state.sessionId,
      nativeHandle: this.state.sessionFile,
      metadata: {
        cwd: this.config.cwd,
        ...(this.config.model ? { model: this.config.model } : {}),
        ...(this.config.thinkingOptionId ? { thinkingOptionId: this.config.thinkingOptionId } : {}),
      },
    };
  }

  async interrupt(): Promise<void> {
    if (this.dormant) {
      return;
    }
    await this.runtimeSession.abort();
  }

  async revertConversation(input: { messageId: string }): Promise<void> {
    if (this.activeTurnId) {
      throw new Error("Cannot rewind the Pi conversation while a Pi turn is active");
    }
    await this.refreshState().catch(() => undefined);
    await this.requestEntryCapture("rewind");
    const targetEntry = this.capturedUserEntriesById.get(input.messageId);
    if (!targetEntry) {
      throw new Error(`Pi rewind target ${input.messageId} was not found in captured tree entries`);
    }
    await revertPiConversation({
      messageId: input.messageId,
      navigator: {
        navigateTree: (treeEntryId) => this.runPiTreeExtensionCommand(treeEntryId),
      },
    });
    // Pi keeps all tree nodes, so selecting the previous leaf later reverses this rewind.
    this.currentLeafOverrideId = targetEntry.parentId;
    this.activeToolCalls.clear();
  }

  private async runPiTreeExtensionCommand(targetId: string): Promise<unknown> {
    const requestId = randomUUID();
    const resultPromise = this.waitForExtensionResult(requestId);
    const payload = Buffer.from(JSON.stringify({ targetId, requestId })).toString("base64url");
    await this.withRuntimeSession((session) =>
      session.prompt(`/${PASEO_PI_TREE_EXTENSION_COMMAND} ${payload}`),
    );
    return await resultPromise;
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.clearIdleTimer();
    this.runtimeEventUnsubscribe?.();
    this.runtimeEventUnsubscribe = null;
    try {
      await this.runtimeSession.close();
    } finally {
      this.rejectAllExtensionResults(new Error("Pi session closed"));
      this.cleanup?.();
    }
  }

  async listCommands(): Promise<AgentSlashCommand[]> {
    let commands: PiRpcSlashCommand[];
    try {
      commands = await this.withRuntimeSession((session) => session.getCommands());
      this.cachedSlashCommands = commands;
    } catch (error) {
      // A pushed available_commands_update cache beats failing the whole listing.
      if (!this.cachedSlashCommands) {
        throw error;
      }
      commands = this.cachedSlashCommands;
    }
    const mappedCommands = new Map<string, AgentSlashCommand>(
      PI_HANDLED_BUILTIN_SLASH_COMMANDS.map((command) => [command.name, { ...command }]),
    );
    for (const command of commands) {
      const knownCommand = mappedCommands.get(command.name);
      for (const entry of buildPiSlashCommandEntries(command, knownCommand)) {
        mappedCommands.set(entry.name, entry);
      }
    }
    return [...mappedCommands.values()];
  }

  tryHandleOutOfBand(
    prompt: AgentPromptInput,
  ): { run(ctx: { emit: (event: AgentStreamEvent) => void }): Promise<void> } | null {
    if (typeof prompt !== "string") {
      return null;
    }
    const parsed = this.parseSlashCommandInput(prompt);
    if (!parsed) {
      return null;
    }
    const commandName = parsed.commandName.toLowerCase();
    if (commandName === "compact") {
      return {
        run: async ({ emit }) => {
          await this.executeCompactCommand(parsed.args, emit);
        },
      };
    }
    if (commandName === "autocompact") {
      return {
        run: async ({ emit }) => {
          await this.executeAutoCompactCommand(parsed.args, emit);
        },
      };
    }
    if (this.activeTurnId === null) {
      return null;
    }
    const slashPrompt = prompt.trim();
    return {
      run: async () => {
        await this.withRuntimeSession((session) => session.prompt(slashPrompt));
      },
    };
  }

  async setModel(modelId: string | null): Promise<void> {
    const parsedReference = parseModelReference(modelId);
    if (!parsedReference) {
      return;
    }
    const provider = parsedReference.provider;
    if (!provider) {
      throw new Error(`Pi model id must include a provider: ${modelId}`);
    }

    const model = await this.withRuntimeSession((session) =>
      session.setModel(provider, parsedReference.id),
    );
    this.state = {
      ...this.state,
      model,
    };
    this.config.model = `${model.provider}/${model.id}`;
  }

  async setThinkingOption(thinkingOptionId: string | null): Promise<void> {
    const thinkingLevel = normalizePiThinkingOption(thinkingOptionId) ?? DEFAULT_PI_THINKING_LEVEL;
    await this.withRuntimeSession((session) => session.setThinkingLevel(thinkingLevel));
    this.lastKnownThinkingOptionId = thinkingLevel;
    this.config.thinkingOptionId = thinkingLevel;
    this.state = {
      ...this.state,
      thinkingLevel,
    };
  }

  private emit(event: AgentStreamEvent): void {
    for (const subscriber of this.subscribers) {
      subscriber(event);
    }
  }

  private currentTurnIdForEvent(): string | undefined {
    return this.activeTurnId ?? undefined;
  }

  private parseSlashCommandInput(text: string): PiSlashCommandInvocation | null {
    const trimmed = text.trim();
    if (!trimmed.startsWith("/") || trimmed.length <= 1) {
      return null;
    }
    const withoutPrefix = trimmed.slice(1);
    const firstWhitespaceIdx = withoutPrefix.search(/\s/);
    const commandName =
      firstWhitespaceIdx === -1 ? withoutPrefix : withoutPrefix.slice(0, firstWhitespaceIdx);
    if (!commandName || commandName.includes("/")) {
      return null;
    }
    const rawArgs =
      firstWhitespaceIdx === -1 ? "" : withoutPrefix.slice(firstWhitespaceIdx + 1).trim();
    return rawArgs.length > 0 ? { commandName, args: rawArgs } : { commandName };
  }

  private async executeCompactCommand(
    customInstructions: string | undefined,
    emit: (event: AgentStreamEvent) => void,
  ): Promise<void> {
    if (this.outOfBandCompactionEmit) {
      throw new Error("A Pi compact command is already running");
    }
    this.outOfBandCompactionEmit = emit;
    this.outOfBandCompactionStarted = false;
    this.outOfBandCompactionCompleted = false;
    try {
      await this.withRuntimeSession((session) => session.compact(customInstructions));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (
        this.outOfBandCompactionEmit === emit &&
        this.outOfBandCompactionStarted &&
        !this.outOfBandCompactionCompleted
      ) {
        this.emitCompactionTimeline({
          turnId: undefined,
          item: {
            type: "compaction",
            status: "completed",
            trigger: "manual",
          },
        });
      }
      emit({
        type: "timeline",
        provider: PI_PROVIDER,
        item: {
          type: "assistant_message",
          text: `[Error] Failed to compact context: ${message}`,
        },
      });
    } finally {
      if (this.outOfBandCompactionEmit === emit && !this.outOfBandCompactionStarted) {
        this.outOfBandCompactionEmit = null;
        this.outOfBandCompactionStarted = false;
        this.outOfBandCompactionCompleted = false;
      }
    }
  }

  private async executeAutoCompactCommand(
    mode: string | undefined,
    emit: (event: AgentStreamEvent) => void,
  ): Promise<void> {
    let enabled = parseAutoCompactMode(mode);
    if (enabled === "unknown") {
      emit({
        type: "timeline",
        provider: PI_PROVIDER,
        item: {
          type: "assistant_message",
          text: "[Error] Usage: /autocompact [on|off|toggle]",
        },
      });
      return;
    }
    if (enabled === "toggle") {
      const state = await this.withRuntimeSession((session) => session.getState());
      if (typeof state.autoCompactionEnabled !== "boolean") {
        emit({
          type: "timeline",
          provider: PI_PROVIDER,
          item: {
            type: "assistant_message",
            text: "[Error] Auto-compaction state is unavailable. Use /autocompact on or /autocompact off.",
          },
        });
        return;
      }
      enabled = !state.autoCompactionEnabled;
    }

    try {
      await this.withRuntimeSession((session) => session.setAutoCompaction(enabled));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      emit({
        type: "timeline",
        provider: PI_PROVIDER,
        item: {
          type: "assistant_message",
          text: `[Error] Failed to set auto-compaction: ${message}`,
        },
      });
      return;
    }
    this.state = {
      ...this.state,
      autoCompactionEnabled: enabled,
    };
    emit({
      type: "timeline",
      provider: PI_PROVIDER,
      item: {
        type: "assistant_message",
        text: `Auto-compaction ${enabled ? "enabled" : "disabled"}.`,
      },
    });
  }

  private async requestEntryCapture(reason: string): Promise<void> {
    const requestId = randomUUID();
    const resultPromise = this.waitForExtensionResult(requestId);
    const payload = Buffer.from(JSON.stringify({ requestId, reason })).toString("base64url");
    await this.withRuntimeSession((session) =>
      session.prompt(`/${PASEO_PI_CAPTURE_EXTENSION_COMMAND} ${payload}`),
    );
    await resultPromise;
  }

  private waitForExtensionResult(requestId: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingExtensionResults.delete(requestId);
        reject(new Error(`Pi extension result timed out for request ${requestId}`));
      }, this.extensionTimeoutMs);
      this.pendingExtensionResults.set(requestId, { resolve, reject, timer });
    });
  }

  private resolveExtensionResult(requestId: string, result: unknown): void {
    const pending = this.pendingExtensionResults.get(requestId);
    if (!pending) {
      return;
    }
    clearTimeout(pending.timer);
    this.pendingExtensionResults.delete(requestId);
    pending.resolve(result);
  }

  private rejectExtensionResult(requestId: string, error: Error): void {
    const pending = this.pendingExtensionResults.get(requestId);
    if (!pending) {
      return;
    }
    clearTimeout(pending.timer);
    this.pendingExtensionResults.delete(requestId);
    pending.reject(error);
  }

  private rejectAllExtensionResults(error: Error): void {
    for (const requestId of this.pendingExtensionResults.keys()) {
      this.rejectExtensionResult(requestId, error);
    }
  }

  private recordCapturedUserEntries(entries: PiCapturedEntry[]): void {
    const previouslySeenEntryIds = new Set(this.seenUserEntryIds);
    this.capturedUserEntries.splice(0, this.capturedUserEntries.length, ...entries);
    this.capturedUserEntriesById.clear();
    for (const entry of entries) {
      this.capturedUserEntriesById.set(entry.id, entry);
    }
    this.flushPendingUserMessages(previouslySeenEntryIds);
    for (const entry of entries) {
      this.seenUserEntryIds.add(entry.id);
    }
  }

  private flushPendingUserMessages(previouslySeenEntryIds: Set<string>): void {
    for (let index = 0; index < this.pendingUserMessages.length; index += 1) {
      const pending = this.pendingUserMessages[index]!;
      const entry = this.capturedUserEntries.find(
        (candidate) => !previouslySeenEntryIds.has(candidate.id),
      );
      if (!entry) {
        continue;
      }
      previouslySeenEntryIds.add(entry.id);
      this.pendingUserMessages.splice(index, 1);
      index -= 1;
      this.emit({
        type: "timeline",
        provider: PI_PROVIDER,
        turnId: pending.turnId,
        item: {
          type: "user_message",
          text: pending.text,
          messageId: entry.id,
        },
      });
    }
  }

  private handleEntryCaptureMarker(message: string): boolean {
    const payload = parseExtensionMarkerPayload(message, PASEO_PI_ENTRY_CAPTURE_MARKER);
    if (!payload) {
      return false;
    }
    const entries = parseCapturedEntries(payload.entries);
    this.recordCapturedUserEntries(entries);
    if (typeof payload.requestId === "string") {
      this.resolveExtensionResult(payload.requestId, entries);
    }
    return true;
  }

  private handleCommandResultMarker(message: string): boolean {
    const payload = parseExtensionMarkerPayload(message, PASEO_PI_COMMAND_RESULT_MARKER);
    if (!payload) {
      return false;
    }
    if (typeof payload.requestId !== "string") {
      return true;
    }
    if (payload.ok === true) {
      this.resolveExtensionResult(payload.requestId, payload.result);
      return true;
    }
    const error = typeof payload.error === "string" ? payload.error : "Pi extension command failed";
    this.rejectExtensionResult(payload.requestId, new Error(error));
    return true;
  }

  private handleExtensionUiRequest(
    event: Extract<PiRuntimeEvent, { type: "extension_ui_request" }>,
  ): void {
    const message = optionalString(event.message);
    if (event.method === "notify" && message) {
      if (this.handleEntryCaptureMarker(message) || this.handleCommandResultMarker(message)) {
        return;
      }
    }

    if (this.respondToCombinedAskUserFollowUp(event)) {
      return;
    }

    const shouldCombineOptionalComment =
      event.method === "select" &&
      this.activeAskUserDialog?.allowComment === true &&
      this.activeAskUserDialog.allowMultiple === false;
    const request = mapExtensionUiRequestToPermission(event, {
      combineOptionalComment: shouldCombineOptionalComment,
      allowFreeform: this.activeAskUserDialog?.allowFreeform,
    });
    if (!request) {
      return;
    }

    this.pendingExtensionUiRequests.set(request.id, request);
    this.emit({
      type: "permission_requested",
      provider: PI_PROVIDER,
      request,
      turnId: this.currentTurnIdForEvent(),
    });
  }

  private respondToCombinedAskUserFollowUp(
    event: Extract<PiRuntimeEvent, { type: "extension_ui_request" }>,
  ): boolean {
    const pending = this.pendingCombinedAskUserResponse;
    if (!pending || event.method !== "input") {
      return false;
    }

    const placeholder = optionalString(event.placeholder);
    if (pending.freeform !== null && !isOptionalInputPlaceholder(placeholder)) {
      this.pendingCombinedAskUserResponse = {
        ...pending,
        freeform: null,
      };
      this.runtimeSession.respondToExtensionUiRequest(event.id, { value: pending.freeform });
      return true;
    }

    if (isOptionalInputPlaceholder(placeholder)) {
      this.pendingCombinedAskUserResponse = null;
      this.runtimeSession.respondToExtensionUiRequest(event.id, { value: pending.comment });
      return true;
    }

    return false;
  }

  private handleRuntimeEvent(event: PiRuntimeEvent): void {
    this.scheduleIdleCheck();
    if (event.type === "extension_ui_request") {
      this.handleExtensionUiRequest(event);
      return;
    }
    if (event.type === "process_exit") {
      this.handleProcessExit(event.error);
      return;
    }
    this.handleSessionEvent(event);
  }

  private handleProcessExit(error: string): void {
    this.rejectAllExtensionResults(new Error(error));
    const turnId = this.activeTurnId;
    this.activeTurnId = null;
    // Mark the session dormant so the next request lazily respawns from the
    // session file instead of timing out against a dead process.
    if (!this.closed && !this.dormant && this.state.sessionFile && this.respawnRuntimeSessionFn) {
      this.enterDormantState({ closeRuntimeSession: true });
    }
    if (!turnId) {
      return;
    }
    this.emit({
      type: "turn_failed",
      provider: PI_PROVIDER,
      turnId,
      error,
    });
  }

  private handleSessionEvent(event: PiAgentSessionEvent): void {
    const turnId = this.currentTurnIdForEvent();

    switch (event.type) {
      case "agent_start":
        this.emit({
          type: "thread_started",
          provider: PI_PROVIDER,
          sessionId: this.state.sessionId,
        });
        return;
      case "turn_start":
        this.emit({
          type: "turn_started",
          provider: PI_PROVIDER,
          turnId,
        });
        return;
      case "message_start":
        return;
      case "message_end":
        this.handleMessageEnd(event, turnId);
        return;
      case "message_update":
        this.handleMessageUpdate(event, turnId);
        return;
      case "tool_execution_start": {
        const toolCall = parseToolArgs(event.toolName, event.args);
        this.activeToolCalls.set(event.toolCallId, toolCall);
        this.activeAskUserDialog = readActiveAskUserDialog(event.toolName, event.args);
        this.emitToolCallEvent(event.toolCallId, toolCall, "running", null, null);
        return;
      }
      case "tool_execution_update": {
        const toolCall = this.activeToolCalls.get(event.toolCallId);
        if (!toolCall) {
          return;
        }

        const partialResult = parseToolResult(event.partialResult);
        this.emitToolCallEvent(event.toolCallId, toolCall, "running", partialResult, null);
        return;
      }
      case "tool_execution_end":
        this.handleToolExecutionEnd(event, turnId);
        return;
      case "compaction_start":
      case "auto_compaction_start":
        this.emitCompactionBoundary(event, "loading", turnId);
        return;
      case "compaction_end":
      case "auto_compaction_end":
        this.emitCompactionBoundary(event, "completed", turnId);
        return;
      case "agent_end":
        this.completeTurn(turnId, event.messages ?? []);
        return;
      default:
        this.handleOmpSessionEvent(event, turnId);
        return;
    }
  }

  private emitCompactionBoundary(
    event: Extract<
      PiAgentSessionEvent,
      {
        type:
          | "compaction_start"
          | "auto_compaction_start"
          | "compaction_end"
          | "auto_compaction_end";
      }
    >,
    status: "loading" | "completed",
    turnId: string | undefined,
  ): void {
    // omp auto_compaction_* events default their reason to "threshold" and are
    // never manual; the wire compaction_* events keep their original reason.
    const reason = event.type.startsWith("auto_") ? (event.reason ?? "threshold") : event.reason;
    this.emitCompactionTimeline({
      turnId,
      item: {
        type: "compaction",
        status,
        trigger: reason === "manual" ? "manual" : "auto",
      },
    });
  }

  /** omp-specific session events; older pi builds simply never emit these. */
  private handleOmpSessionEvent(event: PiAgentSessionEvent, _turnId: string | undefined): void {
    switch (event.type) {
      case "irc_message":
        return;
      case "subagent_lifecycle":
        this.handleSubagentLifecycle(event.payload);
        return;
      case "subagent_progress":
        this.handleSubagentProgress(event.payload);
        return;
      case "subagent_event":
        // Only emitted at subscription level "events"; we subscribe at "progress".
        return;
      case "available_commands_update":
        this.cachedSlashCommands = event.commands;
        return;
      case "command_output": {
        const text = typeof event.text === "string" ? event.text : "";
        if (text.trim().length > 0) {
          this.emit({
            type: "timeline",
            provider: PI_PROVIDER,
            item: {
              type: "assistant_message",
              text: event.level === "error" && !text.startsWith("[Error]") ? `[Error] ${text}` : text,
            },
          });
        }
        return;
      }
      case "thinking_level_changed": {
        const thinkingLevel = normalizePiThinkingOption(event.thinkingLevel);
        if (thinkingLevel) {
          this.lastKnownThinkingOptionId = thinkingLevel;
          this.state = { ...this.state, thinkingLevel };
        }
        return;
      }
      case "prompt_result":
      case "todo_reminder":
        // Known omp frames with no Paseo surface (yet); consumed deliberately.
        return;
      default:
        return;
    }
  }

  private handleToolExecutionEnd(
    event: Extract<PiAgentSessionEvent, { type: "tool_execution_end" }>,
    turnId: string | undefined,
  ): void {
    const toolCall =
      this.activeToolCalls.get(event.toolCallId) ?? parseToolArgs(event.toolName, null);
    this.activeToolCalls.delete(event.toolCallId);

    if (event.toolName === "ask_user") {
      this.activeAskUserDialog = null;
      this.pendingCombinedAskUserResponse = null;
    }

    const result = parseToolResult(event.result);
    const error = event.isError ? event.result : null;
    const status = event.isError ? "failed" : "completed";
    this.emitToolCallEvent(event.toolCallId, toolCall, status, result, error);
    this.clearSubagentDisplayState(event.toolCallId);

    const todoItems = extractTodoTimelineItems(event.toolName, event.result);
    if (todoItems) {
      this.emit({
        type: "timeline",
        provider: PI_PROVIDER,
        turnId,
        item: { type: "todo", items: todoItems },
      });
    }
  }

  private handleSubagentLifecycle(payload: PiSubagentLifecyclePayload): void {
    const toolCallId = this.resolveSubagentToolCallId(payload.id, payload.parentToolCallId);
    if (!toolCallId) {
      return;
    }
    const state = this.subagentDisplayState(toolCallId);
    if (payload.agent && !state.subAgentType) {
      state.subAgentType = payload.agent;
    }
    if (payload.description && !state.description) {
      state.description = payload.description;
    }
    if (this.appendSubagentLogLine(state, payload.id, `[${payload.status}]`)) {
      this.emitSubagentToolCall(toolCallId, state);
    }
  }

  private handleSubagentProgress(payload: PiSubagentProgressPayload): void {
    const progress = payload.progress;
    if (!progress?.id) {
      return;
    }
    const toolCallId = this.resolveSubagentToolCallId(progress.id, payload.parentToolCallId);
    if (!toolCallId) {
      return;
    }
    const state = this.subagentDisplayState(toolCallId);
    if (payload.agent && !state.subAgentType) {
      state.subAgentType = payload.agent;
    }
    const description = progress.description ?? payload.task;
    if (description && !state.description) {
      state.description = description;
    }
    const line = progress.currentTool
      ? `[${progress.currentTool}]${progress.currentToolArgs ? ` ${progress.currentToolArgs}` : ""}`
      : (progress.lastIntent ?? null);
    if (line && this.appendSubagentLogLine(state, progress.id, line)) {
      this.emitSubagentToolCall(toolCallId, state);
    }
  }

  private subagentDisplayState(toolCallId: string): PiSubagentDisplayState {
    let state = this.subagentDisplayStates.get(toolCallId);
    if (!state) {
      state = { logLines: [], lastLineBySubagent: new Map() };
      this.subagentDisplayStates.set(toolCallId, state);
    }
    return state;
  }

  private resolveSubagentToolCallId(
    subagentId: string,
    parentToolCallId: string | undefined,
  ): string | null {
    if (parentToolCallId) {
      this.subagentToolCallIds.set(subagentId, parentToolCallId);
      return parentToolCallId;
    }
    const known = this.subagentToolCallIds.get(subagentId);
    if (known) {
      return known;
    }
    // Fallback: attribute to the most recently started task tool call.
    let fallback: string | null = null;
    for (const [toolCallId, toolCall] of this.activeToolCalls) {
      if (toolCall.kind === "task") {
        fallback = toolCallId;
      }
    }
    if (fallback) {
      this.subagentToolCallIds.set(subagentId, fallback);
    }
    return fallback;
  }

  private appendSubagentLogLine(
    state: PiSubagentDisplayState,
    subagentId: string,
    line: string,
  ): boolean {
    if (state.lastLineBySubagent.get(subagentId) === line) {
      return false;
    }
    state.lastLineBySubagent.set(subagentId, line);
    state.logLines.push(`${subagentId}: ${line}`);
    return true;
  }

  private emitSubagentToolCall(toolCallId: string, state: PiSubagentDisplayState): void {
    const tracked = this.activeToolCalls.get(toolCallId);
    this.emit({
      type: "timeline",
      provider: PI_PROVIDER,
      turnId: this.currentTurnIdForEvent(),
      item: {
        type: "tool_call",
        callId: toolCallId,
        name: tracked ? resolveToolCallName(tracked, null) : "task",
        status: "running",
        error: null,
        detail: {
          type: "sub_agent",
          ...(state.subAgentType ? { subAgentType: state.subAgentType } : {}),
          ...(state.description ? { description: state.description } : {}),
          log: state.logLines.join("\n"),
          actions: [],
        },
      },
    });
  }

  private clearSubagentDisplayState(toolCallId: string): void {
    if (!this.subagentDisplayStates.delete(toolCallId)) {
      return;
    }
    for (const [subagentId, mappedToolCallId] of this.subagentToolCallIds) {
      if (mappedToolCallId === toolCallId) {
        this.subagentToolCallIds.delete(subagentId);
      }
    }
  }

  private emitCompactionTimeline(input: {
    turnId: string | undefined;
    item: Extract<AgentStreamEvent, { type: "timeline" }>["item"];
  }): void {
    const emitOutOfBand = this.outOfBandCompactionEmit;
    if (emitOutOfBand && input.item.type === "compaction") {
      if (input.item.status === "loading") {
        this.outOfBandCompactionStarted = true;
      }
      if (input.item.status === "completed") {
        this.outOfBandCompactionCompleted = true;
      }
    }
    const event: AgentStreamEvent = {
      type: "timeline",
      provider: PI_PROVIDER,
      ...(emitOutOfBand ? {} : { turnId: input.turnId }),
      item: input.item,
    };
    if (emitOutOfBand) {
      emitOutOfBand(event);
      if (input.item.type === "compaction" && input.item.status === "completed") {
        this.outOfBandCompactionEmit = null;
        this.outOfBandCompactionStarted = false;
        this.outOfBandCompactionCompleted = false;
      }
      return;
    }
    this.emit(event);
  }

  private handleMessageUpdate(
    event: Extract<PiAgentSessionEvent, { type: "message_update" }>,
    turnId: string | undefined,
  ): void {
    if (event.message.role !== "assistant") {
      return;
    }
    if (event.assistantMessageEvent.type === "text_delta") {
      this.emit({
        type: "timeline",
        provider: PI_PROVIDER,
        turnId,
        item: {
          type: "assistant_message",
          text: event.assistantMessageEvent.delta ?? "",
        },
      });
      return;
    }
    if (event.assistantMessageEvent.type === "thinking_delta") {
      this.emit({
        type: "timeline",
        provider: PI_PROVIDER,
        turnId,
        item: {
          type: "reasoning",
          text: event.assistantMessageEvent.delta ?? "",
        },
      });
    }
  }

  private handleMessageEnd(
    event: Extract<PiAgentSessionEvent, { type: "message_end" }>,
    turnId: string | undefined,
  ): void {
    if (event.message.role === "custom") {
      const customType =
        "customType" in event.message ? optionalString(event.message.customType) : undefined;
      if (customType?.startsWith("irc:")) {
        this.completeTurn(turnId, []);
        return;
      }
      const text = getUserMessageText(event.message.content);
      if (text) {
        this.emit({
          type: "timeline",
          provider: PI_PROVIDER,
          turnId,
          item: { type: "assistant_message", text },
        });
      }
      this.completeTurn(turnId, []);
      return;
    }

    if (event.message.role !== "user") {
      return;
    }
    const text = getUserMessageText(event.message.content);
    if (!text) {
      return;
    }
    this.pendingUserMessages.push({ text, turnId });
    void this.requestEntryCapture("message_end").catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      this.emit({
        type: "turn_failed",
        provider: PI_PROVIDER,
        turnId,
        error: message,
      });
    });
  }

  private emitToolCallEvent(
    toolCallId: string,
    toolCall: PiTrackedToolCall,
    status: "running" | "completed" | "failed",
    result: PiToolResult,
    error: unknown,
  ): void {
    const turnId = this.currentTurnIdForEvent();
    const detail = mapToolDetail(toolCall, result);
    const baseItem = {
      type: "tool_call" as const,
      callId: toolCallId,
      name: resolveToolCallName(toolCall, result),
      detail,
    };
    const item =
      status === "failed" ? { ...baseItem, status, error } : { ...baseItem, status, error: null };
    this.emit({
      type: "timeline",
      provider: PI_PROVIDER,
      turnId,
      item,
    });
  }

  private completeTurn(turnId: string | undefined, messages: PiAgentMessage[]): void {
    this.activeTurnId = null;
    const errorMessage = latestPiErrorMessage(messages);
    if (typeof errorMessage === "string" && errorMessage.length > 0) {
      this.emit({
        type: "turn_failed",
        provider: PI_PROVIDER,
        turnId,
        error: errorMessage,
      });
      return;
    }
    this.emit({
      type: "turn_completed",
      provider: PI_PROVIDER,
      turnId,
    });
    void this.refreshAfterTurn(turnId);
  }

  private async refreshState(): Promise<void> {
    if (this.dormant) {
      return;
    }
    this.state = await this.runtimeSession.getState();
  }

  private async refreshAfterTurn(turnId: string | undefined): Promise<void> {
    await this.refreshState().catch(() => undefined);
    if (this.dormant) {
      return;
    }
    const usage = await this.runtimeSession
      .getSessionStats()
      .then(toAgentUsage)
      .catch(() => undefined);
    if (usage) {
      this.emit({
        type: "usage_updated",
        provider: PI_PROVIDER,
        turnId,
        usage,
      });
    }
  }
}

export class PiRpcAgentClient implements AgentClient {
  readonly provider = PI_PROVIDER;
  readonly capabilities = PI_CAPABILITIES;

  private readonly logger: Logger;
  private readonly runtimeSettings?: ProviderRuntimeSettings;
  private readonly providerParams: PiProviderParams;
  private readonly providerId: string;
  private readonly runtime: PiRuntime;

  constructor(options: PiRpcAgentClientOptions) {
    this.logger = options.logger;
    this.runtimeSettings = options.runtimeSettings;
    this.providerParams = PiProviderParamsSchema.parse(options.providerParams ?? {});
    this.providerId = options.providerId ?? PI_PROVIDER;
    this.runtime =
      options.runtime ??
      createRuntime(
        options.logger,
        options.runtimeSettings,
        options.commandsRpcType,
        options.managedProcesses,
        this.providerId,
      );
  }

  async createSession(
    config: AgentSessionConfig,
    launchContext?: AgentLaunchContext,
  ): Promise<AgentSession> {
    const mcpConfig = await this.prepareMcpConfig(config.cwd, config.mcpServers);
    const paseoExtension = createPiPaseoExtensionFile();
    let runtimeSession: PiRuntimeSession;
    try {
      runtimeSession = await this.runtime.startSession({
        cwd: config.cwd,
        model: config.model,
        thinkingOptionId:
          normalizePiThinkingOption(config.thinkingOptionId) ?? DEFAULT_PI_THINKING_LEVEL,
        systemPrompt: composeSystemPromptParts(
          config.systemPrompt,
          config.daemonAppendSystemPrompt,
        ),
        env: launchContext?.env,
        mcpConfigPath: mcpConfig?.path,
        extensionPaths: [paseoExtension.path],
      });
    } catch (error) {
      mcpConfig?.cleanup();
      paseoExtension.cleanup();
      throw error;
    }
    const respawnRuntimeSession = (input: PiRespawnInput) =>
      this.runtime.startSession({
        cwd: config.cwd,
        session: input.sessionFile,
        model: input.model,
        thinkingOptionId: normalizePiThinkingOption(input.thinkingOptionId) ?? undefined,
        systemPrompt: composeSystemPromptParts(
          config.systemPrompt,
          config.daemonAppendSystemPrompt,
        ),
        env: launchContext?.env,
        mcpConfigPath: mcpConfig?.path,
        extensionPaths: [paseoExtension.path],
      });
    try {
      return new PiRpcAgentSession({
        runtimeSession,
        config,
        initialState: await runtimeSession.getState(),
        capabilities: withPiMcpCapability(mcpConfig !== null),
        cleanup: combineCleanup([mcpConfig?.cleanup, paseoExtension.cleanup]),
        extensionTimeoutMs: this.providerParams.extensionTimeoutMs,
        idleShutdownMs: this.providerParams.idleShutdownMs,
        respawnRuntimeSession,
      });
    } catch (error) {
      await runtimeSession.close().catch(() => undefined);
      mcpConfig?.cleanup();
      paseoExtension.cleanup();
      throw error;
    }
  }

  async resumeSession(
    handle: AgentPersistenceHandle,
    overrides?: Partial<AgentSessionConfig>,
    _launchContext?: AgentLaunchContext,
  ): Promise<AgentSession> {
    const sessionFile = handle.nativeHandle;
    if (!sessionFile) {
      throw new Error("Pi resume requires a native session file handle");
    }

    const persistenceMetadata = parsePersistenceMetadata(handle.metadata);
    const resumeConfig = buildResumeConfig(persistenceMetadata, overrides);

    const mcpConfig = await this.prepareMcpConfig(resumeConfig.cwd, resumeConfig.config.mcpServers);
    const paseoExtension = createPiPaseoExtensionFile();
    let runtimeSession: PiRuntimeSession;
    try {
      runtimeSession = await this.runtime.startSession({
        cwd: resumeConfig.cwd,
        session: sessionFile,
        model: resumeConfig.model,
        thinkingOptionId: normalizePiThinkingOption(resumeConfig.thinkingOptionId) ?? undefined,
        systemPrompt: composeSystemPromptParts(
          resumeConfig.config.systemPrompt,
          resumeConfig.config.daemonAppendSystemPrompt,
        ),
        mcpConfigPath: mcpConfig?.path,
        extensionPaths: [paseoExtension.path],
      });
    } catch (error) {
      mcpConfig?.cleanup();
      paseoExtension.cleanup();
      throw error;
    }
    const respawnRuntimeSession = (input: PiRespawnInput) =>
      this.runtime.startSession({
        cwd: resumeConfig.cwd,
        session: input.sessionFile,
        model: input.model,
        thinkingOptionId: normalizePiThinkingOption(input.thinkingOptionId) ?? undefined,
        systemPrompt: composeSystemPromptParts(
          resumeConfig.config.systemPrompt,
          resumeConfig.config.daemonAppendSystemPrompt,
        ),
        mcpConfigPath: mcpConfig?.path,
        extensionPaths: [paseoExtension.path],
      });
    try {
      return new PiRpcAgentSession({
        runtimeSession,
        config: resumeConfig.config,
        initialState: await runtimeSession.getState(),
        capabilities: withPiMcpCapability(mcpConfig !== null),
        cleanup: combineCleanup([mcpConfig?.cleanup, paseoExtension.cleanup]),
        extensionTimeoutMs: this.providerParams.extensionTimeoutMs,
        idleShutdownMs: this.providerParams.idleShutdownMs,
        respawnRuntimeSession,
      });
    } catch (error) {
      await runtimeSession.close().catch(() => undefined);
      mcpConfig?.cleanup();
      paseoExtension.cleanup();
      throw error;
    }
  }

  async fetchCatalog(options: FetchCatalogOptions): Promise<ProviderCatalog> {
    const runtimeSession = await this.runtime.startSession({
      cwd: options.scope === "global" ? homedir() : options.cwd,
    });
    try {
      const models = transformPiModels(
        (await runtimeSession.getAvailableModels(PI_CATALOG_REQUEST_TIMEOUT_MS)).map(mapPiModel),
      );
      return { models, modes: [] };
    } finally {
      await runtimeSession.close();
    }
  }

  async listFeatures(_config: AgentSessionConfig): Promise<AgentFeature[]> {
    return [];
  }

  async listImportableSessions(
    options?: ListImportableSessionsOptions,
  ): Promise<ImportableProviderSession[]> {
    return await listPiImportableSessions({
      ...options,
      sessionDir: this.providerParams.sessionDir,
      runtimeSettings: this.runtimeSettings,
    });
  }

  async importSession(input: ImportProviderSessionInput, context: ImportProviderSessionContext) {
    const importConfig = await readPiImportSessionConfig(input.providerHandleId);
    return importSessionFromPersistence({
      provider: PI_PROVIDER,
      request: input,
      context,
      resumeSession: this.resumeSession.bind(this),
      config: importConfig,
    });
  }

  async isAvailable(): Promise<boolean> {
    try {
      const launch = await this.resolvePiLaunch();
      const availability = await checkProviderLaunchAvailable(launch);
      return availability.available;
    } catch {
      return false;
    }
  }

  async getDiagnostic(): Promise<{ diagnostic: string }> {
    try {
      const launch = await this.resolvePiLaunch();
      const availability = await checkProviderLaunchAvailable(launch);
      const authConfigPath = join(homedir(), ".pi", "agent", "auth.json");

      return {
        diagnostic: formatProviderDiagnostic("Pi", [
          ...(await buildCommandResolutionDiagnosticRows(launch, {
            knownBinaryNames: [launch.command],
          })),
          ...(await buildBinaryDiagnosticRows(launch, availability)),
          {
            label: "Auth config (~/.pi/agent/auth.json)",
            value: existsSync(authConfigPath) ? "found" : "not found",
          },
        ]),
      };
    } catch (error) {
      this.logger.debug({ err: error }, "Pi diagnostic lookup failed");
      return {
        diagnostic: formatProviderDiagnosticError("Pi", error),
      };
    }
  }

  private async prepareMcpConfig(
    cwd: string,
    servers: Record<string, McpServerConfig> | undefined,
  ): Promise<PiMcpConfigFile | null> {
    if (!servers || Object.keys(servers).length === 0) {
      return null;
    }
    if (!(await this.detectMcpAdapter(cwd))) {
      return null;
    }
    return createPiMcpConfigFile(servers);
  }

  private async detectMcpAdapter(cwd: string): Promise<boolean> {
    const runtimeSession = await this.runtime.startSession({ cwd }).catch((error) => {
      this.logger.debug({ err: error, cwd }, "Pi MCP adapter probe failed to start");
      return null;
    });
    if (!runtimeSession) {
      return false;
    }
    try {
      return (await runtimeSession.getCommands()).some(isPiMcpAdapterCommand);
    } catch (error) {
      this.logger.debug({ err: error, cwd }, "Pi MCP adapter probe failed");
      return false;
    } finally {
      await runtimeSession.close().catch(() => undefined);
    }
  }

  private async resolvePiLaunch(): Promise<ResolvedProviderLaunch> {
    return resolveProviderLaunch({
      commandConfig: this.runtimeSettings?.command,
      defaultBinary: PI_BINARY_COMMAND,
    });
  }
}
