// Fork: unified platform switcher built on ForkSegmentedTabs, gliding smoothly even across
// /issues <-> /jira route transitions.
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useSyncExternalStore } from "react";

import { JiraIcon } from "~/components/Icons";
import { readIssueListPreferences } from "~/components/issue/issueListPreferences";
import { issueTrackerPresentation } from "~/components/issue/issuePresentation";
import { ForkSegmentedTabs, type ForkSegmentedTabOption } from "../ui/ForkSegmentedTabs";

export interface IssueSourceTab {
  readonly host: string;
  readonly tracker: string;
  readonly label: string;
}

interface CachedSources {
  readonly trackers: ReadonlyArray<IssueSourceTab>;
  readonly totalCount: number | undefined;
}

let cachedSources: CachedSources = { trackers: [], totalCount: undefined };
const listeners = new Set<() => void>();

function subscribeSources(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getCachedSources() {
  return cachedSources;
}

function sameTrackers(
  left: ReadonlyArray<IssueSourceTab>,
  right: ReadonlyArray<IssueSourceTab>,
): boolean {
  if (left.length !== right.length) return false;
  return left.every(
    (item, index) =>
      item.host === right[index]?.host &&
      item.tracker === right[index]?.tracker &&
      item.label === right[index]?.label,
  );
}

export function IssuesSourceTabs(props: {
  /** `"all"`, `"jira"`, or the selected tracker's host (lowercase). */
  readonly active: "all" | "jira" | string;
  /** Non-Jira trackers from IssuesPage; omitted on JiraBoardPage (reads cached tabs). */
  readonly trackers?: ReadonlyArray<IssueSourceTab>;
  /** Total visible issue count cached across route switches. */
  readonly totalCount?: number | undefined;
  /** Provided by IssuesPage to filter in place without a full route change. */
  readonly onSelectHost?: (host: string | undefined) => void;
}) {
  const navigate = useNavigate();
  const cached = useSyncExternalStore(subscribeSources, getCachedSources, getCachedSources);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- shares discovered trackers across /issues and /jira tabs
  useEffect(() => {
    if (props.trackers === undefined) return;
    if (
      sameTrackers(cachedSources.trackers, props.trackers) &&
      cachedSources.totalCount === props.totalCount
    ) {
      return;
    }
    cachedSources = { trackers: props.trackers, totalCount: props.totalCount };
    for (const listener of listeners) listener();
  }, [props.trackers, props.totalCount]);

  const trackerTabs = props.trackers ?? cached.trackers;
  const normalizedActive = props.active.toLowerCase();

  const hostByKey = new Map<string, string>();
  const options: ForkSegmentedTabOption[] = [
    { value: "all", label: "All" },
    ...trackerTabs.map((tab) => {
      const key = tab.host.toLowerCase();
      hostByKey.set(key, tab.host);
      const { Icon, providerName } = issueTrackerPresentation(tab.tracker);
      return {
        value: key,
        label: tab.label || providerName,
        icon: <Icon className="size-3.5 shrink-0" aria-hidden />,
      };
    }),
    {
      value: "jira",
      label: "Jira",
      icon: <JiraIcon className="size-3.5 shrink-0" aria-hidden />,
    },
  ];

  const handleChange = (nextKey: string) => {
    if (nextKey === "jira") {
      void navigate({ to: "/jira" });
      return;
    }
    const nextHost = nextKey === "all" ? undefined : hostByKey.get(nextKey);
    if (props.onSelectHost) {
      props.onSelectHost(nextHost);
      return;
    }
    const prefs = readIssueListPreferences();
    void navigate({ to: "/issues", search: { ...prefs, host: nextHost } });
  };

  return (
    <div className="flex shrink-0 items-center border-b border-border/60 bg-background px-4 py-2">
      <ForkSegmentedTabs
        ariaLabel="Issue trackers"
        transitionId="fork-issues-source-tabs"
        value={normalizedActive}
        options={options}
        onValueChange={handleChange}
      />
    </div>
  );
}
