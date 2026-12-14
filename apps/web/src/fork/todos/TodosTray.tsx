/*
 * Fork: the agent's to-dos as a tray above the composer, drawn by the beui.dev to-do list.
 * Keep this boundary (steps in, nothing out) so the list's body can be swapped again.
 */
import type { OrchestrationV2PlanStep } from "@t3tools/contracts";
import { TodoList, type TodoItemStatus } from "./TodoList";

const STATUS = {
  pending: "pending",
  running: "in-progress",
  completed: "completed",
} satisfies Record<OrchestrationV2PlanStep["status"], TodoItemStatus>;

export function TodosTray({ steps }: { steps: ReadonlyArray<OrchestrationV2PlanStep> }) {
  return (
    <div className="flex min-w-0 flex-col" data-todos-tray>
      <TodoList
        className="rounded-none border-0"
        items={steps.map((step) => ({
          id: step.id,
          title: step.text,
          status: STATUS[step.status],
        }))}
      />
    </div>
  );
}
