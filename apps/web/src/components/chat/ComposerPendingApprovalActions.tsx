import {
  AuthSettingsWriteScope,
  type EnvironmentId,
  type ProviderApprovalDecision,
  type ProviderApprovalOption,
  type RuntimeRequestId,
} from "@t3tools/contracts";
import { PROJECT_APPROVAL_LABEL } from "@t3tools/client-runtime/state/thread-requests";
import { msg, useGT, useMessages } from "gt-react";
import { memo } from "react";
import { EllipsisIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "../ui/button";
import { cn } from "~/lib/utils";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { composerFloatingLayerProps } from "./composerEventScope";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { Unresolved } from "~/i18n/messages";
import { useEnvironmentScope } from "../../state/session";

interface ComposerPendingApprovalActionsProps {
  environmentId: EnvironmentId;
  requestId: RuntimeRequestId;
  isResponding: boolean;
  canRespond: boolean;
  disabled?: boolean;
  /** Fork: the timeline approval card's footer (allow, always allow, quiet deny). */
  appearance?: "default" | "card";
  options?: ReadonlyArray<ProviderApprovalOption> | undefined;
  onRespondToApproval: (
    requestId: RuntimeRequestId,
    decision: ProviderApprovalDecision,
  ) => Promise<unknown>;
}

const DEFAULT_APPROVAL_OPTIONS = [
  {
    decision: "cancel",
    label: msg({ context: "verb, response to an approval request" })`Cancel`,
  },
  {
    decision: "decline",
    label: msg({ context: "verb, response to an approval request" })`Decline`,
  },
  { decision: "acceptForSession", label: msg("Always allow this session") },
  {
    decision: "accept",
    label: msg({ context: "verb, response to an approval request" })`Approve`,
  },
] satisfies ReadonlyArray<Unresolved<ProviderApprovalOption>>;

export const ComposerPendingApprovalActions = memo(function ComposerPendingApprovalActions({
  environmentId,
  requestId,
  isResponding,
  canRespond,
  disabled = false,
  appearance = "default",
  options: providerOptions,
  onRespondToApproval,
}: ComposerPendingApprovalActionsProps) {
  const gt = useGT();
  const m = useMessages();
  const canRememberApproval = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  // Provider options carry server-authored labels; only the built-in defaults are translated.
  const options: ReadonlyArray<ProviderApprovalOption> =
    providerOptions ??
    DEFAULT_APPROVAL_OPTIONS.map((option) => ({ ...option, label: m(option.label) }));
  const card = appearance === "card";
  const primaryDecisions = card ? ["accept", "acceptForSession", "decline"] : ["decline", "accept"];
  const primaryOptions = options
    .filter((option) => primaryDecisions.includes(option.decision))
    .toSorted(
      (a, b) => primaryDecisions.indexOf(a.decision) - primaryDecisions.indexOf(b.decision),
    );
  const moreOptions = options.filter(
    (option) =>
      !primaryDecisions.includes(option.decision) &&
      (option.scope !== "project" || canRememberApproval),
  );

  return (
    <>
      {primaryOptions.map((option) => {
        const buttonProps = {
          disabled: disabled || isResponding || !canRespond,
          "aria-description": option.warning,
          onClick: () => {
            if (!disabled && !isResponding && canRespond) {
              void onRespondToApproval(requestId, option.decision);
            }
          },
        };
        const content = (
          <>
            {option.warning ? <TriangleAlertIcon className="size-3 shrink-0" /> : null}
            <span>{option.label}</span>
          </>
        );
        const button = card ? (
          <button
            key={option.decision}
            type="button"
            {...buttonProps}
            className={cn(
              "inline-flex min-h-7 items-center gap-1.5 rounded-full px-3.5 py-1 text-start text-ui font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-60",
              option.decision === "accept"
                ? "bg-button-primary text-button-primary-foreground hover:opacity-90"
                : option.decision === "decline"
                  ? "px-2.5 text-xs text-muted-foreground hover:text-foreground"
                  : "border border-foreground/10 bg-foreground/4 text-foreground hover:bg-foreground/8",
            )}
          >
            {content}
          </button>
        ) : (
          <Button
            key={option.decision}
            {...buttonProps}
            size="sm-multiline"
            variant={option.decision === "accept" ? "default" : "outline"}
          >
            {content}
          </Button>
        );
        return option.warning ? (
          <SharedTooltipTrigger key={option.decision} render={button} label={option.warning} />
        ) : (
          button
        );
      })}
      {moreOptions.length > 0 ? (
        <Menu>
          <MenuTrigger
            disabled={disabled || isResponding || !canRespond}
            render={
              card ? (
                <button
                  type="button"
                  aria-label={gt`More approval options`}
                  className="ms-auto inline-flex size-7 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-60 [&_svg]:size-4"
                />
              ) : (
                <Button size="icon-sm" variant="outline" aria-label={gt`More approval options`} />
              )
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup {...composerFloatingLayerProps} side="top" align="end" width="content">
            {moreOptions.map((option) => {
              const item = (
                <MenuItem
                  key={option.decision}
                  disabled={disabled || isResponding || !canRespond}
                  aria-description={option.warning}
                  onClick={() => {
                    if (!disabled && !isResponding && canRespond)
                      void onRespondToApproval(requestId, option.decision);
                  }}
                >
                  {option.warning ? <TriangleAlertIcon className="size-3 text-warning" /> : null}
                  <span className="min-w-0 whitespace-normal wrap-break-word">
                    {option.scope === "project" ? m(PROJECT_APPROVAL_LABEL) : option.label}
                  </span>
                </MenuItem>
              );
              return option.warning ? (
                <SharedTooltipTrigger key={option.decision} render={item} label={option.warning} />
              ) : (
                item
              );
            })}
          </MenuPopup>
        </Menu>
      ) : null}
    </>
  );
});
