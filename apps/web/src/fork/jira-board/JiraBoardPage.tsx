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
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { executeAtomQuery, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  type EnvironmentId,
  type IssueListEntry,
  type IssueListInput,
  type IssueScopeRef,
  type IssueState,
  IssueTrackerKind,
  type IssueTrackerScope,
} from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import {
  ChevronsUpDownIcon,
  ExternalLinkIcon,
  PlusIcon,
  RefreshCwIcon,
  ServerIcon,
  SettingsIcon,
} from "lucide-react";
import { T, useGT, useMessages } from "gt-react";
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
import { boundIssueFilterText } from "~/components/issue/issueListPreferences";
import { readableFailure } from "~/components/pullRequest/pullRequestDetail.logic";
import { PullRequestSearchInput } from "~/components/pullRequest/PullRequestListFilters";
import { PullRequestActorAvatar } from "~/components/pullRequest/pullRequestPresentation";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { IssueSourceSwitch } from "~/fork/issues/IssueSourceSwitch";
import { JiraIcon } from "~/components/Icons";
import { Button } from "~/components/ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "~/components/ui/menu";
import { Separator } from "~/components/ui/separator";
import { SidebarInset } from "~/components/ui/sidebar";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { isElectron } from "~/env";
import { useLiveRefresh } from "~/hooks/useLiveRefresh";
import { useOpenLink } from "~/browser/useOpenLink";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { useProjects } from "~/state/entities";
import { useEnvironments } from "~/state/environments";
import { issueEnvironment, refreshIssueLists, useIssueList } from "~/state/issues";
import { issueTrackerEnvironment } from "~/state/issueTrackers";
import { useDebouncedValue } from "~/state/queries";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { formatRelativeTimeLabel } from "~/timestampFormat";

import {
  boardEntryKey,
  buildJiraBoardColumns,
  isJiraBoardTruncated,
  type JiraBoardColumn,
  type JiraDropVerdict,
  jiraBoardColumnDropId,
  jiraColumnDropVerdict,
  jiraTruncationNotice,
  parseJiraBoardColumnDropId,
  type PendingMove,
  resolveJiraEnvironment,
  withPendingMoves,
} from "./jiraBoard.logic";
import { JiraIssueTypeIcon, JiraPriorityIcon, JiraStatusPill } from "./JiraIssueIcons";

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
  /** `list` shows rows grouped by status; absent means the board. */
  readonly view?: "list" | undefined;
  /** Dev builds: show sample data instead of the connected Jira site. */
  readonly mock?: true | undefined;
}

export const jiraBoardSearchFromUrl = (raw: Record<string, unknown>): JiraBoardSearch => {
  const rawQuery = typeof raw.q === "number" ? String(raw.q) : raw.q;
  return {
    env:
      typeof raw.env === "string" && raw.env.trim() ? (raw.env.trim() as EnvironmentId) : undefined,
    sprint: raw.sprint === "all" ? "all" : undefined,
    view: raw.view === "list" ? "list" : undefined,
    mine: raw.mine === 1 || raw.mine === "1" || raw.mine === true ? true : undefined,
    project: typeof raw.project === "string" && raw.project.trim() ? raw.project.trim() : undefined,
    q: typeof rawQuery === "string" && rawQuery.trim() ? boundIssueFilterText(rawQuery) : undefined,
    mock:
      import.meta.env.DEV && (raw.mock === 1 || raw.mock === "1" || raw.mock === true)
        ? true
        : undefined,
  };
};

const BOARD_LIMIT = 200;

const issueTrackerConnectionsListAtom = environmentAtomList(
  "fork:jira-board:connections",
  (environmentId) => issueTrackerEnvironment.connections({ environmentId, input: {} }),
);

const collisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  return pointerCollisions.length > 0 ? pointerCollisions : closestCorners(args);
};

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
      <BoardShell>
        <BoardNotice>No connected environment can read issues.</BoardNotice>
      </BoardShell>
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
      <BoardShell>
        <BoardNotice>Loading…</BoardNotice>
      </BoardShell>
    );
  }
  if (resolution.kind === "error") {
    return (
      <BoardShell>
        <BoardNotice>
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
        </BoardNotice>
      </BoardShell>
    );
  }
  if (resolution.kind === "disconnected") {
    return (
      <BoardShell>
        <BoardNotice>
          <span className="flex flex-col items-center gap-3">
            Connect Jira under Settings, Issue trackers to see its board.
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

/**
 * The page: header, toolbar and board in one column, and the issue drawer beside them at full
 * height, so it opens from the top of the window rather than under the header.
 */
function BoardShell({
  environment,
  project,
  actions,
  toolbar,
  pane,
  children,
}: {
  environment?: React.ReactNode;
  project?: React.ReactNode;
  actions?: React.ReactNode;
  toolbar?: React.ReactNode;
  pane?: React.ReactNode;
  children: React.ReactNode;
}) {
  const gt = useGT();
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt`Issues breadcrumb`}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T context="page title, list of issues">Issues</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <div className="ml-2 flex items-center gap-3 [-webkit-app-region:no-drag]">
            <IssueSourceSwitch value="jira" />
            {environment}
            {project}
          </div>
          <div className="min-w-0 flex-1" />
          <div
            className="flex items-center gap-1.5 [-webkit-app-region:no-drag]"
            data-workspace-titlebar-controls
          >
            {actions}
          </div>
        </WorkspacePageHeader>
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

function EnvironmentPicker({
  environments,
  value,
  onChange,
}: {
  environments: ReadonlyArray<{ readonly environmentId: EnvironmentId; readonly label: string }>;
  value: EnvironmentId;
  onChange: (environmentId: EnvironmentId) => void;
}) {
  if (environments.length < 2) return null;
  const current = environments.find((environment) => environment.environmentId === value);
  const label = current?.label ?? value;
  return (
    <Menu>
      <MenuTrigger aria-label={`Environment: ${label}`} render={<Button variant="outline" />}>
        <ServerIcon aria-hidden />
        <span className="truncate font-normal">{label}</span>
        <ChevronsUpDownIcon aria-hidden />
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuRadioGroup
          value={value}
          onValueChange={(next) => {
            if (typeof next === "string" && next) onChange(next as EnvironmentId);
          }}
        >
          {environments.map((environment) => (
            <MenuRadioItem key={environment.environmentId} value={environment.environmentId}>
              {environment.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

function ProjectPicker({
  projects,
  value,
  onChange,
}: {
  projects: ReadonlyArray<{ readonly key: string; readonly name?: string }>;
  value: string | undefined;
  onChange: (project: string | undefined) => void;
}) {
  if (projects.length < 2 && !value) return null;
  const current = value ? projects.find((project) => project.key === value) : undefined;
  const label =
    current?.name && current.name !== current.key
      ? `${current.key} · ${current.name}`
      : (value ?? "All projects");
  return (
    <Menu>
      <MenuTrigger aria-label={`Project: ${label}`} render={<Button variant="outline" />}>
        <JiraIcon aria-hidden />
        <span className="max-w-48 truncate font-normal">{label}</span>
        <ChevronsUpDownIcon aria-hidden />
      </MenuTrigger>
      <MenuPopup align="start" className="max-h-72 overflow-y-auto">
        <MenuRadioGroup
          value={value ?? ""}
          onValueChange={(next) => onChange((next as string) || undefined)}
        >
          <MenuRadioItem value="">All projects</MenuRadioItem>
          {projects.map((project) => (
            <MenuRadioItem key={project.key} value={project.key}>
              <span className="truncate">
                {project.name && project.name !== project.key
                  ? `${project.key} · ${project.name}`
                  : project.key}
              </span>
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
  const { search, update } = useBoardSearch();
  return (
    <>
      <Button variant="raised" disabled={newIssueDisabled} onClick={onNewIssue}>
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
      <Separator orientation="vertical" className="mx-0.5 h-4.5 self-center" />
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
          <SegmentLabel>List</SegmentLabel>
        </Toggle>
        <Toggle value="board" aria-label="Board">
          <SegmentLabel>Board</SegmentLabel>
        </Toggle>
      </ToggleGroup>
    </>
  );
}

/** The segmented size asks for 11px text, but the toggle's desktop text size outranks it. */
function SegmentLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-2xs leading-2xs-relaxed">{children}</span>;
}

/** Scope, sprint and search over the board; the layout switch lives in the header. */
function BoardToolbar({
  search,
  update,
  count,
  searchBusy = false,
}: {
  search: JiraBoardSearch;
  update: (patch: Partial<JiraBoardSearch>) => void;
  count: number | null;
  searchBusy?: boolean;
}) {
  const currentSprint = search.sprint !== "all";
  return (
    <div className="flex shrink-0 items-center gap-2.5 overflow-x-auto border-b border-input px-5 py-2">
      <ToggleGroup
        aria-label="Whose issues"
        variant="default"
        value={[search.mine ? "mine" : "everyone"]}
        onValueChange={(value) => {
          const next = value[0];
          if (next === "mine" || next === "everyone")
            update({ mine: next === "mine" ? true : undefined });
        }}
      >
        <Toggle value="mine" variant="segmented" size="segmented">
          <SegmentLabel>Assigned to me</SegmentLabel>
        </Toggle>
        <Toggle value="everyone" variant="segmented" size="segmented">
          <SegmentLabel>Everyone</SegmentLabel>
        </Toggle>
      </ToggleGroup>
      <Separator orientation="vertical" className="h-4.5 self-center" />
      {/* Off reads as every open issue, as the old "All open" choice did. */}
      <label className="flex shrink-0 cursor-pointer items-center gap-2 text-2xs leading-2xs-relaxed font-medium text-muted-foreground">
        <Switch
          checked={currentSprint}
          onCheckedChange={(checked) => update({ sprint: checked ? undefined : "all" })}
        />
        Current sprint
      </label>
      <div className="min-w-0 flex-1" />
      {count !== null ? (
        <span className="shrink-0 text-2xs leading-2xs-relaxed text-muted-foreground tabular-nums">
          {count === 1 ? "1 issue" : `${count} issues`}
        </span>
      ) : null}
      <div className="flex w-70 min-w-40 shrink">
        <PullRequestSearchInput
          value={search.q ?? ""}
          busy={searchBusy}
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
          projects={projects.map((key) => ({ key }))}
          value={search.project}
          onChange={(project) => update({ project })}
        />
      }
      actions={<HeaderActions onNewIssue={() => setCreateOpen(true)} />}
      toolbar={<BoardToolbar search={search} update={update} count={entries.length} />}
      pane={pane}
    >
      <p className="shrink-0 px-5 pt-2.5 text-2xs leading-2xs-relaxed text-muted-foreground">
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
  const environmentProjects = useProjects().filter(
    (project) => project.environmentId === environmentId,
  );
  const fallbackProjectId = environmentProjects[0]?.id;
  const canCreate = useAtomValue(issueEnvironment.create.permissionAtom(environmentId));
  const canMove = useAtomValue(issueEnvironment.setState.permissionAtom(environmentId));
  const trimmedQuery = boundIssueFilterText((search.q ?? "").trim());
  const debouncedQuery = useDebouncedValue(trimmedQuery, 300);
  const currentSprint = search.sprint !== "all";
  // The sprint filter only means anything to Jira, so the listing names Jira's host; the closed
  // lane is shown for a sprint (its Done column), not across every issue ever finished.
  const input: IssueListInput = {
    state: currentSprint ? "all" : "open",
    involvement: search.mine ? "assigned" : "all",
    limit: BOARD_LIMIT,
    host: jiraHost,
    ...(search.project ? { scope: search.project } : {}),
    ...(currentSprint ? { sprint: "current" as const } : {}),
    ...(debouncedQuery ? { query: debouncedQuery } : {}),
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
  const allEntries = (answer?.entries ?? []).filter((entry) => entry.tracker === "jira");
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
  const projectOptions = projects.map((key) => ({
    key,
    ...(projectNames.has(key) ? { name: projectNames.get(key)! } : {}),
  }));
  const entries = search.project
    ? allEntries.filter((entry) => entry.scope === search.project)
    : allEntries;
  const truncated = answer !== null && isJiraBoardTruncated(answer.nextCursors, search.project);

  // Keep the last known entry for the opened issue so the drawer stays open when a state or
  // assignee change drops the issue from the current list, while preferring fresh list data.
  const [opened, setOpened] = useState<IssueListEntry | null>(null);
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
    <BoardShell
      environment={environmentPicker}
      project={
        <ProjectPicker
          projects={projectOptions}
          value={search.project}
          onChange={(project) => update({ project })}
        />
      }
      actions={
        <HeaderActions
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
        <BoardToolbar
          search={search}
          update={update}
          count={answer ? entries.length : null}
          searchBusy={searchBusy}
        />
      }
      pane={
        <JiraIssueDrawer open={selected !== null} onClose={() => setOpened(null)}>
          {selected ? (
            <LiveJiraIssuePane
              environmentId={environmentId}
              entry={selected}
              onClose={() => setOpened(null)}
            />
          ) : null}
        </JiraIssueDrawer>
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
                mine: search.mine === true,
                currentSprint,
              })}
            </p>
          ) : null}
        </div>
      ) : null}
      {answer === null && list.isPending ? (
        <BoardNotice>Loading issues…</BoardNotice>
      ) : entries.length === 0 && currentSprint ? (
        <BoardNotice>
          <span className="flex flex-col items-center gap-3">
            No issues in the current sprint.
            <Button variant="outline" size="compact" onClick={() => update({ sprint: "all" })}>
              Show all open issues
            </Button>
          </span>
        </BoardNotice>
      ) : (
        <JiraIssues
          view={search.view}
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
  canMove = true,
}: {
  entries: ReadonlyArray<IssueListEntry>;
  actions: JiraBoardActions;
  selectedKey?: string | null;
  canMove?: boolean;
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
    if (!canMove) return;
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
    if (!canMove || !entry || !event.over) return;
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
        className="flex min-h-0 flex-1 items-start gap-3 overflow-x-auto px-5 pt-2.5 pb-4"
        role="list"
      >
        {columns.map((column) => (
          <div role="listitem" key={column.name} className="flex max-h-full min-h-0">
            <JiraBoardColumnView
              column={column}
              verdict={active ? jiraColumnDropVerdict(active, column, activeStates) : null}
              handlers={handlers}
              canMove={canMove}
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
  canMove,
}: {
  column: JiraBoardColumn;
  verdict: JiraDropVerdict | null;
  handlers: CardHandlers;
  canMove: boolean;
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: jiraBoardColumnDropId(column),
    disabled: !canMove,
  });
  const target = verdict === "allowed" || verdict === "pending";
  const blocked = verdict === "blocked";
  return (
    <section
      aria-label={`${column.name}, ${column.entries.length} issues`}
      className={cn(
        "flex max-h-full min-h-0 w-[330px] min-w-64 shrink-0 flex-col overflow-hidden rounded-xl border border-input bg-card transition-[opacity,border-color,box-shadow]",
        target && "border-primary/40",
        target && isOver && "border-primary/70 ring-1 ring-primary/50",
        blocked && "cursor-not-allowed opacity-45",
        blocked && isOver && "border-destructive/40",
      )}
    >
      <header className="flex h-[37px] shrink-0 items-center gap-2 border-b border-input px-3">
        <JiraStatusPill state={column} />
        {blocked ? (
          <span className="shrink-0 text-2xs text-muted-foreground">Not allowed</span>
        ) : null}
        <span className="ml-auto shrink-0 text-2xs leading-2xs-relaxed font-medium tabular-nums text-muted-foreground">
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
          <DraggableJiraCard
            key={boardEntryKey(entry)}
            entry={entry}
            handlers={handlers}
            disabled={!canMove}
          />
        ))}
        {column.entries.length === 0 ? (
          <li className="flex h-12 list-none items-center justify-center rounded-lg border border-dashed border-input text-2xs text-muted-foreground">
            No issues
          </li>
        ) : null}
      </ul>
    </section>
  );
}

function DraggableJiraCard({
  entry,
  handlers,
  disabled,
}: {
  entry: IssueListEntry;
  handlers: CardHandlers;
  disabled: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: boardEntryKey(entry),
    disabled,
  });
  return (
    <li
      ref={setNodeRef}
      className="list-none"
      {...(disabled ? {} : attributes)}
      {...(disabled ? {} : listeners)}
      tabIndex={-1}
    >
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
        "group/card relative isolate flex w-full cursor-pointer flex-col gap-2 rounded-lg border border-input bg-(--toolbar-background) px-3 py-2.5 text-left",
        "after:pointer-events-none after:absolute after:inset-0 after:-z-10 after:rounded-[inherit] after:transition-colors",
        !isOverlay && "hover:after:bg-accent",
        "focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none",
        isOverlay && "border-foreground/25 shadow-lg",
        handlers?.selectedKey === boardEntryKey(entry) && "border-primary/60",
        isDragSource && "opacity-40",
      )}
    >
      <span className="flex min-h-4 min-w-0 items-center gap-1.5 text-2xs leading-2xs-relaxed text-muted-foreground">
        {entry.issueType ? (
          <JiraIssueTypeIcon name={entry.issueType} iconUrl={entry.issueTypeIconUrl} />
        ) : null}
        <span className="shrink-0 tabular-nums">{entry.displayKey}</span>
        {entry.priority ? (
          <>
            <JiraPriorityIcon name={entry.priority} iconUrl={entry.priorityIconUrl} />
            <span className="shrink-0">{entry.priority}</span>
          </>
        ) : null}
        {entry.labels.length > 0 ? (
          <span className="min-w-0 truncate text-placeholder">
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
      <span className="line-clamp-2 min-w-0 text-xs leading-xs font-medium break-words text-foreground">
        {entry.title}
      </span>
      <span className="flex min-w-0 items-center gap-1.5 text-2xs leading-2xs-relaxed text-secondary-foreground">
        {assignee ? <PullRequestActorAvatar actor={assignee} className="size-4" /> : null}
        <span className="min-w-0 truncate">
          {assignee ? (assignee.name ?? assignee.login) : "Unassigned"}
        </span>
        <time
          dateTime={entry.updatedAt}
          className="ml-auto shrink-0 pl-1 text-placeholder tabular-nums"
        >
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
  canMove = true,
}: {
  view: JiraBoardSearch["view"];
  entries: ReadonlyArray<IssueListEntry>;
  actions: JiraBoardActions;
  selectedKey: string | null;
  canMove?: boolean;
}) {
  return view === "list" ? (
    <JiraIssueList entries={entries} onOpen={actions.open} selectedKey={selectedKey} />
  ) : (
    <JiraBoard entries={entries} actions={actions} selectedKey={selectedKey} canMove={canMove} />
  );
}

const LIST_HEADER_CELL = "text-2xs leading-2xs-relaxed font-medium text-placeholder";

/**
 * The issue table, most recently updated first; a row opens the issue beside the list. Priority
 * and assignee drop out first when the page is narrow.
 */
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
  const rows = entries.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return (
    <div className="@container/jira-list flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div
        aria-hidden
        className="flex shrink-0 items-center gap-4 border-b border-input px-5 py-2.25"
      >
        <span className={cn(LIST_HEADER_CELL, "w-[130px] shrink-0")}>Key</span>
        <span className={cn(LIST_HEADER_CELL, "min-w-0 flex-1")}>Issue</span>
        <span className={cn(LIST_HEADER_CELL, "w-[180px] shrink-0")}>Status</span>
        <span className={cn(LIST_HEADER_CELL, "hidden w-[120px] shrink-0 @3xl/jira-list:block")}>
          Priority
        </span>
        <span className={cn(LIST_HEADER_CELL, "hidden w-[150px] shrink-0 @2xl/jira-list:block")}>
          Assignee
        </span>
        <span className={cn(LIST_HEADER_CELL, "w-[70px] shrink-0")}>Updated</span>
      </div>
      <ul className="m-0 flex flex-col p-0">
        {rows.map((entry) => {
          const assignee = entry.assignees[0] ?? null;
          return (
            <li key={boardEntryKey(entry)} className="list-none border-b border-input">
              <button
                type="button"
                onClick={() => onOpen(entry)}
                aria-label={`${entry.displayKey} ${entry.title}`}
                className={cn(
                  "flex h-10 w-full min-w-0 items-center gap-4 px-5 text-left hover:bg-accent",
                  "focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none",
                  selectedKey === boardEntryKey(entry) && "bg-accent",
                )}
              >
                <span className="flex w-[130px] shrink-0 items-center gap-2">
                  {entry.issueType ? (
                    <JiraIssueTypeIcon name={entry.issueType} iconUrl={entry.issueTypeIconUrl} />
                  ) : (
                    <span className="size-4 shrink-0" />
                  )}
                  <span className="truncate text-2xs leading-2xs-relaxed whitespace-nowrap tabular-nums text-muted-foreground">
                    {entry.displayKey}
                  </span>
                </span>
                <span className="min-w-0 flex-1 truncate text-xs leading-xs font-medium text-foreground">
                  {entry.title}
                </span>
                <span className="flex w-[180px] shrink-0 items-center">
                  <JiraStatusPill state={entry.state} />
                </span>
                <span className="hidden w-[120px] shrink-0 items-center gap-2 text-xs leading-xs text-secondary-foreground @3xl/jira-list:flex">
                  {entry.priority ? (
                    <>
                      <JiraPriorityIcon name={entry.priority} iconUrl={entry.priorityIconUrl} />
                      <span className="truncate">{entry.priority}</span>
                    </>
                  ) : null}
                </span>
                <span className="hidden w-[150px] shrink-0 items-center gap-2 text-xs leading-xs text-secondary-foreground @2xl/jira-list:flex">
                  {assignee ? (
                    <>
                      <PullRequestActorAvatar actor={assignee} className="size-4" />
                      <span className="truncate">{assignee.name ?? assignee.login}</span>
                    </>
                  ) : (
                    <span className="truncate text-placeholder">Unassigned</span>
                  )}
                </span>
                <time
                  dateTime={entry.updatedAt}
                  className="w-[70px] shrink-0 text-2xs leading-2xs-relaxed tabular-nums text-placeholder"
                >
                  {formatRelativeTimeLabel(entry.updatedAt, undefined, resolve)}
                </time>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
