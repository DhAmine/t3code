import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { deriveThreadQueueWorkflowState } from "@t3tools/client-runtime/state/thread-workflows";
import {
  assistantCitationsToPlainText,
  collectAssistantCitations,
} from "@t3tools/shared/assistantCitations";
import { isSlashCommand } from "@t3tools/shared/composerTrigger";
import {
  isAttachmentOnlyBootstrapPrompt,
  replaceComposerContextReferences,
} from "@t3tools/shared/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";
import {
  parseGoalCommand,
  type ChatAttachment as ContractChatAttachment,
  type EnvironmentId,
  type KeybindingShortcut,
  type MessageId,
  type RunId,
  type ThreadId,
} from "@t3tools/contracts";
import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import { Link } from "@tanstack/react-router";
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  CalendarClockIcon,
  ChevronDownIcon,
  Clock3Icon,
  CornerUpRightIcon,
  MessagesSquareIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react";
import { msg, T, useGT, useMessages, plural, part } from "gt-react";
import { errorDisplayMessage, thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useId, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";

import { useAssetUrls } from "../../assets/assetUrls";
import { threadEnvironment } from "../../state/threads";
import { useQuietThreadProjection, useQuietThreadShellSelector } from "../../state/entities";
import { useEnvironment } from "../../state/environments";
import { useAtomCommand } from "../../state/use-atom-command";
import { isImageAttachment, type ChatImageAttachment, type ChatMessage } from "../../types";
import { cn } from "~/lib/utils";
import { markdownProseDirection } from "~/textDirection";
import { trimMessageText } from "@t3tools/shared/model";
import { formatShortcutLabel } from "../../keybindings";
import { Button, InlineButton } from "../ui/button";
import { toastManager } from "../ui/toast";

import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { AssistantCitationChip } from "./AssistantCitationChip";
import { GuestMessageName } from "./guestMessageStyle";
import { useScheduledTaskTitle } from "./TimelineUserMessageRow";
import { buildExpandedImagePreview, type ExpandedImagePreview } from "./ExpandedImagePreview";
import { figmaIcon } from "../../fork/icons/figmaIcon";
import queuedIconSvg from "../../fork/icons/figma/disable-diff-line-wrapping.svg?raw";

// Fork: the design marks a queued message with this glyph, which no Lucide icon maps to.
const QueuedIcon = figmaIcon("ListEnd", queuedIconSvg);

export interface EditQueuedRunRequest {
  readonly runId: RunId;
  readonly messageId: MessageId;
  readonly text: string;
  readonly attachments: ReadonlyArray<ContractChatAttachment>;
}

// A longer queue shows its first messages and a button that shows the rest.
const QUEUE_VISIBLE_ROWS = 3;
const QUEUE_DRAG_SENSOR_OPTIONS = { activationConstraint: { distance: 6 } } as const;
const selectShellTitle = (shell: EnvironmentThreadShell | null) =>
  shell === null ? null : shell.title.trim();

export interface QueuedRunsControlHandle {
  steerNext: (repeat: boolean) => boolean;
  editLatest: (repeat: boolean) => boolean;
}

type ThreadQueueProjection = Parameters<typeof deriveThreadQueueWorkflowState>[0];

function queuedImageResources(projection: ThreadQueueProjection | undefined) {
  if (!projection) return [];
  return deriveThreadQueueWorkflowState(projection).queuedRuns.flatMap(({ attachments }) =>
    attachments.flatMap((attachment) =>
      isImageAttachment(attachment)
        ? [{ _tag: "attachment" as const, attachmentId: attachment.id }]
        : [],
    ),
  );
}

export function QueuedRunsControl({
  ref,
  ...props
}: {
  readonly ref?: Ref<QueuedRunsControlHandle>;
  readonly canOperateThread: boolean;
  readonly steerShortcut?: KeybindingShortcut | null;
  readonly editShortcutLabel?: string | null;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly optimisticMessages: ReadonlyArray<
    Pick<ChatMessage, "id" | "inputIntent" | "text" | "attachments">
  >;
  readonly editingRunId: RunId | null;
  /** Set while something else holds the composer, such as an open question. */
  readonly workspaceMissing?: boolean;
  readonly editBlockedReason: string | null;
  readonly onEditQueuedRun: (request: EditQueuedRunRequest) => void;
  readonly onCancelEdit: () => void;
  readonly onOpenThread: (threadId: ThreadId, environmentId?: EnvironmentId) => void;
  readonly onImageExpand: (preview: ExpandedImagePreview) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const steerShortcutLabel = props.steerShortcut ? formatShortcutLabel(props.steerShortcut) : null;
  const projection = useQuietThreadProjection(
    scopeThreadRef(props.environmentId, props.threadId),
  )?.projection;
  const promote = useAtomCommand(threadEnvironment.promoteQueuedRun);
  const resume = useAtomCommand(threadEnvironment.resumeThreadQueue);
  const cancel = useAtomCommand(threadEnvironment.cancelQueuedRun);
  const reorder = useAtomCommand(threadEnvironment.reorderQueuedRun);
  const [showAll, setShowAll] = useState(false);
  const queueListId = useId();
  const [busyRunId, setBusyRunId] = useState<RunId | null>(null);
  const steerInFlightRef = useRef(false);
  const sensors = useSensors(useSensor(PointerSensor, QUEUE_DRAG_SENSOR_OPTIONS));
  // Run-only acknowledgements can resurrect pending rows after cancellation or startup.
  const acknowledgedMessageIds = new Set((projection?.messages ?? []).map((message) => message.id));
  const queuedImageAttachmentResources = queuedImageResources(projection);
  const queuedImageAttachmentUrls = useAssetUrls(
    props.environmentId,
    queuedImageAttachmentResources,
  );
  const workflow = projection ? deriveThreadQueueWorkflowState(projection, messages) : null;
  const queued = workflow?.queuedRuns ?? [];
  const activeRun = workflow?.activeRun ?? null;
  const canSendRun = (startsOwnTurn: boolean, stopBlocksPromotion = false) =>
    !props.workspaceMissing &&
    (workflow?.canSendNow === true ||
      (workflow?.canPromoteToSteer === true &&
        !stopBlocksPromotion &&
        (!startsOwnTurn || workflow.promoteSkipsCompaction === true)));
  const queuedImageUrlById = new Map(
    queuedImageAttachmentUrls.flatMap((url, index) => {
      const resource = queuedImageAttachmentResources[index];
      return url && resource ? [[resource.attachmentId, url] as const] : [];
    }),
  );
  const optimisticQueued = props.optimisticMessages.filter(
    (message) => message.inputIntent === "queued_turn" && !acknowledgedMessageIds.has(message.id),
  );
  const items = [
    ...queued.map(({ run, text, attachments, context, message }, serverIndex) => ({
      key: run.id,
      message,
      runId: run.id,
      messageId: run.userMessageId,
      startsOwnTurn: queued[serverIndex]!.startsOwnTurn,
      stopBlocksPromotion: queued[serverIndex]!.stopBlocksPromotion,
      serverIndex,
      text,
      // A guest's message keeps the guest's words; the owner can cancel it, not rewrite it.
      editable: context?.guest === undefined,
      attachments,
      thumbnails: attachments.filter(isImageAttachment).map<ChatImageAttachment>((attachment) => {
        const previewUrl = queuedImageUrlById.get(attachment.id);
        return {
          ...attachment,
          type: "image",
          ...(previewUrl ? { previewUrl } : {}),
        };
      }),
      pending: false,
    })),
    ...optimisticQueued.map((message) => ({
      key: message.id,
      message: undefined,
      runId: null,
      messageId: null,
      startsOwnTurn: false,
      stopBlocksPromotion: false,
      serverIndex: null,
      text: message.text,
      editable: true,
      attachments: [] as ReadonlyArray<ContractChatAttachment>,
      thumbnails: (message.attachments ?? []).filter(isImageAttachment),
      pending: true,
    })),
  ];

  const sendQueuedMessage = async (queuedRunId: RunId) => {
    const startsOwnTurn = queued.some(
      (entry) => entry.run.id === queuedRunId && entry.startsOwnTurn,
    );
    if (!canSendRun(startsOwnTurn) || steerInFlightRef.current) return;
    steerInFlightRef.current = true;
    setBusyRunId(queuedRunId);
    const result = workflow?.canSendNow
      ? await resume({
          environmentId: props.environmentId,
          input: { threadId: props.threadId, runId: queuedRunId },
        })
      : activeRun !== null
        ? await promote({
            environmentId: props.environmentId,
            input: { threadId: props.threadId, queuedRunId, targetRunId: activeRun.id },
          })
        : null;
    steerInFlightRef.current = false;
    setBusyRunId(null);
    if (result?._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: messages(msg("Could not send queued message")),
        description:
          error instanceof Error
            ? (thrownErrorMessage(error, messages) ?? error.message)
            : messages(msg("An error occurred.")),
      });
    }
  };

  useImperativeHandle(ref, () => ({
    steerNext(repeat) {
      const next = queued[0];
      if (!next) return optimisticQueued.length > 0;
      // Keep the chord whenever a queued head exists, even if blocked or being edited,
      // so it cannot fall through to submit the composer draft or insert a line break.
      if (
        next.run.id === props.editingRunId ||
        !canSendRun(next.startsOwnTurn, next.stopBlocksPromotion)
      ) {
        return true;
      }
      if (!repeat && busyRunId === null) void sendQueuedMessage(next.run.id);
      return true;
    },
    // Leave the key to caret navigation while editing.
    editLatest(repeat) {
      const latest = queued.at(-1);
      if (
        !latest ||
        latest.context?.guest !== undefined ||
        props.editingRunId !== null ||
        props.editBlockedReason !== null ||
        busyRunId !== null
      ) {
        return false;
      }
      if (!repeat) {
        setShowAll(true);
        props.onEditQueuedRun({
          runId: latest.run.id,
          messageId: latest.run.userMessageId,
          text: latest.text,
          attachments: latest.attachments,
        });
      }
      return true;
    },
  }));

  if (items.length === 0) return null;

  const remove = async (runId: RunId) => {
    setBusyRunId(runId);
    await cancel({
      environmentId: props.environmentId,
      input: { threadId: props.threadId, runId },
    });
    setBusyRunId(null);
  };

  const collapsible = items.length > QUEUE_VISIBLE_ROWS;
  const visibleItems = collapsible && !showAll ? items.slice(0, QUEUE_VISIBLE_ROWS - 1) : items;
  const sortableIds = visibleItems.map((item) => String(item.key));

  const move = async (runId: RunId, beforeRunId: RunId | null) => {
    setBusyRunId(runId);
    const result = await reorder({
      environmentId: props.environmentId,
      input: { threadId: props.threadId, runId, beforeRunId },
    });
    setBusyRunId(null);
    if (result?._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title:
          errorDisplayMessage(squashAtomCommandFailure(result), messages) ??
          messages(msg("An error occurred.")),
      });
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    if (event.over === null || event.active.id === event.over.id) return;
    const activeItem = items.find((item) => String(item.key) === String(event.active.id));
    const overItem = items.find((item) => String(item.key) === String(event.over?.id));
    if (
      activeItem === undefined ||
      overItem === undefined ||
      activeItem.runId === null ||
      activeItem.serverIndex === null ||
      overItem.serverIndex === null ||
      !props.canOperateThread ||
      busyRunId !== null ||
      activeItem.runId === props.editingRunId ||
      activeItem.serverIndex === overItem.serverIndex
    ) {
      return;
    }
    const order = queued.map(({ run }) => run.id);
    const [moving] = order.splice(activeItem.serverIndex, 1);
    if (moving === undefined) return;
    order.splice(overItem.serverIndex, 0, moving);
    const beforeRunId = order[order.indexOf(moving) + 1] ?? null;
    void move(activeItem.runId, beforeRunId);
  };

  return (
    <section
      aria-label={gt`${plural(
        { count: items.length },
        {
          one: part`${{ count: items.length }} queued message`,
          other: part`${{ count: items.length }} queued messages`,
        },
      )}`}
      data-thread-queue="true"
      // Anchors the sr-only live region; unanchored, it escapes the composer and scrolls the page.
      className="relative flex w-full flex-col"
    >
      <span className="sr-only" aria-live="polite">
        {gt`${plural(
          { count: items.length },
          {
            one: part`${{ count: items.length }} queued`,
            other: part`${{ count: items.length }} queued`,
          },
        )}`}
      </span>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToVerticalAxis]}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
          <ol className="flex flex-col gap-0.5" id={queueListId}>
            {visibleItems.map((item, position) => {
              const previewText = isAttachmentOnlyBootstrapPrompt(item.text)
                ? ""
                : trimMessageText(
                    composerFileLinksToPlainText(
                      replaceComposerContextReferences(item.text, (reference) => reference.label),
                    ),
                  );
              const isEditing = item.runId !== null && item.runId === props.editingRunId;
              // The server decides on the agent's text, and a goal command can stop the turn.
              const sentText = {
                text: item.message?.text ?? item.text,
                attachments: item.attachments,
              };
              const movesCommandFirst =
                isSlashCommand(sentText) && parseGoalCommand(sentText) === null;
              const canDrag =
                props.canOperateThread &&
                item.serverIndex !== null &&
                queued.length > 1 &&
                !isEditing &&
                busyRunId === null;
              const editDisabled =
                item.runId === null ||
                !item.editable ||
                busyRunId !== null ||
                props.editBlockedReason !== null;
              return (
                <SortableQueuedRow
                  key={item.key}
                  id={String(item.key)}
                  disabled={!canDrag}
                  ariaLabel={gt`Queued message ${{ position: position + 1 }} of ${{ total: items.length }}, not sent`}
                  ariaPosInSet={position + 1}
                  ariaSetSize={items.length}
                  ariaCurrent={isEditing ? "true" : undefined}
                  className={cn(
                    "group/queued flex min-h-7 w-full min-w-0 items-center gap-2 rounded-sm ps-1.5 pe-0.5 text-ui",
                    isEditing ? "bg-foreground/4 text-foreground" : "text-foreground",
                  )}
                >
                  <QueuedTrayRow
                    environmentId={props.environmentId}
                    message={item.message}
                    previewText={previewText}
                    thumbnails={item.thumbnails}
                    onOpenThread={props.onOpenThread}
                    onImageExpand={props.onImageExpand}
                  />
                  <span className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground">
                    {item.pending ? (
                      <span className="flex items-center gap-1 px-1">
                        <Clock3Icon aria-hidden className="size-3" />
                        <T>Saving</T>
                      </span>
                    ) : null}
                    {isEditing ? (
                      <>
                        <span className="px-1 text-foreground">
                          <T>Editing in the composer</T>
                        </span>
                        <Button
                          size="xs"
                          variant="ghost"
                          aria-label={gt`Cancel editing queued message`}
                          onClick={props.onCancelEdit}
                        >
                          <T>Cancel</T>
                        </Button>
                      </>
                    ) : null}
                    {canSendRun(item.startsOwnTurn, item.stopBlocksPromotion) && !isEditing ? (
                      <SharedTooltipTrigger
                        render={<span className="flex shrink-0" />}
                        label={
                          item.serverIndex === 0 && steerShortcutLabel
                            ? workflow?.canSendNow
                              ? gt`Start a turn with this message (${{ shortcut: steerShortcutLabel }})`
                              : workflow?.promoteSkipsCompaction
                                ? gt`Skip compaction and send this message (${{ shortcut: steerShortcutLabel }})`
                                : movesCommandFirst
                                  ? gt`Move this command to the front of the queue (${{ shortcut: steerShortcutLabel }})`
                                  : gt`Send into the current turn (${{ shortcut: steerShortcutLabel }})`
                            : workflow?.canSendNow
                              ? gt`Start a turn with this message`
                              : workflow?.promoteSkipsCompaction
                                ? gt`Skip compaction and send this message`
                                : movesCommandFirst
                                  ? gt`Move this command to the front of the queue`
                                  : gt`Send into the current turn`
                        }
                      >
                        <Button
                          size="xs"
                          variant="ghost-muted"
                          disabled={item.runId === null || busyRunId !== null}
                          onClick={() => {
                            if (item.runId !== null) {
                              void sendQueuedMessage(item.runId);
                            }
                          }}
                        >
                          <CornerUpRightIcon />
                          {workflow?.canSendNow ? <T>Send now</T> : <T>Steer</T>}
                        </Button>
                      </SharedTooltipTrigger>
                    ) : null}
                    {isEditing ? null : (
                      <>
                        <SharedTooltipTrigger
                          render={
                            <Button
                              size="icon-xs"
                              variant="ghost-muted"
                              aria-label={gt`Remove queued message`}
                              disabled={item.runId === null || busyRunId !== null}
                              onClick={() => {
                                if (item.runId !== null) void remove(item.runId);
                              }}
                            />
                          }
                          label={
                            <>
                              <T>Remove from queue</T>
                            </>
                          }
                        >
                          <Trash2Icon />
                        </SharedTooltipTrigger>
                        <SharedTooltipTrigger
                          render={
                            <Button
                              size="icon-xs"
                              variant="ghost-muted"
                              aria-label={gt`Edit in the composer`}
                              disabled={editDisabled}
                              onClick={() => {
                                if (item.runId !== null && item.messageId !== null) {
                                  props.onEditQueuedRun({
                                    runId: item.runId,
                                    messageId: item.messageId,
                                    text: item.text,
                                    attachments: item.attachments,
                                  });
                                }
                              }}
                            />
                          }
                          label={
                            props.editBlockedReason ??
                            (item.serverIndex === queued.length - 1 && props.editShortcutLabel
                              ? gt`Edit in the composer (${{ shortcut: props.editShortcutLabel }})`
                              : gt`Edit in the composer`)
                          }
                        >
                          <PencilIcon />
                        </SharedTooltipTrigger>
                      </>
                    )}
                  </span>
                </SortableQueuedRow>
              );
            })}
          </ol>
        </SortableContext>
      </DndContext>
      {collapsible ? (
        <div className="ps-1.5 pt-0.5 text-xs pointer-coarse:[&_[data-slot=inline-button]]:relative pointer-coarse:[&_[data-slot=inline-button]]:after:absolute pointer-coarse:[&_[data-slot=inline-button]]:after:-inset-x-1.5 pointer-coarse:[&_[data-slot=inline-button]]:after:-inset-y-3.5">
          <InlineButton
            tone="muted"
            aria-expanded={showAll}
            aria-controls={queueListId}
            // Keep the composer focused; keyboard activation still works.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => setShowAll((value) => !value)}
          >
            {showAll
              ? gt`Show fewer`
              : gt`${plural(
                  { count: items.length },
                  {
                    one: part`Show all ${{ count: items.length }} queued`,
                    other: part`Show all ${{ count: items.length }} queued`,
                  },
                )}`}
            <ChevronDownIcon
              aria-hidden
              className={cn(
                "size-3.5 transition-transform duration-150 motion-reduce:transition-none",
                showAll && "rotate-180",
              )}
            />
          </InlineButton>
        </div>
      ) : null}
    </section>
  );
}

function SortableQueuedRow({
  id,
  disabled,
  ariaLabel,
  ariaPosInSet,
  ariaSetSize,
  ariaCurrent,
  className,
  children,
}: {
  readonly id: string;
  readonly disabled: boolean;
  readonly ariaLabel: string;
  readonly ariaPosInSet: number;
  readonly ariaSetSize: number;
  readonly ariaCurrent: "true" | undefined;
  readonly className: string;
  readonly children: ReactNode;
}) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...(disabled ? {} : listeners)}
      aria-label={ariaLabel}
      aria-posinset={ariaPosInSet}
      aria-setsize={ariaSetSize}
      aria-current={ariaCurrent}
      className={cn(
        className,
        !disabled && "cursor-grab touch-none active:cursor-grabbing",
        isDragging && "relative z-10 bg-background shadow-sm",
      )}
    >
      {children}
    </li>
  );
}

type QueuedRunMessage = NonNullable<ThreadQueueProjection["messages"][number]>;

/** One queued turn as a tray row: who sent it, its first line, and its images. */
function QueuedTrayRow(props: {
  readonly environmentId: EnvironmentId;
  readonly message: QueuedRunMessage | undefined;
  readonly previewText: string;
  readonly thumbnails: ReadonlyArray<ChatImageAttachment>;
  readonly onOpenThread: (threadId: ThreadId, environmentId?: EnvironmentId) => void;
  readonly onImageExpand: (preview: ExpandedImagePreview) => void;
}) {
  const gt = useGT();
  const presentation = props.message ? resolveUserMessagePresentation(props.message) : null;
  const attribution = presentation?.attribution ?? null;
  const scheduledTaskId = presentation?.scheduledTaskId;
  const senderThreadId = props.message?.senderThreadId;
  // A linked environment's agent sent it from a thread there.
  const senderRef =
    props.message?.linkedSender ??
    (senderThreadId === undefined ? null : scopeThreadRef(props.environmentId, senderThreadId));
  const taskTitle = useScheduledTaskTitle(props.environmentId, scheduledTaskId);
  const senderShellTitle = useQuietThreadShellSelector(
    attribution === "agent" ? senderRef : null,
    selectShellTitle,
  );
  const linkedSenderEnvironment = useEnvironment(
    props.message?.linkedSender?.environmentId ?? null,
  );
  const senderTitle = senderShellTitle || props.message?.linkedSender?.title.trim();
  const source =
    attribution === "automation"
      ? { icon: CalendarClockIcon, label: taskTitle ?? gt`Automation` }
      : attribution === "agent"
        ? {
            icon: MessagesSquareIcon,
            label:
              senderTitle ||
              gt({ context: "fallback name of the agent that sent a message" })`Agent`,
          }
        : attribution === "t3code"
          ? { icon: QueuedIcon, label: gt`Sent by T3 Code` }
          : null;
  const Icon = source?.icon ?? QueuedIcon;
  const plainText = attribution === "automation" || attribution === "agent";
  const canOpenSender =
    attribution === "agent" &&
    senderRef !== null &&
    // Only an environment this client is connected to can open the sender's thread there.
    (props.message?.linkedSender === undefined || linkedSenderEnvironment !== null);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      {presentation?.guestName === undefined ? null : (
        <GuestMessageName name={presentation.guestName} />
      )}
      {source && source.icon !== QueuedIcon ? (
        canOpenSender ? (
          <span className="max-w-40 shrink-0 truncate">
            <InlineButton
              tone="muted"
              onClick={() => props.onOpenThread(senderRef.threadId, senderRef.environmentId)}
            >
              {source.label}
            </InlineButton>
          </span>
        ) : scheduledTaskId ? (
          <span className="max-w-40 shrink-0 truncate">
            <InlineButton
              tone="muted"
              render={
                <Link
                  to="/settings/scheduled-tasks"
                  search={{ environmentId: props.environmentId, taskId: scheduledTaskId }}
                />
              }
            >
              {source.label}
            </InlineButton>
          </span>
        ) : (
          <span className="max-w-40 shrink-0 truncate text-muted-foreground">{source.label}</span>
        )
      ) : null}
      {props.thumbnails.length > 0 ? (
        <span className="flex shrink-0 items-center gap-1">
          {props.thumbnails.map((thumbnail) => (
            <button
              key={thumbnail.id}
              type="button"
              aria-label={gt`Preview ${{ name: thumbnail.name }}`}
              disabled={!thumbnail.previewUrl}
              className="size-5 overflow-hidden rounded-xs border border-border/70 bg-background enabled:cursor-zoom-in"
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                const preview = buildExpandedImagePreview(props.thumbnails, thumbnail.id);
                if (preview) props.onImageExpand(preview);
              }}
            >
              {thumbnail.previewUrl ? (
                <img
                  src={thumbnail.previewUrl}
                  alt={thumbnail.name}
                  className="size-full object-cover"
                />
              ) : (
                <span aria-label={thumbnail.name} className="block size-full bg-muted/60" />
              )}
            </button>
          ))}
        </span>
      ) : null}
      {/* One line, as typed: the full text stays in the node for copy and screen readers. */}
      <QueuedTrayText text={props.previewText} plainText={plainText} />
    </span>
  );
}

function QueuedTrayText({
  text,
  plainText,
}: {
  readonly text: string;
  readonly plainText: boolean;
}) {
  if (plainText) {
    const plain = assistantCitationsToPlainText(text);
    return (
      <span
        className="block max-h-5 min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-pre leading-5"
        dir={markdownProseDirection(plain)}
      >
        {plain}
      </span>
    );
  }
  // Keep chips on the visible first line so Tab never focuses a link clipped below max-h-5.
  const firstNewline = text.indexOf("\n");
  const firstLine = firstNewline === -1 ? text : text.slice(0, firstNewline);
  const rest = firstNewline === -1 ? "" : assistantCitationsToPlainText(text.slice(firstNewline));
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const { citation, start, end } of collectAssistantCitations(firstLine)) {
    if (start > cursor) parts.push(firstLine.slice(cursor, start));
    parts.push(<AssistantCitationChip key={start} citation={citation} />);
    cursor = end;
  }
  if (cursor < firstLine.length) parts.push(firstLine.slice(cursor));
  if (rest) parts.push(rest);
  const prose = parts.filter((part) => typeof part === "string").join(" ");
  return (
    <span
      className="block max-h-5 min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-pre leading-5"
      dir={markdownProseDirection(prose)}
    >
      {parts}
    </span>
  );
}
