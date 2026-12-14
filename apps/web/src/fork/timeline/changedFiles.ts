import type { MessageId } from "@t3tools/contracts";
import type { MessagesTimelineRow } from "~/components/chat/MessagesTimeline.logic";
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
