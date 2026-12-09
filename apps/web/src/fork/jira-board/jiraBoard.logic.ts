// Pure rules for the fork's Jira board (ported from Synara's jiraBoard.logic): which lanes show,
// in what order, which lane a card sits in, and whether a lane accepts the card being dragged.
import type { IssueListEntry, IssueState } from "@t3tools/contracts";
import { issueEntryKey } from "@t3tools/client-runtime/state/issues";

export type JiraStage = NonNullable<IssueState["stage"]>;

export interface JiraBoardColumn {
  readonly name: string;
  readonly category: IssueState["category"];
  readonly stage: JiraStage;
  readonly entries: ReadonlyArray<IssueListEntry>;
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

export function boardEntryKey(entry: IssueListEntry): string {
  return issueEntryKey(entry);
}

export function withPendingMoves(
  entries: ReadonlyArray<IssueListEntry>,
  pending: ReadonlyMap<string, PendingMove>,
): IssueListEntry[] {
  return entries.map((entry) => {
    const move = pending.get(boardEntryKey(entry));
    return move && move.baseUpdatedAt === entry.updatedAt ? { ...entry, state: move.state } : entry;
  });
}

/**
 * One lane per state among the cards, plus any state the dragged card can reach, so a move into
 * an empty status still has somewhere to land. Lanes run to do, in progress, done.
 */
export function buildJiraBoardColumns(
  entries: ReadonlyArray<IssueListEntry>,
  reachable: ReadonlyArray<IssueState> = [],
): JiraBoardColumn[] {
  const lanes = new Map<
    string,
    { category: IssueState["category"]; stage: JiraStage; entries: IssueListEntry[] }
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
  column: JiraBoardColumn,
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
