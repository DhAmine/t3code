import { workspaceAreaProps } from "../lib/workspaceFocus";
import { Link, Outlet, createFileRoute, useLocation, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { T, useGT, useMessages, Var } from "gt-react";
import { ArrowLeftIcon, RotateCcwIcon } from "lucide-react";
import { Button } from "../components/ui/button";
import { Spinner } from "../components/ui/spinner";
import { cn } from "../lib/utils";
import { useSettingsRestore } from "../components/settings/SettingsPanels";

import { isElectron } from "../env";
import { useCloseAppModal } from "../components/sidebar/mainAppLocation";
import { closeOpenPopups } from "../components/ui/open-popups";
import { SidebarInset } from "../components/ui/sidebar";
import { BrandMark } from "../fork/shell/BrandMark";
import { useSettingsNav } from "../fork/shell/settingsNav";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { registerCommands } from "../shortcuts/dispatcher";
import { SettingsPageTitle } from "../components/settings/SettingsPageTitle";
import { SettingsSidebarNav } from "../components/settings/SettingsSidebarNav";
import {
  SettingsScopeProvider,
  useSettingsScope,
} from "../components/settings/SettingsScopeContext";
import { useEnvironments } from "../state/environments";
import { SettingsScopeNotice } from "../components/settings/SettingsScopeNotice";
import { SETTINGS_DEVICE_ONLY_PATHS } from "../components/settings/SettingsScopeSentence";
import { SettingsPageContainer } from "../components/settings/settingsLayout";
import { useRenderedSettingsPathname } from "../components/settings/useRenderedSettingsPathname";
import {
  redirectSettingsEntry,
  retainSettingsScope,
  validateSettingsRouteSearch,
} from "../components/settings/settingsScopeNavigation";
import {
  getSettingsSearchTargetScope,
  getThreadAutoSettlementSearchAvailability,
  isSettingsSearchScopeAvailable,
} from "../components/settings/settingsSearch";

function RestoreDeviceDefaultsButton({ onRestored }: { onRestored: () => void }) {
  const { changedSettingLabels, restoreDefaults } = useSettingsRestore(onRestored);
  return (
    <Button
      size="xs"
      variant="ghost"
      disabled={changedSettingLabels.length === 0}
      onClick={() => void restoreDefaults()}
    >
      <RotateCcwIcon className="size-3.5" />
      <span className="max-sm:sr-only">
        <T>Restore device defaults</T>
      </span>
    </Button>
  );
}

function SettingsScopeBoundary({ pathname, children }: { pathname: string; children: ReactNode }) {
  const { scope, connectedEnvironments, configPending } = useSettingsScope();
  const { environments } = useEnvironments();
  const gt = useGT();
  const m = useMessages();
  // A pending navigation's hash targets the page still loading, not the one on screen.
  const hash = useLocation({
    select: (location) => (location.pathname === pathname ? location.hash : ""),
  });
  const searchTarget = getSettingsSearchTargetScope(hash);
  const agentFeedbackAvailability = searchTarget?.agentFeedbackOnly
    ? {
        eligibleEnvironmentIds: environments
          .filter(
            (environment) =>
              environment.connection.phase === "connected" &&
              environment.serverConfig?.environment.capabilities.agentFeedback === true,
          )
          .map((environment) => environment.environmentId),
        isTargetAvailable:
          connectedEnvironments.length > 0 &&
          connectedEnvironments.every(
            (environment) =>
              environment.serverConfig?.environment.capabilities.agentFeedback === true,
          ),
      }
    : null;
  const targetAvailability =
    agentFeedbackAvailability ??
    (searchTarget?.requiresThreadAutoSettlement
      ? getThreadAutoSettlementSearchAvailability(environments, scope)
      : null);
  if (
    scope.kind !== "unavailable" &&
    !configPending &&
    searchTarget &&
    targetAvailability &&
    !targetAvailability.isTargetAvailable
  ) {
    return (
      <SettingsScopeNotice
        target="environment"
        targetId={hash}
        eligibleEnvironmentIds={targetAvailability.eligibleEnvironmentIds}
      >
        {targetAvailability.eligibleEnvironmentIds.length > 0
          ? gt`${{ title: m(searchTarget.title) }} requires a supporting environment. Choose one to continue.`
          : gt`${{ title: m(searchTarget.title) }} requires a supporting environment. Connect or update an environment to continue.`}
      </SettingsScopeNotice>
    );
  }
  if (
    scope.kind !== "unavailable" &&
    searchTarget &&
    !isSettingsSearchScopeAvailable(searchTarget.scope, scope.kind)
  ) {
    const target =
      searchTarget.scope === "environment" ||
      searchTarget.scope === "project" ||
      searchTarget.scope === "checkout"
        ? searchTarget.scope
        : "all";
    return (
      <SettingsScopeNotice target={target} targetId={hash}>
        {gt`${{ title: m(searchTarget.title) }} is not available for the selected target. Choose its owning scope to continue.`}
      </SettingsScopeNotice>
    );
  }
  // Scheduled tasks shows disconnected machines itself and must keep an open editor's draft.
  if (
    SETTINGS_DEVICE_ONLY_PATHS.has(pathname) ||
    pathname === "/settings/projects" ||
    pathname === "/settings/scheduled-tasks"
  ) {
    return children;
  }
  if (scope.kind === "unavailable")
    return (
      <SettingsPageContainer>
        <p className="text-sm text-muted-foreground">{scope.message}</p>
      </SettingsPageContainer>
    );
  if (scope.kind === "environment" && configPending) {
    return (
      <SettingsPageContainer>
        <p role="status" className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner size="sm" tone="muted" aria-hidden />
          <T>Loading…</T>
        </p>
      </SettingsPageContainer>
    );
  }
  if (scope.kind === "environment" && connectedEnvironments.length === 0) {
    return (
      <SettingsPageContainer>
        <p className="text-sm text-muted-foreground">
          <T>
            Reconnect <Var>{scope.label}</Var> to change its settings.
          </T>
        </p>
      </SettingsPageContainer>
    );
  }
  return children;
}

const SETTINGS_JUNCTION_CLASS = "pointer-events-none absolute left-0 z-10 hidden size-3.5 md:block";
const JUNCTION_TOP = {
  background:
    "radial-gradient(circle at 100% 100%, transparent 14px, var(--toolbar-background) 14.5px)",
};
const JUNCTION_BOTTOM = {
  background:
    "radial-gradient(circle at 100% 0, transparent 14px, var(--toolbar-background) 14.5px)",
};

// Open popups and dialogs own Esc; Settings only takes it when nothing else is open.
const SETTINGS_ESCAPE_BLOCKERS =
  '[role="dialog"], [aria-modal="true"], [data-slot$="popup"], [data-context-menu="true"], [data-keybinding-capture]';

function blurFocusedWithin(container: HTMLElement | null) {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && container?.contains(focused)) focused.blur();
}

function SettingsBackButton({ onBack }: { onBack: () => void }) {
  const gt = useGT();
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="xs"
          variant="ghost"
          aria-label={gt`Back to app`}
          className="[-webkit-app-region:no-drag]"
          onClick={onBack}
        />
      }
      label={<T>Back to app (Esc)</T>}
      side="bottom"
    >
      <ArrowLeftIcon />
      <T>Back</T>
    </SharedTooltipTrigger>
  );
}

// Fork: the brand mark sits where it does over the thread sidebar, 7px left of centre (Figma 44:2).
function SettingsBrand() {
  const gt = useGT();
  return (
    <div className="-ms-(--workspace-gutter-start) hidden w-64 shrink-0 justify-center pe-3.5 md:flex">
      <Link
        aria-label={gt`T3 Code home`}
        className="flex h-7 items-center rounded-sm px-1 text-foreground outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset [-webkit-app-region:no-drag]"
        to="/"
      >
        <BrandMark className="size-5 shrink-0" />
      </Link>
    </div>
  );
}

function SettingsContentLayout() {
  const gt = useGT();
  const { open: navOpen } = useSettingsNav();
  const contentArea = workspaceAreaProps("settings", 1, gt`Settings content`);
  const navPathname = useLocation({ select: (location) => location.pathname });
  const pathname = useRenderedSettingsPathname();
  const { search, environment } = useSettingsScope();
  const contentScopeKey =
    pathname === "/settings/diagnostics" ||
    pathname === "/settings/providers" ||
    pathname === "/settings/tools"
      ? environment?.environmentId
      : JSON.stringify(search);
  const [restoreSignal, setRestoreSignal] = useState(0);
  const pageRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const closeAppModal = useCloseAppModal();
  // Leaving unmounts a focused field without a blur, so commit-on-blur rows would drop what
  // was typed. Blur first so they commit.
  const leaveSettings = () => {
    blurFocusedWithin(pageRef.current);
    void closeAppModal();
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- popups opened before a keyboard shortcut opened Settings would stay drawn over it
  useEffect(closeOpenPopups, []);
  // A navigation away (Back, a rail entry) unmounts a focused field during a commit, when React
  // no longer delivers its blur. Blur text fields before the navigation renders.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- router listener that blurs a field before navigation unmounts it
  useEffect(
    () =>
      router.subscribe("onBeforeLoad", ({ pathChanged }) => {
        if (pathChanged && document.activeElement?.matches("input, textarea, [contenteditable]")) {
          blurFocusedWithin(pageRef.current);
        }
      }),
    [router],
  );
  // Esc returns to the page Settings was opened from, as it did when Settings was a modal.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the page's Esc command with the shortcut dispatcher
  useEffect(
    () =>
      registerCommands(
        {},
        {
          observe: (event, consumed) => {
            if (consumed || event.repeat || event.isComposing || event.key !== "Escape") return;
            if (document.querySelector(SETTINGS_ESCAPE_BLOCKERS)) return;
            event.preventDefault();
            blurFocusedWithin(pageRef.current);
            void closeAppModal();
          },
        },
      ),
    [closeAppModal],
  );

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron}>
        {navOpen ? <SettingsBrand /> : null}
        <SettingsBackButton onBack={leaveSettings} />
      </WorkspacePageHeader>
      <div
        ref={pageRef}
        tabIndex={-1}
        data-settings-page=""
        className="relative flex min-h-0 flex-1 outline-none"
      >
        {/* The page surface meets the rail and top band in rounded corners (Figma 44:341). */}
        <span aria-hidden className={cn(SETTINGS_JUNCTION_CLASS, "top-0")} style={JUNCTION_TOP} />
        <span
          aria-hidden
          className={cn(SETTINGS_JUNCTION_CLASS, "bottom-0")}
          style={JUNCTION_BOTTOM}
        />
        {/* Fork: the sidebar toggle collapses the settings nav on desktop, apart from the thread sidebar. */}
        <div className={cn("contents", !navOpen && "md:hidden")}>
          <SettingsSidebarNav pathname={navPathname} />
        </div>
        <div {...contentArea} className="flex min-h-0 min-w-0 flex-1 flex-col md:bg-card">
          <header className="shrink-0">
            <div className="mx-auto flex h-12 w-full max-w-4xl items-center gap-3 px-5 sm:px-6 md:h-18">
              <SettingsPageTitle pathname={pathname} />
              <div className="ms-auto flex shrink-0 items-center gap-1">
                {pathname === "/settings/general" ? (
                  <RestoreDeviceDefaultsButton
                    onRestored={() => setRestoreSignal((value) => value + 1)}
                  />
                ) : null}
              </div>
            </div>
          </header>
          <div key={`${contentScopeKey}:${restoreSignal}`} className="min-h-0 flex flex-1 flex-col">
            <SettingsScopeBoundary pathname={pathname}>
              <Outlet />
            </SettingsScopeBoundary>
          </div>
        </div>
      </div>
    </SidebarInset>
  );
}

function SettingsRouteLayout() {
  const rawSearch = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const pathname = useRenderedSettingsPathname();
  return (
    <SettingsScopeProvider
      search={rawSearch}
      singleEnvironment={
        pathname === "/settings/providers" ||
        pathname === "/settings/secrets" ||
        pathname === "/settings/tools"
      }
      deviceOnly={SETTINGS_DEVICE_ONLY_PATHS.has(pathname)}
      onChange={(next) => {
        // Send every axis so retain middleware recognizes "all" as an explicit target.
        void navigate({
          // Read at call time: subscribing would hand every scope consumer a new context value on
          // each click. A pending navigation's target wins over the page still on screen.
          to: router.state.location.pathname,
          search: () => ({
            project: next.project,
            machine: next.machine,
            checkout: next.checkout,
          }),
          hash: "",
          resetScroll: false,
        });
      }}
    >
      <SettingsContentLayout />
    </SettingsScopeProvider>
  );
}

export const Route = createFileRoute("/_chat/settings")({
  validateSearch: validateSettingsRouteSearch,
  search: { middlewares: [retainSettingsScope] },
  beforeLoad: redirectSettingsEntry,
  component: SettingsRouteLayout,
});
