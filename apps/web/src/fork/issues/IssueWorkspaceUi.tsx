// Fork: the shared issue workspace UI — the same shell, toolbar, board, table and project picker
// for the GitHub, Linear and Jira tabs, so each source reads like the Jira board.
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
import type { EnvironmentId, IssueInvolvement, IssueState } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import {
  ChevronsUpDownIcon,
  ExternalLinkIcon,
  PlusIcon,
  RefreshCwIcon,
  ServerIcon,
  SettingsIcon,
} from "lucide-react";
import { T, useGT, useMessages } from "gt-react";
import { useRef, useState } from "react";

import { IssueSourceSwitch, type IssueSource } from "~/fork/issues/IssueSourceSwitch";
import { RelativeTime } from "~/components/RelativeTime";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { Button } from "~/components/ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "~/components/ui/menu";
import { Separator } from "~/components/ui/separator";
import { Switch } from "~/components/ui/switch";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { toastManager } from "~/components/ui/toast";
import { PullRequestSearchInput } from "~/components/pullRequest/PullRequestListFilters";
import { PullRequestActorAvatar } from "~/components/pullRequest/pullRequestPresentation";
import { PullRequestLabelChip } from "~/components/pullRequest/pullRequestPresentation";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { formatRelativeTimeLabel } from "~/timestampFormat";

import { IssueStatusPill } from "./IssueStatusPill";
import { IssueStateGlyph, issueTrackerPresentation } from "~/components/issue/issuePresentation";
import { JiraIssueTypeIcon, JiraPriorityIcon } from "../jira-board/JiraIssueIcons";
import {
  boardEntryKey,
  buildJiraBoardColumns,
  type JiraBoardColumn,
  type JiraDropVerdict,
  jiraBoardColumnDropId,
  jiraColumnDropVerdict,
  type PendingMove,
  parseJiraBoardColumnDropId,
  type WorkspaceIssueEntry,
  withPendingMoves,
} from "../jira-board/jiraBoard.logic";

export type IssueWorkspaceView = "board" | "list";

export interface IssueProjectOption {
  readonly key: string;
  readonly label: string;
}

export interface IssueWorkspaceEnvironment {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

const collisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  return pointerCollisions.length > 0 ? pointerCollisions : closestCorners(args);
};

/** The page: header, toolbar and board in one column, with the issue drawer beside them. */
export function IssueWorkspaceShell({
  source,
  environment,
  project,
  actions,
  toolbar,
  pane,
  children,
}: {
  source: IssueSource;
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
            <IssueSourceSwitch value={source} />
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

export function IssueWorkspaceNotice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted-foreground">
      {children}
    </div>
  );
}

export function EnvironmentPicker({
  environments,
  value,
  onChange,
}: {
  environments: ReadonlyArray<IssueWorkspaceEnvironment>;
  value: EnvironmentId;
  onChange: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  if (environments.length < 2) return null;
  const current = environments.find((environment) => environment.environmentId === value);
  const label = current?.label ?? value;
  return (
    <Menu>
      <MenuTrigger
        aria-label={gt`Environment: ${{ environment: label }}`}
        render={<Button variant="outline" />}
      >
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

export function ProjectPicker({
  source,
  projects,
  value,
  unlistedLabel,
  onChange,
}: {
  source: IssueSource;
  projects: ReadonlyArray<IssueProjectOption>;
  value: string | undefined;
  unlistedLabel?: string | undefined;
  onChange: (project: string | undefined) => void;
}) {
  const gt = useGT();
  const { Icon } = issueTrackerPresentation(source);
  if (projects.length < 2 && !value) return null;
  const current = value ? projects.find((project) => project.key === value) : undefined;
  const allLabel = gt`All projects`;
  const label = current?.label ?? (value ? (unlistedLabel ?? allLabel) : allLabel);
  return (
    <Menu>
      <MenuTrigger
        aria-label={gt`Project: ${{ project: label }}`}
        render={<Button variant="outline" />}
      >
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
          {projects.map((project) => (
            <MenuRadioItem key={project.key} value={project.key}>
              <span className="truncate">{project.label}</span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

/** The segmented size asks for 11px text, but the toggle's desktop text size outranks it. */
function SegmentLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-2xs leading-2xs-relaxed">{children}</span>;
}

function IssueLayoutToggle({
  view,
  onViewChange,
}: {
  view: IssueWorkspaceView;
  onViewChange: (view: IssueWorkspaceView) => void;
}) {
  const gt = useGT();
  return (
    <ToggleGroup
      aria-label={gt`Layout`}
      variant="segmented"
      value={[view]}
      onValueChange={(value) => {
        const next = value[0];
        if (next === "list" || next === "board") onViewChange(next);
      }}
    >
      <Toggle value="list" aria-label={gt`List`}>
        <SegmentLabel>{gt`List`}</SegmentLabel>
      </Toggle>
      <Toggle value="board" aria-label={gt`Board`}>
        <SegmentLabel>{gt`Board`}</SegmentLabel>
      </Toggle>
    </ToggleGroup>
  );
}

export function IssueWorkspaceHeaderActions({
  source,
  view,
  onViewChange,
  onNewIssue,
  newIssueDisabled,
  onRefresh,
  refreshing,
}: {
  source: IssueSource;
  view: IssueWorkspaceView;
  onViewChange: (view: IssueWorkspaceView) => void;
  onNewIssue: () => void;
  newIssueDisabled?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const providerName = issueTrackerPresentation(source).providerName;
  return (
    <>
      <Button variant="raised" disabled={newIssueDisabled} onClick={onNewIssue}>
        <PlusIcon aria-hidden />
        <T>New issue</T>
      </Button>
      {onRefresh ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={gt`Refresh issues`}
          title={gt`Refresh`}
          disabled={refreshing}
          onClick={onRefresh}
        >
          <RefreshCwIcon aria-hidden className={cn(refreshing && "animate-spin")} />
        </Button>
      ) : null}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={gt`${{ tracker: providerName }} settings`}
        title={gt`${{ tracker: providerName }} settings`}
        onClick={() => void navigate({ to: "/settings/source-control" })}
      >
        <SettingsIcon aria-hidden />
      </Button>
      <Separator orientation="vertical" className="mx-0.5 h-4.5 self-center" />
      <IssueLayoutToggle view={view} onViewChange={onViewChange} />
    </>
  );
}

/** Scope, sprint/status and search over the list or board; the layout switch lives in the header. */
export function IssueWorkspaceToolbar({
  search,
  update,
  involvement,
  onInvolvementChange,
  scopeLabel,
  scopeChecked,
  onScopeChange,
  count,
  searchBusy = false,
  filters,
}: {
  search: { readonly q?: string | undefined };
  update: (patch: { readonly q?: string | undefined }) => void;
  involvement: IssueInvolvement;
  onInvolvementChange: (involvement: IssueInvolvement) => void;
  scopeLabel: React.ReactNode;
  scopeChecked: boolean;
  onScopeChange: (checked: boolean) => void;
  count: number | null;
  searchBusy?: boolean;
  filters?: React.ReactNode;
}) {
  const gt = useGT();
  return (
    <div className="flex shrink-0 items-center gap-2.5 overflow-x-auto border-b border-input px-5 py-2">
      <ToggleGroup
        aria-label={gt`Whose issues`}
        variant="default"
        value={involvement === "assigned" ? ["assigned"] : involvement === "all" ? ["all"] : []}
        onValueChange={(value) => {
          const next = value[0];
          if (next === "assigned" || next === "all")
            onInvolvementChange(next === "assigned" ? "assigned" : "all");
        }}
      >
        <Toggle value="assigned" variant="segmented" size="segmented">
          <SegmentLabel>{gt`Assigned to me`}</SegmentLabel>
        </Toggle>
        <Toggle value="all" variant="segmented" size="segmented">
          <SegmentLabel>{gt`Everyone`}</SegmentLabel>
        </Toggle>
      </ToggleGroup>
      <Separator orientation="vertical" className="h-4.5 self-center" />
      <label className="flex shrink-0 cursor-pointer items-center gap-2 text-2xs leading-2xs-relaxed font-medium text-muted-foreground">
        <Switch checked={scopeChecked} onCheckedChange={onScopeChange} />
        {scopeLabel}
      </label>
      <div className="min-w-0 flex-1" />
      {count !== null ? (
        <span className="shrink-0 text-2xs leading-2xs-relaxed text-muted-foreground tabular-nums">
          {count === 1 ? "1 issue" : `${count} issues`}
        </span>
      ) : null}
      {filters}
      <div className="flex w-70 min-w-40 shrink">
        <PullRequestSearchInput
          value={search.q ?? ""}
          busy={searchBusy}
          label={gt`Search issues`}
          placeholder={gt`Search issues`}
          onChange={(q) => update({ q: q || undefined })}
          onSubmit={(q) => update({ q: q || undefined })}
        />
      </div>
    </div>
  );
}

export interface IssueBoardActions {
  /** The card's current and reachable states, or null when they cannot be read. */
  readStates: (entry: WorkspaceIssueEntry) => Promise<ReadonlyArray<IssueState> | null>;
  /** Moves the card; resolves to an error message, or null once the move went through. */
  setState: (
    entry: WorkspaceIssueEntry,
    column: JiraBoardColumn<WorkspaceIssueEntry>,
  ) => Promise<string | null>;
  open: (entry: WorkspaceIssueEntry) => void;
  openExternal: (entry: WorkspaceIssueEntry) => void;
}

export function IssueWorkspaceView({
  view,
  entries,
  actions,
  selectedKey,
  canMove = true,
  onIntent,
  environmentLabels,
}: {
  view: IssueWorkspaceView;
  entries: ReadonlyArray<WorkspaceIssueEntry>;
  actions: IssueBoardActions;
  selectedKey: string | null;
  canMove?: boolean | undefined;
  onIntent?: ((entry: WorkspaceIssueEntry | null) => void) | undefined;
  environmentLabels?: ReadonlyMap<EnvironmentId, string> | undefined;
}) {
  return view === "list" ? (
    <IssueListTable
      entries={entries}
      actions={actions}
      selectedKey={selectedKey}
      onIntent={onIntent}
      environmentLabels={environmentLabels}
    />
  ) : (
    <IssueBoard entries={entries} actions={actions} selectedKey={selectedKey} canMove={canMove} />
  );
}

type CardHandlers = {
  onOpen: (entry: WorkspaceIssueEntry) => void;
  onOpenExternal: (entry: WorkspaceIssueEntry) => void;
  selectedKey: string | null;
};

function IssueBoard({
  entries: listed,
  actions,
  selectedKey = null,
  canMove = true,
}: {
  entries: ReadonlyArray<WorkspaceIssueEntry>;
  actions: IssueBoardActions;
  selectedKey?: string | null;
  canMove?: boolean;
}) {
  const [pending, setPending] = useState<ReadonlyMap<string, PendingMove>>(new Map());
  const [active, setActive] = useState<WorkspaceIssueEntry | null>(null);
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
  const columns = buildJiraBoardColumns<WorkspaceIssueEntry>(entries, activeStates ?? []);
  const readStates = actions.readStates;

  const open = (entry: WorkspaceIssueEntry) => {
    if (!suppressClickRef.current) actions.open(entry);
  };

  const move = async (entry: WorkspaceIssueEntry, column: JiraBoardColumn<WorkspaceIssueEntry>) => {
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
        // Unknown states: let the tracker decide, and roll back if it refuses.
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
    return <IssueWorkspaceNotice>No issues here.</IssueWorkspaceNotice>;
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
            <IssueBoardColumnView
              column={column}
              verdict={active ? jiraColumnDropVerdict(active, column, activeStates) : null}
              handlers={handlers}
              canMove={canMove}
            />
          </div>
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {active ? <IssueBoardCard entry={active} isOverlay /> : null}
      </DragOverlay>
    </DndContext>
  );
}

function IssueBoardColumnView({
  column,
  verdict,
  handlers,
  canMove,
}: {
  column: JiraBoardColumn<WorkspaceIssueEntry>;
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
        <IssueStatusPill state={column} />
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
          <DraggableIssueCard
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

function DraggableIssueCard({
  entry,
  handlers,
  disabled,
}: {
  entry: WorkspaceIssueEntry;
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
      <IssueBoardCard entry={entry} isDragSource={isDragging} handlers={handlers} />
    </li>
  );
}

function IssueBoardCard({
  entry,
  isOverlay = false,
  isDragSource = false,
  handlers,
}: {
  entry: WorkspaceIssueEntry;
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
              aria-label={`Open ${entry.displayKey} in tracker`}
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

const LIST_HEADER_CELL = "text-2xs leading-2xs-relaxed font-medium text-placeholder";

/**
 * The shared issue table, most recently updated first; a row opens the issue beside the list.
 * Optional columns drop out first when the page is narrow.
 */
function IssueListTable({
  entries,
  actions,
  selectedKey,
  onIntent,
  environmentLabels,
}: {
  entries: ReadonlyArray<WorkspaceIssueEntry>;
  actions: IssueBoardActions;
  selectedKey: string | null;
  onIntent?: ((entry: WorkspaceIssueEntry | null) => void) | undefined;
  environmentLabels?: ReadonlyMap<EnvironmentId, string> | undefined;
}) {
  if (entries.length === 0) return <IssueWorkspaceNotice>No issues here.</IssueWorkspaceNotice>;
  const rows = entries.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const showScope = new Set(rows.map((entry) => entry.scope)).size > 1;
  const showTracker = new Set(rows.map((entry) => entry.tracker)).size > 1;
  const showEnvironment =
    (environmentLabels?.size ?? 0) > 1 &&
    new Set(rows.map((entry) => entry.environmentId).filter(Boolean)).size > 1;
  const hasLabels = rows.some((entry) => entry.labels.length > 0);
  const hasPriority = rows.some((entry) => entry.priority);
  return (
    <div className="@container/issue-list flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div
        aria-hidden
        className="flex shrink-0 items-center gap-4 border-b border-input px-5 py-2.25"
      >
        <span className={cn(LIST_HEADER_CELL, "w-[130px] shrink-0")}>Key</span>
        <span className={cn(LIST_HEADER_CELL, "min-w-0 flex-1")}>Issue</span>
        <span className={cn(LIST_HEADER_CELL, "w-[160px] shrink-0")}>Status</span>
        {hasLabels ? (
          <span className={cn(LIST_HEADER_CELL, "hidden w-[120px] shrink-0 @3xl/issue-list:block")}>
            Labels
          </span>
        ) : null}
        {hasPriority ? (
          <span className={cn(LIST_HEADER_CELL, "hidden w-[110px] shrink-0 @4xl/issue-list:block")}>
            Priority
          </span>
        ) : null}
        <span className={cn(LIST_HEADER_CELL, "hidden w-[150px] shrink-0 @2xl/issue-list:block")}>
          Assignee
        </span>
        <span className={cn(LIST_HEADER_CELL, "w-[70px] shrink-0")}>Updated</span>
      </div>
      <ul className="m-0 flex flex-col p-0">
        {rows.map((entry) => {
          const assignee = entry.assignees[0] ?? null;
          const tracker = issueTrackerPresentation(entry.tracker);
          return (
            <li key={boardEntryKey(entry)} className="list-none border-b border-input">
              <button
                type="button"
                onClick={() => actions.open(entry)}
                onPointerEnter={() => onIntent?.(entry)}
                onPointerLeave={(event) => {
                  if (event.currentTarget !== document.activeElement) onIntent?.(null);
                }}
                onFocus={() => onIntent?.(entry)}
                onBlur={(event) => {
                  if (!event.currentTarget.matches(":hover")) onIntent?.(null);
                }}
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
                    <IssueStateGlyph state={entry.state} />
                  )}
                  <span className="truncate text-2xs leading-2xs-relaxed whitespace-nowrap tabular-nums text-muted-foreground">
                    {entry.displayKey}
                  </span>
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-xs leading-xs font-medium text-foreground">
                    {entry.title}
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-2xs text-muted-foreground">
                    {entry.commentCount > 0 ? (
                      <span className="tabular-nums">{entry.commentCount}</span>
                    ) : null}
                    {showTracker ? (
                      <span className="inline-flex items-center">
                        <tracker.Icon aria-hidden className="size-3" />
                      </span>
                    ) : null}
                    {showScope ? <span className="max-w-40 truncate">{entry.scope}</span> : null}
                    {showEnvironment && entry.environmentId
                      ? environmentLabels?.get(entry.environmentId) && (
                          <span className="max-w-40 truncate">
                            {environmentLabels.get(entry.environmentId)}
                          </span>
                        )
                      : null}
                  </span>
                </span>
                <span className="flex w-[160px] shrink-0 items-center">
                  <IssueStatusPill state={entry.state} />
                </span>
                {hasLabels ? (
                  <span className="hidden w-[120px] shrink-0 items-center @3xl/issue-list:flex">
                    {entry.labels.length > 0 ? (
                      <PullRequestLabelChip label={entry.labels[0]!}>
                        {entry.labels.length > 1 ? (
                          <span className="shrink-0">+{entry.labels.length - 1}</span>
                        ) : null}
                      </PullRequestLabelChip>
                    ) : null}
                  </span>
                ) : null}
                {hasPriority ? (
                  <span className="hidden w-[110px] shrink-0 items-center gap-2 text-xs leading-xs text-secondary-foreground @4xl/issue-list:flex">
                    {entry.priority ? (
                      <>
                        <JiraPriorityIcon name={entry.priority} iconUrl={entry.priorityIconUrl} />
                        <span className="truncate">{entry.priority}</span>
                      </>
                    ) : null}
                  </span>
                ) : null}
                <span className="hidden w-[150px] shrink-0 items-center gap-2 text-xs leading-xs text-secondary-foreground @2xl/issue-list:flex">
                  {assignee ? (
                    <>
                      <PullRequestActorAvatar actor={assignee} className="size-4" />
                      <span className="truncate">{assignee.name ?? assignee.login}</span>
                      {entry.assignees.length > 1 ? (
                        <span className="shrink-0 text-placeholder">
                          +{entry.assignees.length - 1}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <span className="truncate text-placeholder">Unassigned</span>
                  )}
                </span>
                <time
                  dateTime={entry.updatedAt}
                  className="w-[70px] shrink-0 text-2xs leading-2xs-relaxed tabular-nums text-placeholder"
                >
                  <RelativeTime timestamp={entry.updatedAt} />
                </time>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export type { JiraBoardColumn, WorkspaceIssueEntry };
