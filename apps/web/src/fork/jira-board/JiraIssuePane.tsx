// Fork: the issue opened beside the Jira board (after Synara's detail pane). On a live site it is
// T3's own issue panel plus a Reporter row; on sample data, a local pane with the same fields.
import "../theme/jiraPane.css";
import { RegistryContext } from "@effect/atom-react";
import { issueAssigneeSearchView } from "@t3tools/client-runtime/issue-selection";
import { executeAtomQuery, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentId,
  IssueActor,
  IssueAssigneeCandidate,
  IssueDetail,
  IssueListEntry,
  IssueRef,
  IssueState,
  IssueSummary,
} from "@t3tools/contracts";
import {
  CheckIcon,
  CopyIcon,
  CircleDotIcon,
  ExternalLinkIcon,
  SignalIcon,
  SquareIcon,
  TagIcon,
  UserIcon,
  UserPenIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import { useContext, useRef, useState } from "react";

import { IssueDetailPanel } from "~/components/issue/IssueDetailPanel";
import { PullRequestCandidatePicker } from "~/components/pullRequest/PullRequestCandidatePicker";
import { readableFailure } from "~/components/pullRequest/pullRequestDetail.logic";
import {
  PullRequestActorLabel,
  PullRequestLabelChip,
} from "~/components/pullRequest/pullRequestPresentation";
import { PullRequestMetaRow } from "~/components/pullRequest/PullRequestSummaryTab";
import { Button } from "~/components/ui/button";
import {
  ANCHORED_COPY_TOAST_TIMEOUT_MS,
  showAnchoredCopyErrorToast,
} from "~/components/ui/anchoredCopyToast";
import { Input } from "~/components/ui/input";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { usePanelAnimationSettings } from "~/panelAnimations";
import { Sheet, SheetPopup } from "~/components/ui/sheet";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "~/components/ui/menu";
import { Textarea } from "~/components/ui/textarea";
import { toastManager } from "~/components/ui/toast";
import { issueEnvironment, refreshIssueLists } from "~/state/issues";
import { useDebouncedValue } from "~/state/queries";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

import { JiraIssueTypeIcon, JiraPriorityIcon, JiraStatusPill } from "./JiraIssueIcons";

/**
 * The issue drawer: a sheet that slides over the board from the right, wide like Synara's, so
 * the board keeps its size behind it. It stays mounted, so closing slides the last issue out
 * instead of cutting it; open and close follow the panel animation length set in Settings.
 * Escape or a click outside closes it.
 */
export function JiraIssueDrawer({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { active, durationMs } = usePanelAnimationSettings();
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetPopup
        aria-label="Issue details"
        showCloseButton={false}
        transitionDurationMs={active ? durationMs : 0}
        className="w-[min(52rem,calc(100%-3rem))] max-w-none"
      >
        {children}
      </SheetPopup>
    </Sheet>
  );
}

/** The drawer's content: Close at the top right, over the issue's first row, which is the header. */
function PaneShell({
  entry,
  onClose,
  children,
}: {
  entry: IssueListEntry;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      data-fork-jira-pane=""
      aria-label={`${entry.displayKey} details`}
      className="relative flex min-h-0 flex-1 flex-col"
    >
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Close"
        className="absolute top-3 right-3 z-20"
        onClick={onClose}
      >
        <XIcon aria-hidden />
      </Button>
      <div data-fork-jira-pane-body="" className="flex min-h-0 flex-1 flex-col pt-3">
        {children}
      </div>
    </div>
  );
}

/**
 * While the issue loads: what the board already knows (type, key, status, title) in place, and a
 * shimmer where the fields, description and activity will land, in the same layout.
 */
function JiraPaneLoading({ seed }: { seed: IssueListEntry | null }) {
  return (
    <div
      role="status"
      aria-label="Loading issue"
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-4 pt-0.5"
    >
      {seed ? (
        <>
          <div className="flex h-7 items-center gap-2 pr-8 text-xs text-muted-foreground">
            {seed.issueType ? (
              <JiraIssueTypeIcon name={seed.issueType} iconUrl={seed.issueTypeIconUrl} />
            ) : null}
            <span className="font-medium text-foreground tabular-nums">{seed.displayKey}</span>
            <span className="flex-1" />
            <JiraStatusPill state={seed.state} />
          </div>
          <h2 className="text-base leading-snug font-semibold">{seed.title}</h2>
        </>
      ) : (
        <div data-fork-shimmer="" className="flex flex-col gap-3">
          <div className="h-4 w-40 rounded-md bg-muted-foreground/15" />
          <div className="h-5 w-4/5 rounded-md bg-muted-foreground/15" />
        </div>
      )}
      <div data-fork-shimmer="" className="flex flex-col gap-5">
        <div className="flex flex-col gap-3">
          {[64, 48, 56, 40, 52].map((width) => (
            <div key={width} className="flex items-center gap-3">
              <div className="h-3.5 w-20 rounded-md bg-muted-foreground/15" />
              <div
                className="h-3.5 rounded-md bg-muted-foreground/15"
                style={{ width: `${width}%` }}
              />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-2.5 rounded-xl border p-4">
          <div className="h-3 w-24 rounded-md bg-muted-foreground/15" />
          <div className="h-3.5 w-full rounded-md bg-muted-foreground/15" />
          <div className="h-3.5 w-11/12 rounded-md bg-muted-foreground/15" />
          <div className="h-3.5 w-3/5 rounded-md bg-muted-foreground/15" />
        </div>
        <div className="flex flex-col gap-3">
          <div className="h-3 w-16 rounded-md bg-muted-foreground/15" />
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center gap-2">
              <div className="size-5 rounded-full bg-muted-foreground/15" />
              <div className="h-3.5 w-3/5 rounded-md bg-muted-foreground/15" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Copies the ticket: its key as text (DRVEP-463), and as a link to it where the paste target takes
 * rich text, so it pastes as a clickable key in Slack, Docs or Jira itself.
 */
function JiraKeyCopy({ detail }: { detail: IssueDetail }) {
  const ref = useRef<HTMLButtonElement>(null);
  const { copyToClipboard, isCopied } = useCopyToClipboard<void>({
    onError: (error) => showAnchoredCopyErrorToast(ref, error),
    timeout: ANCHORED_COPY_TOAST_TIMEOUT_MS,
  });
  const key = detail.displayKey;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          ref={ref}
          size="icon-micro"
          variant="ghost-muted"
          aria-label={`Copy ${key}`}
          onClick={() =>
            copyToClipboard(key, undefined, {
              "text/html": `<a href="${escapeHtml(detail.url)}">${escapeHtml(key)}</a>`,
            })
          }
        />
      }
      label={<p>{isCopied ? "Copied" : `Copy ${key}`}</p>}
    >
      {isCopied ? <CheckIcon className="size-3 text-success" /> : <CopyIcon className="size-3" />}
    </SharedTooltipTrigger>
  );
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** The issue type's square, before the project, as Jira shows it beside the key. */
function JiraHeaderLead({ detail }: { detail: IssueDetail }) {
  return detail.issueType ? (
    <JiraIssueTypeIcon name={detail.issueType} iconUrl={detail.issueTypeIconUrl} />
  ) : null;
}

/** Issue type and priority, read-only, with Jira's own marks. */
function JiraTypePriorityRows({
  issue,
}: {
  issue: Pick<IssueSummary, "issueType" | "issueTypeIconUrl" | "priority" | "priorityIconUrl">;
}) {
  const { issueType, priority } = issue;
  return (
    <>
      {issueType ? (
        <PullRequestMetaRow icon={<SquareIcon className="size-3.5" />} label="Type">
          <span className="flex min-w-0 items-center gap-2">
            <JiraIssueTypeIcon name={issueType} iconUrl={issue.issueTypeIconUrl} />
            <span className="truncate">{issueType}</span>
          </span>
        </PullRequestMetaRow>
      ) : null}
      {priority ? (
        <PullRequestMetaRow icon={<SignalIcon className="size-3.5" />} label="Priority">
          <span className="flex min-w-0 items-center gap-2">
            <JiraPriorityIcon name={priority} iconUrl={issue.priorityIconUrl} />
            <span className="truncate">{priority}</span>
          </span>
        </PullRequestMetaRow>
      ) : null}
    </>
  );
}

/** The rows T3's panel lacks for Jira: reporter, issue type and priority. */
function JiraExtraRows(props: {
  environmentId: EnvironmentId;
  reference: IssueRef;
  detail: IssueDetail;
  blocked: string | null;
}) {
  return (
    <>
      <JiraReporterRow {...props} />
      <JiraTypePriorityRows issue={props.detail} />
    </>
  );
}

export function LiveJiraIssuePane({
  environmentId,
  entry,
  onClose,
}: {
  environmentId: EnvironmentId;
  entry: IssueListEntry;
  onClose: () => void;
}) {
  const reference: IssueRef = {
    projectId: entry.projectId,
    tracker: entry.tracker,
    host: entry.host,
    scope: entry.scope,
    key: entry.key,
  };
  return (
    <PaneShell entry={entry} onClose={onClose}>
      <IssueDetailPanel
        key={`${entry.scope}:${entry.key}`}
        environmentId={environmentId}
        reference={reference}
        listEntry={entry}
        ExtraMetaRows={JiraExtraRows}
        HeaderLead={JiraHeaderLead}
        AfterKey={JiraKeyCopy}
        StateLabel={JiraStatusPill}
        LoadingState={JiraPaneLoading}
        inlineComments
      />
    </PaneShell>
  );
}

/** The issue's reporter, changeable where Jira grants Modify Reporter. */
function JiraReporterRow({
  environmentId,
  reference,
  detail,
  blocked,
}: {
  environmentId: EnvironmentId;
  reference: IssueRef;
  detail: IssueDetail;
  blocked: string | null;
}) {
  const registry = useContext(RegistryContext);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<IssueActor | null>(null);
  const candidatesQuery = useEnvironmentQuery(
    open ? issueEnvironment.candidates({ environmentId, input: reference }) : null,
  );
  const debouncedQuery = useDebouncedValue(query.trim(), 250);
  const searchable = candidatesQuery.data?.assigneeSearch === true;
  const hostQuery = searchable && debouncedQuery.length > 0 ? debouncedQuery : null;
  const search = useEnvironmentQuery(
    open && hostQuery !== null
      ? issueEnvironment.candidates({ environmentId, input: { ...reference, query: hostQuery } })
      : null,
  );
  const view = issueAssigneeSearchView({
    loaded: candidatesQuery.data?.assignees ?? [],
    searchable,
    query,
    debouncedQuery,
    search,
  });
  const update = useAtomCommand(issueEnvironment.update, { reportFailure: false });
  const reporter = pending ?? detail.author;
  const editable = detail.capabilities.reporter === true;
  const allowed = blocked === null && detail.viewerPermissions.reporter !== false;

  const choose = (candidate: IssueAssigneeCandidate) => {
    setOpen(false);
    if (candidate.login === detail.author?.login) return;
    setPending(candidate);
    void update({ environmentId, input: { ...reference, reporter: candidate.id } }).then(
      async (result) => {
        if (result._tag === "Failure") {
          setPending(null);
          toastManager.add({
            type: "error",
            title: "Could not change the reporter",
            description: readableFailure(squashAtomCommandFailure(result), "Jira refused it."),
          });
          return;
        }
        refreshIssueLists(environmentId);
        await executeAtomQuery(
          registry,
          issueEnvironment.detail({ environmentId, input: reference }),
          {
            refresh: true,
            reportFailure: false,
          },
        );
        setPending(null);
      },
    );
  };

  return (
    <PullRequestMetaRow icon={<UserIcon className="size-3.5" />} label="Reporter">
      <span className="flex min-w-0 flex-wrap items-center gap-1.5">
        {reporter ? (
          <PullRequestActorLabel actor={reporter} />
        ) : (
          <span className="text-muted-foreground">None</span>
        )}
        {editable ? (
          <PullRequestCandidatePicker
            icon={<UserPenIcon className="size-3.5" />}
            label="Change reporter"
            allowed={allowed}
            disabledReason={
              blocked ?? "Changing the reporter needs Jira's Modify Reporter permission."
            }
            open={open}
            onOpenChange={(next) => {
              setOpen(next);
              if (!next) setQuery("");
            }}
            query={query}
            onQueryChange={setQuery}
            searchLabel="Search people"
            isPending={(candidatesQuery.isPending && candidatesQuery.data === null) || view.pending}
            error={candidatesQuery.data === null ? candidatesQuery.error : view.error}
            candidates={view.candidates}
            emptyLabel="Nobody is listed for this project."
            noMatchLabel="Nobody matches that."
            errorLabel="The people could not be read."
            truncated={candidatesQuery.data?.truncated === true}
            truncatedLabel="More people exist than are listed here."
            candidateKey={(candidate) => candidate.id}
            onSelect={choose}
          >
            {(candidate) => (
              <>
                <PullRequestActorLabel
                  actor={candidate}
                  tooltip={false}
                  className="min-w-0 flex-1"
                />
                {candidate.login === reporter?.login ? (
                  <CheckIcon aria-label="Reporter" className="size-3.5 shrink-0" />
                ) : null}
              </>
            )}
          </PullRequestCandidatePicker>
        ) : null}
      </span>
    </PullRequestMetaRow>
  );
}

export interface MockIssuePatch {
  readonly title?: string;
  readonly state?: IssueState;
  readonly assignee?: IssueActor | null;
  readonly reporter?: IssueActor;
  readonly body?: string;
}

/** Sample data: every field edits locally, as the live pane edits it in Jira. */
export function MockJiraIssuePane({
  entry,
  body,
  people,
  states,
  onChange,
  onClose,
  onOpenExternal,
}: {
  entry: IssueListEntry;
  body: string;
  people: ReadonlyArray<IssueActor>;
  /** The current state and every one its workflow reaches. */
  states: ReadonlyArray<IssueState>;
  onChange: (patch: MockIssuePatch) => void;
  onClose: () => void;
  onOpenExternal: () => void;
}) {
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [bodyDraft, setBodyDraft] = useState<string | null>(null);
  const assignee = entry.assignees[0] ?? null;
  return (
    <PaneShell entry={entry} onClose={onClose}>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
        <div className="flex h-7 items-center gap-2 pr-8 text-xs text-muted-foreground">
          {entry.issueType ? (
            <JiraIssueTypeIcon name={entry.issueType} iconUrl={entry.issueTypeIconUrl} />
          ) : null}
          <span className="font-medium">{entry.projectTitle}</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 tabular-nums hover:text-foreground"
            onClick={onOpenExternal}
          >
            {entry.displayKey}
            <ExternalLinkIcon aria-hidden className="size-3" />
          </button>
        </div>
        {titleDraft === null ? (
          <button
            type="button"
            className="cursor-text rounded-md text-left text-base font-semibold hover:bg-accent"
            aria-label={`Edit title: ${entry.title}`}
            onClick={() => setTitleDraft(entry.title)}
          >
            {entry.title}
          </button>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (titleDraft.trim()) onChange({ title: titleDraft.trim() });
              setTitleDraft(null);
            }}
          >
            <Input
              autoFocus
              aria-label="Title"
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
              onBlur={() => {
                if (titleDraft.trim()) onChange({ title: titleDraft.trim() });
                setTitleDraft(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") setTitleDraft(null);
              }}
            />
          </form>
        )}

        <div className="space-y-2">
          <PullRequestMetaRow icon={<CircleDotIcon className="size-3.5" />} label="Status">
            <FieldMenu
              label="Change status"
              value={entry.state.name}
              display={<JiraStatusPill state={entry.state} />}
              options={states.map((state) => ({
                value: state.name,
                label: <JiraStatusPill state={state} />,
              }))}
              onChange={(name) => {
                const state = states.find((candidate) => candidate.name === name);
                if (state) onChange({ state });
              }}
            />
          </PullRequestMetaRow>
          <PullRequestMetaRow icon={<UsersIcon className="size-3.5" />} label="Assignee">
            <FieldMenu
              label="Change assignee"
              value={assignee?.login ?? ""}
              display={assignee ? <PullRequestActorLabel actor={assignee} tooltip={false} /> : null}
              options={[
                { value: "", label: "Unassigned" },
                ...people.map((person) => ({
                  value: person.login,
                  label: person.name ?? person.login,
                })),
              ]}
              onChange={(login) =>
                onChange({ assignee: people.find((person) => person.login === login) ?? null })
              }
            />
          </PullRequestMetaRow>
          <PullRequestMetaRow icon={<UserIcon className="size-3.5" />} label="Reporter">
            <FieldMenu
              label="Change reporter"
              value={entry.author?.login ?? ""}
              display={
                entry.author ? <PullRequestActorLabel actor={entry.author} tooltip={false} /> : null
              }
              options={people.map((person) => ({
                value: person.login,
                label: person.name ?? person.login,
              }))}
              onChange={(login) => {
                const reporter = people.find((person) => person.login === login);
                if (reporter) onChange({ reporter });
              }}
            />
          </PullRequestMetaRow>
          <JiraTypePriorityRows issue={entry} />
          <PullRequestMetaRow icon={<TagIcon className="size-3.5" />} label="Labels">
            <span className="flex min-w-0 flex-wrap items-center gap-1">
              {entry.labels.length === 0 ? (
                <span className="text-muted-foreground">None</span>
              ) : (
                entry.labels.map((label) => (
                  <PullRequestLabelChip key={label.name} label={label} size="default" />
                ))
              )}
            </span>
          </PullRequestMetaRow>
        </div>

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-medium text-muted-foreground">Description</h3>
            {bodyDraft === null ? (
              <Button variant="ghost" size="compact" onClick={() => setBodyDraft(body)}>
                Edit
              </Button>
            ) : null}
          </div>
          {bodyDraft === null ? (
            <p className="text-sm whitespace-pre-wrap text-foreground">
              {body || <span className="text-muted-foreground">No description.</span>}
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              <Textarea
                autoFocus
                aria-label="Description"
                rows={6}
                value={bodyDraft}
                onChange={(event) => setBodyDraft(event.target.value)}
              />
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="compact" onClick={() => setBodyDraft(null)}>
                  Cancel
                </Button>
                <Button
                  size="compact"
                  onClick={() => {
                    onChange({ body: bodyDraft });
                    setBodyDraft(null);
                  }}
                >
                  Save
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>
    </PaneShell>
  );
}

function FieldMenu({
  label,
  value,
  display,
  options,
  onChange,
}: {
  label: string;
  value: string;
  display?: React.ReactNode;
  options: ReadonlyArray<{ value: string; label: React.ReactNode }>;
  onChange: (value: string) => void;
}) {
  const current = options.find((option) => option.value === value);
  return (
    <Menu>
      <MenuTrigger aria-label={label} render={<Button variant="ghost" size="compact" />}>
        {display ?? <span className="truncate">{current?.label ?? "None"}</span>}
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuRadioGroup value={value} onValueChange={(next) => onChange(next as string)}>
          {options.map((option) => (
            <MenuRadioItem key={option.value || "none"} value={option.value} closeOnClick>
              {option.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}
