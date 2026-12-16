// Fork: Jira board (ported from Synara). A drop runs T3's `issues.setState`; the drawn card's
// detail states mark lanes it cannot reach. The page shares its shell, board, list and drawer with
// the GitHub and Linear tabs.
import "../theme/jiraBoard.css";

import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { executeAtomQuery, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { IssueCandidatesTarget } from "@t3tools/client-runtime/state/issues";
import {
  type EnvironmentId,
  type IssueInvolvement,
  type IssueListInput,
  type IssueScopeRef,
  IssueTrackerKind,
  type IssueTrackerScope,
} from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import { useMessages } from "gt-react";
import { useContext, useState } from "react";

import { JiraCreateIssueDialog } from "./JiraCreateIssueDialog";
import { LiveIssuePane, MockJiraIssuePane, IssueDrawer } from "./JiraIssuePane";
import {
  createMockIssue,
  createMockJiraEntries,
  MOCK_PEOPLE,
  MOCK_VIEWER,
  mockReachableStates,
  mockStateNamed,
} from "./jiraBoardMock";
import { boundIssueFilterText } from "~/components/issue/issueListPreferences";
import { IssueFiltersMenu } from "~/components/issue/IssueListFilterPickers";
import { resolveFilterOptions } from "~/components/pullRequest/pullRequestListOptions";
import { readableFailure } from "~/components/pullRequest/pullRequestDetail.logic";
import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { useOpenLink } from "~/browser/useOpenLink";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { useProjects } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { issueEnvironment, refreshIssueLists, useIssueList } from "~/state/issues";
import { issueTrackerEnvironment } from "~/state/issueTrackers";
import { useDebouncedValue } from "~/state/queries";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { SidebarInset } from "~/components/ui/sidebar";

import {
  boardEntryKey,
  isJiraBoardTruncated,
  jiraTruncationNotice,
  resolveJiraEnvironment,
  type WorkspaceIssueEntry,
} from "./jiraBoard.logic";
import {
  EnvironmentPicker,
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
} from "~/fork/issues/issueWorkspacePreferences";
import {
  ISSUE_INVOLVEMENT_TABS,
  ISSUE_SORT_OPTIONS,
  ISSUE_STATE_TABS,
} from "~/fork/issues/issueFilterOptions";

export interface JiraBoardSearch {
  /** Which environment's Jira board is shown when several have Jira connected. */
  readonly env?: EnvironmentId | undefined;
  /** `all` shows every open issue; absent means the current sprint. */
  readonly sprint?: "all" | undefined;
  /** A Jira project key; absent shows every bound project. */
  readonly project?: string | undefined;
  /** Free-text or issue-key query sent to Jira. */
  readonly q?: string | undefined;
  /** Only issues assigned to the signed-in Jira account. */
  readonly mine?: true | undefined;
  /** Fork: the involvement filter, shared with the other issue tabs. */
  readonly who?: IssueInvolvement | undefined;
  /** Fork: label names the issue must carry. */
  readonly label?: ReadonlyArray<string> | undefined;
  /** Fork: an assignee login the issue must have. */
  readonly assignee?: string | undefined;
  /** Fork: sort order (`updated` when absent). */
  readonly order?: "created" | undefined;
  /** `list` shows rows grouped by status; absent means the board. */
  readonly view?: "list" | "board" | undefined;
  /** Dev builds: show sample data instead of the connected Jira site. */
  readonly mock?: true | undefined;
}

export const jiraBoardSearchFromUrl = (raw: Record<string, unknown>): JiraBoardSearch => {
  const rawQuery = typeof raw.q === "number" ? String(raw.q) : raw.q;
  return {
    env:
      typeof raw.env === "string" && raw.env.trim() ? (raw.env.trim() as EnvironmentId) : undefined,
    sprint: raw.sprint === "all" ? "all" : undefined,
    view: raw.view === "list" ? "list" : raw.view === "board" ? "board" : undefined,
    mine: raw.mine === 1 || raw.mine === "1" || raw.mine === true ? true : undefined,
    who:
      raw.who === "assigned" || raw.who === "authored" || raw.who === "mentioned"
        ? raw.who
        : undefined,
    label: jiraLabels(raw.label),
    assignee: boundedJiraText(raw.assignee),
    order: raw.order === "created" ? "created" : undefined,
    project: typeof raw.project === "string" && raw.project.trim() ? raw.project.trim() : undefined,
    q: typeof rawQuery === "string" && rawQuery.trim() ? boundIssueFilterText(rawQuery) : undefined,
    mock:
      import.meta.env.DEV && (raw.mock === 1 || raw.mock === "1" || raw.mock === true)
        ? true
        : undefined,
  };
};

const boundedJiraText = (value: unknown): string | undefined => {
  const text = typeof value === "number" ? String(value) : value;
  const trimmed = typeof text === "string" ? text.trim() : "";
  return trimmed ? boundIssueFilterText(trimmed) || undefined : undefined;
};

const jiraLabels = (raw: unknown): ReadonlyArray<string> | undefined => {
  const names = (Array.isArray(raw) ? raw : [raw]).flatMap((name) => boundedJiraText(name) ?? []);
  return names.length === 0 ? undefined : names.slice(0, 20);
};

const EMPTY_SET: ReadonlySet<string> = new Set();
const ignoreFilters = () => {};
const ignoreState = () => {};

const BOARD_LIMIT = 200;

const issueTrackerConnectionsListAtom = environmentAtomList(
  "fork:jira-board:connections",
  (environmentId) => issueTrackerEnvironment.connections({ environmentId, input: {} }),
);

export function JiraBoardPage() {
  const mock = useSearch({ from: "/_chat/jira", select: (search) => search.mock === true });
  return (
    <SidebarInset
      {...workspaceAreaProps("issues", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        {mock ? <MockJiraBoardView /> : <LiveJiraBoardPage />}
      </div>
    </SidebarInset>
  );
}

function LiveJiraBoardPage() {
  const { environments } = useEnvironments();
  const { search, update } = useBoardSearch();
  const resolve = useMessages();
  const registry = useContext(RegistryContext);
  const capableIds = environments.flatMap((environment) =>
    environment.serverConfig?.environment.capabilities.issues === true
      ? [environment.environmentId]
      : [],
  );
  const connectionResults = useAtomValue(
    issueTrackerConnectionsListAtom(environmentIdsKey(capableIds)),
  );
  const capableEnvironments = environments.filter(
    (environment) => environment.serverConfig?.environment.capabilities.issues === true,
  );
  if (capableEnvironments.length === 0) {
    return (
      <IssueWorkspaceShell source="jira">
        <IssueWorkspaceNotice>No connected environment can read issues.</IssueWorkspaceNotice>
      </IssueWorkspaceShell>
    );
  }
  const candidates = capableEnvironments.map((environment, index) => {
    const result = connectionResults[index]!;
    const data = AsyncResult.getOrElse(result, () => null);
    const jira =
      [...(data?.trackers ?? []), ...(data?.accounts ?? [])].find(
        (tracker) => tracker.tracker === "jira" && tracker.connected,
      ) ?? null;
    const error =
      result._tag === "Failure" ? formatEnvironmentQueryError(result.cause, resolve) : null;
    return {
      environmentId: environment.environmentId,
      label: environment.label,
      jira,
      isPending: result.waiting || (data === null && error === null),
      error,
    };
  });
  const resolution = resolveJiraEnvironment(candidates, search.env);
  if (resolution.kind === "loading") {
    return (
      <IssueWorkspaceShell source="jira">
        <IssueWorkspaceNotice>Loading…</IssueWorkspaceNotice>
      </IssueWorkspaceShell>
    );
  }
  if (resolution.kind === "error") {
    return (
      <IssueWorkspaceShell source="jira">
        <IssueWorkspaceNotice>
          <span className="flex max-w-md flex-col items-center gap-3 text-center">
            <span>Could not check Jira connection.</span>
            {resolution.failed.map((item) => (
              <span key={item.environmentId} className="text-xs text-destructive">
                {capableEnvironments.length > 1 ? `${item.label}: ${item.error}` : item.error}
              </span>
            ))}
            <Button
              variant="outline"
              size="compact"
              onClick={() => {
                for (const item of resolution.failed) {
                  registry.refresh(
                    issueTrackerEnvironment.connections({
                      environmentId: item.environmentId,
                      input: {},
                    }),
                  );
                }
              }}
            >
              Retry
            </Button>
          </span>
        </IssueWorkspaceNotice>
      </IssueWorkspaceShell>
    );
  }
  if (resolution.kind === "disconnected") {
    return (
      <IssueWorkspaceShell source="jira">
        <IssueWorkspaceNotice>
          <span className="flex flex-col items-center gap-3">
            Connect Jira under Settings, Issue trackers to see its board.
            {import.meta.env.DEV ? (
              <Button variant="outline" size="compact" onClick={() => update({ mock: true })}>
                Show sample board
              </Button>
            ) : null}
          </span>
        </IssueWorkspaceNotice>
      </IssueWorkspaceShell>
    );
  }
  return (
    <JiraBoardForEnvironment
      key={resolution.active.environmentId}
      environmentId={resolution.active.environmentId}
      jiraHost={resolution.active.jira.host}
      availableProjects={resolution.active.jira.scopes}
      environmentPicker={
        <EnvironmentPicker
          environments={resolution.connected}
          value={resolution.active.environmentId}
          onChange={(env) => update({ env, project: undefined })}
        />
      }
    />
  );
}

function filterBoardEntries(
  entries: ReadonlyArray<WorkspaceIssueEntry>,
  search: JiraBoardSearch,
): WorkspaceIssueEntry[] {
  const query = search.q?.trim().toLowerCase() ?? "";
  return entries.filter(
    (entry) =>
      (!search.project || entry.scope === search.project) &&
      (query === "" ||
        entry.displayKey.toLowerCase().includes(query) ||
        entry.title.toLowerCase().includes(query)),
  );
}

function useBoardSearch() {
  const raw = useSearch({ from: "/_chat/jira" });
  const navigate = useNavigate({ from: "/jira" });
  const stored = readIssueWorkspacePreferences("jira");
  const search: JiraBoardSearch = {
    ...raw,
    project: raw.project ?? stored.project,
    view: raw.view ?? stored.view,
  };
  const update = (patch: Partial<JiraBoardSearch>) => {
    if (Object.hasOwn(patch, "view")) {
      writeIssueWorkspacePreferences("jira", {
        view: patch.view === "list" ? "list" : "board",
      });
    }
    if (Object.hasOwn(patch, "project")) {
      writeIssueWorkspacePreferences("jira", { project: patch.project });
    }
    void navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true });
  };
  return { search, update };
}

const ignoreProjectChange = () => {};

/** Sample issues that move locally through a small workflow; see jiraBoardMock.ts. */
function MockJiraBoardView() {
  const { search, update } = useBoardSearch();
  const [all, setAll] = useState<WorkspaceIssueEntry[]>(createMockJiraEntries);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [bodies, setBodies] = useState<ReadonlyMap<string, string>>(new Map());
  const selected = all.find((entry) => boardEntryKey(entry) === selectedKey) ?? null;
  const projects = [...new Set(all.map((entry) => entry.scope))].toSorted();
  const currentSprint = search.sprint !== "all";
  const involvement = search.who ?? (search.mine ? "assigned" : "all");
  // "All open" leaves out finished work, as the live board does.
  const entries = filterBoardEntries(
    all.filter(
      (entry) =>
        (search.sprint !== "all" || entry.state.category === "open") &&
        (involvement !== "assigned" ||
          entry.assignees.some((person) => person.login === MOCK_VIEWER.login)),
    ),
    search,
  );
  const view = search.view === "list" ? "list" : "board";
  const actions: IssueBoardActions = {
    readStates: async (entry) => mockReachableStates(entry),
    setState: async (entry, column) => {
      const state = mockStateNamed(column.name);
      if (!state) return "That status is not in the sample workflow.";
      // A short wait, so the optimistic move shows as it does against Jira.
      await new Promise((resolve) => window.setTimeout(resolve, 300));
      setAll((current) =>
        current.map((candidate) =>
          candidate.key === entry.key
            ? { ...candidate, state, updatedAt: new Date().toISOString() }
            : candidate,
        ),
      );
      return null;
    },
    open: (entry) => setSelectedKey(boardEntryKey(entry)),
    openExternal: (entry) =>
      toastManager.add({ type: "info", title: `${entry.displayKey} is sample data` }),
  };
  const pane = (
    <IssueDrawer open={selected !== null} onClose={() => setSelectedKey(null)}>
      {selected ? (
        <MockJiraIssuePane
          key={selected.key}
          entry={selected}
          body={bodies.get(selected.key) ?? ""}
          people={MOCK_PEOPLE}
          states={mockReachableStates(selected)}
          onClose={() => setSelectedKey(null)}
          onOpenExternal={() => actions.openExternal(selected)}
          onChange={(patch) => {
            if (patch.body !== undefined) {
              const body = patch.body;
              setBodies((current) => new Map(current).set(selected.key, body));
            }
            setAll((current) =>
              current.map((candidate) =>
                candidate.key === selected.key
                  ? {
                      ...candidate,
                      ...(patch.title === undefined ? {} : { title: patch.title }),
                      ...(patch.state === undefined ? {} : { state: patch.state }),
                      ...(patch.assignee === undefined
                        ? {}
                        : { assignees: patch.assignee ? [patch.assignee] : [] }),
                      ...(patch.reporter === undefined ? {} : { author: patch.reporter }),
                      updatedAt: new Date().toISOString(),
                    }
                  : candidate,
              ),
            );
          }}
        />
      ) : null}
    </IssueDrawer>
  );
  return (
    <IssueWorkspaceShell
      source="jira"
      project={
        <ProjectPicker
          source="jira"
          projects={projects.map((key) => ({ key, label: key }))}
          value={search.project}
          onChange={(project) => update({ project })}
        />
      }
      actions={
        <IssueWorkspaceHeaderActions
          source="jira"
          view={view}
          onViewChange={(next) => update({ view: next })}
          onNewIssue={() => setCreateOpen(true)}
        />
      }
      toolbar={
        <IssueWorkspaceToolbar
          search={search}
          update={update}
          involvement={involvement}
          onInvolvementChange={(involvement) => update({ who: involvement, mine: undefined })}
          scopeLabel="Current sprint"
          scopeChecked={currentSprint}
          onScopeChange={(checked) => update({ sprint: checked ? undefined : "all" })}
          count={entries.length}
        />
      }
      pane={pane}
    >
      <p className="shrink-0 px-5 pt-2.5 text-2xs leading-2xs-relaxed text-muted-foreground">
        Sample data. Changes stay in this tab and reset on reload.
      </p>
      <IssueWorkspaceView
        view={view}
        entries={entries}
        actions={actions}
        selectedKey={selectedKey}
      />
      <JiraCreateIssueDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        projects={projects}
        defaultProject={search.project}
        people={MOCK_PEOPLE.map((person) => ({
          id: person.login,
          label: person.name ?? person.login,
        }))}
        onProjectChange={ignoreProjectChange}
        onCreate={async (draft) => {
          await new Promise((resolve) => window.setTimeout(resolve, 300));
          const base = createMockIssue(all, draft.project, draft.title);
          const assignee = MOCK_PEOPLE.find((person) => person.login === draft.assignee);
          const reporter = MOCK_PEOPLE.find((person) => person.login === draft.reporter);
          const created = {
            ...base,
            assignees: assignee ? [assignee] : [],
            ...(reporter ? { author: reporter } : {}),
          };
          if (draft.body) setBodies((current) => new Map(current).set(created.key, draft.body));
          setAll((current) => [created, ...current]);
          toastManager.add({ type: "success", title: `Created ${created.displayKey}` });
          return null;
        }}
      />
    </IssueWorkspaceShell>
  );
}

function useLiveJiraBoardActions(
  environmentId: EnvironmentId,
  onOpen: (entry: WorkspaceIssueEntry) => void,
): IssueBoardActions {
  const registry = useContext(RegistryContext);
  const setState = useAtomCommand(issueEnvironment.setState, { reportFailure: false });
  const openLink = useOpenLink(null);
  const entryEnvironment = (entry: WorkspaceIssueEntry) => entry.environmentId ?? environmentId;
  const ref = (entry: WorkspaceIssueEntry) => ({
    projectId: entry.projectId,
    tracker: entry.tracker,
    host: entry.host,
    scope: entry.scope,
    key: entry.key,
  });
  return {
    readStates: async (entry) => {
      const result = await executeAtomQuery(
        registry,
        issueEnvironment.detail({ environmentId: entryEnvironment(entry), input: ref(entry) }),
        { reportFailure: false },
      );
      return result._tag === "Failure" ? null : result.value.states;
    },
    setState: async (entry, column) => {
      const targetEnvironment = entryEnvironment(entry);
      const result = await setState({
        environmentId: targetEnvironment,
        input: { ...ref(entry), state: column.name },
      });
      if (result._tag === "Failure")
        return readableFailure(squashAtomCommandFailure(result), "Jira refused the move.");
      refreshIssueLists(targetEnvironment);
      return null;
    },
    open: onOpen,
    openExternal: (entry) => void openLink(entry.url),
  };
}

function JiraBoardForEnvironment({
  environmentId,
  jiraHost,
  availableProjects,
  environmentPicker,
}: {
  environmentId: EnvironmentId;
  jiraHost: string;
  availableProjects: ReadonlyArray<IssueTrackerScope>;
  environmentPicker: React.ReactNode;
}) {
  const { search, update } = useBoardSearch();
  const resolve = useMessages();
  const view = search.view === "list" ? "list" : "board";
  const environmentProjects = useProjects().filter(
    (project) => project.environmentId === environmentId,
  );
  const fallbackProjectId = environmentProjects[0]?.id;
  const canCreate = useAtomValue(issueEnvironment.create.permissionAtom(environmentId));
  const canMove = useAtomValue(issueEnvironment.setState.permissionAtom(environmentId));
  const trimmedQuery = boundIssueFilterText((search.q ?? "").trim());
  const debouncedQuery = useDebouncedValue(trimmedQuery, 300);
  const currentSprint = search.sprint !== "all";
  const involvement = search.who ?? (search.mine ? "assigned" : "all");
  // The sprint filter only means anything to Jira, so the listing names Jira's host; the closed
  // lane is shown for a sprint (its Done column), not across every issue ever finished.
  const input: IssueListInput = {
    state: currentSprint ? "all" : "open",
    involvement,
    limit: BOARD_LIMIT,
    host: jiraHost,
    ...(search.project ? { scope: search.project } : {}),
    ...(currentSprint ? { sprint: "current" as const } : {}),
    ...(debouncedQuery ? { query: debouncedQuery } : {}),
    ...(search.label?.length ? { labels: search.label } : {}),
    ...(search.assignee ? { assignee: search.assignee } : {}),
    ...(search.order ? { sort: search.order } : {}),
  };
  const targets = [{ environmentId, input }];
  const list = useIssueList(targets);
  useLiveRefresh(
    () => {
      if (!list.isPending) list.reload();
    },
    { key: JSON.stringify(targets) },
  );

  const answer = list.answers[0]?.[1] ?? null;
  const allEntries: WorkspaceIssueEntry[] = (answer?.entries ?? [])
    .filter((entry) => entry.tracker === "jira")
    .map((entry) => ({ ...entry, environmentId }));
  // Every Jira project the connected account can access, plus any scope seen in the listing.
  const scopes = new Map<string, IssueScopeRef>();
  const projectNames = new Map<string, string>();
  const jiraTracker = IssueTrackerKind.make("jira");
  for (const project of availableProjects) {
    projectNames.set(project.key, project.name);
    if (fallbackProjectId !== undefined && !scopes.has(project.key)) {
      scopes.set(project.key, {
        projectId: fallbackProjectId,
        tracker: jiraTracker,
        host: jiraHost,
        scope: project.key,
      });
    }
  }
  for (const scope of answer?.scopes ?? []) {
    if (scope.tracker === "jira" && scope.scope !== "*" && !scopes.has(scope.scope)) {
      scopes.set(scope.scope, scope);
    }
  }
  for (const entry of allEntries) {
    if (entry.scope !== "*" && !scopes.has(entry.scope)) {
      scopes.set(entry.scope, {
        projectId: entry.projectId,
        tracker: entry.tracker,
        host: entry.host,
        scope: entry.scope,
      });
    }
  }
  const projects = [...scopes.keys()].toSorted();
  const projectOptions: IssueProjectOption[] = projects.map((key) => {
    const name = projectNames.get(key);
    return {
      key,
      label: name && name !== key ? `${key} · ${name}` : key,
    };
  });
  const entries = search.project
    ? allEntries.filter((entry) => entry.scope === search.project)
    : allEntries;
  const truncated = answer !== null && isJiraBoardTruncated(answer.nextCursors, search.project);
  const filterScopes: IssueCandidatesTarget[] = [];
  const seenFilterScopes = new Set<string>();
  const listedScopes = (answer?.scopes ?? []).filter(
    (scope) => scope.tracker === "jira" && scope.scope !== "*",
  );
  const coveredScopes =
    listedScopes.length > 0
      ? listedScopes
      : allEntries.map((entry) => ({
          projectId: entry.projectId,
          tracker: entry.tracker,
          host: entry.host,
          scope: entry.scope,
        }));
  for (const scope of coveredScopes) {
    const key = scope.scope.toLowerCase();
    if (seenFilterScopes.has(key)) continue;
    seenFilterScopes.add(key);
    filterScopes.push({ environmentId, input: scope });
  }

  // Keep the last known entry for the opened issue so the drawer stays open when a state or
  // assignee change drops the issue from the current list, while preferring fresh list data.
  const [opened, setOpened] = useState<WorkspaceIssueEntry | null>(null);
  const selectedKey = opened ? boardEntryKey(opened) : null;
  const freshSelected = selectedKey
    ? allEntries.find((entry) => boardEntryKey(entry) === selectedKey)
    : undefined;
  if (freshSelected !== undefined && freshSelected !== opened) {
    setOpened(freshSelected);
  }
  const selected = freshSelected ?? opened;
  const actions = useLiveJiraBoardActions(environmentId, setOpened);
  const createIssue = useAtomCommand(issueEnvironment.create, { reportFailure: false });
  const [createOpen, setCreateOpen] = useState(false);
  const [createProject, setCreateProject] = useState<string | null>(null);
  const openingProject =
    search.project && projects.includes(search.project) ? search.project : projects[0];
  const createTarget = createProject ?? openingProject;
  const createScope =
    createOpen && canCreate && createTarget ? scopes.get(createTarget) : undefined;
  const candidates = useEnvironmentQuery(
    createScope ? issueEnvironment.candidates({ environmentId, input: createScope }) : null,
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
  const searchBusy =
    trimmedQuery !== debouncedQuery || (debouncedQuery.length > 0 && list.isPending);

  return (
    <IssueWorkspaceShell
      source="jira"
      environment={environmentPicker}
      project={
        <ProjectPicker
          source="jira"
          projects={projectOptions}
          value={search.project}
          onChange={(project) => update({ project })}
        />
      }
      actions={
        <IssueWorkspaceHeaderActions
          source="jira"
          view={view}
          onViewChange={(next) => update({ view: next })}
          onNewIssue={() => {
            if (!canCreate) return;
            setCreateProject(null);
            setCreateOpen(true);
          }}
          newIssueDisabled={!canCreate || projects.length === 0}
          onRefresh={() => list.reload()}
          refreshing={list.isPending}
        />
      }
      toolbar={
        <IssueWorkspaceToolbar
          search={search}
          update={update}
          involvement={involvement}
          onInvolvementChange={(involvement) => update({ who: involvement, mine: undefined })}
          scopeLabel="Current sprint"
          scopeChecked={currentSprint}
          onScopeChange={(checked) => update({ sprint: checked ? undefined : "all" })}
          count={answer ? entries.length : null}
          searchBusy={searchBusy}
          filters={
            <IssueFiltersMenu
              sort={search.order ?? "updated"}
              sortOptions={resolveFilterOptions(ISSUE_SORT_OPTIONS, resolve)}
              onSort={(order) => update({ order: order === "created" ? "created" : undefined })}
              state={currentSprint ? "all" : "open"}
              stateOptions={resolveFilterOptions(ISSUE_STATE_TABS, resolve)}
              onState={ignoreState}
              showState={false}
              involvement={involvement}
              involvementOptions={resolveFilterOptions(ISSUE_INVOLVEMENT_TABS, resolve)}
              onInvolvement={(who) => update({ who, mine: undefined })}
              scopes={filterScopes}
              labels={search.label ?? []}
              onLabels={(label) => update({ label })}
              assignee={search.assignee}
              onAssignee={(assignee) => update({ assignee })}
              projects={[]}
              hiddenProjects={EMPTY_SET}
              onHiddenProjects={ignoreFilters}
            />
          }
        />
      }
      pane={
        <IssueDrawer open={selected !== null} onClose={() => setOpened(null)}>
          {selected ? (
            <LiveIssuePane
              environmentId={selected.environmentId ?? environmentId}
              entry={selected}
              onClose={() => setOpened(null)}
            />
          ) : null}
        </IssueDrawer>
      }
    >
      {list.error || (answer?.errors.length ?? 0) > 0 || truncated ? (
        <div className="flex shrink-0 flex-col gap-1 px-5 pt-2.5 text-2xs leading-2xs-relaxed">
          {list.error ? <p className="text-destructive">{list.error}</p> : null}
          {answer?.errors.map((error) => (
            <p key={error.projectId} className="text-destructive">
              {error.projectTitle}: {error.message}
            </p>
          ))}
          {truncated ? (
            <p className="text-muted-foreground">
              {jiraTruncationNotice({
                limit: BOARD_LIMIT,
                perProject: projects.length > 1 && !search.project,
                hasQuery: debouncedQuery.length > 0,
                mine: involvement === "assigned",
                currentSprint,
              })}
            </p>
          ) : null}
        </div>
      ) : null}
      {answer === null && list.isPending ? (
        <IssueWorkspaceNotice>Loading issues…</IssueWorkspaceNotice>
      ) : entries.length === 0 && currentSprint ? (
        <IssueWorkspaceNotice>
          <span className="flex flex-col items-center gap-3">
            No issues in the current sprint.
            <Button variant="outline" size="compact" onClick={() => update({ sprint: "all" })}>
              Show all open issues
            </Button>
          </span>
        </IssueWorkspaceNotice>
      ) : (
        <IssueWorkspaceView
          view={view}
          entries={entries}
          actions={actions}
          selectedKey={selectedKey}
          canMove={canMove}
        />
      )}
      <JiraCreateIssueDialog
        open={createOpen && canCreate}
        onOpenChange={setCreateOpen}
        projects={projects}
        defaultProject={search.project}
        people={createPeople}
        onProjectChange={setCreateProject}
        onCreate={async (draft) => {
          const scope = scopes.get(draft.project);
          if (!scope) return `No T3 project is bound to Jira project ${draft.project}.`;
          const result = await createIssue({
            environmentId,
            input: {
              ...scope,
              title: draft.title,
              body: draft.body,
              labels: [],
              assignees: draft.assignee ? [draft.assignee] : [],
              ...(draft.reporter ? { reporter: draft.reporter } : {}),
            },
          });
          if (result._tag === "Failure")
            return readableFailure(squashAtomCommandFailure(result), "Jira refused the issue.");
          refreshIssueLists(environmentId);
          toastManager.add({
            type: "success",
            title: `Created ${result.value.displayKey}`,
            // Jira files new work in the backlog, which the sprint board does not show.
            ...(currentSprint ? { description: "It is in the backlog; All open shows it." } : {}),
          });
          return null;
        }}
      />
    </IssueWorkspaceShell>
  );
}
