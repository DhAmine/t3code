import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useMatches } from "@tanstack/react-router";
import { useState } from "react";

import {
  getAppModalReturnThreadTarget,
  isAppModalPage,
  isSettingsPage,
} from "../components/sidebar/mainAppLocation";
import type { ThreadRouteTarget } from "../threadRoutes";
import { useThreadRouteTarget } from "./useThreadRouteTarget";

function threadRouteTargetKey(target: ThreadRouteTarget | null) {
  if (!target) return null;
  return target.kind === "server" ? scopedThreadKey(target.threadRef) : target.draftId;
}

/**
 * Usage renders over the thread that opened it; that thread stays the shown one. Settings is
 * a page with no thread, and keeps the thread it was opened from for a Usage modal on top.
 */
export function useShownThreadRouteTarget() {
  const routeTarget = useThreadRouteTarget();
  // Read matches, not location, so this agrees with the params useThreadRouteTarget reads.
  const settingsOpen = useMatches({
    select: (matches) => matches.some((match) => isSettingsPage(match.pathname)),
  });
  const modalOpen = useMatches({
    select: (matches) =>
      matches.some((match) => isAppModalPage(match.pathname) && !isSettingsPage(match.pathname)),
  });
  const [backgroundTarget, setBackgroundTarget] = useState(() =>
    modalOpen || settingsOpen ? getAppModalReturnThreadTarget() : routeTarget,
  );
  if (
    !modalOpen &&
    !settingsOpen &&
    threadRouteTargetKey(backgroundTarget) !== threadRouteTargetKey(routeTarget)
  ) {
    setBackgroundTarget(routeTarget);
  }
  return { shownTarget: modalOpen ? backgroundTarget : routeTarget, modalOpen };
}
