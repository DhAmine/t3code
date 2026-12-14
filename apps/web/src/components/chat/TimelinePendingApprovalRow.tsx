import {
  FULL_ACCESS_OVERRIDE_QUESTION,
  fullAccessOverrideExplanation,
  PUSH_HOOKS_APPROVAL_LABEL,
  PUSH_HOOKS_APPROVAL_QUESTION,
} from "@t3tools/client-runtime/state/thread-requests";
import { msg, T, useGT, useMessages, type Msg } from "gt-react";
import {
  FileSearchIcon,
  FilePenLineIcon,
  GitBranchIcon,
  ShieldCheckIcon,
  SquareTerminalIcon,
} from "lucide-react";
import { ToolApproval } from "~/fork/approval/ToolApproval";
import { memo, use } from "react";
import { type PendingApproval } from "../../session-logic";
import { InlineButton } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { ApprovalText } from "./ApprovalText";
import { ComposerPendingApprovalActions } from "./ComposerPendingApprovalActions";
import { PushHooksApprovalDetails } from "./PushHooksApprovalDetails";
import { TimelineRowCtx } from "./timelineRowContext";

const APPROVAL_PRESENTATION = {
  command: {
    label: msg("Command approval"),
    detailLabel: msg({ context: "noun, shell command awaiting approval" })`Command`,
  },
  "file-change": { label: msg("File change approval"), detailLabel: msg("File change") },
  "file-read": { label: msg("File read approval"), detailLabel: msg("File to read") },
  permission: { label: msg("App permission approval"), detailLabel: msg("Permission request") },
  "mcp-elicitation": { label: msg("App access approval"), detailLabel: msg("App access request") },
} satisfies Record<PendingApproval["requestKind"], { label: string; detailLabel: string | Msg }>;

/** A pending approval as one card: what is asked, the request itself, then the answers. */
export const TimelinePendingApprovalRow = memo(function TimelinePendingApprovalRow({
  approval,
}: {
  approval: PendingApproval;
}) {
  const { respondingRequestIds, canOperateThread, onRespondToApproval, activeThreadEnvironmentId } =
    use(TimelineRowCtx);
  const m = useMessages();
  const gt = useGT();
  const presentation = APPROVAL_PRESENTATION[approval.requestKind];
  // T3 Code's own question reads as the app asking: a plain sentence, then what it names.
  const { pushHooks } = approval;
  const label = pushHooks ? PUSH_HOOKS_APPROVAL_LABEL : presentation.label;
  const canRespond = approval.responseCapability === "live";
  // Fork: the card is the design's tool-approval card (fork/approval/ToolApproval).
  return (
    <ToolApproval
      aria-label={m(label)}
      data-v2-item-type="approval_request"
      className="my-1.5"
      icon={<ApprovalKindIcon kind={approval.requestKind} pushHooks={Boolean(pushHooks)} />}
      title={
        pushHooks ? (
          m(PUSH_HOOKS_APPROVAL_QUESTION)
        ) : (
          <>
            {m(label)}
            {approval.appName ? (
              <span className="ms-2 font-normal text-muted-foreground">{approval.appName}</span>
            ) : null}
          </>
        )
      }
      tool={
        pushHooks ? undefined : (
          <ApprovalText
            text={approval.detail || m(presentation.label)}
            label={m(presentation.detailLabel)}
            className="text-muted-foreground"
          />
        )
      }
      status={gt`Needs approval`}
      aside={
        approval.fullAccessOverride ? (
          <Popover>
            <PopoverTrigger openOnHover render={<InlineButton tone="muted" />}>
              {m(FULL_ACCESS_OVERRIDE_QUESTION)}
            </PopoverTrigger>
            <PopoverPopup
              aria-label={m(FULL_ACCESS_OVERRIDE_QUESTION)}
              tooltipStyle
              side="top"
              className="max-w-[min(22rem,calc(100vw-2rem))] whitespace-normal"
            >
              {fullAccessOverrideExplanation(approval.fullAccessOverride, m)}
            </PopoverPopup>
          </Popover>
        ) : null
      }
      description={approval.reason}
      detailRows={
        pushHooks ? [] : [{ id: "tool", label: gt`Tool`, value: m(presentation.detailLabel) }]
      }
      defaultOpen={Boolean(pushHooks)}
      details={pushHooks ? <PushHooksApprovalDetails pushHooks={pushHooks} /> : null}
      detailsLabel={gt`Details`}
      hideDetailsLabel={gt`Hide details`}
      actions={
        canRespond && onRespondToApproval ? (
          <ComposerPendingApprovalActions
            appearance="card"
            environmentId={activeThreadEnvironmentId}
            requestId={approval.requestId}
            disabled={!canOperateThread}
            isResponding={respondingRequestIds.includes(approval.requestId)}
            canRespond={canRespond}
            options={approval.options}
            onRespondToApproval={onRespondToApproval}
          />
        ) : null
      }
      footerNote={
        canRespond ? null : (
          <p className="text-xs text-warning-foreground">
            <T>Provider process is gone. Interrupt or restart the run to respond.</T>
          </p>
        )
      }
    />
  );
});

function ApprovalKindIcon({
  kind,
  pushHooks,
}: {
  kind: PendingApproval["requestKind"];
  pushHooks: boolean;
}) {
  if (pushHooks) return <GitBranchIcon />;
  if (kind === "command") return <SquareTerminalIcon />;
  if (kind === "file-change") return <FilePenLineIcon />;
  if (kind === "file-read") return <FileSearchIcon />;
  return <ShieldCheckIcon />;
}
