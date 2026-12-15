import type { ThreadStructureVisibleTurnItem } from "@t3tools/client-runtime/state/shell";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import type { MessageId, RunId } from "@t3tools/contracts";
import { workspaceRelativeFilePath } from "@t3tools/shared/path";
import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";
import type { ToolCallDiffTarget } from "~/diffPanelStore";
import type { TurnDiffSummary } from "~/types";

/** Fork: each turn's ready changed files, keyed by the reply that ended it. */
export function changedFilesByAssistantMessageId(
  summaries: ReadonlyArray<TurnDiffSummary>,
): ReadonlyMap<MessageId, TurnDiffSummary> {
  const byMessage = new Map<MessageId, TurnDiffSummary>();
  for (const summary of summaries) {
    if (summary.assistantMessageId === null || summary.status !== "ready") continue;
    if (summary.files.length === 0) continue;
    byMessage.set(summary.assistantMessageId, summary);
  }
  return byMessage;
}

/**
 * Only the latest turn with changed files offers Undo, which is "Edit from here" on the message
 * that started it. Returned as primitives so the row context stays stable while text streams.
 */
export function latestChangedFilesUndo(
  rows: ReadonlyArray<MessagesTimelineRow>,
  byMessage: ReadonlyMap<MessageId, TurnDiffSummary>,
): { assistantMessageId: MessageId | null; turnCount: number; messageId: MessageId | null } {
  let start: { turnCount: number; messageId: MessageId } | undefined;
  let latest = {
    assistantMessageId: null as MessageId | null,
    turnCount: 0,
    messageId: null as MessageId | null,
  };
  if (byMessage.size === 0) return latest;
  for (const row of rows) {
    if (row.kind !== "message") continue;
    if (row.message.role === "user") {
      start =
        typeof row.revertTurnCount === "number"
          ? { turnCount: row.revertTurnCount, messageId: row.message.id }
          : undefined;
      continue;
    }
    if (!byMessage.has(row.message.id)) continue;
    latest = start
      ? { assistantMessageId: row.message.id, ...start }
      : { assistantMessageId: null, turnCount: 0, messageId: null };
  }
  return latest;
}

function normalizeChangePath(path: string, workspaceRoot: string | undefined): string {
  const relative = workspaceRelativeFilePath(path, workspaceRoot) ?? path;
  return relative.replaceAll("\\", "/").replace(/^\.\//, "");
}

/**
 * Resolves a turn's file edit to a tool-call diff target for embedded chats, whose parent diff
 * panel shows cross-thread tool diffs rather than the side chat's own turn checkpoints.
 */
export function findTurnFileChangeTarget(
  items: ReadonlyArray<ThreadStructureVisibleTurnItem>,
  runId: RunId,
  filePath: string | undefined,
  workspaceRoot: string | undefined,
): ToolCallDiffTarget | null {
  const normalizedTarget =
    filePath === undefined ? undefined : normalizeChangePath(filePath, workspaceRoot);
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const entry = items[index];
    if (!entry || entry.item.type !== "file_change" || entry.item.runId !== runId) continue;
    if (normalizedTarget !== undefined) {
      const matchesFile =
        normalizeChangePath(entry.item.fileName, workspaceRoot) === normalizedTarget ||
        (entry.item.changes?.some(
          (change) =>
            normalizeChangePath(change.path, workspaceRoot) === normalizedTarget ||
            (change.oldPath !== undefined &&
              normalizeChangePath(change.oldPath, workspaceRoot) === normalizedTarget),
        ) ??
          false);
      if (!matchesFile) continue;
    }
    return {
      threadId: entry.sourceThreadId,
      itemId: entry.sourceItemId,
      revision: turnItemDetailRevision(entry.item),
    };
  }
  return null;
}
