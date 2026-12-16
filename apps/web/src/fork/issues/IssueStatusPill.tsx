import type { IssueState } from "@t3tools/contracts";

import { Badge } from "~/components/ui/badge";
import { cn } from "~/lib/utils";

import { issueStatusTone } from "./issueStatus";

/** A tracker status in a colour that tells its workflow step apart from its neighbours. */
export function IssueStatusPill({
  state,
  className,
}: {
  state: Pick<IssueState, "name" | "category" | "stage" | "closeReason">;
  className?: string | undefined;
}) {
  return (
    <Badge
      variant={issueStatusTone(state)}
      className={cn("max-w-44", className)}
      title={state.name}
    >
      <span className="min-w-0 truncate">{state.name}</span>
    </Badge>
  );
}
