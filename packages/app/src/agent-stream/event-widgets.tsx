import { BriefcaseBusiness, MessageSquare } from "lucide-react-native";
import { memo, useCallback, useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { ExpandableBadge } from "@/components/message";
import { MAX_CONTENT_WIDTH } from "@/constants/layout";
import type { Theme } from "@/styles/theme";
import type { ToolCallDetail } from "@getpaseo/protocol/agent-types";

const ThemedMessageSquare = withUnistyles(MessageSquare);

const accentColorMapping = (theme: Theme) => ({ color: theme.colors.accent });

interface InlineEventMessageProps {
  label: string;
  text: string;
  tone?: "default" | "accent";
  testID?: string;
}

interface JobSummary {
  id: string;
  status: string;
  summary?: string;
}

export interface JobWidgetModel {
  watchedIds: string[];
  completed: JobSummary[];
  running: JobSummary[];
  failed: JobSummary[];
}

function collectJobWidgetIds(model: JobWidgetModel): string[] {
  if (model.watchedIds.length > 0) {
    return model.watchedIds;
  }
  return [...model.completed, ...model.running, ...model.failed].map((job) => job.id);
}

export function getJobWidgetIdentity(model: JobWidgetModel): string {
  const uniqueIds = Array.from(new Set(collectJobWidgetIds(model)));
  uniqueIds.sort();
  return uniqueIds.join("\u0000");
}

export function getLatestJobWidgetItemIds(
  entries: Array<{ itemId: string; model: JobWidgetModel }>,
): Set<string> {
  const latestItemIdByIdentity = new Map<string, string>();
  for (const entry of entries) {
    latestItemIdByIdentity.set(getJobWidgetIdentity(entry.model), entry.itemId);
  }
  return new Set(latestItemIdByIdentity.values());
}

export interface IrcWidgetModel {
  label: string;
  text: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function readTextContent(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (!isRecord(value)) {
    return undefined;
  }
  const directText = readString(value.text) ?? readString(value.output);
  if (directText) {
    return directText;
  }
  if (!Array.isArray(value.content)) {
    return undefined;
  }
  const textParts = value.content
    .filter(isRecord)
    .map((entry) => readString(entry.text))
    .filter((entry): entry is string => Boolean(entry));
  return textParts.length > 0 ? textParts.join("\n") : undefined;
}

function readJsonText(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value === "string") {
    return value.trim().length > 0 ? value.trim() : undefined;
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function appendDetailText(text: string, detail: string | undefined): string {
  return detail ? `${text}\n${detail}` : text;
}

function readOutputSummary(text: string | undefined): string | undefined {
  if (!text) {
    return undefined;
  }
  const outputMatch = text.match(/<output>\s*([\s\S]*?)\s*<\/output>/);
  if (!outputMatch?.[1]) {
    return text
      .split("\n")
      .find((line) => line.trim().length > 0)
      ?.trim();
  }
  try {
    const parsed: unknown = JSON.parse(outputMatch[1]);
    if (isRecord(parsed)) {
      return readString(parsed.summary) ?? readString(parsed.overall_judgment);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function readWatchedJobIds(input: unknown): string[] {
  if (!isRecord(input) || !Array.isArray(input.poll)) {
    return [];
  }
  return input.poll.filter(
    (entry): entry is string => typeof entry === "string" && entry.length > 0,
  );
}

function readJobSummaries(output: unknown): JobSummary[] {
  if (!isRecord(output) || !isRecord(output.details) || !Array.isArray(output.details.jobs)) {
    return [];
  }
  return output.details.jobs.filter(isRecord).map((job) => {
    const id = readString(job.id) ?? "job";
    const status = readString(job.status) ?? "unknown";
    return {
      id,
      status,
      summary: readOutputSummary(readString(job.resultText)),
    };
  });
}

export function buildJobWidgetModel(detail: ToolCallDetail | undefined): JobWidgetModel | null {
  if (detail?.type !== "unknown") {
    return null;
  }
  const watchedIds = readWatchedJobIds(detail.input);
  const summaries = readJobSummaries(detail.output);
  if (watchedIds.length === 0 && summaries.length === 0) {
    return null;
  }
  return {
    watchedIds,
    completed: summaries.filter((job) => job.status === "completed"),
    running: summaries.filter((job) => job.status === "running"),
    failed: summaries.filter((job) => job.status === "failed"),
  };
}

function parseIrcTranscript(text: string): IrcWidgetModel | null {
  const lines = text.replace(/<\/?irc>/gi, "\n").split("\n");
  const lineIndex = lines.findIndex((entry) => {
    const trimmed = entry.trim();
    return (
      trimmed.startsWith("[IRC]") || trimmed.startsWith("Incoming IRC message from agent ")
    );
  });
  if (lineIndex === -1) {
    return null;
  }

  const ircLine = lines[lineIndex]?.trim() ?? "";
  const arrowMatch = ircLine.match(/^\[IRC\]\s+(.+?)\s+->\s+(.+?):\s*(.*)$/);
  const fromMatch = ircLine.match(/^\[IRC\]\s+from\s+(.+?):\s*(.*)$/);
  const incomingMatch = ircLine.match(/^Incoming IRC message from agent\s+(.+?):\s*(.*)$/);
  let message = ircLine.replace(/^\[IRC\]\s*/, "");
  if (arrowMatch) {
    message = `${arrowMatch[1]} → ${arrowMatch[2]}: ${arrowMatch[3]}`;
  } else if (fromMatch) {
    message = `${fromMatch[1]}${fromMatch[2].length > 0 ? `: ${fromMatch[2]}` : ":"}`;
  } else if (incomingMatch) {
    message = `${incomingMatch[1]}${incomingMatch[2].length > 0 ? `: ${incomingMatch[2]}` : ":"}`;
  }
  const detail = lines
    .slice(lineIndex + 1)
    .map((entry) => entry.trimEnd())
    .filter((entry) => entry.trim() !== "</irc>" && entry.trim() !== "<irc>")
    .join("\n")
    .trim();
  return { label: "IRC", text: appendDetailText(message, detail) };
}

export function buildIrcWidgetModel(
  detail: ToolCallDetail | undefined,
  error?: unknown,
): IrcWidgetModel | null {
  const errorText = readJsonText(error);
  if (detail?.type === "plain_text") {
    const label = readString(detail.label) ?? "IRC";
    const text = readString(detail.text) ?? label;
    return {
      label: "IRC",
      text: appendDetailText(text === label ? label : `${label}\n${text}`, errorText),
    };
  }
  if (detail?.type !== "unknown") {
    return null;
  }
  const outputText = readTextContent(detail.output);
  if (outputText) {
    const transcript = parseIrcTranscript(outputText);
    if (transcript) {
      return { ...transcript, text: appendDetailText(transcript.text, errorText) };
    }
  }
  if (isRecord(detail.input)) {
    const op = readString(detail.input.op) ?? "event";
    const to = readString(detail.input.to);
    const message = readString(detail.input.message);
    const text = [op, to ? `→ ${to}` : null, message ? `: ${message}` : null]
      .filter((entry): entry is string => Boolean(entry))
      .join(" ");
    return {
      label: "IRC",
      text: appendDetailText(text, errorText),
    };
  }
  return errorText ? { label: "IRC", text: errorText } : null;
}

function InlineEventMessage({ label, text, tone = "default", testID }: InlineEventMessageProps) {
  const labelStyle = useMemo(
    () => [styles.inlineLabel, tone === "accent" && styles.inlineLabelAccent],
    [tone],
  );
  const iconNode = <ThemedMessageSquare size={13} uniProps={accentColorMapping} />;
  return (
    <View style={styles.inlineOuter} testID={testID}>
      <View style={styles.inlineContent}>
        <View style={styles.inlineIcon}>{iconNode}</View>
        <Text style={labelStyle}>[{label}]</Text>
        <Text style={styles.inlineText}>{text}</Text>
      </View>
    </View>
  );
}

export const IrcEventMessage = memo(function IrcEventMessage({ model }: { model: IrcWidgetModel }) {
  return (
    <InlineEventMessage
      label={model.label}
      text={model.text}
      tone="accent"
      testID="irc-event-message"
    />
  );
});

function JobSummaryRow({ job }: { job: JobSummary }) {
  return (
    <View style={styles.jobRow}>
      <Text style={styles.jobId}>{job.id}</Text>
      <Text style={styles.jobStatus}>{job.status}</Text>
      {job.summary ? <Text style={styles.jobSummary}>{job.summary}</Text> : null}
    </View>
  );
}

export const JobToolCallCard = memo(function JobToolCallCard({ model }: { model: JobWidgetModel }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const total = model.completed.length + model.running.length + model.failed.length;
  const watchedFallback = useMemo(
    () => (total === 0 ? model.watchedIds.map((id) => ({ id, status: "watching" })) : []),
    [model.watchedIds, total],
  );
  const secondaryLabel =
    total === 0 && watchedFallback.length > 0
      ? `${watchedFallback.length} watching`
      : `${model.completed.length} completed · ${model.running.length} running${
          model.failed.length > 0 ? ` · ${model.failed.length} failed` : ""
        }`;
  const handleToggle = useCallback(() => setIsExpanded((current) => !current), []);
  const renderDetails = useCallback(
    () => (
      <ScrollView style={styles.jobList} nestedScrollEnabled showsVerticalScrollIndicator={false}>
        {model.completed.map((job) => (
          <JobSummaryRow key={`completed:${job.id}`} job={job} />
        ))}
        {model.running.map((job) => (
          <JobSummaryRow key={`running:${job.id}`} job={job} />
        ))}
        {model.failed.map((job) => (
          <JobSummaryRow key={`failed:${job.id}`} job={job} />
        ))}
        {watchedFallback.map((job) => (
          <JobSummaryRow key={`watched:${job.id}`} job={job} />
        ))}
      </ScrollView>
    ),
    [model.completed, model.failed, model.running, watchedFallback],
  );
  return (
    <ExpandableBadge
      testID="job-tool-call-card"
      label="Subagents"
      secondaryLabel={secondaryLabel}
      icon={BriefcaseBusiness}
      isExpanded={isExpanded}
      onToggle={handleToggle}
      renderDetails={renderDetails}
    />
  );
});

const styles = StyleSheet.create((theme) => ({
  inlineOuter: {
    width: "100%",
    alignItems: "center",
    paddingHorizontal: theme.spacing[4],
    marginBottom: theme.spacing[1],
  },
  inlineContent: {
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[2],
    paddingVertical: theme.spacing[1],
  },
  inlineIcon: {
    height: 20,
    justifyContent: "center",
  },
  inlineLabel: {
    color: theme.colors.foregroundMuted,
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.xs,
    lineHeight: 20,
  },
  inlineLabelAccent: {
    color: theme.colors.accent,
  },
  inlineText: {
    flex: 1,
    color: theme.colors.foregroundMuted,
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.sm,
    lineHeight: 20,
  },
  jobList: {
    maxHeight: 220,
  },
  jobRow: {
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    borderTopWidth: theme.borderWidth[1],
    borderTopColor: theme.colors.border,
  },
  jobId: {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.sm,
  },
  jobStatus: {
    marginTop: theme.spacing[1],
    color: theme.colors.foregroundMuted,
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.xs,
  },
  jobSummary: {
    marginTop: theme.spacing[1],
    color: theme.colors.foregroundMuted,
    fontFamily: theme.fontFamily.ui,
    fontSize: theme.fontSize.sm,
    lineHeight: 20,
  },
}));
