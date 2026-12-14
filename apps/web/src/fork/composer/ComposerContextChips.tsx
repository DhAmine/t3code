import { FolderIcon } from "lucide-react";
import { useGT } from "gt-react";

import { cn } from "~/lib/utils";

/** The project this thread runs in, first in the row under the composer. */
export function ComposerProjectChip({ title }: { title: string }) {
  return (
    <span className="order-first flex min-w-0" data-composer-context-control>
      <FolderIcon aria-hidden="true" />
      <span
        data-composer-label
        className="min-w-0 truncate group-data-[compact]/composer-context:hidden"
      >
        {title}
      </span>
    </span>
  );
}

const RING_RADIUS = 5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** How much of the model's context window the thread has used. */
export function ComposerContextUsageChip({ usedPercent }: { usedPercent: number }) {
  const gt = useGT();
  const percent = Math.round(Math.max(0, Math.min(100, usedPercent)));
  return (
    <span
      className="flex"
      data-composer-context-control
      aria-label={gt`${{ percent }}% of the context window used`}
    >
      <svg viewBox="0 0 14 14" className="size-3.5 -rotate-90" aria-hidden="true">
        <circle
          cx="7"
          cy="7"
          r={RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.2"
          strokeWidth="1.5"
        />
        <circle
          cx="7"
          cy="7"
          r={RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={RING_CIRCUMFERENCE * (1 - percent / 100)}
        />
      </svg>
      <span
        aria-hidden="true"
        data-composer-label
        className="text-muted-foreground group-data-[compact]/composer-context:hidden"
      >
        {gt`${{ percent }}% context`}
      </span>
    </span>
  );
}

/** Whether the chip's machine is connected: the dot after its name in Figma 14:2. */
export function EnvironmentOnlineDot({ online }: { online: boolean | undefined }) {
  if (online === undefined) return null;
  return (
    <span
      aria-hidden="true"
      data-environment-online={online}
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        online ? "bg-status-online" : "bg-muted-foreground/50",
      )}
    />
  );
}
