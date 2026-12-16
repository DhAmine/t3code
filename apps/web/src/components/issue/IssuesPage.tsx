import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  applyIssueContinuations,
  groupIssues,
  holdIssuePages,
  issueCursorsForHost,
  issueMoreFailureForHost,
  issueFilterScopes,
  issueTrackerKey,
  createIssuePageRereader,
  type HeldIssuePage,
} from "@t3tools/client-runtime/issue-list";
import { issueTrackerDetailText } from "@t3tools/client-runtime/state/issue-trackers";
import { issueEntryKey } from "@t3tools/client-runtime/state/issues";
import type {
  EnvironmentId,
  IssueInvolvement,
  IssueListCursors,
  IssueListInput,
  IssueListSort,
  IssueListState,
  IssueTrackerKind,
  ProjectId,
} from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  AtSignIcon,
  CalendarArrowDownIcon,
  CircleCheckIcon,
  ClockIcon,
  ChevronsUpDownIcon,
  LayersIcon,
  PenLineIcon,
  RefreshCwIcon,
  SettingsIcon,
  TriangleAlertIcon,
  UserCheckIcon,
  UsersIcon,
} from "lucide-react";
import { AsyncResult, Atom } from "effect/reactivity";
import { msg, T, useGT, useMessages, Var, plural, part } from "gt-react";
import {
  Fragment,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { RefreshIcon } from "~/components/ui/refresh-icon";
import { IssueDetailPanel } from "~/components/issue/IssueDetailPanel";
import {
  IssueListGhost,
  IssueListHeader,
  IssueRow,
  type IssueRowTarget,
} from "~/components/issue/IssueRow";
import {
  issuePanelReference,
  useIssueIntentPrefetch,
} from "~/components/issue/useIssueIntentPrefetch";
import {
  issueListPreferences,
  writeIssueListPreferences,
  type IssueListPreferences,
} from "~/components/issue/issueListPreferences";
import { IssueGlyph, issueTrackerPresentation } from "~/components/issue/issuePresentation";
import { PullRequestDetailPanel } from "~/components/pullRequest/PullRequestDetailPanel";
import { PullRequestMarkdownPanelContext } from "~/components/pullRequest/PullRequestMarkdown";
import {
  pullRequestProjectKey,
  PullRequestSearchInput,
  type PullRequestFilterOption,
} from "~/components/pullRequest/PullRequestListFilters";
import { type Unresolved } from "~/i18n/messages";
import { resolveFilterOptions } from "../pullRequest/pullRequestListOptions";
import { IssueFiltersMenu } from "./IssueListFilterPickers";
import {
  errorMatchesIssueSource,
  issueFilterProjects,
  issueListTargets,
  issueProjectKeys,
  requestedIssueSource,
  resolveIssuesPageSource,
} from "./issuesSearch.logic";
import { PullRequestsUnavailableState } from "~/components/pullRequest/PullRequestsUnavailableState";
import { RightPanelTabs, type RightPanelTabsHandle } from "~/components/RightPanelTabs";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import {
  IssueSourceSwitch,
  trackerInIssueSource,
  useOpenIssues,
} from "~/fork/issues/IssueSourceSwitch";
import { PanelLayoutControls } from "~/components/chat/PanelLayoutControls";
import { Button } from "~/components/ui/button";
import { Separator } from "~/components/ui/separator";
import { Switch } from "~/components/ui/switch";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { Alert, AlertAction, AlertDescription } from "~/components/ui/alert";
import { cn } from "~/lib/utils";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "~/components/ui/menu";
import { SidebarInset } from "~/components/ui/sidebar";
import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { isElectron } from "~/env";
import { useActiveCopyReferenceReader } from "~/hooks/useActiveCopyReferenceTarget";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { copyActiveReference } from "~/lib/copyThreadReference";
import { resolveShortcutCommand, shortcutLabelForCommand } from "~/keybindings";
import { isRightPanelShortcutBlockedByContextMenu } from "~/shortcuts/rightPanelShortcuts";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { usePanelAnimationSettings, usePanelPresence } from "~/panelAnimations";
import {
  ISSUES_PANEL_REF,
  selectActiveRightPanelSurface,
  selectSelectedRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
  type PullRequestSurface,
  type RightPanelSurface,
} from "~/rightPanelStore";
import { useAtomCommand } from "~/state/use-atom-command";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { useProjects } from "~/state/entities";
import { useEnvironments, useIssuesSupported } from "~/state/environments";
import { issueEnvironment, useIssueList } from "~/state/issues";
import { issueTrackerEnvironment } from "~/state/issueTrackers";
import { useDebouncedValue } from "~/state/queries";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "~/components/chat/composerFocusRedirect";

export interface IssuesSearch extends IssueListPreferences {
  /** Fork: which source switch segment is shown; absent picks an available source. Jira lives at /jira. */
  readonly source?: "github" | "linear" | undefined;
  /** Fork: selected Linear team/project key; absent shows all teams. */
  readonly team?: string | undefined;
  readonly selectedEnvironmentId?: EnvironmentId | undefined;
  readonly selectedProjectId?: ProjectId | undefined;
  /** Part of the panel tab's identity, so a link reopens the tab a row press opened. */
  readonly selectedHost?: string | undefined;
  readonly tracker?: string | undefined;
  readonly scope?: string | undefined;
  readonly key?: string | undefined;
}

const STATE_TABS = [
  { value: "open", label: msg({ context: "issue state" })`Open`, Icon: IssueGlyph.issue },
  { value: "closed", label: msg({ context: "issue state" })`Closed`, Icon: CircleCheckIcon },
  { value: "all", label: msg({ context: "issue filter" })`All`, Icon: LayersIcon },
] as const satisfies ReadonlyArray<Unresolved<PullRequestFilterOption<IssueListState>>>;

const INVOLVEMENT_TABS = [
  { value: "all", label: msg({ context: "issue filter" })`Everyone`, Icon: UsersIcon },
  { value: "assigned", label: msg("Assigned to me"), Icon: UserCheckIcon },
  { value: "authored", label: msg("Opened by me"), Icon: PenLineIcon },
  { value: "mentioned", label: msg("Mentioning me"), Icon: AtSignIcon },
] as const satisfies ReadonlyArray<Unresolved<PullRequestFilterOption<IssueInvolvement>>>;

const SORT_OPTIONS = [
  { value: "updated", label: msg("Recently updated"), Icon: ClockIcon },
  {
    value: "created",
    label: msg({ context: "sort order" })`Newest`,
    Icon: CalendarArrowDownIcon,
  },
] as const satisfies ReadonlyArray<Unresolved<PullRequestFilterOption<IssueListSort>>>;

const PAGE_SIZE = 50;
const EMPTY_SET: ReadonlySet<string> = new Set();
const EMPTY_RECORD = {} as const;
const EMPTY_MAP = new Map<string, string>();

const issueTrackerConnectionsListAtom = environmentAtomList(
  "fork:issues:connections",
  (environmentId) => issueTrackerEnvironment.connections({ environmentId, input: {} }),
);

function getShortcutContext() {
  return {
    terminalFocus: isTerminalFocused(),
    terminalOpen: false,
    previewFocus: false,
    previewOpen: false,
    modelPickerOpen: false,
    isWeb: !isElectron,
    isDesktop: isElectron,
  };
}

export function IssuesPage() {
  const gt = useGT();
  const resolve = useMessages();
  const navigate = useNavigate({ from: "/issues" });
  const navigateTo = useNavigate();
  const openIssues = useOpenIssues();
  const search = useSearch({ from: "/_chat/issues" });
  const { environments } = useEnvironments();
  const projects = useProjects();
  const issuesSupported = useIssuesSupported();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);

  const capableEnvironments = environments.filter(
    (environment) => environment.serverConfig?.environment.capabilities.issues === true,
  );
  const environmentLabels = new Map(environments.map((e) => [e.environmentId, e.label] as const));
  const capableProjects = projects.filter((project) =>
    capableEnvironments.some((e) => e.environmentId === project.environmentId),
  );
  const filterProjects = issueFilterProjects(capableProjects, environmentLabels);
  const hiddenProjects = issueProjectKeys(search.hideProjects);

  const debouncedQuery = useDebouncedValue(search.q ?? "", 300);
  const requestedSource = requestedIssueSource(search);
  const linearConnectionResults = useAtomValue(
    issueTrackerConnectionsListAtom(
      environmentIdsKey(
        requestedSource === "linear" ? capableEnvironments.map((e) => e.environmentId) : [],
      ),
    ),
  );
  const linearScopeMap = new Map<string, { readonly key: string; readonly name: string }>();
  for (const result of linearConnectionResults) {
    const data = AsyncResult.getOrElse(result, () => null);
    for (const tracker of [...(data?.trackers ?? []), ...(data?.accounts ?? [])]) {
      if (tracker.tracker !== "linear" || !tracker.connected) continue;
      for (const scope of tracker.scopes) {
        if (!linearScopeMap.has(scope.key)) linearScopeMap.set(scope.key, scope);
      }
    }
  }
  const linearScopes = [...linearScopeMap.values()].toSorted((a, b) => a.key.localeCompare(b.key));
  const listInput: IssueListInput = {
    state: search.status,
    involvement: search.who,
    limit: PAGE_SIZE,
    ...(requestedSource === "linear" && search.team ? { scope: search.team } : {}),
    ...(debouncedQuery ? { query: debouncedQuery } : {}),
    ...(search.label?.length ? { labels: search.label } : {}),
    ...(search.assignee ? { assignee: search.assignee } : {}),
    ...(search.order ? { sort: search.order } : {}),
  };
  const everyProjectHidden =
    filterProjects.length > 0 &&
    filterProjects.every((project) => hiddenProjects.has(pullRequestProjectKey(project)));
  const targets = everyProjectHidden
    ? []
    : issueListTargets(
        capableEnvironments.map((e) => e.environmentId),
        capableProjects,
        search.hideProjects,
        listInput,
        requestedSource,
      );
  const list = useIssueList(targets);
  // Refreshing a list still loading would cancel it and start over, losing the scopes already read.
  useLiveRefresh(
    () => {
      if (!list.isPending) list.reload();
    },
    { key: JSON.stringify(targets) },
  );

  const [pagesAtom] = useState(() =>
    Atom.make<ReadonlyMap<EnvironmentId, HeldIssuePage>>(new Map()),
  );
  const [pages, setPages] = useAtom(pagesAtom);
  const listKey = JSON.stringify(targets);
  const held = holdIssuePages(list.answers, pages, listKey);
  const activeListKey = useRef<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Tracks which listing is mounted when a continuation settles.
  useLayoutEffect(() => {
    activeListKey.current = listKey;
    return () => {
      activeListKey.current = null;
    };
  }, [listKey]);
  const loadPage = useAtomCommand(issueEnvironment.listPage, { reportFailure: false });
  const readPage = async (environmentId: EnvironmentId, cursors: IssueListCursors) => {
    const input = targets.find((target) => target.environmentId === environmentId)?.input;
    if (!input) return { failure: resolve(msg("The next page failed.")) };
    const result = await loadPage({ environmentId, input: { ...input, cursors } });
    if (result._tag !== "Failure") return result.value;
    const failure = squashAtomCommandFailure(result);
    return {
      failure: failure instanceof Error ? failure.message : resolve(msg("The next page failed.")),
    };
  };
  const [rereadPages] = useState(createIssuePageRereader);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A refreshed first page reads the pages "Load more" had reached again from the server, so they show what changed.
  useEffect(() => {
    rereadPages(held, readPage, (environmentId, next) =>
      setPages((current) => new Map(current).set(environmentId, next)),
    );
  });
  const [loadingMore, setLoadingMore] = useState<string | null>(null);
  // One tracker group's button carries on that tracker's scopes only.
  const loadMore = async (environmentId: EnvironmentId, host: string) => {
    const page = held.get(environmentId);
    const cursors = page ? issueCursorsForHost(page.nextCursors, host) : {};
    if (!page || page.rereading || Object.keys(cursors).length === 0 || loadingMore !== null)
      return;
    setLoadingMore(`${environmentId} ${host}`);
    const result = await readPage(environmentId, cursors);
    setLoadingMore(null);
    if (activeListKey.current !== listKey) return;
    setPages((current) =>
      applyIssueContinuations(current, list.readAnswers(), listKey, [
        { environmentId, page, result, cursors },
      ]),
    );
  };

  // Rows grouped per tracker account, so a tracker that cannot be read says so where its rows
  // would be, and each tracker's rows carry on from their own cursors.
  // A server older than `excludeProjectIds` still answers for hidden projects.
  // Fork: the source switch shows one source's trackers; Jira has its own page (the Jira board).
  const allTrackers = [...held.values()].flatMap((page) => page.answer.trackers);
  const source = resolveIssuesPageSource(requestedSource, allTrackers);
  const inSource = (tracker: string) => trackerInIssueSource(tracker, source);
  const shown =
    hiddenProjects.size > 0 ||
    [...held.values()].some(
      (page) =>
        page.answer.trackers.some((t) => !inSource(t.tracker)) ||
        page.entries.some((e) => !inSource(e.tracker)) ||
        (page.answer.scopes?.some((s) => !inSource(s.tracker)) ?? false),
    )
      ? new Map(
          [...held].map(([environmentId, page]) => [
            environmentId,
            {
              ...page,
              entries: page.entries.filter(
                (entry) =>
                  inSource(entry.tracker) &&
                  !hiddenProjects.has(
                    pullRequestProjectKey({ environmentId, id: entry.projectId }),
                  ),
              ),
              errors: page.errors.filter(
                (error) =>
                  !hiddenProjects.has(
                    pullRequestProjectKey({ environmentId, id: error.projectId }),
                  ) &&
                  errorMatchesIssueSource(
                    error,
                    page.answer,
                    projects.find(
                      (p) => p.environmentId === environmentId && p.id === error.projectId,
                    ),
                    source,
                  ),
              ),
              answer: {
                ...page.answer,
                scopes: page.answer.scopes?.filter(
                  (scope) =>
                    inSource(scope.tracker) &&
                    !hiddenProjects.has(
                      pullRequestProjectKey({ environmentId, id: scope.projectId }),
                    ),
                ),
                trackers: page.answer.trackers.filter((tracker) => inSource(tracker.tracker)),
              },
            },
          ]),
        )
      : held;
  const groups = groupIssues(shown, debouncedQuery, projects, search.order ?? "updated");
  const issueCount = groups.reduce((total, group) => total + group.rows.length, 0);
  const filterScopes = issueFilterScopes(
    shown,
    projects.filter((project) => !hiddenProjects.has(pullRequestProjectKey(project))),
  );

  const updateSearch = (patch: { [Key in keyof IssuesSearch]?: IssuesSearch[Key] | undefined }) => {
    const merged = { ...search, ...patch };
    const next: IssuesSearch = {
      ...(merged.source ? { source: merged.source } : {}),
      ...(merged.team ? { team: merged.team } : {}),
      who: merged.who ?? search.who,
      status: merged.status ?? search.status,
      ...(merged.hideProjects?.length ? { hideProjects: merged.hideProjects } : {}),
      ...(merged.host ? { host: merged.host } : {}),
      q: merged.q || undefined,
      ...(merged.label?.length ? { label: merged.label } : {}),
      ...(merged.assignee ? { assignee: merged.assignee } : {}),
      ...(merged.order ? { order: merged.order } : {}),
      ...(merged.selectedEnvironmentId
        ? { selectedEnvironmentId: merged.selectedEnvironmentId }
        : {}),
      ...(merged.selectedProjectId ? { selectedProjectId: merged.selectedProjectId } : {}),
      ...(merged.selectedHost ? { selectedHost: merged.selectedHost } : {}),
      ...(merged.tracker ? { tracker: merged.tracker } : {}),
      ...(merged.scope ? { scope: merged.scope } : {}),
      ...(merged.key ? { key: merged.key } : {}),
    };
    writeIssueListPreferences(issueListPreferences(next));
    void navigate({ search: next });
  };
  const clearedSelection = {
    selectedEnvironmentId: undefined,
    selectedProjectId: undefined,
    selectedHost: undefined,
    tracker: undefined,
    scope: undefined,
    key: undefined,
  } as const;

  // One shared panel for the page, with a fixed sentinel ref, as the pull-request page does.
  const rightPanelRef = capableEnvironments.length === 0 ? null : ISSUES_PANEL_REF;
  const rightPanelState = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, rightPanelRef),
  );
  const selectedSurface = useRightPanelStore((state) =>
    selectSelectedRightPanelSurface(state.byThreadKey, rightPanelRef),
  );
  const panelSurface =
    selectedSurface?.kind === "issue" || selectedSurface?.kind === "pull-request"
      ? selectedSurface
      : null;
  const { active: panelAnimationsActive, durationMs } = usePanelAnimationSettings();
  const presenceValue = { activeSurface: panelSurface, surfaces: rightPanelState.surfaces };
  const presence = usePanelPresence(
    rightPanelState.isOpen && panelSurface !== null,
    presenceValue,
    panelAnimationsActive,
    rightPanelRef?.threadId ?? null,
    durationMs,
  );
  const renderedSurface = presence.value?.activeSurface ?? null;
  const panelEnvironmentId =
    (renderedSurface?.environmentId as EnvironmentId | undefined) ??
    capableEnvironments[0]?.environmentId ??
    null;

  const panelListEntry =
    renderedSurface?.kind === "issue"
      ? (groups
          .flatMap((group) => group.rows)
          .find(
            (row) =>
              row.environmentId === panelEnvironmentId &&
              issueEntryKey(row) ===
                issueEntryKey({
                  ...renderedSurface,
                  host: renderedSurface.host ?? row.host,
                  projectId: renderedSurface.projectId as ProjectId,
                }),
          ) ?? null)
      : null;

  const selectSurfaceInUrl = (surface: RightPanelSurface | null) =>
    updateSearch(
      surface?.kind === "issue"
        ? {
            selectedEnvironmentId: surface.environmentId as EnvironmentId | undefined,
            selectedProjectId: surface.projectId as ProjectId,
            selectedHost: surface.host,
            tracker: surface.tracker,
            scope: surface.scope,
            key: surface.key,
          }
        : clearedSelection,
    );

  const prefetchEntry = useIssueIntentPrefetch((target) =>
    groups.some((group) =>
      group.rows.some(
        (row) =>
          row.environmentId === target.environmentId &&
          issueEntryKey(row) === issueEntryKey(target),
      ),
    ),
  );
  const selectEntry = (entry: Omit<IssueRowTarget, "host"> & { readonly host?: string }) => {
    if (rightPanelRef === null) return;
    useRightPanelStore.getState().openIssue(rightPanelRef, entry);
    updateSearch({
      selectedEnvironmentId: entry.environmentId,
      selectedProjectId: entry.projectId,
      selectedHost: entry.host,
      tracker: entry.tracker,
      scope: entry.scope,
      key: entry.key,
    });
  };

  // A link into the page names an issue before any row was pressed.
  const urlNamedIssueRef = useRef(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the URL-linked issue into the right panel store, hiding it when history clears the selection
  useEffect(() => {
    const wasNamed = urlNamedIssueRef.current;
    urlNamedIssueRef.current = false;
    if (rightPanelRef === null) return;
    if (!search.tracker || !search.scope || !search.key || !search.selectedProjectId) {
      // Back past the first selection: hide the issue, keeping its tab and any open pull request.
      const store = useRightPanelStore.getState();
      const active = selectActiveRightPanelSurface(store.byThreadKey, rightPanelRef);
      if (wasNamed && active?.kind === "issue") store.close(rightPanelRef);
      return;
    }
    urlNamedIssueRef.current = true;
    useRightPanelStore.getState().openIssue(rightPanelRef, {
      ...(search.selectedEnvironmentId === undefined
        ? {}
        : { environmentId: search.selectedEnvironmentId }),
      projectId: search.selectedProjectId,
      ...(search.selectedHost === undefined ? {} : { host: search.selectedHost }),
      tracker: search.tracker,
      scope: search.scope,
      key: search.key,
    });
  }, [
    rightPanelRef,
    search.tracker,
    search.scope,
    search.key,
    search.selectedProjectId,
    search.selectedHost,
    search.selectedEnvironmentId,
  ]);

  const closeSurfaces = (surfaces: readonly RightPanelSurface[]) => {
    if (rightPanelRef === null) return;
    useRightPanelStore.getState().closeSurfaces(
      rightPanelRef,
      surfaces.map((surface) => surface.id),
    );
    selectSurfaceInUrl(
      selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, rightPanelRef),
    );
  };
  const toggleRightPanel = () => {
    if (rightPanelRef === null) return;
    if (rightPanelState.isOpen) {
      useRightPanelStore.getState().close(rightPanelRef);
      updateSearch(clearedSelection);
      return;
    }
    if (panelSurface === null) return;
    useRightPanelStore.getState().show(rightPanelRef);
    selectSurfaceInUrl(panelSurface);
  };

  const readActiveCopyTarget = useActiveCopyReferenceReader({
    panelRef: rightPanelRef,
    fallbackEnvironmentId: panelEnvironmentId,
    fallbackIssueUrl: panelListEntry?.url ?? null,
    thread: null,
  });

  const rightPanelTabsRef = useRef<RightPanelTabsHandle>(null);
  const onRightPanelKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || isCommandPaletteOpen() || panelSurface === null) return;
    const command = resolveShortcutCommand(event, keybindings, {
      context: { ...getShortcutContext(), rightPanelOpen: rightPanelState.isOpen },
    });
    if (command === "thread.copyReference") {
      const target = readActiveCopyTarget();
      if (target === null) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) void copyActiveReference(target, { notifySuccess: true });
      return;
    }
    if (command === "rightPanel.close" && !rightPanelState.isOpen) return;
    if (command !== "rightPanel.toggle" && command !== "rightPanel.close") return;
    if (isRightPanelShortcutBlockedByContextMenu(command)) return;
    if (document.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) !== null) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (command === "rightPanel.close") {
      if (!rightPanelTabsRef.current?.closeSelectedTabs()) closeSurfaces([panelSurface]);
    } else toggleRightPanel();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the document right panel shortcut
  useEffect(() => {
    document.addEventListener("keydown", onRightPanelKeyDown);
    return () => document.removeEventListener("keydown", onRightPanelKeyDown);
  }, []);

  // Every writable scope the workspace has, for the composer.

  const showTracker = groups.length > 1;
  const noneAnswered = list.answers.length === 0;
  const otherGitTracker = allTrackers.find((t) => trackerInIssueSource(t.tracker, "github"));
  const otherGitProviderName = otherGitTracker
    ? issueTrackerPresentation(otherGitTracker.tracker).providerName
    : null;
  const linearProviderName = issueTrackerPresentation("linear").providerName;
  const hasLinearTracker = allTrackers.some((t) => trackerInIssueSource(t.tracker, "linear"));
  const hasJiraTracker = allTrackers.some((t) => t.tracker === "jira");
  const noMatches =
    debouncedQuery.length > 0 &&
    groups.every(
      (group) =>
        group.tracker.configured &&
        group.rows.length === 0 &&
        group.errors.length === 0 &&
        group.more.length === 0,
    );

  const listBody: ReactNode = !issuesSupported ? (
    <PullRequestsUnavailableState
      title={gt`Issues unavailable`}
      error={gt`Update this environment's T3 Code server to browse issues.`}
    />
  ) : noneAnswered && list.isPending ? (
    <IssueListGhost />
  ) : noneAnswered && list.error ? (
    <PullRequestsUnavailableState
      error={list.error}
      onRetry={list.retry}
      refreshing={list.isPending}
    />
  ) : everyProjectHidden ? (
    <Empty>
      <EmptyMedia variant="icon">
        <IssueGlyph.page />
      </EmptyMedia>
      <EmptyHeader>
        <EmptyTitle>
          <T>Every project is hidden</T>
        </EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" onClick={() => updateSearch({ hideProjects: undefined })}>
          <T>Show all projects</T>
        </Button>
      </EmptyContent>
    </Empty>
  ) : groups.length === 0 ? (
    allTrackers.length === 0 ? (
      <Empty>
        <EmptyMedia variant="icon">
          <IssueGlyph.page />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>
            <T>No trackers to read</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>Add a project whose remote is on a supported tracker.</T>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    ) : source === "linear" ? (
      <Empty>
        <EmptyMedia variant="icon">
          <IssueGlyph.page />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>
            <T>Connect Linear</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>Connect Linear in settings to see your issues, or switch to another tracker.</T>
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row flex-wrap justify-center">
          {otherGitProviderName ? (
            <Button variant="outline" size="sm" onClick={() => void openIssues("github")}>
              <T>
                View <Var>{otherGitProviderName}</Var> issues
              </T>
            </Button>
          ) : null}
          {hasJiraTracker ? (
            <Button variant="outline" size="sm" onClick={() => void openIssues("jira")}>
              <T>Open Jira board</T>
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void navigateTo({ to: "/settings/source-control" })}
          >
            <T>Open settings</T>
          </Button>
        </EmptyContent>
      </Empty>
    ) : (
      <Empty>
        <EmptyMedia variant="icon">
          <IssueGlyph.page />
        </EmptyMedia>
        <EmptyHeader>
          <EmptyTitle>
            <T>No git host trackers to read</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>
              Add a project whose remote is on a supported git host, or switch to another tracker.
            </T>
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row flex-wrap justify-center">
          {hasLinearTracker ? (
            <Button variant="outline" size="sm" onClick={() => void openIssues("linear")}>
              <T>
                View <Var>{linearProviderName}</Var> issues
              </T>
            </Button>
          ) : null}
          {hasJiraTracker ? (
            <Button variant="outline" size="sm" onClick={() => void openIssues("jira")}>
              <T>Open Jira board</T>
            </Button>
          ) : null}
        </EmptyContent>
      </Empty>
    )
  ) : (
    <div className="flex flex-col">
      {list.error ? (
        <Alert variant="error" size="compact" className="mx-5 my-2.5">
          <TriangleAlertIcon aria-hidden />
          <AlertDescription>
            <span>
              <T>
                <Var>{list.error}</Var> Showing the issues that loaded.
              </T>
            </span>
          </AlertDescription>
          <AlertAction>
            <Button size="xs" variant="outline" onClick={list.retry}>
              <T>Retry</T>
            </Button>
          </AlertAction>
        </Alert>
      ) : null}
      <IssueListHeader />
      {noMatches ? (
        <Empty>
          <EmptyMedia variant="icon">
            <RefreshCwIcon />
          </EmptyMedia>
          <EmptyHeader>
            <EmptyTitle>
              <T>Nothing matches that.</T>
            </EmptyTitle>
            <EmptyDescription>{gt`Try fewer words, or search by issue number or label.`}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row justify-center">
            <Button variant="outline" size="sm" onClick={() => updateSearch({ q: undefined })}>
              {gt`Clear search`}
            </Button>
            {search.status === "all" ? null : (
              <Button variant="outline" size="sm" onClick={() => updateSearch({ status: "all" })}>
                {gt`Include closed issues`}
              </Button>
            )}
          </EmptyContent>
        </Empty>
      ) : null}
      {noMatches
        ? null
        : groups.map((group) => {
            const presentation = issueTrackerPresentation(group.tracker.tracker);
            const showScope = new Set(group.rows.map((row) => row.scope.toLowerCase())).size > 1;
            return (
              <section key={issueTrackerKey(group.tracker)} className="flex flex-col">
                <h2
                  className={cn(
                    "min-w-0 items-center gap-1.5 whitespace-nowrap border-b border-input px-5 py-2 text-2xs font-medium text-muted-foreground",
                    showTracker || !group.tracker.configured ? "flex" : "sr-only",
                  )}
                >
                  <presentation.Icon aria-hidden className="size-3.5 shrink-0" />
                  <span className="shrink-0">{presentation.providerName}</span>
                  <span className="min-w-0 truncate font-normal">
                    {presentation.providerName.toLowerCase() !== group.tracker.host
                      ? `· ${group.tracker.host} `
                      : null}
                    ·{" "}
                    {gt`${plural(
                      { count: group.tracker.projectCount },
                      {
                        one: part`${{ count: group.tracker.projectCount }} project`,
                        other: part`${{ count: group.tracker.projectCount }} projects`,
                      },
                    )}`}
                  </span>
                </h2>
                {!group.tracker.configured ? (
                  <p className="px-5 py-2.5 text-xs text-muted-foreground">
                    {group.tracker.detail === null
                      ? gt`This tracker cannot be read right now.`
                      : issueTrackerDetailText(group.tracker.detail, resolve)}
                  </p>
                ) : null}
                {group.errors.map((error) => (
                  <p
                    key={`${error.environmentId}:${error.projectTitle}`}
                    className="px-5 py-2 text-xs text-destructive"
                  >
                    {error.projectTitle}: {error.message}
                  </p>
                ))}
                {group.tracker.configured &&
                group.rows.length === 0 &&
                group.errors.length === 0 ? (
                  <p className="px-5 py-2.5 text-xs text-muted-foreground">
                    {debouncedQuery ? (
                      <T>Nothing matches that.</T>
                    ) : (
                      <T>No issues under these filters.</T>
                    )}
                  </p>
                ) : null}
                {group.rows.map((row) => {
                  return (
                    <IssueRow
                      key={`${row.environmentId}:${issueEntryKey(row)}`}
                      entry={row}
                      selected={row === panelListEntry}
                      showScope={showScope}
                      showTracker={showTracker}
                      {...(capableEnvironments.length > 1 &&
                      environmentLabels.has(row.environmentId)
                        ? { environmentLabel: environmentLabels.get(row.environmentId) }
                        : {})}
                      onSelect={selectEntry}
                      onIntent={prefetchEntry}
                    />
                  );
                })}
                {group.more.map((environmentId) => {
                  const page = held.get(environmentId);
                  const moreFailure = page
                    ? issueMoreFailureForHost(page, group.tracker.host)
                    : null;
                  return (
                    <Fragment key={environmentId}>
                      {moreFailure === null ? null : (
                        <p className="px-5 pt-2 text-xs text-destructive">{moreFailure}</p>
                      )}
                      <Button
                        size="sm"
                        variant="ghost-muted"
                        className="mx-3 mt-1 self-start"
                        disabled={loadingMore !== null}
                        onClick={() => void loadMore(environmentId, group.tracker.host)}
                      >
                        {loadingMore === `${environmentId} ${group.tracker.host}` ? (
                          <T>Loading…</T>
                        ) : moreFailure === null ? (
                          <T>Load more</T>
                        ) : (
                          <T>Retry</T>
                        )}
                      </Button>
                    </Fragment>
                  );
                })}
              </section>
            );
          })}
    </div>
  );

  return (
    <SidebarInset
      {...workspaceAreaProps("issues", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="relative flex min-h-0 flex-1">
        <div className="@container/issue-list flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
          <WorkspacePageHeader
            electron={isElectron}
            reserveNativeControls={!rightPanelState.isOpen}
            className="relative bg-background"
          >
            <WorkspaceBreadcrumb ariaLabel={gt`Issues breadcrumb`}>
              <WorkspaceBreadcrumbItem current>
                <h1 className="truncate">
                  <T context="page title, list of issues">Issues</T>
                </h1>
              </WorkspaceBreadcrumbItem>
            </WorkspaceBreadcrumb>
            <div className="ml-2 flex items-center gap-3 [-webkit-app-region:no-drag]">
              <IssueSourceSwitch value={source} />
              {source === "linear" ? (
                <LinearScopePicker
                  scopes={linearScopes}
                  value={search.team}
                  onChange={(team) => updateSearch({ team })}
                />
              ) : (
                <IssueProjectPicker
                  source={source}
                  projects={filterProjects}
                  hiddenProjects={hiddenProjects}
                  onHiddenProjects={(hideProjects) => updateSearch({ hideProjects })}
                />
              )}
            </div>
            <div className="min-w-0 flex-1" />
            <div
              className="flex items-center gap-1.5 [-webkit-app-region:no-drag]"
              data-workspace-titlebar-controls
            >
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={gt`Refresh issues`}
                onClick={list.refresh}
                disabled={list.isPending}
              >
                <RefreshIcon size="md" refreshing={list.isPending} />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={gt`Issue tracker settings`}
                onClick={() => void navigateTo({ to: "/settings/source-control" })}
              >
                <SettingsIcon aria-hidden />
              </Button>
              <PanelLayoutControls
                showTerminalControl={false}
                showThreadPanelControl={false}
                terminalAvailable={false}
                terminalOpen={false}
                terminalShortcutLabel={null}
                threadPanelOpen={false}
                threadPanelPresentation="inline"
                threadPanelShortcutLabel={null}
                onToggleThreadPanel={() => undefined}
                rightPanelAvailable={panelSurface !== null}
                rightPanelOpen={rightPanelState.isOpen}
                rightPanelShortcutLabel={shortcutLabelForCommand(keybindings, "rightPanel.toggle")}
                rightPanelUnavailableLabel={gt`Select an issue first`}
                onToggleTerminal={() => undefined}
                onToggleRightPanel={toggleRightPanel}
              />
            </div>
          </WorkspacePageHeader>

          {/* Fork: the filter bar the Jira board has (Figma 92:81); the rest sit in its filter menu. */}
          <div className="flex shrink-0 items-center gap-2.5 overflow-x-auto border-b border-input px-5 py-2">
            <ToggleGroup
              aria-label={gt`Whose issues`}
              variant="default"
              value={search.who === "assigned" ? ["assigned"] : search.who === "all" ? ["all"] : []}
              onValueChange={(value) => {
                const who = value[0];
                if (who === "assigned" || who === "all") updateSearch({ who });
              }}
            >
              <Toggle value="assigned" variant="segmented" size="segmented">
                <SegmentLabel>{resolve(msg("Assigned to me"))}</SegmentLabel>
              </Toggle>
              <Toggle value="all" variant="segmented" size="segmented">
                <SegmentLabel>{resolve(msg({ context: "issue filter" })`Everyone`)}</SegmentLabel>
              </Toggle>
            </ToggleGroup>
            <Separator orientation="vertical" className="h-4.5 self-center" />
            <label className="flex shrink-0 cursor-pointer items-center gap-2 text-2xs leading-2xs-relaxed font-medium text-muted-foreground">
              <Switch
                checked={search.status === "open"}
                onCheckedChange={(checked) => updateSearch({ status: checked ? "open" : "all" })}
              />
              <T>Open only</T>
            </label>
            <div className="min-w-0 flex-1" />
            {list.isPending && issueCount === 0 ? null : (
              <span className="shrink-0 text-2xs leading-2xs-relaxed text-muted-foreground tabular-nums">
                {gt`${plural(
                  { count: issueCount },
                  {
                    one: part`${{ count: issueCount }} issue`,
                    other: part`${{ count: issueCount }} issues`,
                  },
                )}`}
              </span>
            )}
            <IssueFiltersMenu
              sort={search.order ?? "updated"}
              sortOptions={resolveFilterOptions(SORT_OPTIONS, resolve)}
              onSort={(order) =>
                updateSearch({ order: order === "created" ? "created" : undefined })
              }
              state={search.status}
              stateOptions={resolveFilterOptions(STATE_TABS, resolve)}
              onState={(status) => updateSearch({ status })}
              involvement={search.who}
              involvementOptions={resolveFilterOptions(INVOLVEMENT_TABS, resolve)}
              onInvolvement={(who) => updateSearch({ who })}
              scopes={filterScopes}
              labels={search.label ?? []}
              onLabels={(label) => updateSearch({ label })}
              assignee={search.assignee}
              onAssignee={(assignee) => updateSearch({ assignee })}
              projects={filterProjects}
              hiddenProjects={hiddenProjects}
              onHiddenProjects={(hideProjects) => updateSearch({ hideProjects })}
            />
            <div className="flex w-70 min-w-40 shrink">
              <PullRequestSearchInput
                value={search.q ?? ""}
                label={gt`Search issues`}
                placeholder={gt`Search issues`}
                busy={
                  (search.q ?? "") !== debouncedQuery ||
                  (debouncedQuery.length > 0 && list.isPending)
                }
                onChange={(q) => updateSearch({ q: q || undefined })}
                onSubmit={(q) => updateSearch({ q: q || undefined })}
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">{listBody}</div>
        </div>

        {presence.present &&
        renderedSurface &&
        panelEnvironmentId !== null &&
        rightPanelRef !== null ? (
          <RightPanelTabs
            ref={rightPanelTabsRef}
            mode="inline"
            open={rightPanelState.isOpen}
            keybindings={keybindings}
            getShortcutContext={getShortcutContext}
            widthStorageKey="t3code:issue-panel-width"
            defaultWidth={typeof window === "undefined" ? 640 : Math.floor(window.innerWidth / 2)}
            surfaces={presence.value?.surfaces ?? []}
            environmentId={panelEnvironmentId}
            activeSurfaceId={renderedSurface.id}
            pendingSurfaceIds={EMPTY_SET}
            previewSessions={EMPTY_RECORD}
            desktopByTabId={EMPTY_RECORD}
            terminalLabelsById={EMPTY_MAP}
            onActivate={(surface) => {
              useRightPanelStore.getState().activateSurface(rightPanelRef, surface.id);
              selectSurfaceInUrl(surface);
            }}
            onCloseSurface={(surface) => closeSurfaces([surface])}
            onCloseSelectedSurfaces={closeSurfaces}
            onCloseOtherSurfaces={(surface) => {
              useRightPanelStore.getState().closeOtherSurfaces(rightPanelRef, surface.id);
              selectSurfaceInUrl(surface);
            }}
            onCloseSurfacesToRight={(surface) => {
              useRightPanelStore.getState().closeSurfacesToRight(rightPanelRef, surface.id);
              selectSurfaceInUrl(
                selectActiveRightPanelSurface(
                  useRightPanelStore.getState().byThreadKey,
                  rightPanelRef,
                ),
              );
            }}
            onCloseAllSurfaces={() => {
              useRightPanelStore.getState().closeAllSurfaces(rightPanelRef);
              selectSurfaceInUrl(null);
            }}
            onMoveSurfaces={(surfaceIds, targetId) =>
              useRightPanelStore.getState().moveSurfaces(rightPanelRef, surfaceIds, targetId)
            }
            onCopyFilePath={() => undefined}
            onAddBrowser={() => undefined}
            onAddBrowserInProfile={() => undefined}
            onAddTerminal={() => undefined}
            onAddDiff={() => undefined}
            onAddFiles={() => undefined}
            onAddPullRequest={() => undefined}
            onAddPullRequests={() => undefined}
            onAddDevice={() => undefined}
            browserAvailable={false}
            terminalAvailable={false}
            diffAvailable={false}
            filesAvailable={false}
            pullRequestAvailable={false}
            pullRequestsAvailable={false}
            deviceAvailable={false}
          >
            <PullRequestMarkdownPanelContext value={rightPanelRef}>
              {renderedSurface.kind === "issue" ? (
                <IssueDetailPanel
                  key={`${panelEnvironmentId}:${renderedSurface.id}`}
                  environmentId={panelEnvironmentId}
                  listEntry={panelListEntry}
                  reference={issuePanelReference({
                    projectId: renderedSurface.projectId as ProjectId,
                    tracker: renderedSurface.tracker as IssueTrackerKind,
                    host: renderedSurface.host,
                    scope: renderedSurface.scope,
                    key: renderedSurface.key,
                  })}
                  onSelectPullRequest={(reference) => {
                    useRightPanelStore.getState().openPullRequest(rightPanelRef, {
                      projectId: reference.projectId,
                      repository: reference.repository,
                      number: reference.number,
                      ...(reference.host === undefined ? {} : { host: reference.host }),
                      environmentId: panelEnvironmentId,
                    });
                  }}
                  onSelectIssue={({ host, ...reference }) =>
                    selectEntry({
                      ...reference,
                      ...(host === undefined ? {} : { host }),
                      environmentId: panelEnvironmentId,
                    })
                  }
                />
              ) : (
                <PullRequestDetailPanel
                  key={renderedSurface.id}
                  getShortcutContext={getShortcutContext}
                  shortcutsEnabled={panelSurface?.id === renderedSurface.id}
                  environmentId={panelEnvironmentId}
                  reference={{
                    projectId: (renderedSurface as PullRequestSurface).projectId as ProjectId,
                    repository: (renderedSurface as PullRequestSurface).repository,
                    number: (renderedSurface as PullRequestSurface).number,
                    ...((renderedSurface as PullRequestSurface).host
                      ? { host: (renderedSurface as PullRequestSurface).host }
                      : {}),
                  }}
                />
              )}
            </PullRequestMarkdownPanelContext>
          </RightPanelTabs>
        ) : null}
      </div>
    </SidebarInset>
  );
}

/** The segmented size asks for 11px text, but the toggle's desktop text size outranks it. */
function SegmentLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-2xs leading-2xs-relaxed">{children}</span>;
}

/** Fork: header team/project selector for Linear when connected without per-project bindings. */
function LinearScopePicker({
  scopes,
  value,
  onChange,
}: {
  scopes: ReadonlyArray<{ readonly key: string; readonly name: string }>;
  value: string | undefined;
  onChange: (team: string | undefined) => void;
}) {
  const gt = useGT();
  const { Icon } = issueTrackerPresentation("linear");
  if (scopes.length < 2 && !value) return null;
  const current = value ? scopes.find((scope) => scope.key === value) : undefined;
  const allLabel = gt`All projects`;
  const label = current
    ? current.name !== current.key
      ? `${current.key} · ${current.name}`
      : current.key
    : (value ?? allLabel);
  return (
    <Menu>
      <MenuTrigger aria-label={label} render={<Button variant="outline" />}>
        <Icon aria-hidden />
        <span className="max-w-48 truncate font-normal">{label}</span>
        <ChevronsUpDownIcon aria-hidden />
      </MenuTrigger>
      <MenuPopup align="start" className="max-h-72 overflow-y-auto">
        <MenuRadioGroup
          value={value ?? ""}
          onValueChange={(next) => onChange((next as string) || undefined)}
        >
          <MenuRadioItem value="">{allLabel}</MenuRadioItem>
          {scopes.map((scope) => (
            <MenuRadioItem key={scope.key} value={scope.key}>
              <span className="truncate">
                {scope.name !== scope.key ? `${scope.key} · ${scope.name}` : scope.key}
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

/**
 * Fork: the header's repository picker (Figma 156:16935). Showing one project hides the rest;
 * the filter menu still picks any set of projects.
 */
function IssueProjectPicker({
  source,
  projects,
  hiddenProjects,
  onHiddenProjects,
}: {
  source: "github" | "linear";
  projects: ReturnType<typeof issueFilterProjects>;
  hiddenProjects: ReadonlySet<string>;
  onHiddenProjects: (hideProjects: IssuesSearch["hideProjects"]) => void;
}) {
  const gt = useGT();
  const { Icon } = issueTrackerPresentation(source);
  if (projects.length < 2) return null;
  const shown = projects.filter((project) => !hiddenProjects.has(pullRequestProjectKey(project)));
  const only = shown.length === 1 ? shown[0] : undefined;
  const allLabel = source === "linear" ? gt`All projects` : gt`All repositories`;
  const label = only ? only.title : shown.length === projects.length ? allLabel : gt`Some projects`;
  return (
    <Menu>
      <MenuTrigger aria-label={label} render={<Button variant="outline" />}>
        <Icon aria-hidden />
        <span className="max-w-48 truncate font-normal">{label}</span>
        <ChevronsUpDownIcon aria-hidden />
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuRadioGroup
          value={only ? pullRequestProjectKey(only) : ""}
          onValueChange={(next) => {
            const key = next as string;
            onHiddenProjects(
              key === ""
                ? undefined
                : projects
                    .filter((project) => pullRequestProjectKey(project) !== key)
                    .map((project) => [project.environmentId, project.id] as const),
            );
          }}
        >
          <MenuRadioItem value="">{allLabel}</MenuRadioItem>
          {projects.map((project) => (
            <MenuRadioItem
              key={pullRequestProjectKey(project)}
              value={pullRequestProjectKey(project)}
            >
              {project.title}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}
