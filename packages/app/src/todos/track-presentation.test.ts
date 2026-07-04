import { describe, expect, it } from "vitest";
import { buildTodoTrackPresentation } from "./track-presentation";

describe("buildTodoTrackPresentation", () => {
  it("returns null for an empty todo list", () => {
    expect(buildTodoTrackPresentation([])).toBeNull();
  });

  it("returns null when every entry is completed", () => {
    expect(
      buildTodoTrackPresentation([
        { text: "Task 1", completed: true },
        { text: "Task 2", completed: true },
      ]),
    ).toBeNull();
  });

  it("reports progress and the first incomplete entry as the next task", () => {
    const presentation = buildTodoTrackPresentation([
      { text: "Task 1", completed: true },
      { text: "Task 2", completed: false },
      { text: "Task 3", completed: false },
    ]);

    expect(presentation).not.toBeNull();
    expect(presentation?.completedCount).toBe(1);
    expect(presentation?.totalCount).toBe(3);
    expect(presentation?.nextTask).toBe("Task 2");
    expect(presentation?.entries.map((entry) => entry.text)).toEqual([
      "Task 1",
      "Task 2",
      "Task 3",
    ]);
  });

  it("counts completed entries appearing after the next task", () => {
    const presentation = buildTodoTrackPresentation([
      { text: "Task 1", completed: false },
      { text: "Task 2", completed: true },
    ]);

    expect(presentation?.completedCount).toBe(1);
    expect(presentation?.totalCount).toBe(2);
    expect(presentation?.nextTask).toBe("Task 1");
  });
});
