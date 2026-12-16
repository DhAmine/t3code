/*
 * Fork: beui.dev/components/agents/todo-list, as supplied by the owner. Changes from the source:
 * imports point at fork/todos/todoListMotion, copy goes through gt-react, colours use theme
 * tokens. The in-progress ring spins (owner's call) through visible-animate-spin, which pauses off screen,
 * in hidden tabs and under reduced motion. The pending glyph is MoreCircle from Reicon (MIT).
 */
import { ChevronDown, ListTodo } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useGT } from "gt-react";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import {
  ActionSwapRollText,
  AgentDisclosure,
  EASE_OUT,
  SPRING_LAYOUT,
  SPRING_SWAP,
} from "./todoListMotion";

export type TodoItemStatus = "pending" | "in-progress" | "completed" | "cancelled";

export interface TodoItem {
  id: string;
  title: ReactNode;
  status?: TodoItemStatus;
  progress?: number;
  detail?: ReactNode;
}

export interface TodoListProps {
  items: TodoItem[];
  title?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  collapseOnComplete?: boolean;
  maxHeight?: number;
  className?: string;
}

function TodoHeaderIcon({ complete }: { complete: boolean }) {
  const reduce = useReducedMotion() ?? false;

  return (
    <span aria-hidden="true" className="relative grid size-4 shrink-0 place-items-center">
      <AnimatePresence initial={false} mode="popLayout">
        {complete ? (
          <motion.svg
            key="complete"
            viewBox="0 0 24 24"
            initial={reduce ? { opacity: 1 } : { opacity: 0, scale: 0.72 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={reduce ? { duration: 0 } : SPRING_SWAP}
            className="absolute size-4 overflow-visible text-status-success"
          >
            <circle cx="12" cy="12" r="9" fill="currentColor" />
            <motion.path
              d="M7.5 12.25 10.5 15.25 16.75 8.75"
              fill="none"
              stroke="var(--background)"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reduce ? { pathLength: 1 } : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={reduce ? { duration: 0 } : { duration: 0.24, ease: EASE_OUT }}
            />
          </motion.svg>
        ) : (
          <motion.span
            key="todo"
            initial={reduce ? { opacity: 1 } : { opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.72 }}
            transition={reduce ? { duration: 0 } : SPRING_SWAP}
            className="absolute grid place-items-center text-muted-foreground"
          >
            <ListTodo className="size-3.5" />
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

function TodoStatusIcon({
  status,
  progress,
}: {
  status: TodoItemStatus;
  progress?: number | undefined;
}) {
  const reduce = useReducedMotion() ?? false;
  const normalizedProgress =
    progress === undefined ? 0.68 : Math.min(100, Math.max(0, progress)) / 100;
  const spinning = status === "in-progress" && progress === undefined && !reduce;

  return (
    <motion.svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      initial={false}
      // Fork: Motion 15 does not run an infinite rotate on an SVG child, so the repo's paused-when-hidden CSS spin turns the icon.
      ref={spinning ? observeVisibleAnimation : undefined}
      className={cn(
        "mx-px size-3.5 shrink-0 overflow-visible text-muted-foreground",
        spinning && "motion-safe:visible-animate-spin",
        status === "in-progress" && "text-foreground",
        status === "cancelled" && "text-status-danger",
      )}
    >
      {status === "pending" ? (
        <g fill="currentColor">
          <path d="M9 12C9 12.5523 8.55228 13 8 13C7.44772 13 7 12.5523 7 12C7 11.4477 7.44772 11 8 11C8.55228 11 9 11.4477 9 12Z" />
          <path d="M13 12C13 12.5523 12.5523 13 12 13C11.4477 13 11 12.5523 11 12C11 11.4477 11.4477 11 12 11C12.5523 11 13 11.4477 13 12Z" />
          <path d="M16 13C16.5523 13 17 12.5523 17 12C17 11.4477 16.5523 11 16 11C15.4477 11 15 11.4477 15 12C15 12.5523 15.4477 13 16 13Z" />
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 1.25C6.06294 1.25 1.25 6.06294 1.25 12C1.25 17.9371 6.06294 22.75 12 22.75C17.9371 22.75 22.75 17.9371 22.75 12C22.75 6.06294 17.9371 1.25 12 1.25ZM2.75 12C2.75 6.89137 6.89137 2.75 12 2.75C17.1086 2.75 21.25 6.89137 21.25 12C21.25 17.1086 17.1086 21.25 12 21.25C6.89137 21.25 2.75 17.1086 2.75 12Z"
          />
        </g>
      ) : (
        <>
          <motion.circle
            cx="12"
            cy="12"
            r="9"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            initial={false}
            animate={{ fillOpacity: status === "completed" ? 0.06 : 0 }}
            transition={reduce ? { duration: 0 } : { duration: 0.18, ease: EASE_OUT }}
            className={cn(status === "in-progress" && "opacity-20")}
          />
          <motion.circle
            cx="12"
            cy="12"
            r="9"
            pathLength="1"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            initial={false}
            animate={{
              pathLength: status === "in-progress" ? normalizedProgress : 0,
              opacity: status === "in-progress" ? 1 : 0,
              rotate: -90,
            }}
            transition={reduce ? { duration: 0 } : SPRING_LAYOUT}
            style={{ transformOrigin: "12px 12px" }}
          />
          <motion.path
            d="M7.5 12.25 10.5 15.25 16.75 8.75"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={false}
            animate={{
              pathLength: status === "completed" ? 1 : 0,
              opacity: status === "completed" ? 1 : 0,
            }}
            transition={reduce ? { duration: 0 } : { duration: 0.24, ease: EASE_OUT }}
          />
          <motion.path
            d="M8.5 8.5 15.5 15.5M15.5 8.5 8.5 15.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            initial={false}
            animate={{
              pathLength: status === "cancelled" ? 1 : 0,
              opacity: status === "cancelled" ? 1 : 0,
            }}
            transition={reduce ? { duration: 0 } : { duration: 0.2, ease: EASE_OUT }}
          />
        </>
      )}
    </motion.svg>
  );
}

export function TodoList({
  items,
  title,
  open,
  defaultOpen = true,
  onOpenChange,
  collapseOnComplete = true,
  maxHeight = 168,
  className,
}: TodoListProps) {
  const gt = useGT();
  const reduce = useReducedMotion() ?? false;
  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const contentId = `${baseId}-content`;
  const viewportRef = useRef<HTMLDivElement>(null);
  const previousComplete = useRef(false);
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const currentOpen = open ?? internalOpen;
  const completed = items.filter((item) => item.status === "completed").length;
  const allComplete = items.length > 0 && completed === items.length;
  const itemCount = items.length;

  const setOpen = (next: boolean) => {
    if (open === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  };

  const statusLabel = (status: TodoItemStatus) =>
    status === "in-progress"
      ? gt`In progress`
      : status === "completed"
        ? gt`Completed`
        : status === "cancelled"
          ? gt`Cancelled`
          : gt({ context: "task step that has not started" })`Pending`;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the list collapses when the last item completes and reopens if one is added, which only a change over time can show.
  useEffect(() => {
    if (previousComplete.current && !allComplete) {
      setOpen(true);
    }
    if (!previousComplete.current && allComplete && collapseOnComplete) {
      setOpen(false);
    }
    previousComplete.current = allComplete;
  }, [allComplete, collapseOnComplete, setOpen]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the newest item in view by scrolling the DOM viewport when items are added.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || itemCount === 0) return;

    const frame = requestAnimationFrame(() => {
      if (viewport.scrollHeight <= viewport.clientHeight) return;
      viewport.scrollTo({ top: viewport.scrollHeight, behavior: reduce ? "auto" : "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [itemCount, reduce]);

  return (
    <section
      aria-label={gt`Agent task list`}
      className={cn("w-full overflow-hidden rounded-xl border border-border/70", className)}
    >
      <button
        id={triggerId}
        type="button"
        aria-expanded={currentOpen}
        aria-controls={contentId}
        onClick={() => setOpen(!currentOpen)}
        className="group flex h-7 w-full items-center gap-2 rounded-[inherit] px-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <TodoHeaderIcon complete={allComplete} />
        <h3 className="min-w-0 flex-1 truncate text-xs font-medium text-foreground/90">
          {title ?? gt`To-dos`}
        </h3>
        <span
          className={cn(
            "shrink-0 text-2xs font-medium tabular-nums text-muted-foreground",
            allComplete && "text-status-success",
          )}
        >
          <span className="sr-only">
            {gt`${{ completed }} of ${{ total: items.length }} tasks completed`}
          </span>
          <span aria-hidden="true" className="inline-flex">
            <ActionSwapRollText value={String(completed)}>{completed}</ActionSwapRollText>
            <span>/</span>
            <span>{items.length}</span>
          </span>
        </span>
        <motion.span
          aria-hidden="true"
          animate={{ rotate: currentOpen ? 180 : 0 }}
          transition={reduce ? { duration: 0 } : SPRING_SWAP}
          className="text-muted-foreground/50 transition-colors group-hover:text-muted-foreground"
        >
          <ChevronDown className="size-3" />
        </motion.span>
      </button>

      <AgentDisclosure id={contentId} role="region" aria-labelledby={triggerId} open={currentOpen}>
        <div
          ref={viewportRef}
          className="overflow-y-auto pt-0.5 pb-0.5"
          style={{ maxHeight, scrollbarWidth: "none" }}
        >
          {items.length ? (
            <ol aria-live="polite" className="space-y-0">
              <AnimatePresence initial={false} mode="popLayout">
                {items.map((item) => {
                  const status = item.status ?? "pending";
                  return (
                    <motion.li
                      layout="position"
                      key={item.id}
                      initial={reduce ? { opacity: 1 } : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduce ? { opacity: 0 } : { opacity: 0, y: -3 }}
                      transition={
                        reduce
                          ? { duration: 0 }
                          : {
                              opacity: { duration: 0.18, ease: EASE_OUT },
                              y: SPRING_LAYOUT,
                              layout: SPRING_LAYOUT,
                            }
                      }
                      className="flex min-h-6 items-center gap-2 rounded-sm px-1.5 py-0.5"
                    >
                      <TodoStatusIcon status={status} progress={item.progress} />
                      <span className="sr-only">{statusLabel(status)}: </span>
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate text-xs leading-4",
                          status === "pending" && "text-muted-foreground/65",
                          status === "in-progress" && "text-foreground",
                          status === "completed" && "text-muted-foreground/60",
                          status === "cancelled" && "text-muted-foreground/55",
                        )}
                      >
                        <span className="relative inline-block max-w-full">
                          {item.title}
                          <motion.span
                            aria-hidden="true"
                            initial={false}
                            animate={{
                              scaleX: status === "completed" ? 1 : 0,
                              opacity: status === "completed" ? 1 : 0,
                            }}
                            transition={
                              reduce
                                ? { duration: 0 }
                                : { duration: 0.28, ease: EASE_OUT, delay: 0.06 }
                            }
                            className="absolute inset-x-0 top-1/2 h-px origin-left bg-current"
                          />
                        </span>
                      </span>
                      {item.detail ? (
                        <span className="shrink-0 text-2xs text-muted-foreground/55">
                          {item.detail}
                        </span>
                      ) : null}
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ol>
          ) : (
            <p className="px-1.5 py-1 text-xs text-muted-foreground">{gt`No tasks yet`}</p>
          )}
        </div>
      </AgentDisclosure>
    </section>
  );
}
