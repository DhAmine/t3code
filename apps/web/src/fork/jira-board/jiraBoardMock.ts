// Fork: sample Jira data for the board, so it can be seen and dragged without a Jira site.
// Dev builds only (`/jira?mock=1`); the workflow below decides which moves are allowed.
import type { IssueListEntry, IssueState, ProjectId } from "@t3tools/contracts";

const TODO: IssueState = { category: "open", name: "To Do", stage: "todo" };
const IN_PROGRESS: IssueState = { category: "open", name: "In Progress", stage: "in-progress" };
const IN_REVIEW: IssueState = { category: "open", name: "In Review", stage: "in-progress" };
const BLOCKED: IssueState = { category: "open", name: "Blocked", stage: "in-progress" };
const DONE: IssueState = {
  category: "closed",
  name: "Done",
  closeReason: "completed",
  stage: "done",
};

const TYPES = ["Story", "Task", "Bug", "Task", "Story", "Epic", "Sub-task"];
const PRIORITIES = ["Medium", "High", "Low", "Highest", "Medium", "Lowest"];

/** Where each status may go next, as a Jira workflow would offer it. */
const WORKFLOW: Record<string, ReadonlyArray<IssueState>> = {
  "To Do": [IN_PROGRESS],
  "In Progress": [TODO, IN_REVIEW, BLOCKED],
  "In Review": [IN_PROGRESS, DONE],
  Blocked: [IN_PROGRESS],
  Done: [IN_PROGRESS],
};

const STATES_BY_NAME = new Map(
  [TODO, IN_PROGRESS, IN_REVIEW, BLOCKED, DONE].map((state) => [state.name, state]),
);

/** The issue's current state followed by every state its workflow reaches from there. */
export function mockReachableStates(entry: IssueListEntry): ReadonlyArray<IssueState> {
  return [entry.state, ...(WORKFLOW[entry.state.name] ?? [])];
}

export function mockStateNamed(name: string): IssueState | null {
  return STATES_BY_NAME.get(name) ?? null;
}

// Jira addresses people by display name, so that is the login, as the live tracker reports it.
const person = (_id: string, name: string) => ({ login: name, name, avatarUrl: null });
const PEOPLE = {
  sara: person("sara", "Sara Haddad"),
  omar: person("omar", "Omar Benali"),
  lina: person("lina", "Lina Moreau"),
  yuki: person("yuki", "Yuki Tanaka"),
};

export const MOCK_PEOPLE = Object.values(PEOPLE);
/** The sample board's signed-in account, for "Assigned to me". */
export const MOCK_VIEWER = PEOPLE.sara;

const HOUR = 60 * 60 * 1000;

function issue(
  scope: string,
  number: number,
  title: string,
  state: IssueState,
  hoursAgo: number,
  assignee: keyof typeof PEOPLE | null,
  labels: ReadonlyArray<string> = [],
): IssueListEntry {
  const key = `${scope}-${number}`;
  const updatedAt = new Date(Date.now() - hoursAgo * HOUR).toISOString();
  return {
    tracker: "jira",
    host: "atlassian.net",
    scope,
    key,
    displayKey: key,
    title,
    url: `https://example.atlassian.net/browse/${key}`,
    author: PEOPLE.sara,
    state,
    createdAt: new Date(Date.now() - (hoursAgo + 72) * HOUR).toISOString(),
    updatedAt,
    closedAt: state.category === "closed" ? updatedAt : null,
    assignees: assignee ? [PEOPLE[assignee]] : [],
    labels: labels.map((name) => ({ name, color: null })),
    commentCount: number % 4,
    issueType: TYPES[number % TYPES.length],
    priority: PRIORITIES[number % PRIORITIES.length],
    projectId: `mock-${scope.toLowerCase()}` as ProjectId,
    projectTitle: scope === "WEB" ? "Web app" : "API",
  } as unknown as IssueListEntry;
}

export function createMockJiraEntries(): IssueListEntry[] {
  return [
    issue("WEB", 101, "Redesign the prompt input to match the new style", IN_PROGRESS, 1, "sara", [
      "design",
    ]),
    issue("WEB", 102, "Drag cards between columns on the Jira board", IN_REVIEW, 3, "omar", [
      "board",
    ]),
    issue("WEB", 104, "Dark mode contrast on the sidebar footer icons", TODO, 26, null, ["ui"]),
    issue("WEB", 107, "Remember the board's project filter between visits", TODO, 30, "lina"),
    issue("WEB", 109, "Empty state when no Jira project is bound", TODO, 50, null),
    issue("WEB", 111, "Keyboard shortcut to open the board", BLOCKED, 8, "yuki", ["ux"]),
    issue("WEB", 98, "Swap the app icons for the new mark", DONE, 70, "sara", ["branding"]),
    issue("WEB", 95, "Replace the icon set across the app", DONE, 96, "omar", ["branding"]),
    issue("API", 41, "Filter issue listings by the current sprint", IN_REVIEW, 5, "lina", ["jira"]),
    issue("API", 44, "Retry Jira transitions after a rate limit", IN_PROGRESS, 4, "omar", [
      "jira",
      "reliability",
    ]),
    issue("API", 46, "Page through sprints with more than 200 issues", TODO, 40, "yuki"),
    issue("API", 47, "Cache project workflows for an hour", TODO, 60, null, ["performance"]),
    issue("API", 39, "Map Jira status categories onto open and closed", DONE, 120, "lina"),
  ];
}

/** A new To Do issue numbered after the project's highest. */
export function createMockIssue(
  existing: ReadonlyArray<IssueListEntry>,
  scope: string,
  title: string,
): IssueListEntry {
  const highest = Math.max(
    0,
    ...existing
      .filter((entry) => entry.scope === scope)
      .map((entry) => Number(entry.key.split("-")[1]) || 0),
  );
  return issue(scope, highest + 1, title, TODO, 0, null);
}
