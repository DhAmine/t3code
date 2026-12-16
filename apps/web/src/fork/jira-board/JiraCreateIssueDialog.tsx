// Fork: the Jira board's New issue dialog (after Synara's). Project, summary, an optional
// description, assignee and reporter; Jira picks the issue type. A refusal keeps what was typed.
import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";

export interface JiraCreateIssueDraft {
  readonly project: string;
  readonly title: string;
  readonly body: string;
  /** A person's id from `people`; absent leaves the issue unassigned. */
  readonly assignee?: string | undefined;
  /** Absent makes the signed-in account the reporter. */
  readonly reporter?: string | undefined;
}

export interface JiraCreateIssuePerson {
  readonly id: string;
  readonly label: string;
}

export function JiraCreateIssueDialog({
  open,
  onOpenChange,
  projects,
  defaultProject,
  people,
  onProjectChange,
  onCreate,
  trackerName = "Jira",
  showReporter = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Jira project keys this board can file into. */
  projects: ReadonlyArray<string>;
  defaultProject: string | undefined;
  /**
   * Who can take the chosen project's issues; null while they are read. The dialog opens on
   * `defaultProject` when listed, else the first project; a later pick calls `onProjectChange`.
   */
  people: ReadonlyArray<JiraCreateIssuePerson> | null;
  onProjectChange: (project: string) => void;
  /** Resolves to an error message, or null once Jira filed the issue. */
  onCreate: (draft: JiraCreateIssueDraft) => Promise<string | null>;
  trackerName?: string;
  showReporter?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="sm:max-w-lg">
        {open ? (
          <CreateIssueForm
            projects={projects}
            defaultProject={defaultProject}
            people={people}
            trackerName={trackerName}
            showReporter={showReporter}
            onProjectChange={onProjectChange}
            onCancel={() => onOpenChange(false)}
            onCreate={async (draft) => {
              const failure = await onCreate(draft);
              if (failure === null) onOpenChange(false);
              return failure;
            }}
          />
        ) : null}
      </DialogPopup>
    </Dialog>
  );
}

function CreateIssueForm({
  projects,
  defaultProject,
  people,
  trackerName,
  showReporter,
  onProjectChange,
  onCancel,
  onCreate,
}: {
  projects: ReadonlyArray<string>;
  defaultProject: string | undefined;
  people: ReadonlyArray<JiraCreateIssuePerson> | null;
  trackerName: string;
  showReporter: boolean;
  onProjectChange: (project: string) => void;
  onCancel: () => void;
  onCreate: (draft: JiraCreateIssueDraft) => Promise<string | null>;
}) {
  const id = useId();
  const [project, setProject] = useState(
    defaultProject && projects.includes(defaultProject) ? defaultProject : (projects[0] ?? ""),
  );
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const [reporter, setReporter] = useState("");
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canCreate = !pending && project.length > 0 && title.trim().length > 0;

  const submit = async () => {
    if (!canCreate) return;
    setPending(true);
    setError(null);
    const failure = await onCreate({
      project,
      title: title.trim(),
      body,
      ...(assignee ? { assignee } : {}),
      ...(reporter ? { reporter } : {}),
    });
    setPending(false);
    setError(failure);
  };

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void submit();
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>New issue</DialogTitle>
        <DialogDescription>Files a task in {trackerName}.</DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label id={`${id}-project`}>Project</Label>
            <Select
              value={project}
              disabled={pending || projects.length < 2}
              onValueChange={(value) => {
                if (typeof value !== "string") return;
                setProject(value);
                onProjectChange(value);
                setAssignee("");
                setReporter("");
              }}
            >
              <SelectTrigger aria-labelledby={`${id}-project`}>
                <SelectValue>{project || "No project"}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {projects.map((key) => (
                  <SelectItem key={key} value={key}>
                    {key}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-title`}>Summary</Label>
            <Input
              id={`${id}-title`}
              autoFocus
              value={title}
              disabled={pending}
              placeholder="What needs to be done?"
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className={showReporter ? "grid grid-cols-2 gap-3" : "grid grid-cols-1 gap-3"}>
            <PersonSelect
              id={`${id}-assignee`}
              label="Assignee"
              emptyLabel="Unassigned"
              value={assignee}
              people={people}
              disabled={pending}
              onChange={setAssignee}
            />
            {showReporter ? (
              <PersonSelect
                id={`${id}-reporter`}
                label="Reporter"
                emptyLabel="Me"
                value={reporter}
                people={people}
                disabled={pending}
                onChange={setReporter}
              />
            ) : null}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-body`}>Description</Label>
            <Textarea
              id={`${id}-body`}
              rows={6}
              value={body}
              disabled={pending}
              placeholder="Optional. Markdown works."
              onChange={(event) => setBody(event.target.value)}
            />
          </div>
          {error ? (
            <p role="alert" className="text-destructive text-xs">
              {error}
            </p>
          ) : null}
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!canCreate}>
          {pending ? <Spinner aria-hidden /> : null}
          Create
        </Button>
      </DialogFooter>
    </form>
  );
}

function PersonSelect({
  id,
  label,
  emptyLabel,
  value,
  people,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  emptyLabel: string;
  value: string;
  people: ReadonlyArray<JiraCreateIssuePerson> | null;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const chosen = people?.find((person) => person.id === value);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label id={id}>{label}</Label>
      <Select
        value={value}
        disabled={disabled || people === null}
        onValueChange={(next) => {
          if (typeof next === "string") onChange(next);
        }}
      >
        <SelectTrigger aria-labelledby={id}>
          <SelectValue>{people === null ? "Loading…" : (chosen?.label ?? emptyLabel)}</SelectValue>
        </SelectTrigger>
        <SelectPopup>
          <SelectItem value="">{emptyLabel}</SelectItem>
          {(people ?? []).map((person) => (
            <SelectItem key={person.id} value={person.id}>
              {person.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </div>
  );
}
