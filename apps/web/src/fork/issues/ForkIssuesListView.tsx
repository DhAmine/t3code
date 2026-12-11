// Fork: Jira-list-style toolbar and dense bordered issue rows for GitHub / Linear / All tabs.
import { issueTrackerKey } from "@t3tools/client-runtime/issue-list";
import { issueTrackerDetailText } from "@t3tools/client-runtime/state/issue-trackers";
import { issueEntryKey } from "@t3tools/client-runtime/state/issues";
import type { EnvironmentId, IssueListEntry, IssueTrackerSummary } from "@t3tools/contracts";
import { useMessages } from "gt-react";
import { RefreshCwIcon, UserCheckIcon, UserIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";

import { IssueStateGlyph, issueTrackerPresentation } from "~/components/issue/issuePresentation";
import { PullRequestSearchInput } from "~/components/pullRequest/PullRequestListFilters";
import { PullRequestActorAvatar } from "~/components/pullRequest/pullRequestPresentation";
import { Button } from "~/components/ui/button";
import { ForkSegmentedTabs } from "../ui/ForkSegmentedTabs";
import { cn } from "~/lib/utils";
import { formatRelativeTimeLabel } from "~/timestampFormat";

export interface ForkIssueRowEntry extends IssueListEntry {
  readonly environmentId: EnvironmentId;
}

export interface ForkIssueGroup {
  readonly tracker: IssueTrackerSummary;
  readonly rows: ReadonlyArray<ForkIssueRowEntry>;
  readonly errors: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly projectTitle: string;
    readonly message: string;
  }>;
  readonly more: ReadonlyArray<EnvironmentId>;
}

export function ForkIssuesToolbar(props: {
  readonly status: "open" | "closed" | "all";
  readonly onStatusChange: (status: "open" | "closed" | "all") => void;
  readonly assignedOnly: boolean;
  readonly onToggleAssigned: () => void;
  readonly extraFilters?: ReactNode;
  readonly count: number | null;
  readonly query: string;
  readonly busy: boolean;
  readonly onQueryChange: (q: string) => void;
  readonly onRefresh: () => void;
  readonly refreshing: boolean;
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-b px-6 py-2">
      <ForkSegmentedTabs
        ariaLabel="Issue status"
        size="sm"
        value={props.status}
        options={[
          { value: "open", label: "Open" },
          { value: "closed", label: "Closed" },
          { value: "all", label: "All" },
        ]}
        onValueChange={props.onStatusChange}
      />

      <Button
        variant={props.assignedOnly ? "default" : "outline"}
        aria-pressed={props.assignedOnly}
        onClick={props.onToggleAssigned}
      >
        {props.assignedOnly ? <UserCheckIcon aria-hidden /> : <UserIcon aria-hidden />}
        Assigned to me
      </Button>

      {props.extraFilters}

      <div className="min-w-0 flex-1" />

      {props.count !== null ? (
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {props.count === 1 ? "1 issue" : `${props.count} issues`}
        </span>
      ) : null}

      <div className="flex w-56 min-w-0">
        <PullRequestSearchInput
          value={props.query}
          label="Search issues"
          placeholder="Search issues"
          busy={props.busy}
          onChange={props.onQueryChange}
          onSubmit={props.onQueryChange}
        />
      </div>

      <Button
        variant="ghost"
        size="icon"
        aria-label="Refresh issues"
        title="Refresh"
        disabled={props.refreshing}
        onClick={props.onRefresh}
      >
        <RefreshCwIcon aria-hidden className={cn(props.refreshing && "animate-spin")} />
      </Button>
    </div>
  );
}

export function ForkIssuesList(props: {
  readonly groups: ReadonlyArray<ForkIssueGroup>;
  readonly selectedEntry: ForkIssueRowEntry | null;
  readonly debouncedQuery: string;
  readonly errorBanner?: { readonly message: string; readonly onRetry: () => void } | null;
  readonly loadingMore: string | null;
  readonly moreFailureFor: (environmentId: EnvironmentId, host: string) => string | null;
  readonly onLoadMore: (environmentId: EnvironmentId, host: string) => void;
  readonly onSelect: (entry: ForkIssueRowEntry) => void;
  readonly onIntent: (entry: ForkIssueRowEntry) => void;
}) {
  const resolve = useMessages();

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-4">
      {props.errorBanner ? (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning-surface px-3 py-2 text-xs">
          <span>{props.errorBanner.message} Showing the issues that loaded.</span>
          <Button size="xs" variant="outline" onClick={props.errorBanner.onRetry}>
            Retry
          </Button>
        </div>
      ) : null}

      {props.groups.map((group) => {
        const presentation = issueTrackerPresentation(group.tracker.tracker);
        const showScope = new Set(group.rows.map((row) => row.scope.toLowerCase())).size > 1;
        return (
          <section
            key={issueTrackerKey(group.tracker)}
            aria-label={`${presentation.providerName}, ${group.rows.length} issues`}
          >
            <header className="flex h-9 items-center gap-2">
              <presentation.Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="text-xs font-medium text-foreground">
                {presentation.providerName}
              </span>
              {presentation.providerName.toLowerCase() !== group.tracker.host ? (
                <span className="truncate text-xs text-muted-foreground">{group.tracker.host}</span>
              ) : null}
              <span className="text-xs tabular-nums text-muted-foreground">
                {group.rows.length}
              </span>
            </header>

            {!group.tracker.configured ? (
              <p className="mb-3 text-sm text-muted-foreground">
                {group.tracker.detail === null
                  ? "This tracker cannot be read right now."
                  : issueTrackerDetailText(group.tracker.detail, resolve)}
              </p>
            ) : null}

            {group.errors.map((error) => (
              <p
                key={`${error.environmentId}:${error.projectTitle}`}
                className="mb-2 text-xs text-destructive"
              >
                {error.projectTitle}: {error.message}
              </p>
            ))}

            {group.tracker.configured && group.rows.length === 0 && group.errors.length === 0 ? (
              <div className="mb-3 flex h-12 items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
                {props.debouncedQuery ? "Nothing matches that." : "No issues here."}
              </div>
            ) : null}

            {group.rows.length > 0 ? (
              <ul className="m-0 mb-3 flex flex-col overflow-hidden rounded-lg border p-0">
                {group.rows.map((row) => {
                  const assignee = row.assignees[0] ?? null;
                  const isSelected = row === props.selectedEntry;
                  return (
                    <li
                      key={`${row.environmentId}:${issueEntryKey(row)}`}
                      className="list-none border-b last:border-b-0"
                    >
                      <button
                        type="button"
                        onClick={() => props.onSelect(row)}
                        onMouseEnter={() => props.onIntent(row)}
                        onFocus={() => props.onIntent(row)}
                        aria-label={`${row.displayKey} ${row.title}`}
                        className={cn(
                          "flex h-10 w-full min-w-0 cursor-pointer items-center gap-3 px-3 text-left text-sm hover:bg-accent",
                          "focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none",
                          isSelected && "bg-accent",
                        )}
                      >
                        <IssueStateGlyph state={row.state} className="size-4" />
                        <span className="w-16 shrink-0 truncate text-xs whitespace-nowrap tabular-nums text-muted-foreground">
                          {row.displayKey}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-foreground">{row.title}</span>
                        {showScope ? (
                          <span className="hidden max-w-36 shrink truncate text-xs text-muted-foreground md:inline">
                            {row.scope}
                          </span>
                        ) : null}
                        {row.labels.length > 0 ? (
                          <span className="hidden max-w-40 shrink truncate text-xs text-muted-foreground lg:inline">
                            {row.labels.map((label) => label.name).join(", ")}
                          </span>
                        ) : null}
                        {assignee ? (
                          <PullRequestActorAvatar actor={assignee} className="size-5" />
                        ) : (
                          <span className="size-5 shrink-0 rounded-full border border-dashed" />
                        )}
                        <time
                          dateTime={row.updatedAt}
                          className="w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground"
                        >
                          {formatRelativeTimeLabel(row.updatedAt, undefined, resolve)}
                        </time>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {group.more.map((environmentId) => {
              const moreFailure = props.moreFailureFor(environmentId, group.tracker.host);
              const busy = props.loadingMore === `${environmentId} ${group.tracker.host}`;
              return (
                <Fragment key={environmentId}>
                  {moreFailure ? (
                    <p className="mb-1 text-xs text-destructive">{moreFailure}</p>
                  ) : null}
                  <Button
                    size="sm"
                    variant="ghost-muted"
                    className="mb-3"
                    disabled={props.loadingMore !== null}
                    onClick={() => props.onLoadMore(environmentId, group.tracker.host)}
                  >
                    {busy ? "Loading…" : moreFailure ? "Retry" : "Load more"}
                  </Button>
                </Fragment>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
