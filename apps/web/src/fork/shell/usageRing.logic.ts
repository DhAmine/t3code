// Ring geometry and window choice adapted from Synara's AppRailUsage (MIT, see ./SYNARA-LICENSE).
import type { LimitPool, LimitPoolWindow } from "@t3tools/shared/usageLimits";

/** A ring box is 40px; one ring is 28px across, two nest at 34px and 25px. */
export const RING_BOX = 40;
export const SINGLE_RING = { size: 28, stroke: 2.5 } as const;
export const DOUBLE_RING = { size: 34, stroke: 2.25 } as const;
export const RING_SPACING = 4.5;

/** The rail is one icon wide, so it shows at most this many providers. */
export const MAX_RAIL_USAGE_PROVIDERS = 3;

export type UsageRingTone = "success" | "warning" | "danger";

/** What is left: more than half is fine, a quarter or less is low. */
export function usageRingTone(remainingPercent: number): UsageRingTone {
  if (remainingPercent <= 25) return "danger";
  if (remainingPercent <= 50) return "warning";
  return "success";
}

/**
 * Outermost first: the weekly window, then the 5h (session) one. A pool that reports neither
 * keeps its most constrained window, so a provider with limits never loses its ring.
 */
export function selectRingWindows(pool: LimitPool): readonly LimitPoolWindow[] {
  const weekly = pool.windows.find((window) => window.kind === "weekly");
  const session = pool.windows.find((window) => window.kind === "session");
  const chosen = [weekly, session].filter((window) => window !== undefined);
  if (chosen.length > 0) return chosen;
  const [tightest] = pool.windows.toSorted(
    (left, right) => left.remainingPercent - right.remainingPercent,
  );
  return tightest ? [tightest] : [];
}
