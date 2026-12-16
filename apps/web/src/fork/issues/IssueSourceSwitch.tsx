// Fork: the Issues page's source switch (Figma "Issues view switch", 92:54). GitHub and Linear
// are the Issues list narrowed to that tracker; Jira is the Jira board at /jira.
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { readIssueListPreferences } from "~/components/issue/issueListPreferences";
import { issueTrackerPresentation } from "~/components/issue/issuePresentation";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";

export type IssueSource = "github" | "jira" | "linear";

const ISSUE_SOURCES = ["github", "jira", "linear"] as const satisfies ReadonlyArray<IssueSource>;
const STORAGE_KEY = "t3.issues.source";

/** Linear and Jira are trackers of their own; every other tracker is a git host's. */
export function trackerInIssueSource(tracker: string, source: "github" | "linear"): boolean {
  return source === "linear" ? tracker === "linear" : tracker !== "linear" && tracker !== "jira";
}

function isIssueSource(value: unknown): value is IssueSource {
  return ISSUE_SOURCES.includes(value as IssueSource);
}

function readIssueSource(): IssueSource | undefined {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isIssueSource(stored) ? stored : undefined;
  } catch {
    return undefined;
  }
}

function writeIssueSource(source: IssueSource) {
  try {
    window.localStorage.setItem(STORAGE_KEY, source);
  } catch {}
}

/** Opens the Issues page on the given source, or the one last picked. */
export function useOpenIssues() {
  const navigate = useNavigate();
  return (source?: IssueSource) => {
    const chosen = source ?? readIssueSource();
    if (source !== undefined) writeIssueSource(source);
    if (chosen === "jira") return navigate({ to: "/jira" });
    const preferences = readIssueListPreferences();
    // Tracker-specific filters (projects, host, labels, assignee) do not transfer across sources.
    const searchPreferences =
      source === undefined
        ? preferences
        : {
            who: preferences.who,
            status: preferences.status,
            ...(preferences.order ? { order: preferences.order } : {}),
            ...(preferences.q ? { q: preferences.q } : {}),
          };
    return navigate({
      to: "/issues",
      search: {
        ...searchPreferences,
        ...(chosen ? { source: chosen } : {}),
      },
    });
  };
}

export function IssueSourceSwitch({ value }: { readonly value: IssueSource }) {
  const gt = useGT();
  const openIssues = useOpenIssues();
  return (
    <ToggleGroup
      aria-label={gt`Issue source`}
      data-indicator-id="issue-source-switch"
      variant="segmented"
      value={[value]}
      onValueChange={(next) => {
        const source = next[0];
        if (isIssueSource(source) && source !== value) void openIssues(source);
      }}
    >
      {ISSUE_SOURCES.map((source) => {
        const { providerName, Icon } = issueTrackerPresentation(source);
        return (
          <Toggle key={source} value={source} aria-label={providerName} title={providerName}>
            <Icon aria-hidden className="size-4" />
          </Toggle>
        );
      })}
    </ToggleGroup>
  );
}
