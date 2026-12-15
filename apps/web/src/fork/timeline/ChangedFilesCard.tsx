/*
 * Fork: a finished turn's changed files (Figma "Turn done: files changed", 195:23990).
 * Fed by the turn's checkpoint summary; rows open that file in the diff panel.
 */
import type { MessageId } from "@t3tools/contracts";
import { part as gtPart, plural, useGT } from "gt-react";
import { use } from "react";
import { PierreEntryIcon } from "~/components/chat/PierreEntryIcon";
import { TimelineRowActivityCtx, TimelineRowCtx } from "~/components/chat/timelineRowContext";
import { useDiffPanelStore } from "~/diffPanelStore";
import { useRightPanelStore } from "~/rightPanelStore";
import { cn } from "~/lib/utils";
import type { TurnDiffSummary } from "~/types";

const VISIBLE_FILES = 8;
const CHURN_BLOCKS = 5;
const CHURN_STEPS = [1, 5, 10, 25, 40];

export interface ChangedFilesUndo {
  turnCount: number;
  messageId: MessageId;
}

export function ChangedFilesCard({
  summary,
  undo,
}: {
  summary: TurnDiffSummary;
  undo: ChangedFilesUndo | undefined;
}) {
  const ctx = use(TimelineRowCtx);
  const activity = use(TimelineRowActivityCtx);
  const gt = useGT();
  const threadRef = ctx.threadRef;
  const files = summary.files;
  const fileCount = summary.filesTotal?.count ?? files.length;
  const additions = summary.filesTotal?.additions ?? sum(files, "additions");
  const deletions = summary.filesTotal?.deletions ?? sum(files, "deletions");
  const hiddenCount = fileCount - Math.min(files.length, VISIBLE_FILES);
  const openDiff = (path?: string) => {
    if (!threadRef) return;
    useDiffPanelStore.getState().selectTurn(threadRef, summary.runId, path);
    useRightPanelStore.getState().open(threadRef, "diff");
  };
  return (
    <section
      aria-label={gt`Changed files`}
      className="mt-3 min-w-0 overflow-hidden rounded-lg border border-foreground/10 bg-foreground/2"
      data-changed-files-card
    >
      <div className="flex h-9 min-w-0 items-center gap-2 ps-3.5 pe-2">
        <span className="shrink-0 text-ui font-medium text-foreground">{gt`Changed files`}</span>
        <span className="min-w-0 truncate text-2xs text-muted-foreground">
          {gt`${plural(
            { count: fileCount },
            {
              one: gtPart`${{ count: fileCount }} file`,
              other: gtPart`${{ count: fileCount }} files`,
            },
          )}`}
        </span>
        <span className="ms-auto flex shrink-0 items-center gap-1.5">
          <span className="me-1 flex items-center gap-1.5 font-mono text-2xs tabular-nums">
            <span className="font-semibold text-status-success">+{additions}</span>
            <span className="text-status-danger">−{deletions}</span>
          </span>
          {undo ? (
            <button
              type="button"
              disabled={activity.isRevertingCheckpoint || activity.isWorking}
              onClick={() => ctx.onRevertToTurnCount(undo.turnCount, undo.messageId)}
              className="h-6 rounded-sm border border-foreground/10 bg-foreground/4 px-1.5 text-2xs font-medium text-foreground outline-none hover:bg-foreground/8 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-60"
            >
              {gt`Undo`}
            </button>
          ) : null}
          {threadRef ? (
            <button
              type="button"
              onClick={() => openDiff()}
              className="h-6 rounded-sm bg-button-primary px-1.5 text-2xs font-medium text-button-primary-foreground outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {gt`Review changes`}
            </button>
          ) : null}
        </span>
      </div>
      <ul className="flex min-w-0 flex-col gap-px px-1.5 pb-1.5">
        {files.slice(0, VISIBLE_FILES).map((file) => {
          const slash = file.path.lastIndexOf("/");
          const dir = slash === -1 ? "" : file.path.slice(0, slash + 1);
          const name = file.path.slice(slash + 1);
          return (
            <li key={file.path}>
              <button
                type="button"
                disabled={!threadRef}
                onClick={() => openDiff(file.path)}
                className="flex h-7 w-full min-w-0 items-center gap-2.5 rounded-sm px-2 text-start outline-none hover:bg-foreground/8 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <PierreEntryIcon
                  pathValue={file.path}
                  kind="file"
                  theme={ctx.resolvedTheme}
                  className="size-4 shrink-0"
                />
                <span className="min-w-0 flex-1 truncate font-mono text-xs" dir="ltr">
                  <span className="text-muted-foreground">{dir}</span>
                  <span className="text-foreground">{name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 font-mono text-2xs tabular-nums">
                  <span className="text-status-success">+{file.additions}</span>
                  <span className="text-status-danger">−{file.deletions}</span>
                </span>
                <ChurnBlocks additions={file.additions} deletions={file.deletions} />
              </button>
            </li>
          );
        })}
        {hiddenCount > 0 && threadRef ? (
          <li>
            <button
              type="button"
              onClick={() => openDiff()}
              className="flex h-7 w-full items-center rounded-sm px-2 text-xs text-muted-foreground outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {gt`${plural(
                { count: hiddenCount },
                {
                  one: gtPart`${{ count: hiddenCount }} more file`,
                  other: gtPart`${{ count: hiddenCount }} more files`,
                },
              )}`}
            </button>
          </li>
        ) : null}
      </ul>
    </section>
  );
}

function ChurnBlocks({ additions, deletions }: { additions: number; deletions: number }) {
  const total = additions + deletions;
  // Filled blocks scale with the file's size like the design; the rest stay empty.
  const filled = CHURN_STEPS.filter((step) => total >= step).length;
  const added = total === 0 ? 0 : Math.round((filled * additions) / total);
  const removed = filled - added;
  return (
    <span aria-hidden className="flex shrink-0 gap-0.5">
      {Array.from({ length: CHURN_BLOCKS }, (_, index) => (
        <span
          key={index}
          className={cn(
            "size-1.75 rounded-xs",
            index < added
              ? "bg-status-success"
              : index < added + removed
                ? "bg-status-danger"
                : "bg-foreground/10",
          )}
        />
      ))}
    </span>
  );
}

function sum(files: TurnDiffSummary["files"], key: "additions" | "deletions"): number {
  let total = 0;
  for (const file of files) total += file[key];
  return total;
}
