import type { EnvironmentIssueEntry } from "@t3tools/client-runtime/issue-list";
import { MessageSquareIcon } from "lucide-react";
import { memo } from "react";

import { useGT } from "gt-react";

import { RelativeTime } from "~/components/RelativeTime";
import { cn } from "~/lib/utils";

import { Badge } from "../ui/badge";
import { GhostBar } from "../pullRequest/PullRequestGhosts";
import {
  PullRequestActorAvatar,
  PullRequestLabelChip,
} from "../pullRequest/pullRequestPresentation";
import { IssueStateGlyph, issueTrackerPresentation } from "./issuePresentation";

export type IssueRowTarget = Pick<
  EnvironmentIssueEntry,
  "environmentId" | "projectId" | "tracker" | "host" | "scope" | "key" | "url"
>;

/** The list's columns, shared by the header, the rows and the loading ghost. */
const COLUMN = {
  key: "flex w-32 shrink-0 items-center gap-2",
  issue: "flex min-w-0 flex-1 items-center gap-2",
  status: "hidden w-45 shrink-0 items-center @xl/issue-list:flex",
  labels: "hidden w-34 shrink-0 items-center gap-1 @3xl/issue-list:flex",
  assignee: "hidden w-41 shrink-0 items-center gap-1.5 @2xl/issue-list:flex",
  updated: "flex w-17.5 shrink-0 items-center",
} as const;

const TABLE_ROW = "flex h-10 w-full items-center gap-4 border-b border-input px-5";

const STATE_BADGE = { open: "success", completed: "progress", other: "neutral" } as const;

function stateBadgeVariant(state: EnvironmentIssueEntry["state"]) {
  if (state.category === "open") return STATE_BADGE.open;
  return state.closeReason === undefined || state.closeReason === "completed"
    ? STATE_BADGE.completed
    : STATE_BADGE.other;
}

export function IssueListHeader() {
  const gt = useGT();
  return (
    <div
      aria-hidden
      className={cn(
        TABLE_ROW,
        "h-auto py-2.25 text-2xs leading-2xs-relaxed font-medium text-placeholder",
      )}
    >
      <span className={COLUMN.key}>#</span>
      <span className={COLUMN.issue}>{gt`Issue`}</span>
      <span className={COLUMN.status}>{gt`Status`}</span>
      <span className={COLUMN.labels}>{gt`Labels`}</span>
      <span className={COLUMN.assignee}>{gt`Assignee`}</span>
      <span className={COLUMN.updated}>{gt`Updated`}</span>
    </div>
  );
}

const GHOST_TITLE_WIDTHS = ["w-90", "w-75", "w-105", "w-65", "w-85", "w-95", "w-70"];

export function IssueListGhost({ rows = 12 }: { rows?: number }) {
  const gt = useGT();
  return (
    <div role="status" aria-label={gt`Loading issues`}>
      <IssueListHeader />
      <div className="motion-safe:animate-skeleton">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className={TABLE_ROW}>
            <span className={COLUMN.key}>
              <GhostBar className="h-2 w-11" />
            </span>
            <span className={COLUMN.issue}>
              <GhostBar
                className={cn(
                  "h-2 max-w-full",
                  GHOST_TITLE_WIDTHS[index % GHOST_TITLE_WIDTHS.length],
                )}
              />
            </span>
            <span className={COLUMN.status}>
              <GhostBar className="h-4 w-16 rounded-sm" />
            </span>
            <span className={COLUMN.labels}>
              <GhostBar className="h-2 w-14" />
            </span>
            <span className={COLUMN.assignee}>
              <GhostBar className="h-2 w-25" />
            </span>
            <span className={COLUMN.updated}>
              <GhostBar className="h-2 w-5" />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A table row: state and key, title, status, labels, assignee and when it last changed. */
function IssueRowImpl({
  entry,
  selected,
  showScope,
  showTracker,
  environmentLabel,
  onSelect,
  onIntent,
}: {
  entry: EnvironmentIssueEntry;
  selected: boolean;
  /** Only when the list spans more than one scope, where the key alone is ambiguous. */
  showScope: boolean;
  /** Only when the list spans more than one tracker or host. */
  showTracker: boolean;
  /** Names the server this row was read from, where the list spans more than one. */
  environmentLabel?: string | undefined;
  onSelect: (entry: IssueRowTarget) => void;
  onIntent?: (entry: IssueRowTarget | null) => void;
}) {
  const gt = useGT();
  const tracker = issueTrackerPresentation(entry.tracker);
  const assignee = entry.assignees[0] ?? null;
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      onClick={() => onSelect(entry)}
      onPointerEnter={() => onIntent?.(entry)}
      onPointerLeave={(event) => {
        if (event.currentTarget !== document.activeElement) onIntent?.(null);
      }}
      onFocus={() => onIntent?.(entry)}
      onBlur={(event) => {
        if (!event.currentTarget.matches(":hover")) onIntent?.(null);
      }}
      className={cn(
        TABLE_ROW,
        "cursor-pointer text-left [content-visibility:auto] [contain-intrinsic-block-size:40px] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
        // The browser anchors scrolling on the selected row; a write that moves it to the top
        // would drag the list there with it.
        selected
          ? "bg-accent [overflow-anchor:none] forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2"
          : "hover:bg-accent",
      )}
    >
      <span className={COLUMN.key}>
        <IssueStateGlyph state={entry.state} />
        <span className="truncate text-xs text-muted-foreground tabular-nums">
          {entry.displayKey}
        </span>
      </span>
      <span className={COLUMN.issue}>
        <span className="min-w-0 truncate text-xs font-medium text-foreground">{entry.title}</span>
        <span className="flex shrink-0 items-center gap-2 text-2xs text-muted-foreground">
          {entry.commentCount > 0 ? (
            <span className="inline-flex items-center gap-0.5 tabular-nums">
              <MessageSquareIcon aria-hidden className="size-3" />
              {entry.commentCount}
            </span>
          ) : null}
          {showTracker ? (
            <span className="inline-flex items-center">
              <tracker.Icon aria-hidden className="size-3" />
              <span className="sr-only">{tracker.providerName}</span>
            </span>
          ) : null}
          {showScope ? <span className="max-w-40 truncate">{entry.scope}</span> : null}
          {environmentLabel ? <span className="max-w-40 truncate">{environmentLabel}</span> : null}
        </span>
      </span>
      <span className={COLUMN.status}>
        <Badge variant={stateBadgeVariant(entry.state)} className="max-w-full">
          <span className="min-w-0 truncate">{entry.state.name}</span>
        </Badge>
      </span>
      <span className={COLUMN.labels}>
        {entry.labels.length > 0 ? (
          <PullRequestLabelChip label={entry.labels[0]!}>
            {entry.labels.length > 1 ? (
              <span className="shrink-0">+{entry.labels.length - 1}</span>
            ) : null}
          </PullRequestLabelChip>
        ) : null}
      </span>
      <span className={cn(COLUMN.assignee, "text-xs text-secondary-foreground")}>
        {assignee ? (
          <>
            <PullRequestActorAvatar actor={assignee} />
            <span className="min-w-0 truncate">{assignee.name ?? assignee.login}</span>
            {entry.assignees.length > 1 ? (
              <span className="shrink-0 text-placeholder">+{entry.assignees.length - 1}</span>
            ) : null}
          </>
        ) : (
          <span className="text-placeholder">{gt`Unassigned`}</span>
        )}
      </span>
      <span className={cn(COLUMN.updated, "text-2xs text-placeholder")}>
        {entry.updatedAt ? <RelativeTime timestamp={entry.updatedAt} /> : null}
      </span>
    </button>
  );
}

export const IssueRow = memo(IssueRowImpl);
