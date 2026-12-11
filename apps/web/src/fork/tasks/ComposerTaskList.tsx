import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import type { OrchestrationV2PlanStep } from "@t3tools/contracts";
import { ChevronDownIcon, ListTodoIcon } from "lucide-react";
import { useId, useState } from "react";

import { findLatestTaskList, type TaskListPlan } from "~/session-logic";

type StepStatus = OrchestrationV2PlanStep["status"];

const STATUS_LABEL: Record<StepStatus, string> = {
  pending: "Pending",
  running: "In progress",
  completed: "Completed",
};

/** The agent's live task list above the composer; a finished list from an older run stays hidden. */
export function ComposerTaskList({ projection }: { projection: ThreadStructure | null }) {
  const plan = findLatestTaskList(projection);
  if (plan === null || projection === null) return null;
  const done = plan.steps.filter((step) => step.status === "completed").length;
  const complete = done === plan.steps.length;
  const latestRun = projection.runs.reduce<(typeof projection.runs)[number] | null>(
    (latest, run) => (latest === null || run.ordinal > latest.ordinal ? run : latest),
    null,
  );
  if (complete && plan.runId !== latestRun?.id) return null;
  return <TaskListCard key={plan.id} plan={plan} done={done} complete={complete} />;
}

function TaskListCard({
  plan,
  done,
  complete,
}: {
  plan: TaskListPlan;
  done: number;
  complete: boolean;
}) {
  const contentId = useId();
  // Open while the agent works; collapses once every step is done, until the user opens it.
  const [openChoice, setOpenChoice] = useState<{ open: boolean; complete: boolean } | null>(null);
  const open =
    openChoice !== null && openChoice.complete === complete ? openChoice.open : !complete;
  const total = plan.steps.length;

  return (
    <section data-fork-tasks="" data-complete={complete ? "" : undefined} aria-label="Agent tasks">
      <button
        type="button"
        data-fork-tasks="header"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpenChoice({ open: !open, complete })}
      >
        <span data-fork-tasks="header-icon" aria-hidden>
          {complete ? (
            <svg viewBox="0 0 24 24" data-fork-tasks="done-badge">
              <circle cx="12" cy="12" r="9" fill="currentColor" />
              <path d="M7.5 12.25 10.5 15.25 16.75 8.75" pathLength={1} />
            </svg>
          ) : (
            <ListTodoIcon />
          )}
        </span>
        <span data-fork-tasks="title">To-dos</span>
        <span data-fork-tasks="count">
          <span className="sr-only">
            {done} of {total} tasks completed
          </span>
          <span aria-hidden>
            {done}/{total}
          </span>
        </span>
        <ChevronDownIcon aria-hidden data-fork-tasks="chevron" />
      </button>
      <div id={contentId} data-fork-tasks="body" data-open={open ? "" : undefined} inert={!open}>
        <div data-fork-tasks="body-inner">
          <ol data-fork-tasks="list" aria-live="polite">
            {plan.steps.map((step) => (
              <li key={step.id} data-fork-tasks="item" data-status={step.status}>
                <StepIcon />
                <span className="sr-only">{STATUS_LABEL[step.status]}: </span>
                <span data-fork-tasks="text">
                  <span data-fork-tasks="text-inner">{step.text}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function StepIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden data-fork-tasks="step-icon">
      <circle data-fork-tasks="ring" cx="12" cy="12" r="9" />
      <circle data-fork-tasks="arc" cx="12" cy="12" r="9" pathLength={1} />
      <path data-fork-tasks="check" d="M7.5 12.25 10.5 15.25 16.75 8.75" pathLength={1} />
    </svg>
  );
}
