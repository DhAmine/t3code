// Fork: Jira board (ported from Synara). A drop runs T3's `issues.setState`; the dragged card's
// detail states mark lanes it cannot reach. Cards open on the Issues page, so T3's detail panel
// and Jira connection do the rest.
import "../theme/jiraBoard.css";

import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  type DragStartEvent,
  DragOverlay,
  PointerSensor,
  closestCorners,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { RegistryContext } from "@effect/atom-react";
import { executeAtomQuery, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentId,
  IssueListEntry,
  IssueListInput,
  IssueScopeRef,
  IssueState,
} from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  ExternalLinkIcon,
  PlusIcon,
  RefreshCwIcon,
  SettingsIcon,
  UserCheckIcon,
  UserIcon,
} from "lucide-react";
import { useMessages } from "gt-react";
import { useContext, useRef, useState } from "react";

import { JiraCreateIssueDialog } from "./JiraCreateIssueDialog";
import { JiraIssueDrawer, LiveJiraIssuePane, MockJiraIssuePane } from "./JiraIssuePane";
import {
  createMockIssue,
  createMockJiraEntries,
  MOCK_PEOPLE,
  MOCK_VIEWER,
  mockReachableStates,
  mockStateNamed,
} from "./jiraBoardMock";
import { readableFailure } from "~/components/pullRequest/pullRequestDetail.logic";
import { PullRequestSearchInput } from "~/components/pullRequest/PullRequestListFilters";
import { PullRequestActorAvatar } from "~/components/pullRequest/pullRequestPresentation";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Button } from "~/components/ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "~/components/ui/menu";
import { SidebarInset } from "~/components/ui/sidebar";
import { toastManager } from "~/components/ui/toast";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { isElectron } from "~/env";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { useOpenLink } from "~/browser/useOpenLink";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useEnvironments } from "~/state/environments";
import { issueEnvironment, refreshIssueLists, useIssueList } from "~/state/issues";
import { issueTrackerEnvironment } from "~/state/issueTrackers";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { formatRelativeTimeLabel } from "~/timestampFormat";

import {
  boardEntryKey,
  buildJiraBoardColumns,
  type JiraBoardColumn,
  type JiraDropVerdict,
  jiraBoardColumnDropId,
  jiraColumnDropVerdict,
  parseJiraBoardColumnDropId,
  type PendingMove,
  withPendingMoves,
} from "./jiraBoard.logic";
import { JiraIssueTypeIcon, JiraPriorityIcon, JiraStatusPill } from "./JiraIssueIcons";
import { IssuesSourceTabs } from "../issues/IssuesSourceTabs";

export interface JiraBoardSearch {
  /** `all` shows every open issue; absent means the current sprint. */
  readonly sprint?: "all" | undefined;
  /** A Jira project key; absent shows every bound project. */
  readonly project?: string | undefined;
  /** Matches an issue's key or title. */
  readonly q?: string | undefined;
  /** Only issues assigned to the signed-in Jira account. */
  readonly mine?: true | undefined;
  /** `list` shows rows grouped by status; absent means the board. */
  readonly view?: "list" | undefined;
  /** Dev builds: show sample data instead of the connected Jira site. */
  readonly mock?: true | undefined;
}

export const jiraBoardSearchFromUrl = (raw: Record<string, unknown>): JiraBoardSearch => ({
  sprint: raw.sprint === "all" ? "all" : undefined,
  view: raw.view === "list" ? "list" : undefined,
  mine: raw.mine === 1 || raw.mine === "1" || raw.mine === true ? true : undefined,
  project: typeof raw.project === "string" && raw.project.trim() ? raw.project.trim() : undefined,
  q: typeof raw.q === "string" && raw.q.trim() ? raw.q : undefined,
  mock:
    import.meta.env.DEV && (raw.mock === 1 || raw.mock === "1" || raw.mock === true)
      ? true
      : undefined,
});

const BOARD_LIMIT = 200;

const collisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  return pointerCollisions.length > 0 ? pointerCollisions : closestCorners(args);
};

export function JiraBoardPage() {
  const mock = useSearch({ from: "/_chat/jira", select: (search) => search.mock === true });
  const { environments } = useEnvironments();
  const environmentId =
    environments.find(
      (environment) => environment.serverConfig?.environment.capabilities.issues === true,
    )?.environmentId ?? null;
  return (
    <SidebarInset
      {...workspaceAreaProps("issues", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        {mock ? (
          <MockJiraBoardView />
        ) : environmentId === null ? (
          <BoardShell>
            <BoardNotice>No connected environment can read issues.</BoardNotice>
          </BoardShell>
        ) : (
          <JiraBoardForEnvironment key={environmentId} environmentId={environmentId} />
        )}
      </div>
    </SidebarInset>
  );
}

/**
 * The page: header, toolbar and board in one column, and the issue drawer beside them at full
 * height, so it opens from the top of the window rather than under the header.
 */
function BoardShell({
  project,
  actions,
  toolbar,
  pane,
  children,
}: {
  project?: React.ReactNode;
  actions?: React.ReactNode;
  toolbar?: React.ReactNode;
  pane?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel="Issues breadcrumb">
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">Issues</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          {project ? (
            <div className="ml-2 flex items-center [-webkit-app-region:no-drag]">{project}</div>
          ) : null}
          <div className="min-w-0 flex-1" />
          <div
            className="flex items-center gap-1 [-webkit-app-region:no-drag]"
            data-workspace-titlebar-controls
          >
            {actions}
          </div>
        </WorkspacePageHeader>
        <IssuesSourceTabs active="jira" />
        {toolbar}
        {children}
      </div>
      {pane}
    </div>
  );
}

function BoardNotice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted-foreground">
      {children}
    </div>
  );
}

function ProjectPicker({
  projects,
  value,
  onChange,
}: {
  projects: ReadonlyArray<string>;
  value: string | undefined;
  onChange: (project: string | undefined) => void;
}) {
  if (projects.length < 2 && !value) return null;
  return (
    <Menu>
      <MenuTrigger
        aria-label={`Project: ${value ?? "All projects"}`}
        render={<Button variant="outline" size="compact" />}
      >
        <span className="truncate">{value ?? "All projects"}</span>
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuRadioGroup
          value={value ?? ""}
          onValueChange={(next) => onChange((next as string) || undefined)}
        >
          <MenuRadioItem value="">All projects</MenuRadioItem>
          {projects.map((project) => (
            <MenuRadioItem key={project} value={project}>
              {project}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

function HeaderActions({
  onNewIssue,
  newIssueDisabled,
  onRefresh,
  refreshing,
}: {
  onNewIssue: () => void;
  newIssueDisabled?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const navigate = useNavigate();
  return (
    <>
      <Button variant="outline" size="compact" disabled={newIssueDisabled} onClick={onNewIssue}>
        <PlusIcon aria-hidden />
        New issue
      </Button>
      {onRefresh ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Refresh issues"
          title="Refresh"
          disabled={refreshing}
          onClick={onRefresh}
        >
          <RefreshCwIcon aria-hidden className={cn(refreshing && "animate-spin")} />
        </Button>
      ) : null}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Jira settings"
        title="Jira settings"
        onClick={() => void navigate({ to: "/settings/source-control" })}
      >
        <SettingsIcon aria-hidden />
      </Button>
    </>
  );
}

function BoardToolbar({
  search,
  update,
  count,
}: {
  search: JiraBoardSearch;
  update: (patch: Partial<JiraBoardSearch>) => void;
  count: number | null;
}) {
  const currentSprint = search.sprint !== "all";
  return (
    <div className="flex shrink-0 items-center gap-3 border-b px-6 py-2">
      <ToggleGroup
        aria-label="Layout"
        variant="segmented"
        value={[search.view === "list" ? "list" : "board"]}
        onValueChange={(value) => {
          const next = value[0];
          if (next === "list" || next === "board")
            update({ view: next === "list" ? "list" : undefined });
        }}
      >
        <Toggle value="list" aria-label="List">
          <span className="px-1 text-xs">List</span>
        </Toggle>
        <Toggle value="board" aria-label="Board">
          <span className="px-1 text-xs">Board</span>
        </Toggle>
      </ToggleGroup>
      <ToggleGroup
        aria-label="Board scope"
        variant="segmented"
        value={[currentSprint ? "sprint" : "all"]}
        onValueChange={(value) => {
          const next = value[0];
          if (next === "sprint" || next === "all")
            update({ sprint: next === "all" ? "all" : undefined });
        }}
      >
        <Toggle value="sprint" aria-label="Current sprint">
          <span className="px-1 text-xs">Current sprint</span>
        </Toggle>
        <Toggle value="all" aria-label="All open issues">
          <span className="px-1 text-xs">All open</span>
        </Toggle>
      </ToggleGroup>
      {/* On reads as on: the filled primary button with a check, off is the outlined one. */}
      <Button
        variant={search.mine ? "default" : "outline"}
        size="compact"
        aria-pressed={search.mine === true}
        onClick={() => update({ mine: search.mine ? undefined : true })}
      >
        {search.mine ? <UserCheckIcon aria-hidden /> : <UserIcon aria-hidden />}
        Assigned to me
      </Button>
      <div className="min-w-0 flex-1" />
      {count !== null ? (
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {count === 1 ? "1 issue" : `${count} issues`}
        </span>
      ) : null}
      <div className="flex w-56 min-w-0">
        <PullRequestSearchInput
          value={search.q ?? ""}
          label="Search issues"
          placeholder="Search issues"
          onChange={(q) => update({ q: q || undefined })}
          onSubmit={(q) => update({ q: q || undefined })}
        />
      </div>
    </div>
  );
}

/** The project and search filters; the sprint scope is the listing's own. */
function filterBoardEntries(
  entries: ReadonlyArray<IssueListEntry>,
  search: JiraBoardSearch,
): IssueListEntry[] {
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
  const search = useSearch({ from: "/_chat/jira" });
  const navigate = useNavigate({ from: "/jira" });
  const update = (patch: Partial<JiraBoardSearch>) =>
    void navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true });
  return { search, update };
}

const ignoreProjectChange = () => {};

/** Sample issues that move locally through a small workflow; see jiraBoardMock.ts. */
function MockJiraBoardView() {
  const { search, update } = useBoardSearch();
  const [all, setAll] = useState(createMockJiraEntries);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [bodies, setBodies] = useState<ReadonlyMap<string, string>>(new Map());
  const selected = all.find((entry) => boardEntryKey(entry) === selectedKey) ?? null;
  const projects = [...new Set(all.map((entry) => entry.scope))].toSorted();
  // "All open" leaves out finished work, as the live board does.
  const entries = filterBoardEntries(
    all.filter(
      (entry) =>
        (search.sprint !== "all" || entry.state.category === "open") &&
        (!search.mine || entry.assignees.some((person) => person.login === MOCK_VIEWER.login)),
    ),
    search,
  );
  const actions: JiraBoardActions = {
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
    <JiraIssueDrawer open={selected !== null} onClose={() => setSelectedKey(null)}>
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
    </JiraIssueDrawer>
  );
  return (
    <BoardShell
      project={
        <ProjectPicker
          projects={projects}
          value={search.project}
          onChange={(project) => update({ project })}
        />
      }
      actions={<HeaderActions onNewIssue={() => setCreateOpen(true)} />}
      toolbar={<BoardToolbar search={search} update={update} count={entries.length} />}
      pane={pane}
    >
      <p className="px-6 pt-2 text-xs text-muted-foreground">
        Sample data. Changes stay in this tab and reset on reload.
      </p>
      <JiraIssues
        view={search.view}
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
    </BoardShell>
  );
}

function useLiveJiraBoardActions(
  environmentId: EnvironmentId,
  onOpen: (entry: IssueListEntry) => void,
): JiraBoardActions {
  const registry = useContext(RegistryContext);
  const setState = useAtomCommand(issueEnvironment.setState, { reportFailure: false });
  const openLink = useOpenLink(null);
  const ref = (entry: IssueListEntry) => ({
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
        issueEnvironment.detail({ environmentId, input: ref(entry) }),
        { reportFailure: false },
      );
      return result._tag === "Failure" ? null : result.value.states;
    },
    setState: async (entry, column) => {
      const result = await setState({
        environmentId,
        input: { ...ref(entry), state: column.name },
      });
      if (result._tag === "Failure")
        return readableFailure(squashAtomCommandFailure(result), "Jira refused the move.");
      refreshIssueLists(environmentId);
      return null;
    },
    open: onOpen,
    openExternal: (entry) => void openLink(entry.url),
  };
}

function JiraBoardForEnvironment({ environmentId }: { environmentId: EnvironmentId }) {
  const { search, update } = useBoardSearch();
  const connections = useEnvironmentQuery(
    issueTrackerEnvironment.connections({ environmentId, input: {} }),
  );
  const jira = [...(connections.data?.trackers ?? []), ...(connections.data?.accounts ?? [])].find(
    (tracker) => tracker.tracker === "jira" && tracker.connected,
  );
  const currentSprint = search.sprint !== "all";
  // The sprint filter only means anything to Jira, so the listing names Jira's host; the closed
  // lane is shown for a sprint (its Done column), not across every issue ever finished.
  const input: IssueListInput | null = jira
    ? {
        state: currentSprint ? "all" : "open",
        involvement: search.mine ? "assigned" : "all",
        limit: BOARD_LIMIT,
        host: jira.host,
        ...(currentSprint ? { sprint: "current" as const } : {}),
      }
    : null;
  const targets = input ? [{ environmentId, input }] : [];
  const list = useIssueList(targets);
  useLiveRefresh(
    () => {
      if (!list.isPending) list.reload();
    },
    { key: JSON.stringify(targets) },
  );

  const answer = list.answers[0]?.[1] ?? null;
  const allEntries = (answer?.entries ?? []).filter((entry) => entry.tracker === "jira");
  // Every bound Jira project, including ones with nothing on the board yet.
  const scopes = new Map<string, IssueScopeRef>();
  for (const scope of answer?.scopes ?? []) {
    if (scope.tracker === "jira" && !scopes.has(scope.scope)) scopes.set(scope.scope, scope);
  }
  for (const entry of allEntries) {
    if (!scopes.has(entry.scope)) {
      scopes.set(entry.scope, {
        projectId: entry.projectId,
        tracker: entry.tracker,
        host: entry.host,
        scope: entry.scope,
      });
    }
  }
  const projects = [...scopes.keys()].toSorted();
  const entries = filterBoardEntries(allEntries, search);
  const truncated = answer !== null && Object.keys(answer.nextCursors).length > 0;

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected = allEntries.find((entry) => boardEntryKey(entry) === selectedKey) ?? null;
  const actions = useLiveJiraBoardActions(environmentId, (entry) =>
    setSelectedKey(boardEntryKey(entry)),
  );
  const createIssue = useAtomCommand(issueEnvironment.create, { reportFailure: false });
  const [createOpen, setCreateOpen] = useState(false);
  const [createProject, setCreateProject] = useState<string | null>(null);
  const openingProject =
    search.project && projects.includes(search.project) ? search.project : projects[0];
  const createTarget = createProject ?? openingProject;
  const createScope = createOpen && createTarget ? scopes.get(createTarget) : undefined;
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

  if (connections.data === null && connections.isPending) {
    return (
      <BoardShell>
        <BoardNotice>Loading…</BoardNotice>
      </BoardShell>
    );
  }
  if (!jira) {
    return (
      <BoardShell>
        <BoardNotice>
          <span className="flex flex-col items-center gap-3">
            Connect Jira under Settings, Issue trackers, and bind a project to see its board.
            {import.meta.env.DEV ? (
              <Button variant="outline" size="compact" onClick={() => update({ mock: true })}>
                Show sample board
              </Button>
            ) : null}
          </span>
        </BoardNotice>
      </BoardShell>
    );
  }
  return (
    <BoardShell
      project={
        <ProjectPicker
          projects={projects}
          value={search.project}
          onChange={(project) => update({ project })}
        />
      }
      actions={
        <HeaderActions
          onNewIssue={() => {
            setCreateProject(null);
            setCreateOpen(true);
          }}
          newIssueDisabled={projects.length === 0}
          onRefresh={() => list.reload()}
          refreshing={list.isPending}
        />
      }
      toolbar={
        <BoardToolbar search={search} update={update} count={answer ? entries.length : null} />
      }
      pane={
        <JiraIssueDrawer open={selected !== null} onClose={() => setSelectedKey(null)}>
          {selected ? (
            <LiveJiraIssuePane
              environmentId={environmentId}
              entry={selected}
              onClose={() => setSelectedKey(null)}
            />
          ) : null}
        </JiraIssueDrawer>
      }
    >
      {list.error || (answer?.errors.length ?? 0) > 0 || truncated ? (
        <div className="flex shrink-0 flex-col gap-1 border-b px-6 py-2 text-xs">
          {list.error ? <p className="text-destructive">{list.error}</p> : null}
          {answer?.errors.map((error) => (
            <p key={error.projectId} className="text-destructive">
              {error.projectTitle}: {error.message}
            </p>
          ))}
          {truncated ? (
            <p className="text-muted-foreground">
              Showing the most recently updated issues; some are not on the board.
            </p>
          ) : null}
        </div>
      ) : null}
      {answer === null && list.isPending ? (
        <BoardNotice>Loading issues…</BoardNotice>
      ) : (
        <JiraIssues
          view={search.view}
          entries={entries}
          actions={actions}
          selectedKey={selectedKey}
        />
      )}
      <JiraCreateIssueDialog
        open={createOpen}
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
    </BoardShell>
  );
}

type CardHandlers = {
  onOpen: (entry: IssueListEntry) => void;
  onOpenExternal: (entry: IssueListEntry) => void;
  selectedKey: string | null;
};

/** What the board does with Jira; the live site and the sample data each supply one. */
interface JiraBoardActions {
  /** The card's current and reachable states, or null when they cannot be read. */
  readStates: (entry: IssueListEntry) => Promise<ReadonlyArray<IssueState> | null>;
  /** Moves the card; resolves to an error message, or null once the move went through. */
  setState: (entry: IssueListEntry, column: JiraBoardColumn) => Promise<string | null>;
  open: (entry: IssueListEntry) => void;
  openExternal: (entry: IssueListEntry) => void;
}

function JiraBoard({
  entries: listed,
  actions,
  selectedKey = null,
}: {
  entries: ReadonlyArray<IssueListEntry>;
  actions: JiraBoardActions;
  selectedKey?: string | null;
}) {
  const [pending, setPending] = useState<ReadonlyMap<string, PendingMove>>(new Map());
  const [active, setActive] = useState<IssueListEntry | null>(null);
  // The dragged card's reachable states, keyed so a late answer for an earlier drag is ignored.
  const [reachable, setReachable] = useState<{
    key: string;
    states: ReadonlyArray<IssueState>;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const entries = withPendingMoves(listed, pending);
  const activeKey = active ? boardEntryKey(active) : null;
  const activeStates = reachable && reachable.key === activeKey ? reachable.states : undefined;
  const columns = buildJiraBoardColumns(entries, activeStates ?? []);
  const readStates = actions.readStates;

  const open = (entry: IssueListEntry) => {
    if (!suppressClickRef.current) actions.open(entry);
  };

  const move = async (entry: IssueListEntry, column: JiraBoardColumn) => {
    const key = boardEntryKey(entry);
    setPending((current) =>
      new Map(current).set(key, {
        state: { category: column.category, name: column.name, stage: column.stage },
        baseUpdatedAt: entry.updatedAt,
      }),
    );
    const failure = await actions.setState(entry, column);
    if (failure !== null) {
      setPending((current) => {
        const next = new Map(current);
        next.delete(key);
        return next;
      });
      toastManager.add({
        type: "error",
        title: `Could not move ${entry.displayKey}`,
        description: failure,
      });
    }
  };

  const releaseClickSuppression = () => {
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
  };

  const handleDragStart = (event: DragStartEvent) => {
    const entry = entries.find((candidate) => boardEntryKey(candidate) === event.active.id) ?? null;
    setActive(entry);
    setReachable(null);
    suppressClickRef.current = true;
    if (!entry) return;
    void readStates(entry).then((states) => {
      if (states) setReachable({ key: boardEntryKey(entry), states });
    });
  };

  const handleDragCancel = () => {
    setActive(null);
    releaseClickSuppression();
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const entry = active;
    const states = activeStates;
    setActive(null);
    releaseClickSuppression();
    if (!entry || !event.over) return;
    const name = parseJiraBoardColumnDropId(String(event.over.id));
    const column = columns.find((candidate) => candidate.name === name);
    if (!column) return;
    const verdict = jiraColumnDropVerdict(entry, column, states);
    if (verdict === "same" || verdict === "blocked") return;
    if (verdict === "allowed") {
      void move(entry, column);
      return;
    }
    // Dropped before its states arrived: wait for them, then move or explain.
    void readStates(entry).then((loaded) => {
      if (loaded === null || loaded.some((state) => state.name === column.name)) {
        // Unknown states: let Jira decide, and roll back if it refuses.
        void move(entry, column);
        return;
      }
      toastManager.add({
        type: "info",
        title: `${entry.displayKey} cannot move to ${column.name}`,
        description: "Its workflow has no transition into that status.",
      });
    });
  };

  if (entries.length === 0) {
    return <BoardNotice>No issues here.</BoardNotice>;
  }

  const handlers: CardHandlers = {
    onOpen: open,
    onOpenExternal: actions.openExternal,
    selectedKey,
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div
        data-fork-board-columns=""
        className="flex min-h-0 flex-1 items-start gap-3 overflow-x-auto px-6 pt-3 pb-4"
        role="list"
      >
        {columns.map((column) => (
          <div role="listitem" key={column.name} className="flex max-h-full min-h-0">
            <JiraBoardColumnView
              column={column}
              verdict={active ? jiraColumnDropVerdict(active, column, activeStates) : null}
              handlers={handlers}
            />
          </div>
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {active ? <JiraBoardCard entry={active} isOverlay /> : null}
      </DragOverlay>
    </DndContext>
  );
}

function JiraBoardColumnView({
  column,
  verdict,
  handlers,
}: {
  column: JiraBoardColumn;
  verdict: JiraDropVerdict | null;
  handlers: CardHandlers;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: jiraBoardColumnDropId(column) });
  const target = verdict === "allowed" || verdict === "pending";
  const blocked = verdict === "blocked";
  return (
    <section
      aria-label={`${column.name}, ${column.entries.length} issues`}
      className={cn(
        "flex max-h-full min-h-0 w-72 min-w-64 shrink-0 flex-col overflow-hidden rounded-xl border bg-muted/30 transition-[opacity,border-color,box-shadow]",
        target && "border-primary/40",
        target && isOver && "border-primary/70 ring-1 ring-primary/50",
        blocked && "cursor-not-allowed opacity-45",
        blocked && isOver && "border-destructive/40",
      )}
    >
      <header className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
        <JiraStatusPill state={column} />
        {blocked ? (
          <span className="shrink-0 text-xs text-muted-foreground">Not allowed</span>
        ) : null}
        <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">
          {column.entries.length}
        </span>
      </header>
      <ul
        ref={setNodeRef}
        className={cn(
          "m-0 flex min-h-16 flex-1 flex-col gap-2 overflow-y-auto p-2 transition-colors",
          target && "bg-primary/5",
          target && isOver && "bg-primary/10",
        )}
      >
        {column.entries.map((entry) => (
          <DraggableJiraCard key={boardEntryKey(entry)} entry={entry} handlers={handlers} />
        ))}
        {column.entries.length === 0 ? (
          <li className="flex h-12 list-none items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
            No issues
          </li>
        ) : null}
      </ul>
    </section>
  );
}

function DraggableJiraCard({ entry, handlers }: { entry: IssueListEntry; handlers: CardHandlers }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: boardEntryKey(entry),
  });
  return (
    <li ref={setNodeRef} className="list-none" {...attributes} {...listeners} tabIndex={-1}>
      <JiraBoardCard entry={entry} isDragSource={isDragging} handlers={handlers} />
    </li>
  );
}

function JiraBoardCard({
  entry,
  isOverlay = false,
  isDragSource = false,
  handlers,
}: {
  entry: IssueListEntry;
  isOverlay?: boolean;
  isDragSource?: boolean;
  handlers?: CardHandlers;
}) {
  const resolve = useMessages();
  const assignee = entry.assignees[0] ?? null;
  return (
    <div
      role={isOverlay ? undefined : "button"}
      tabIndex={isOverlay ? -1 : 0}
      aria-label={`${entry.displayKey} ${entry.title}`}
      onClick={handlers ? () => handlers.onOpen(entry) : undefined}
      onKeyDown={
        handlers
          ? (event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                handlers.onOpen(entry);
              }
            }
          : undefined
      }
      className={cn(
        // The hover tint is a layer over the opaque card: theme accents are translucent, and a
        // translucent fill would let the board show through the card (and the dragged copy).
        "group/card relative isolate flex w-full cursor-pointer flex-col gap-1.5 rounded-lg border bg-background px-3 py-2 text-left",
        "after:pointer-events-none after:absolute after:inset-0 after:-z-10 after:rounded-[inherit] after:transition-colors",
        !isOverlay && "hover:after:bg-accent",
        "focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none",
        isOverlay && "border-foreground/25 shadow-lg",
        handlers?.selectedKey === boardEntryKey(entry) && "border-primary/60",
        isDragSource && "opacity-40",
      )}
    >
      <span className="flex min-h-5 min-w-0 items-center gap-2 text-xs text-muted-foreground">
        {entry.issueType ? (
          <JiraIssueTypeIcon name={entry.issueType} iconUrl={entry.issueTypeIconUrl} />
        ) : null}
        <span className="shrink-0 tabular-nums">{entry.displayKey}</span>
        {entry.labels.length > 0 ? (
          <span className="min-w-0 truncate">
            {entry.labels.map((label) => label.name).join(", ")}
          </span>
        ) : null}
        {handlers ? (
          <span className="-my-1 -mr-1.5 ml-auto opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100">
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Open ${entry.displayKey} in Jira`}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                handlers.onOpenExternal(entry);
              }}
            >
              <ExternalLinkIcon aria-hidden className="size-3.5" />
            </Button>
          </span>
        ) : null}
      </span>
      <span className="line-clamp-2 min-w-0 text-sm leading-snug font-medium break-words text-foreground">
        {entry.title}
      </span>
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        {entry.priority ? (
          <JiraPriorityIcon name={entry.priority} iconUrl={entry.priorityIconUrl} />
        ) : null}
        {assignee ? <PullRequestActorAvatar actor={assignee} className="size-4" /> : null}
        <span className="min-w-0 truncate">
          {assignee ? (assignee.name ?? assignee.login) : "Unassigned"}
        </span>
        <time dateTime={entry.updatedAt} className="ml-auto shrink-0 pl-1 tabular-nums">
          {formatRelativeTimeLabel(entry.updatedAt, undefined, resolve)}
        </time>
      </span>
    </div>
  );
}

function JiraIssues({
  view,
  entries,
  actions,
  selectedKey,
}: {
  view: JiraBoardSearch["view"];
  entries: ReadonlyArray<IssueListEntry>;
  actions: JiraBoardActions;
  selectedKey: string | null;
}) {
  return view === "list" ? (
    <JiraIssueList entries={entries} onOpen={actions.open} selectedKey={selectedKey} />
  ) : (
    <JiraBoard entries={entries} actions={actions} selectedKey={selectedKey} />
  );
}

/** Rows grouped by status, in board order; a row opens the issue beside the list. */
function JiraIssueList({
  entries,
  onOpen,
  selectedKey,
}: {
  entries: ReadonlyArray<IssueListEntry>;
  onOpen: (entry: IssueListEntry) => void;
  selectedKey: string | null;
}) {
  const resolve = useMessages();
  if (entries.length === 0) return <BoardNotice>No issues here.</BoardNotice>;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-4">
      {buildJiraBoardColumns(entries).map((group) => (
        <section key={group.name} aria-label={`${group.name}, ${group.entries.length} issues`}>
          <header className="flex h-9 items-center gap-2">
            <JiraStatusPill state={group} />
            <span className="text-xs tabular-nums text-muted-foreground">
              {group.entries.length}
            </span>
          </header>
          <ul className="m-0 mb-3 flex flex-col overflow-hidden rounded-lg border p-0">
            {group.entries.map((entry) => {
              const assignee = entry.assignees[0] ?? null;
              return (
                <li key={boardEntryKey(entry)} className="list-none border-b last:border-b-0">
                  <button
                    type="button"
                    onClick={() => onOpen(entry)}
                    aria-label={`${entry.displayKey} ${entry.title}`}
                    className={cn(
                      "flex h-10 w-full min-w-0 items-center gap-3 px-3 text-left text-sm hover:bg-accent",
                      "focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none",
                      selectedKey === boardEntryKey(entry) && "bg-accent",
                    )}
                  >
                    {entry.issueType ? (
                      <JiraIssueTypeIcon name={entry.issueType} iconUrl={entry.issueTypeIconUrl} />
                    ) : (
                      <span className="size-4 shrink-0" />
                    )}
                    <span className="w-20 shrink-0 truncate text-xs whitespace-nowrap tabular-nums text-muted-foreground">
                      {entry.displayKey}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-foreground">{entry.title}</span>
                    {entry.labels.length > 0 ? (
                      <span className="hidden max-w-40 shrink truncate text-xs text-muted-foreground lg:inline">
                        {entry.labels.map((label) => label.name).join(", ")}
                      </span>
                    ) : null}
                    <span className="flex size-4 shrink-0 items-center">
                      {entry.priority ? (
                        <JiraPriorityIcon name={entry.priority} iconUrl={entry.priorityIconUrl} />
                      ) : null}
                    </span>
                    {assignee ? (
                      <PullRequestActorAvatar actor={assignee} className="size-5" />
                    ) : (
                      <span className="size-5 shrink-0 rounded-full border border-dashed" />
                    )}
                    <time
                      dateTime={entry.updatedAt}
                      className="w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground"
                    >
                      {formatRelativeTimeLabel(entry.updatedAt, undefined, resolve)}
                    </time>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
