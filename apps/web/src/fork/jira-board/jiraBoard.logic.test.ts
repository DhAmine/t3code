import { describe, expect, it } from "vite-plus/test";
import type { IssueListEntry, IssueState, ProjectId } from "@t3tools/contracts";

import {
  boardEntryKey,
  buildJiraBoardColumns,
  jiraColumnDropVerdict,
  parseJiraBoardColumnDropId,
  jiraBoardColumnDropId,
  withPendingMoves,
} from "./jiraBoard.logic";

const open = (name: string): IssueState => ({ category: "open", name });
const closed = (name: string): IssueState => ({ category: "closed", name });

function entry(key: string, state: IssueState, updatedAt = "2026-12-01T00:00:00.000Z") {
  return {
    tracker: "jira",
    host: "acme.atlassian.net",
    scope: "ENG",
    key,
    displayKey: key,
    title: `Issue ${key}`,
    url: `https://acme.atlassian.net/browse/${key}`,
    author: null,
    state,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt,
    closedAt: null,
    assignees: [],
    labels: [],
    commentCount: 0,
    projectId: "project-1" as ProjectId,
    projectTitle: "Project",
  } as unknown as IssueListEntry;
}

describe("buildJiraBoardColumns", () => {
  it("orders lanes by workflow, open before closed", () => {
    const columns = buildJiraBoardColumns([
      entry("ENG-1", closed("Done")),
      entry("ENG-2", open("In Review")),
      entry("ENG-3", open("To Do")),
      entry("ENG-4", open("In Progress")),
    ]);
    expect(columns.map((column) => column.name)).toEqual([
      "To Do",
      "In Progress",
      "In Review",
      "Done",
    ]);
  });

  it("follows Jira's to do, in progress, done grouping before the status names", () => {
    const columns = buildJiraBoardColumns([
      entry("ENG-1", { category: "closed", name: "Ready to ship", stage: "done" }),
      entry("ENG-2", { category: "open", name: "Waiting on design", stage: "in-progress" }),
      entry("ENG-3", { category: "open", name: "Code review", stage: "in-progress" }),
      entry("ENG-4", { category: "open", name: "Selected", stage: "todo" }),
      entry("ENG-5", { category: "open", name: "Backlog", stage: "todo" }),
      entry("ENG-6", { category: "open", name: "Doing", stage: "in-progress" }),
      entry("ENG-7", { category: "open", name: "Dev testing", stage: "in-progress" }),
      entry("ENG-8", { category: "open", name: "Functional test", stage: "in-progress" }),
      entry("ENG-9", { category: "open", name: "Ready for QA testing", stage: "in-progress" }),
      entry("ENG-10", { category: "closed", name: "Done", stage: "done" }),
    ]);
    expect(columns.map((column) => column.name)).toEqual([
      "Backlog",
      "Selected",
      "Doing",
      "Dev testing",
      "Code review",
      "Functional test",
      "Ready for QA testing",
      "Waiting on design",
      "Ready to ship",
      "Done",
    ]);
  });

  it("adds an empty lane for a state the dragged card can reach", () => {
    const columns = buildJiraBoardColumns([entry("ENG-1", open("To Do"))], [closed("Done")]);
    expect(columns.map((column) => [column.name, column.entries.length])).toEqual([
      ["To Do", 1],
      ["Done", 0],
    ]);
  });
});

describe("jiraColumnDropVerdict", () => {
  const card = entry("ENG-1", open("To Do"));
  const [todo, done] = buildJiraBoardColumns([card], [closed("Done")]);

  it("reads the card's reachable states", () => {
    expect(jiraColumnDropVerdict(card, todo!, undefined)).toBe("same");
    expect(jiraColumnDropVerdict(card, done!, undefined)).toBe("pending");
    expect(jiraColumnDropVerdict(card, done!, [open("To Do"), closed("Done")])).toBe("allowed");
    expect(jiraColumnDropVerdict(card, done!, [open("To Do")])).toBe("blocked");
  });

  it("round-trips the drop id", () => {
    expect(parseJiraBoardColumnDropId(jiraBoardColumnDropId(done!))).toBe("Done");
    expect(parseJiraBoardColumnDropId("other")).toBeNull();
  });
});

describe("withPendingMoves", () => {
  it("shows a move until the list reports a newer update", () => {
    const card = entry("ENG-1", open("To Do"));
    const pending = new Map([
      [boardEntryKey(card), { state: closed("Done"), baseUpdatedAt: card.updatedAt }],
    ]);
    expect(withPendingMoves([card], pending)[0]?.state.name).toBe("Done");
    const refreshed = { ...card, updatedAt: "2026-12-02T00:00:00.000Z" };
    expect(withPendingMoves([refreshed], pending)[0]?.state.name).toBe("To Do");
  });
});
