import { describe, expect, it, vi } from "vitest";
vi.mock("@/constants/layout", () => ({
  MAX_CONTENT_WIDTH: 820,
}));
vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  ScrollView: () => null,
  Text: () => null,
  View: () => null,
}));
vi.mock("react-native-unistyles", () => ({
  StyleSheet: {
    create: (styles: unknown) => styles,
  },
  UnistylesRuntime: {
    setTheme: vi.fn(),
    themeName: "light",
  },
  useUnistyles: () => ({ theme: {}, rt: {}, breakpoint: undefined }),
  withUnistyles: <T>(component: T) => component,
}));
vi.mock("lucide-react-native", () => ({
  Brain: () => null,
  BriefcaseBusiness: () => null,
  MessageSquare: () => null,
}));
vi.mock("@/components/message", () => ({
  ExpandableBadge: () => null,
}));
import {
  buildIrcWidgetModel,
  buildJobWidgetModel,
  getJobWidgetIdentity,
  getLatestJobWidgetItemIds,
} from "./event-widgets";

function taskResultText(summary: string): string {
  return [
    "<task-result>",
    `  <output>${JSON.stringify({ summary })}</output>`,
    "</task-result>",
  ].join("\n");
}

describe("event widgets", () => {
  it("builds a grouped job model and extracts summaries from task results", () => {
    const completedResultText = taskResultText("App Path ready");
    const runningResultText = taskResultText("Cosmos Path syncing");

    const model = buildJobWidgetModel({
      type: "unknown",
      input: { poll: ["app-path", "cosmos-path"] },
      output: {
        content: [{ type: "text", text: completedResultText }],
        details: {
          jobs: [
            {
              id: "app-path",
              status: "completed",
              resultText: completedResultText,
            },
            {
              id: "cosmos-path",
              status: "running",
              resultText: runningResultText,
            },
          ],
        },
      },
    });

    expect(model).toEqual({
      watchedIds: ["app-path", "cosmos-path"],
      completed: [
        {
          id: "app-path",
          status: "completed",
          summary: "App Path ready",
        },
      ],
      running: [
        {
          id: "cosmos-path",
          status: "running",
          summary: "Cosmos Path syncing",
        },
      ],
      failed: [],
    });
  });

  it("uses watched ids to collapse repeated job polls into one visible card", () => {
    const first = buildJobWidgetModel({
      type: "unknown",
      input: { poll: ["validation", "alerts"] },
      output: {
        details: {
          jobs: [
            { id: "validation", status: "running" },
            { id: "alerts", status: "running" },
          ],
        },
      },
    });
    const later = buildJobWidgetModel({
      type: "unknown",
      input: { poll: ["alerts", "validation"] },
      output: {
        details: {
          jobs: [
            { id: "validation", status: "completed" },
            { id: "alerts", status: "running" },
          ],
        },
      },
    });

    expect(first).not.toBeNull();
    expect(later).not.toBeNull();
    expect(getJobWidgetIdentity(first!)).toBe(getJobWidgetIdentity(later!));
  });

  it("keeps only the latest job widget across repeated polls", () => {
    const first = buildJobWidgetModel({
      type: "unknown",
      input: { poll: ["validation"] },
      output: { details: { jobs: [{ id: "validation", status: "running" }] } },
    });
    const second = buildJobWidgetModel({
      type: "unknown",
      input: { poll: ["validation"] },
      output: { details: { jobs: [{ id: "validation", status: "completed" }] } },
    });

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(
      getLatestJobWidgetItemIds([
        { itemId: "job-1", model: first! },
        { itemId: "job-2", model: second! },
      ]),
    ).toEqual(new Set(["job-2"]));
  });

  it("preserves IRC transcript detail after the [IRC] line", () => {
    const model = buildIrcWidgetModel({
      type: "unknown",
      input: {},
      output: {
        content: [
          {
            type: "text",
            text: "[IRC] AppPathResearch -> CosmosPathResearch: investigating routes",
          },
          {
            type: "text",
            text: "No changes to display",
          },
          {
            type: "text",
            text: "Error",
          },
          {
            type: "text",
            text: '{"status":"ok","results":[1,2]}',
          },
        ],
      },
    });

    expect(model).toEqual({
      label: "IRC",
      text: `AppPathResearch → CosmosPathResearch: investigating routes
No changes to display
Error
{"status":"ok","results":[1,2]}`,
    });
  });

  it("parses wrapped incoming IRC notices that omit the [IRC] arrow format", () => {
    const model = buildIrcWidgetModel({
      type: "unknown",
      input: {},
      output: {
        content: [
          {
            type: "text",
            text: `<irc>
Incoming IRC message from agent ContentSystemDoc:
docs/plan/05_content_system.md 새로 작성할게요.
</irc>`,
          },
        ],
      },
    });

    expect(model).toEqual({
      label: "IRC",
      text: `ContentSystemDoc:
docs/plan/05_content_system.md 새로 작성할게요.`,
    });
  });

  it("parses [IRC] from agent shorthand", () => {
    const model = buildIrcWidgetModel({
      type: "unknown",
      input: {},
      output: {
        content: [
          {
            type: "text",
            text: "[IRC] from ContentSystemDoc: docs/plan/05_content_system.md 새로 작성할게요.",
          },
        ],
      },
    });

    expect(model).toEqual({
      label: "IRC",
      text: "ContentSystemDoc: docs/plan/05_content_system.md 새로 작성할게요.",
    });
  });

  it("returns null for unrelated details", () => {
    const unrelatedDetail = { type: "search", query: "needle" } as const;

    expect(buildJobWidgetModel(unrelatedDetail)).toBeNull();
    expect(buildIrcWidgetModel(unrelatedDetail)).toBeNull();
  });
});
