// Fork: the shortcut rail (Figma 124:298), left of the thread sidebar on md and wider. Below md
// the sidebar sheet keeps these entries in its footer instead.
import { useAtomValue } from "@effect/atom-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { ChartNoAxesColumnIcon, SettingsIcon } from "lucide-react";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { IssueGlyph } from "~/components/issue/issuePresentation";
import { readPullRequestListPreferences } from "~/components/pullRequest/pullRequestListPreferences";
import { SidebarJunction } from "~/components/sidebar/SidebarChrome";
import { useNavigateToMainApp } from "~/components/sidebar/mainAppLocation";
import { useSidebar } from "~/components/ui/sidebar";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { SlidingIndicator } from "~/components/ui/sliding-indicator";
import { isElectron } from "~/env";
import { useHiddenNavigationEntries } from "~/hooks/useHiddenNavigationEntries";
import { cn } from "~/lib/utils";
import { useIssuesSupported, usePullRequestsSupported } from "~/state/environments";
import { hasMcpFailuresAtom } from "~/state/presentation";
import home from "../icons/figma/home.svg?raw";
import programmingArrows from "../icons/figma/programming-arrows.svg?raw";
import { figmaIcon } from "../icons/figmaIcon";
import { useOpenIssues } from "../issues/IssueSourceSwitch";
import { RailUsageRings } from "./RailUsageRings";

/** Matches `--app-rail-width` in ./shell.css. */
export const SHORTCUT_RAIL_WIDTH = 56;
/** Matches `--app-frame-gutter` in ./shell.css. */
export const APP_FRAME_GUTTER = 8;

/**
 * The content's top-right corner, where the title bar meets the right gutter (Figma "App shell").
 * Fixed to the window because every page draws its own title bar inside its inset.
 */
export function AppFrameJunction() {
  return (
    <span
      aria-hidden
      className="pointer-events-none fixed top-(--workspace-topbar-height) right-(--app-frame-gutter) z-20 hidden size-3.5 md:block"
      style={{
        background:
          "radial-gradient(circle at 0 100%, transparent 14px, var(--toolbar-background) 14.5px)",
      }}
    />
  );
}

const HomeIcon = figmaIcon("House", home);
const PullRequestsIcon = figmaIcon("GitCompareArrows", programmingArrows);

type RailPage = "pullRequests" | "issues" | "usage" | "settings";

function railPageFor(pathname: string): RailPage | null {
  if (pathname === "/pull-requests") return "pullRequests";
  if (pathname === "/issues") return "issues";
  // Fork: Jira is a source of the Issues page.
  if (pathname === "/jira") return "issues";
  if (pathname === "/usage") return "usage";
  if (/^\/settings(\/|$)/.test(pathname)) return "settings";
  return null;
}

function RailButton({
  label,
  active,
  onClick,
  children,
}: {
  readonly label: string;
  readonly active: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={label}
          aria-current={active ? "page" : undefined}
          className={cn(
            "relative z-1 flex size-10 shrink-0 items-center justify-center rounded-(--rail-button-radius) text-(--toolbar-foreground) outline-none transition-colors duration-(--ui-animation-duration-fast) ease-out [-webkit-app-region:no-drag] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none [&_svg]:size-4 [&_svg]:transition-transform [&_svg]:duration-(--ui-animation-duration-fast) [&_svg]:ease-out active:[&_svg]:scale-90 motion-reduce:[&_svg]:transition-none motion-reduce:active:[&_svg]:scale-100",
            active
              ? "bg-(--toolbar-control) in-data-indicator-active:bg-transparent"
              : "hover:bg-(--toolbar-control-hover)",
          )}
          onClick={onClick}
        />
      }
      label={label}
      side="right"
    >
      {children}
    </SharedTooltipTrigger>
  );
}

export function ShortcutRail() {
  const gt = useGT();
  const navigate = useNavigate();
  const openIssues = useOpenIssues();
  const navigateToMainApp = useNavigateToMainApp();
  const page = useLocation({ select: (location) => railPageFor(location.pathname) });
  const hasMcpFailures = useAtomValue(hasMcpFailuresAtom);
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const [hiddenEntries] = useHiddenNavigationEntries();
  const showIssues = issuesSupported && !hiddenEntries.includes("issues");
  const { open: threadSidebarOpen } = useSidebar();
  // Settings draws its own corners beside its nav.
  const onRailTab = page === "pullRequests" || page === "issues";
  const showContentJunctions = (!threadSidebarOpen || onRailTab) && page !== "settings";

  return (
    <nav
      aria-label={gt`App`}
      className={cn(
        "fixed inset-y-0 left-0 z-20 hidden w-(--app-rail-width) flex-col items-center bg-(--toolbar-background) px-2 pb-3 md:flex",
        // Usage opens as a modal (AppRouteModal) that leaves the rail usable.
        page === "usage" && "z-[60]",
      )}
      data-shortcut-rail=""
    >
      {showContentJunctions ? (
        <>
          <SidebarJunction edge="top" className="top-(--workspace-topbar-height) left-full" />
          <SidebarJunction edge="bottom" className="bottom-(--app-frame-gutter) left-full" />
        </>
      ) : null}
      {/* The sidebar toggle floats over this band (see SidebarControl). */}
      <div
        aria-hidden
        className={cn(
          "h-[var(--workspace-topbar-height)] w-full shrink-0",
          isElectron && "drag-region",
        )}
      />
      <div className="relative flex min-h-0 flex-1 flex-col items-center gap-1.5 overflow-y-auto pt-2.5 [scrollbar-width:none]">
        <SlidingIndicator activeSelector='[aria-current="page"]' variant="rail" />
        <RailButton
          label={gt({ context: "rail link back to threads and chat" })`Home`}
          active={page === null}
          onClick={() => void navigateToMainApp()}
        >
          <HomeIcon />
        </RailButton>
        {pullRequestsSupported && !hiddenEntries.includes("pullRequests") ? (
          <RailButton
            label={gt`Pull requests`}
            active={page === "pullRequests"}
            onClick={() =>
              void navigate({ to: "/pull-requests", search: readPullRequestListPreferences() })
            }
          >
            <PullRequestsIcon />
          </RailButton>
        ) : null}
        {showIssues ? (
          <RailButton
            label={gt({ context: "sidebar link to the list of issues" })`Issues`}
            active={page === "issues"}
            onClick={() => void openIssues()}
          >
            <IssueGlyph.page />
          </RailButton>
        ) : null}
        {!hiddenEntries.includes("usage") ? (
          <RailButton
            label={gt`Usage`}
            active={page === "usage"}
            onClick={() => void navigate({ to: "/usage" })}
          >
            <ChartNoAxesColumnIcon />
          </RailButton>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col items-center gap-1.5 pt-1.5">
        {!hiddenEntries.includes("usage") ? <RailUsageRings /> : null}
        <div aria-hidden className="my-1.5 h-px w-[22px] bg-(--toolbar-control)" />
        <RailButton
          label={gt`Settings`}
          active={page === "settings"}
          onClick={() => void navigate({ to: "/settings" })}
        >
          <SettingsIcon />
          {hasMcpFailures ? (
            <span
              aria-hidden
              className="absolute top-2 right-2 size-2 rounded-full bg-warning ring-2 ring-(--toolbar-background)"
            />
          ) : null}
        </RailButton>
      </div>
    </nav>
  );
}
