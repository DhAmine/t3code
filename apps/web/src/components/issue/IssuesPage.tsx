import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { executeAtomQuery, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { issueTrackerDetailText } from "@t3tools/client-runtime/state/issue-trackers";
import type { IssueCandidatesTarget } from "@t3tools/client-runtime/state/issues";
import { leftOutEnvironmentIds } from "@t3tools/client-runtime/state/workspace";
import { IssueTrackerKind } from "@t3tools/contracts";
import type {
  EnvironmentId,
  IssueListInput,
  IssueRef,
  IssueScopeRef,
  ProjectId,
} from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import { msg, T, useGT, useMessages } from "gt-react";
import { useContext, useState, type ReactNode } from "react";

import { IssueFiltersMenu } from "./IssueListFilterPickers";
import {
  issueListPreferences,
  writeIssueListPreferences,
  type IssueListPreferences,
} from "./issueListPreferences";
import { IssueGlyph, issueTrackerPresentation } from "./issuePresentation";
import {
  errorMatchesIssueSource,
  issueFilterProjects,
  issueListTargets,
  issueProjectKeys,
  requestedIssueSource,
  resolveIssuesPageSource,
} from "./issuesSearch.logic";
import { pullRequestProjectKey } from "~/components/pullRequest/PullRequestListFilters";
import { resolveFilterOptions } from "../pullRequest/pullRequestListOptions";
import { readableFailure } from "~/components/pullRequest/pullRequestDetail.logic";
import { PullRequestsUnavailableState } from "~/components/pullRequest/PullRequestsUnavailableState";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { SidebarInset } from "~/components/ui/sidebar";
import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { trackerInIssueSource, useOpenIssues } from "~/fork/issues/IssueSourceSwitch";
import {
  IssueWorkspaceHeaderActions,
  IssueWorkspaceNotice,
  IssueWorkspaceShell,
  IssueWorkspaceToolbar,
  IssueWorkspaceView,
  ProjectPicker,
  type IssueBoardActions,
  type IssueProjectOption,
} from "~/fork/issues/IssueWorkspaceUi";
import {
  readIssueWorkspacePreferences,
  writeIssueWorkspacePreferences,
  type IssueWorkspaceView as IssueWorkspaceViewMode,
} from "~/fork/issues/issueWorkspacePreferences";
import { IssueDrawer, LiveIssuePane } from "~/fork/jira-board/JiraIssuePane";
import { JiraCreateIssueDialog } from "~/fork/jira-board/JiraCreateIssueDialog";
import { boardEntryKey, type WorkspaceIssueEntry } from "~/fork/jira-board/jiraBoard.logic";
import {
  ISSUE_INVOLVEMENT_TABS,
  ISSUE_SORT_OPTIONS,
  ISSUE_STATE_TABS,
} from "~/fork/issues/issueFilterOptions";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { useOpenLink } from "~/browser/useOpenLink";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { useProjects } from "~/state/entities";
import { useEnvironments, useIssuesSupported } from "~/state/environments";
import { issueEnvironment, refreshIssueLists, useIssueList } from "~/state/issues";
import { issueTrackerEnvironment } from "~/state/issueTrackers";
import { environmentSummaries } from "~/state/presentation";
import { useDebouncedValue } from "~/state/queries";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

export interface IssuesSearch extends IssueListPreferences {
  /** Fork: which source switch segment is shown; absent picks an available source. Jira lives at /jira. */
  readonly source?: "github" | "linear" | undefined;
  /** Fork: selected Linear team/project key; absent shows all teams. */
  readonly team?: string | undefined;
  /** Fork: shared list/board layout; absent falls back to the saved layout (board by default). */
  readonly view?: "list" | "board" | undefined;
  readonly selectedEnvironmentId?: EnvironmentId | undefined;
  readonly selectedProjectId?: ProjectId | undefined;
  /** Part of the panel tab's identity, so a link reopens the tab a row press opened. */
  readonly selectedHost?: string | undefined;
  readonly tracker?: string | undefined;
  readonly scope?: string | undefined;
  readonly key?: string | undefined;
}

const PAGE_LIMIT = 200;
const EMPTY_SET: ReadonlySet<string> = new Set();

const issueTrackerConnectionsListAtom = environmentAtomList(
  "fork:issues:connections",
  (environmentId) => issueTrackerEnvironment.connections({ environmentId, input: {} }),
);

function displayKeyFor(reference: IssueRef): string {
  if (reference.tracker === "github") return `#${reference.key}`;
  return reference.key.startsWith(`${reference.scope}-`)
    ? reference.key
    : `${reference.scope}-${reference.key}`;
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
  const registry = useContext(RegistryContext);

  const capableEnvironments = environments.filter(
    (environment) => environment.serverConfig?.environment.capabilities.issues === true,
  );
  const capableIds = capableEnvironments.map((environment) => environment.environmentId);
  const environmentLabels = new Map(environments.map((e) => [e.environmentId, e.label] as const));
  const capableProjects = projects.filter((project) =>
    capableEnvironments.some((e) => e.environmentId === project.environmentId),
  );
  const filterProjects = issueFilterProjects(capableProjects, environmentLabels);
  const debouncedQuery = useDebouncedValue(search.q ?? "", 300);
  const requestedSource = requestedIssueSource(search);
  const connectionResults = useAtomValue(
    issueTrackerConnectionsListAtom(
      environmentIdsKey(
        requestedSource === "linear" || requestedSource === undefined ? capableIds : [],
      ),
    ),
  );
  let linearConnected = false;
  let linearEnvironmentId: EnvironmentId | null = null;
  const linearScopeMap = new Map<string, { readonly key: string; readonly name: string }>();
  const connectionEnvironmentIds =
    requestedSource === "linear" || requestedSource === undefined ? capableIds : [];
  for (const [index, result] of connectionResults.entries()) {
    const connectionEnvironmentId = connectionEnvironmentIds[index];
    const data = AsyncResult.getOrElse(result, () => null);
    for (const tracker of [...(data?.trackers ?? []), ...(data?.accounts ?? [])]) {
      if (tracker.tracker !== "linear" || !tracker.connected) continue;
      linearConnected = true;
      if (linearEnvironmentId === null && connectionEnvironmentId) {
        linearEnvironmentId = connectionEnvironmentId;
      }
      for (const scope of tracker.scopes) {
        if (!linearScopeMap.has(scope.key)) linearScopeMap.set(scope.key, scope);
      }
    }
  }
  const linearScopes = [...linearScopeMap.values()].toSorted((a, b) => a.key.localeCompare(b.key));
  const linearConnectionsPending = connectionResults.some((result) => result.waiting);

  const workspacePrefs = {
    github: readIssueWorkspacePreferences("github"),
    linear: readIssueWorkspacePreferences("linear"),
  };
  const storedGithubProject =
    requestedSource === "github" ? workspacePrefs.github.project : undefined;
  const storedGithubHiddenProjects =
    storedGithubProject &&
    filterProjects.some((project) => pullRequestProjectKey(project) === storedGithubProject)
      ? filterProjects
          .filter((project) => pullRequestProjectKey(project) !== storedGithubProject)
          .map((project) => [project.environmentId, project.id] as const)
      : undefined;
  const effectiveHideProjects = search.hideProjects ?? storedGithubHiddenProjects;
  const hiddenProjects = issueProjectKeys(effectiveHideProjects);
  const linearTeamPreference =
    search.team ?? (requestedSource === "linear" ? workspacePrefs.linear.project : undefined);
  const listInput: IssueListInput = {
    state: search.status,
    involvement: search.who,
    limit: PAGE_LIMIT,
    ...(requestedSource === "linear" && linearTeamPreference
      ? { scope: linearTeamPreference }
      : {}),
    ...(debouncedQuery ? { query: debouncedQuery } : {}),
    ...(search.label?.length ? { labels: search.label } : {}),
    ...(search.assignee ? { assignee: search.assignee } : {}),
    ...(search.order ? { sort: search.order } : {}),
  };
  const everyProjectHidden =
    filterProjects.length > 0 &&
    filterProjects.every((project) => hiddenProjects.has(pullRequestProjectKey(project)));
  const eligibleTargets = everyProjectHidden
    ? []
    : issueListTargets(
        capableIds,
        capableProjects,
        effectiveHideProjects,
        listInput,
        requestedSource,
      );
  const connections = useAtomValue(environmentSummaries.environmentsAtom);
  const targetIds = new Set(eligibleTargets.map((target) => target.environmentId));
  const leftOut = leftOutEnvironmentIds(
    connections.filter((connection) => targetIds.has(connection.environmentId)),
  );
  const targets = eligibleTargets.filter((target) => !leftOut.has(target.environmentId));
  const list = useIssueList(targets);
  useLiveRefresh(
    () => {
      if (!list.isPending) list.reload();
    },
    { key: JSON.stringify(targets) },
  );

  const allTrackers = list.answers.flatMap(([, answer]) => answer.trackers);
  const source = resolveIssuesPageSource(requestedSource, allTrackers);
  const inSource = (tracker: string) => trackerInIssueSource(tracker, source);
  const linearTeam = search.team ?? workspacePrefs.linear.project;
  const allEntries: WorkspaceIssueEntry[] = list.answers.flatMap(([environmentId, answer]) =>
    answer.entries
      .filter((entry) => inSource(entry.tracker))
      .filter(
        (entry) =>
          !hiddenProjects.has(pullRequestProjectKey({ environmentId, id: entry.projectId })),
      )
      .filter(
        (entry) =>
          source !== "linear" ||
          !linearTeam ||
          entry.tracker !== "linear" ||
          entry.scope.toLowerCase() === linearTeam.toLowerCase(),
      )
      .map((entry) => ({ ...entry, environmentId })),
  );
  const sourceTrackers = allTrackers.filter((tracker) => inSource(tracker.tracker));

  const errorMessages: string[] = [];
  const addError = (message: string) => {
    if (!errorMessages.includes(message)) errorMessages.push(message);
  };
  if (list.error) addError(list.error);
  for (const [environmentId, answer] of list.answers) {
    for (const error of answer.errors) {
      if (hiddenProjects.has(pullRequestProjectKey({ environmentId, id: error.projectId })))
        continue;
      const project = projects.find(
        (candidate) =>
          candidate.environmentId === environmentId && candidate.id === error.projectId,
      );
      if (!errorMatchesIssueSource(error, answer, project, source)) continue;
      addError(`${error.projectTitle}: ${error.message}`);
    }
  }
  for (const [environmentId, answer] of list.answers) {
    for (const tracker of answer.trackers) {
      if (!inSource(tracker.tracker) || tracker.configured) continue;
      const duplicate = list.answers.some(
        ([otherEnvironment, otherAnswer]) =>
          otherEnvironment !== environmentId &&
          otherAnswer.trackers.some(
            (other) =>
              other.tracker === tracker.tracker && other.host === tracker.host && !other.configured,
          ),
      );
      if (duplicate) continue;
      addError(
        tracker.detail === null
          ? gt`This tracker cannot be read right now.`
          : issueTrackerDetailText(tracker.detail, resolve),
      );
    }
  }
  const truncated = list.answers.some(([, answer]) => Object.keys(answer.nextCursors).length > 0);

  const githubProjectOptions: IssueProjectOption[] = filterProjects.map((project) => ({
    key: pullRequestProjectKey(project),
    label: project.title,
  }));
  const linearProjectOptions: IssueProjectOption[] = linearScopes.map((scope) => ({
    key: scope.key,
    label: scope.name !== scope.key ? `${scope.key} · ${scope.name}` : scope.key,
  }));
  const projectOptions = source === "linear" ? linearProjectOptions : githubProjectOptions;
  const shownGithubProjects = filterProjects.filter(
    (project) => !hiddenProjects.has(pullRequestProjectKey(project)),
  );
  const githubSelectedKey =
    shownGithubProjects.length === 1 && filterProjects.length > 1
      ? pullRequestProjectKey(shownGithubProjects[0]!)
      : undefined;
  const linearSelectedKey =
    linearTeam &&
    linearProjectOptions.some((option) => option.key.toLowerCase() === linearTeam.toLowerCase())
      ? (linearProjectOptions.find(
          (option) => option.key.toLowerCase() === linearTeam.toLowerCase(),
        )?.key ?? linearTeam)
      : undefined;
  const partialGithubProjects =
    source === "github" &&
    githubSelectedKey === undefined &&
    hiddenProjects.size > 0 &&
    shownGithubProjects.length > 0 &&
    shownGithubProjects.length < filterProjects.length;
  const projectValue =
    source === "linear"
      ? linearSelectedKey
      : (githubSelectedKey ?? (partialGithubProjects ? "__some__" : undefined));
  const selectedGithubProject = githubSelectedKey
    ? filterProjects.find((project) => pullRequestProjectKey(project) === githubSelectedKey)
    : undefined;
  const storedView = source === "linear" ? workspacePrefs.linear.view : workspacePrefs.github.view;
  const view: IssueWorkspaceViewMode = search.view ?? storedView ?? "board";

  const updateSearch = (patch: Partial<IssuesSearch>) => {
    const merged = { ...search, ...patch };
    const next: IssuesSearch = {
      ...(merged.source ? { source: merged.source } : {}),
      ...(merged.team ? { team: merged.team } : {}),
      who: merged.who ?? search.who,
      status: merged.status ?? search.status,
      ...(merged.view ? { view: merged.view } : {}),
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

  const selectProject = (key: string | undefined) => {
    if (source === "linear") {
      updateSearch({ team: key });
      writeIssueWorkspacePreferences("linear", { project: key });
      return;
    }
    const hideProjects =
      key === undefined
        ? undefined
        : filterProjects
            .filter((project) => pullRequestProjectKey(project) !== key)
            .map((project) => [project.environmentId, project.id] as const);
    updateSearch({ hideProjects });
    writeIssueWorkspacePreferences("github", { project: key });
  };
  const changeView = (next: IssueWorkspaceViewMode) => {
    updateSearch({ view: next });
    writeIssueWorkspacePreferences(source, { view: next });
  };
  const handleHiddenProjects = (
    hideProjects: ReadonlyArray<readonly [EnvironmentId, ProjectId]>,
  ) => {
    updateSearch({ hideProjects: hideProjects.length > 0 ? hideProjects : undefined });
    const shown = filterProjects.filter(
      (project) =>
        !hideProjects.some(([env, id]) => env === project.environmentId && id === project.id),
    );
    writeIssueWorkspacePreferences("github", {
      project:
        shown.length === 1 && filterProjects.length > 1
          ? pullRequestProjectKey(shown[0]!)
          : undefined,
    });
  };

  const urlSelectionPresent = Boolean(
    search.tracker && search.scope && search.key && search.selectedProjectId,
  );
  const urlSelectionReference: IssueRef | null =
    urlSelectionPresent &&
    search.selectedProjectId !== undefined &&
    search.tracker !== undefined &&
    search.scope !== undefined &&
    search.key !== undefined
      ? {
          projectId: search.selectedProjectId,
          tracker: search.tracker as IssueTrackerKind,
          ...(search.selectedHost === undefined ? {} : { host: search.selectedHost }),
          scope: search.scope,
          key: search.key,
        }
      : null;
  const urlSelectedEntry = urlSelectionPresent
    ? (allEntries.find(
        (entry) =>
          (search.selectedEnvironmentId === undefined ||
            entry.environmentId === search.selectedEnvironmentId) &&
          entry.projectId === search.selectedProjectId &&
          entry.tracker === search.tracker &&
          entry.scope === search.scope &&
          entry.key === search.key &&
          (search.selectedHost === undefined ||
            entry.host.toLowerCase() === search.selectedHost.toLowerCase()),
      ) ?? null)
    : null;
  const selectedEntry = urlSelectedEntry;
  const selectedReference: IssueRef | null =
    selectedEntry !== undefined && selectedEntry !== null
      ? {
          projectId: selectedEntry.projectId,
          tracker: selectedEntry.tracker,
          host: selectedEntry.host,
          scope: selectedEntry.scope,
          key: selectedEntry.key,
        }
      : urlSelectionReference;
  const selectedEnvironmentId: EnvironmentId | null =
    selectedEntry?.environmentId ??
    (urlSelectionReference
      ? (search.selectedEnvironmentId ?? capableEnvironments[0]?.environmentId ?? null)
      : null);
  const selectedLabel =
    selectedEntry?.displayKey ?? (selectedReference ? displayKeyFor(selectedReference) : undefined);
  const selectedKey = selectedEntry ? boardEntryKey(selectedEntry) : null;

  const openEntry = (entry: WorkspaceIssueEntry) => {
    updateSearch({
      selectedEnvironmentId: entry.environmentId,
      selectedProjectId: entry.projectId,
      selectedHost: entry.host,
      tracker: entry.tracker,
      scope: entry.scope,
      key: entry.key,
    });
  };
  const closeDrawer = () => {
    if (urlSelectionPresent) updateSearch(clearedSelection);
  };

  const setStateCommand = useAtomCommand(issueEnvironment.setState, { reportFailure: false });
  const openLink = useOpenLink(null);
  const entryRef = (entry: WorkspaceIssueEntry): IssueRef => ({
    projectId: entry.projectId,
    tracker: entry.tracker,
    host: entry.host,
    scope: entry.scope,
    key: entry.key,
  });
  const actions: IssueBoardActions = {
    readStates: async (entry) => {
      if (!entry.environmentId) return null;
      const result = await executeAtomQuery(
        registry,
        issueEnvironment.detail({
          environmentId: entry.environmentId,
          input: entryRef(entry),
        }),
        { reportFailure: false },
      );
      return result._tag === "Failure" ? null : result.value.states;
    },
    setState: async (entry, column) => {
      if (!entry.environmentId) return resolve(msg("This issue's server is unknown."));
      const result = await setStateCommand({
        environmentId: entry.environmentId,
        input: { ...entryRef(entry), state: column.name },
      });
      if (result._tag === "Failure")
        return readableFailure(squashAtomCommandFailure(result), "The tracker refused the move.");
      refreshIssueLists(entry.environmentId);
      return null;
    },
    open: openEntry,
    openExternal: (entry) => void openLink(entry.url),
  };

  const createEnvironmentId =
    source === "linear"
      ? linearEnvironmentId
      : (selectedGithubProject?.environmentId ?? capableEnvironments[0]?.environmentId ?? null);
  const canMove = useAtomValue(
    issueEnvironment.setState.permissionAtom(
      source === "linear"
        ? linearEnvironmentId
        : (selectedGithubProject?.environmentId ?? capableEnvironments[0]?.environmentId ?? null),
    ),
  );
  const canCreate = useAtomValue(issueEnvironment.create.permissionAtom(createEnvironmentId));
  const createIssue = useAtomCommand(issueEnvironment.create, { reportFailure: false });
  const [createOpen, setCreateOpen] = useState(false);
  const [createProject, setCreateProject] = useState<string | null>(null);
  const createScopes = new Map<string, IssueScopeRef>();
  if (source === "linear" && createEnvironmentId !== null) {
    const fallbackProjectId = projects.find(
      (project) => project.environmentId === createEnvironmentId,
    )?.id;
    if (fallbackProjectId !== undefined) {
      const linearTracker = IssueTrackerKind.make("linear");
      for (const scope of linearScopes) {
        createScopes.set(scope.key, {
          projectId: fallbackProjectId,
          tracker: linearTracker,
          host: "linear.app",
          scope: scope.key,
        });
      }
    }
  }
  for (const [environmentId, answer] of list.answers) {
    if (createEnvironmentId !== null && environmentId !== createEnvironmentId) continue;
    for (const scope of answer.scopes ?? []) {
      if (!inSource(scope.tracker) || createScopes.has(scope.scope)) continue;
      createScopes.set(scope.scope, scope);
    }
  }
  for (const entry of allEntries) {
    if (entry.environmentId !== createEnvironmentId || createScopes.has(entry.scope)) continue;
    createScopes.set(entry.scope, {
      projectId: entry.projectId,
      tracker: entry.tracker,
      host: entry.host,
      scope: entry.scope,
    });
  }
  const createProjects = [...createScopes.keys()].toSorted();
  const matchCreateProject = (preferred: string | undefined) =>
    preferred
      ? createProjects.find((key) => key.toLowerCase() === preferred.toLowerCase())
      : undefined;
  const githubCreateScope = selectedGithubProject
    ? createProjects.find((scope) =>
        allEntries.some(
          (entry) =>
            entry.environmentId === selectedGithubProject.environmentId &&
            entry.projectId === selectedGithubProject.id &&
            entry.scope === scope,
        ),
      )
    : undefined;
  const defaultCreateProject =
    matchCreateProject(source === "linear" ? linearTeam : githubCreateScope) ?? createProjects[0];
  const createTarget = createProject ?? defaultCreateProject;
  const createScope =
    createOpen && canCreate && createTarget ? createScopes.get(createTarget) : undefined;
  const candidates = useEnvironmentQuery(
    createScope && createEnvironmentId
      ? issueEnvironment.candidates({ environmentId: createEnvironmentId, input: createScope })
      : null,
  );
  const createPeople =
    candidates.data === null
      ? createScope && candidates.error === null
        ? null
        : []
      : candidates.data.assignees.map((person) => ({
          id: person.id,
          label: person.name ?? person.login,
        }));
  const supportsReporter = list.answers.some(([, answer]) =>
    answer.trackers.some(
      (tracker) => inSource(tracker.tracker) && tracker.capabilities?.reporter === true,
    ),
  );

  const filterScopes: IssueCandidatesTarget[] = [];
  const seenScopeKeys = new Set<string>();
  for (const [environmentId, answer] of list.answers) {
    const covered =
      answer.scopes ??
      answer.entries.map(({ projectId, tracker, host, scope }) => ({
        projectId,
        tracker,
        host,
        scope,
      }));
    for (const scope of covered) {
      if (!inSource(scope.tracker)) continue;
      if (hiddenProjects.has(pullRequestProjectKey({ environmentId, id: scope.projectId })))
        continue;
      const key = `${environmentId}\u0000${scope.tracker}\u0000${(scope.host ?? "").toLowerCase()}\u0000${scope.scope.toLowerCase()}`;
      if (seenScopeKeys.has(key)) continue;
      seenScopeKeys.add(key);
      filterScopes.push({ environmentId, input: scope });
    }
  }

  const noneAnswered = list.answers.length === 0;
  const noMatches =
    debouncedQuery.length > 0 &&
    allEntries.length === 0 &&
    sourceTrackers.length > 0 &&
    !list.isPending;
  const providerName = issueTrackerPresentation(source).providerName;

  let content: ReactNode;
  if (!issuesSupported) {
    content = (
      <PullRequestsUnavailableState
        icon={<IssueGlyph.page />}
        title={gt`Issues unavailable`}
        error={gt`Update this environment's T3 Code server to browse issues.`}
      />
    );
  } else if (noneAnswered && list.isPending) {
    content = (
      <IssueWorkspaceNotice>
        <T>Loading issues…</T>
      </IssueWorkspaceNotice>
    );
  } else if (noneAnswered && list.error) {
    content = (
      <PullRequestsUnavailableState
        title={gt`Could not load issues`}
        error={list.error}
        onRetry={list.retry}
        refreshing={list.isPending}
      />
    );
  } else if (everyProjectHidden) {
    content = (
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
          <Button
            variant="outline"
            onClick={() => {
              updateSearch({ hideProjects: undefined });
              writeIssueWorkspacePreferences("github", { project: undefined });
            }}
          >
            <T>Show all projects</T>
          </Button>
        </EmptyContent>
      </Empty>
    );
  } else if (
    source === "linear" &&
    !linearConnected &&
    !linearConnectionsPending &&
    allEntries.length === 0
  ) {
    content = (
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
          <Button variant="outline" size="sm" onClick={() => void openIssues("github")}>
            <T>View Git host issues</T>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void navigateTo({ to: "/settings/source-control" })}
          >
            <T>Open settings</T>
          </Button>
        </EmptyContent>
      </Empty>
    );
  } else if (noMatches) {
    content = (
      <Empty>
        <EmptyMedia variant="icon">
          <RefreshIcon />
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
    );
  } else if (allEntries.length === 0 && sourceTrackers.length === 0 && list.answers.length > 0) {
    content = (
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
        <EmptyContent className="flex-row flex-wrap justify-center">
          <Button variant="outline" size="sm" onClick={() => void openIssues("linear")}>
            <T>View Linear issues</T>
          </Button>
          <Button variant="outline" size="sm" onClick={() => void openIssues("jira")}>
            <T>Open Jira board</T>
          </Button>
        </EmptyContent>
      </Empty>
    );
  } else {
    content = (
      <IssueWorkspaceView
        view={view}
        entries={allEntries}
        actions={actions}
        selectedKey={selectedKey}
        canMove={canMove}
        environmentLabels={environmentLabels}
      />
    );
  }

  const drawerOpen = selectedReference !== null && selectedEnvironmentId !== null;
  const pane = (
    <IssueDrawer open={drawerOpen} onClose={closeDrawer}>
      {drawerOpen && selectedReference !== null && selectedEnvironmentId !== null ? (
        <LiveIssuePane
          environmentId={selectedEnvironmentId}
          reference={selectedReference}
          entry={selectedEntry}
          {...(selectedLabel ? { label: selectedLabel } : {})}
          onClose={closeDrawer}
        />
      ) : null}
    </IssueDrawer>
  );

  return (
    <SidebarInset
      {...workspaceAreaProps("issues", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <IssueWorkspaceShell
          source={source}
          project={
            <ProjectPicker
              source={source}
              projects={projectOptions}
              value={projectValue}
              unlistedLabel={source === "github" ? gt`Some projects` : undefined}
              onChange={selectProject}
            />
          }
          actions={
            <IssueWorkspaceHeaderActions
              source={source}
              view={view}
              onViewChange={changeView}
              onNewIssue={() => {
                if (!canCreate || createProjects.length === 0) return;
                setCreateProject(null);
                setCreateOpen(true);
              }}
              newIssueDisabled={!canCreate || createProjects.length === 0}
              onRefresh={() => list.reload()}
              refreshing={list.isPending}
            />
          }
          toolbar={
            <IssueWorkspaceToolbar
              search={search}
              update={updateSearch}
              involvement={search.who}
              onInvolvementChange={(who) => updateSearch({ who })}
              scopeLabel={gt`Open only`}
              scopeChecked={search.status === "open"}
              onScopeChange={(checked) => updateSearch({ status: checked ? "open" : "all" })}
              count={list.isPending && allEntries.length === 0 ? null : allEntries.length}
              searchBusy={
                (search.q ?? "") !== debouncedQuery || (debouncedQuery.length > 0 && list.isPending)
              }
              filters={
                <IssueFiltersMenu
                  sort={search.order ?? "updated"}
                  sortOptions={resolveFilterOptions(ISSUE_SORT_OPTIONS, resolve)}
                  onSort={(order) =>
                    updateSearch({ order: order === "created" ? "created" : undefined })
                  }
                  state={search.status}
                  stateOptions={resolveFilterOptions(ISSUE_STATE_TABS, resolve)}
                  onState={(status) => updateSearch({ status })}
                  involvement={search.who}
                  involvementOptions={resolveFilterOptions(ISSUE_INVOLVEMENT_TABS, resolve)}
                  onInvolvement={(who) => updateSearch({ who })}
                  scopes={filterScopes}
                  labels={search.label ?? []}
                  onLabels={(label) => updateSearch({ label })}
                  assignee={search.assignee}
                  onAssignee={(assignee) => updateSearch({ assignee })}
                  projects={source === "github" ? filterProjects : []}
                  hiddenProjects={source === "github" ? hiddenProjects : EMPTY_SET}
                  onHiddenProjects={handleHiddenProjects}
                />
              }
            />
          }
          pane={pane}
        >
          {errorMessages.length > 0 || truncated ? (
            <div className="flex shrink-0 flex-col gap-1 px-5 pt-2.5 text-2xs leading-2xs-relaxed">
              {errorMessages.map((message) => (
                <p key={message} className="text-destructive">
                  {message}
                </p>
              ))}
              {truncated ? (
                <p className="text-muted-foreground">
                  <T>
                    Showing the 200 most recently updated issues. Refine your search to see others.
                  </T>
                </p>
              ) : null}
            </div>
          ) : null}
          {content}
        </IssueWorkspaceShell>
      </div>
      <JiraCreateIssueDialog
        open={createOpen && canCreate}
        onOpenChange={setCreateOpen}
        projects={createProjects}
        defaultProject={createTarget}
        people={createPeople}
        onProjectChange={setCreateProject}
        trackerName={providerName}
        showReporter={supportsReporter}
        onCreate={async (draft) => {
          if (!createEnvironmentId) return resolve(msg("No connected server can file issues."));
          const scope = createScopes.get(draft.project);
          if (!scope) return resolve(msg("No project is available for this scope."));
          const result = await createIssue({
            environmentId: createEnvironmentId,
            input: {
              ...scope,
              title: draft.title,
              body: draft.body,
              labels: [],
              assignees: draft.assignee ? [draft.assignee] : [],
              ...(supportsReporter && draft.reporter ? { reporter: draft.reporter } : {}),
            },
          });
          if (result._tag === "Failure")
            return readableFailure(
              squashAtomCommandFailure(result),
              `${providerName} refused the issue.`,
            );
          refreshIssueLists(createEnvironmentId);
          toastManager.add({
            type: "success",
            title: gt`Created ${{ key: result.value.displayKey }}`,
          });
          return null;
        }}
      />
    </SidebarInset>
  );
}
