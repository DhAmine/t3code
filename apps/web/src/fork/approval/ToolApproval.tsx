/*
 * Fork: structure adapted from beUI "Tool Approval" (github.com/starc007/ui-components,
 * MIT, © Saurabh). Motion, shiki and its status machine are dropped: the card reads
 * T3 Code's pending approval and its actions come from the existing approval options.
 */
import { ChevronDownIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { cn } from "~/lib/utils";

export interface ToolApprovalDetailRow {
  id: string;
  label: ReactNode;
  value: ReactNode;
}

export function ToolApproval({
  icon,
  title,
  tool,
  status,
  aside,
  description,
  detailRows = [],
  details,
  detailsLabel,
  hideDetailsLabel,
  defaultOpen = false,
  actions,
  footerNote,
  className,
  ...groupProps
}: {
  icon: ReactNode;
  title: ReactNode;
  tool?: ReactNode;
  status: ReactNode;
  aside?: ReactNode;
  description?: ReactNode;
  detailRows?: ReadonlyArray<ToolApprovalDetailRow>;
  details?: ReactNode;
  detailsLabel: string;
  hideDetailsLabel: string;
  defaultOpen?: boolean;
  actions?: ReactNode;
  footerNote?: ReactNode;
  className?: string;
  "aria-label": string;
  "data-v2-item-type"?: string;
}) {
  const detailsId = useId();
  const [open, setOpen] = useState(defaultOpen);
  const hasDetails = detailRows.length > 0 || details != null;
  return (
    <div
      role="group"
      {...groupProps}
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-2xl border border-foreground/10 bg-popover text-popover-foreground",
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-3 p-4">
        <span
          aria-hidden
          className="grid size-8 shrink-0 place-items-center rounded-full border border-foreground/10 bg-foreground/4 text-foreground [&_svg]:size-4"
        >
          {icon}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="text-sm font-medium text-foreground wrap-anywhere">{title}</div>
              {tool ? <div className="min-w-0 text-muted-foreground">{tool}</div> : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {aside}
              <span className="rounded-full border border-status-warning/40 bg-status-warning-surface px-2.5 py-0.5 text-2xs font-medium text-status-warning">
                {status}
              </span>
            </div>
          </div>
          {description ? (
            <div className="text-ui leading-5 text-secondary-foreground select-text wrap-anywhere">
              {description}
            </div>
          ) : null}
          {hasDetails ? (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={detailsId}
              onClick={() => setOpen(!open)}
              className="inline-flex w-fit items-center gap-1 rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {open ? hideDetailsLabel : detailsLabel}
              <ChevronDownIcon
                aria-hidden
                className={cn("size-3.5 transition-transform", open && "rotate-180")}
              />
            </button>
          ) : null}
          {hasDetails && open ? (
            <div
              id={detailsId}
              data-tool-approval-details=""
              className="flex min-w-0 flex-col gap-2 rounded-2xl border border-foreground/8 bg-background px-3.5 py-3"
            >
              {detailRows.length > 0 ? (
                <dl className="flex min-w-0 flex-col gap-2 text-xs">
                  {detailRows.map((row) => (
                    <div key={row.id} className="flex min-w-0 gap-3">
                      <dt className="w-28 shrink-0 text-muted-foreground">{row.label}</dt>
                      <dd className="min-w-0 font-mono text-foreground select-text wrap-anywhere">
                        {row.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {details}
            </div>
          ) : null}
        </div>
      </div>
      {actions || footerNote ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-foreground/8 px-4 py-3">
          {actions}
          {footerNote}
        </div>
      ) : null}
    </div>
  );
}
