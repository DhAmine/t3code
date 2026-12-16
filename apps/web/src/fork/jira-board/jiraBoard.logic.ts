// Pure rules for the fork's Jira board (ported from Synara's jiraBoard.logic): which lanes show,
// in what order, which lane a card sits in, and whether a lane accepts the card being dragged.
import type { EnvironmentId, IssueListEntry, IssueState } from "@t3tools/contracts";
import { issueEntryKey } from "@t3tools/client-runtime/state/issues";

export interface JiraEnvironmentCandidate<T = unknown> {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly jira: T | null;
  readonly isPending: boolean;
  readonly error: string | null;
}

export type ConnectedJiraEnvironment<T = unknown> = JiraEnvironmentCandidate<T> & {
  readonly jira: T;
};

export type FailedJiraEnvironment<T = unknown> = JiraEnvironmentCandidate<T> & {
  readonly error: string;
};

export type JiraEnvironmentResolution<T = unknown> =
  | { readonly kind: "loading" }
  | {
      readonly kind: "ready";
      readonly active: ConnectedJiraEnvironment<T>;
      readonly connected: ReadonlyArray<ConnectedJiraEnvironment<T>>;
    }
  | {
      readonly kind: "error";
      readonly failed: ReadonlyArray<FailedJiraEnvironment<T>>;
    }
  | { readonly kind: "disconnected" };

/**
 * Picks which capable environment's Jira board to show: honors a requested environment (waiting
 * while it is still loading), otherwise takes the first environment with Jira connected, and
 * reports connection read errors separately from a truly disconnected state.
 */
export function resolveJiraEnvironment<T>(
  candidates: ReadonlyArray<JiraEnvironmentCandidate<T>>,
  requestedEnvironmentId: EnvironmentId | undefined,
): JiraEnvironmentResolution<T> {
  const connected = candidates.filter(
    (candidate): candidate is ConnectedJiraEnvironment<T> => candidate.jira !== null,
  );
  if (requestedEnvironmentId !== undefined) {
    const requested = candidates.find(
      (candidate) => candidate.environmentId === requestedEnvironmentId,
    );
    if (requested !== undefined) {
      if (requested.jira !== null) {
        return {
          kind: "ready",
          active: requested as ConnectedJiraEnvironment<T>,
          connected,
        };
      }
      if (requested.isPending) {
        return { kind: "loading" };
      }
    }
  }
  const first = connected[0];
  if (first !== undefined) {
    return { kind: "ready", active: first, connected };
  }
  if (candidates.some((candidate) => candidate.isPending)) {
    return { kind: "loading" };
  }
  const failed = candidates.filter(
    (candidate): candidate is FailedJiraEnvironment<T> => candidate.error !== null,
  );
  if (failed.length > 0) {
    return { kind: "error", failed };
  }
  return { kind: "disconnected" };
}

/** Cursor keys are `"<host> <scope>"` or `"<host> <accountId>/<scope>"`, lower-cased. */
export function isJiraBoardTruncated(
  nextCursors: Readonly<Record<string, string>>,
  project: string | undefined,
): boolean {
  const keys = Object.keys(nextCursors);
  if (keys.length === 0) return false;
  if (!project) return true;
  const target = project.trim().toLowerCase();
  return keys.some((key) => {
    const space = key.indexOf(" ");
    if (space === -1) return false;
    const scope = key
      .slice(space + 1)
      .split("/")
      .at(-1);
    return scope === target;
  });
}

export function jiraTruncationNotice(options: {
  readonly limit: number;
  readonly perProject: boolean;
  readonly hasQuery: boolean;
  readonly mine: boolean;
  readonly currentSprint: boolean;
}): string {
  const actions: string[] = [options.hasQuery ? "Refine your search" : "Search"];
  if (!options.mine) actions.push("switch to Assigned to me");
  if (!options.currentSprint) actions.push("turn on Current sprint");
  const advice =
    actions.length === 1
      ? `${actions[0]} to see others.`
      : actions.length === 2
        ? `${actions[0]} or ${actions[1]} to see others.`
        : `${actions[0]}, ${actions[1]}, or ${actions[2]} to see others.`;
  const scope = options.perProject ? " per project" : "";
  return `Showing the ${options.limit} most recently updated issues${scope}. ${advice}`;
}

export type JiraStage = NonNullable<IssueState["stage"]>;

export type WorkspaceIssueEntry = IssueListEntry & {
  readonly environmentId?: EnvironmentId | undefined;
};

export interface JiraBoardColumn<T extends IssueListEntry = IssueListEntry> {
  readonly name: string;
  readonly category: IssueState["category"];
  readonly stage: JiraStage;
  readonly entries: ReadonlyArray<T>;
}

/** A move shown before Jira confirms it; it lapses once the list reports a newer update. */
export interface PendingMove {
  readonly state: IssueState;
  readonly baseUpdatedAt: string;
}

export type JiraDropVerdict = "same" | "allowed" | "blocked" | "pending";

const STAGE_ORDER: ReadonlyArray<JiraStage> = ["todo", "in-progress", "done"];

// Inside one stage, the usual workflow words decide the order, as a Jira board lays them out.
const NAME_ORDER = [
  /backlog/i,
  // "Ready for QA" and the like are later steps, not to do.
  /^(to ?do|open|new|selected|ready(?!.*(qa|test|review|release|deploy)))/i,
  /progress|doing|develop/i,
  // This team's workflow: dev testing, then code review, then QA and functional testing.
  /dev.*test/i,
  /review/i,
  /qa|functional|test|verif/i,
  /block|hold|wait/i,
];
// Done-like names close their stage, after anything else in it.
const LAST = /^(done|closed|resolved|released)$/i;

function nameRank(name: string): number {
  if (LAST.test(name.trim())) return NAME_ORDER.length + 1;
  const index = NAME_ORDER.findIndex((pattern) => pattern.test(name));
  return index === -1 ? NAME_ORDER.length : index;
}

/** Jira's to do / in progress / done; guessed from the name where the tracker gave none. */
export function stageOf(state: IssueState): JiraStage {
  if (state.stage) return state.stage;
  if (state.category === "closed") return "done";
  return nameRank(state.name) <= 1 ? "todo" : "in-progress";
}

/** Board order: stage first, then the workflow words, then the order the lanes were met. */
function compareJiraStates(
  a: Pick<IssueState, "name"> & { stage: JiraStage },
  b: Pick<IssueState, "name"> & { stage: JiraStage },
): number {
  const byStage = STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage);
  return byStage !== 0 ? byStage : nameRank(a.name) - nameRank(b.name);
}

export function boardEntryKey(entry: WorkspaceIssueEntry): string {
  const key = issueEntryKey(entry);
  return entry.environmentId ? `${entry.environmentId}:${key}` : key;
}

export function withPendingMoves<T extends WorkspaceIssueEntry>(
  entries: ReadonlyArray<T>,
  pending: ReadonlyMap<string, PendingMove>,
): T[] {
  return entries.map((entry) => {
    const move = pending.get(boardEntryKey(entry));
    return move && move.baseUpdatedAt === entry.updatedAt ? { ...entry, state: move.state } : entry;
  });
}

/**
 * One lane per state among the cards, plus any state the dragged card can reach, so a move into
 * an empty status still has somewhere to land. Lanes run to do, in progress, done.
 */
export function buildJiraBoardColumns<T extends IssueListEntry>(
  entries: ReadonlyArray<T>,
  reachable: ReadonlyArray<IssueState> = [],
): JiraBoardColumn<T>[] {
  const lanes = new Map<
    string,
    { category: IssueState["category"]; stage: JiraStage; entries: T[] }
  >();
  for (const state of [...entries.map((entry) => entry.state), ...reachable]) {
    if (!lanes.has(state.name))
      lanes.set(state.name, { category: state.category, stage: stageOf(state), entries: [] });
  }
  for (const entry of entries) lanes.get(entry.state.name)?.entries.push(entry);
  return [...lanes.entries()]
    .map(([name, lane]) => ({ name, ...lane }))
    .toSorted(compareJiraStates);
}

/** `reachable` is the dragged card's detail states, or undefined while it loads. */
export function jiraColumnDropVerdict(
  entry: IssueListEntry,
  column: JiraBoardColumn<IssueListEntry>,
  reachable: ReadonlyArray<IssueState> | undefined,
): JiraDropVerdict {
  if (entry.state.name === column.name) return "same";
  if (reachable === undefined) return "pending";
  return reachable.some((state) => state.name === column.name) ? "allowed" : "blocked";
}

const COLUMN_DROP_ID_PREFIX = "jira-column|";

export const jiraBoardColumnDropId = (column: JiraBoardColumn) =>
  `${COLUMN_DROP_ID_PREFIX}${column.name}`;

export const parseJiraBoardColumnDropId = (dropId: string): string | null =>
  dropId.startsWith(COLUMN_DROP_ID_PREFIX) ? dropId.slice(COLUMN_DROP_ID_PREFIX.length) : null;
