import type { ComponentType } from "react";
import type { ToolCallDetail } from "@getpaseo/protocol/agent-types";
import type { ToolCallDisplayInput } from "@/utils/tool-call-display";
import { buildToolCallDisplayModel } from "@/utils/tool-call-display";
import { extractToolCallFilePath } from "@/utils/extract-tool-call-file-path";
import {
  hasMeaningfulToolCallDetail,
  isPendingToolCallDetail,
} from "@/utils/tool-call-detail-state";

type ToolCallStatus = "executing" | "running" | "completed" | "failed" | "canceled";
export type ToolCallPresentationIcon = ComponentType<{ size?: number; color?: string }>;

interface BuildToolCallPresentationInput {
  toolName: string;
  status: ToolCallStatus;
  error: unknown;
  detail?: ToolCallDetail;
  cwd?: string;
  metadata?: Record<string, unknown>;
  resolveIcon: ToolCallIconResolver;
}

export interface ToolCallPresentation {
  displayName: string;
  summary?: string;
  errorText?: string;
  icon: ToolCallPresentationIcon;
  isLoadingDetails: boolean;
  hasDetails: boolean;
  canOpenDetails: boolean;
  openFilePath: string | null;
  shouldExpandInlineDetails: boolean;
  isPlan: boolean;
}

export type ToolCallIconResolver = (
  toolName: string,
  detail: ToolCallDetail | undefined,
) => ToolCallPresentationIcon;

function displayStatus(status: ToolCallStatus): ToolCallDisplayInput["status"] {
  return status === "executing" ? "running" : status;
}

function displayDetail(detail: ToolCallDetail | undefined): ToolCallDetail {
  return detail ?? { type: "unknown", input: null, output: null };
}

const READ_ONLY_TOOL_NAMES: Record<string, true> = {
  read: true,
  read_file: true,
  search: true,
  grep: true,
  glob: true,
  fetch: true,
  web_search: true,
  ast_grep: true,
  lsp: true,
  mcp__circle_search: true,
  mcp__circle_graph: true,
  mcp__circle_query: true,
  mcp__circle_snippet: true,
  mcp__circle_trace: true,
  mcp__circle_schema: true,
  mcp__circle_status: true,
  mcp__circle_list: true,
  mcp__circle_architecture: true,
  mcp__circle_changes: true,
};

const MUTATING_TOOL_NAMES: Record<string, true> = {
  edit: true,
  write: true,
  apply_patch: true,
  ast_edit: true,
  bash: true,
  shell: true,
  exec: true,
  exec_command: true,
  terminal: true,
  eval: true,
  debug: true,
  task: true,
  manage_skill: true,
  resolve: true,
  mcp__circle_skill_put: true,
  mcp__circle_skill_delete: true,
  mcp__circle_index: true,
  mcp__circle_delete: true,
  mcp__circle_adr: true,
  mcp__circle_trace_ingest: true,
};

const READ_ONLY_DETAIL_TYPES: Record<string, true> = {
  read: true,
  search: true,
  fetch: true,
};

const MUTATING_DETAIL_TYPES: Record<string, true> = {
  edit: true,
  write: true,
  shell: true,
  worktree_setup: true,
  sub_agent: true,
};

const MUTATING_OPERATION_BY_TOOL_NAME: Record<string, string> = {
  job: "cancel",
  irc: "send",
};

const COLLAPSED_OPERATION_BY_TOOL_NAME: Record<string, string> = {
  todo: "done",
};

function readInputOperation(detail: ToolCallDetail | undefined): string | undefined {
  if (detail?.type !== "unknown" || typeof detail.input !== "object" || detail.input === null) {
    return undefined;
  }
  const operation = (detail.input as Record<string, unknown>).op;
  return typeof operation === "string" ? operation.trim().toLowerCase() : undefined;
}

function shouldExpandInlineDetails(input: BuildToolCallPresentationInput): boolean {
  if (input.status === "failed" || input.error) {
    return true;
  }
  const detailType = input.detail?.type;
  if (detailType && READ_ONLY_DETAIL_TYPES[detailType]) {
    return false;
  }
  if (detailType && MUTATING_DETAIL_TYPES[detailType]) {
    return true;
  }

  const toolName = input.toolName.trim().toLowerCase();
  const collapsedOperation = COLLAPSED_OPERATION_BY_TOOL_NAME[toolName];
  if (collapsedOperation && readInputOperation(input.detail) === collapsedOperation) {
    return false;
  }
  const mutatingOperation = MUTATING_OPERATION_BY_TOOL_NAME[toolName];
  if (mutatingOperation) {
    return readInputOperation(input.detail) === mutatingOperation;
  }
  if (MUTATING_TOOL_NAMES[toolName]) {
    return true;
  }
  if (READ_ONLY_TOOL_NAMES[toolName] || toolName.startsWith("mcp__circle_")) {
    return false;
  }
  return true;
}

export function buildToolCallPresentation(
  input: BuildToolCallPresentationInput,
): ToolCallPresentation {
  const detailForDisplay = displayDetail(input.detail);
  const displayModel = buildToolCallDisplayModel({
    name: input.toolName,
    status: displayStatus(input.status),
    error: input.error ?? null,
    detail: detailForDisplay,
    metadata: input.metadata,
    cwd: input.cwd,
  });
  const isLoadingDetails = isPendingToolCallDetail({
    detail: input.detail,
    status: input.status,
    error: input.error,
  });
  const hasDetails = Boolean(input.error) || hasMeaningfulToolCallDetail(input.detail);

  return {
    displayName: displayModel.displayName,
    summary: displayModel.summary,
    errorText: displayModel.errorText,
    icon: input.resolveIcon(input.toolName, input.detail),
    isLoadingDetails,
    hasDetails,
    canOpenDetails: hasDetails || isLoadingDetails,
    openFilePath: extractToolCallFilePath(input.detail),
    isPlan: input.detail?.type === "plan",
    shouldExpandInlineDetails: shouldExpandInlineDetails(input),
  };
}
