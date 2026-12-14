/*
 * Fork: the motion pieces the beui.dev to-do list (fork/todos/TodoList.tsx) imports. Easing and
 * springs are beui's tokens; the roll text and the disclosure are small stand-ins written here,
 * since beui's own versions were not part of the source we were given.
 */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ComponentProps, ReactNode } from "react";

export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

export const SPRING_SWAP = { type: "spring", stiffness: 460, damping: 30, mass: 0.55 } as const;

export const SPRING_LAYOUT = { type: "spring", stiffness: 360, damping: 32, mass: 0.6 } as const;

/** Rolls the old value up and out and the new one in from below when `value` changes. */
export function ActionSwapRollText({
  value,
  children,
}: {
  readonly value: string;
  readonly children: ReactNode;
}) {
  const reduce = useReducedMotion() ?? false;
  return (
    <span className="relative inline-flex overflow-hidden">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={value}
          initial={reduce ? { opacity: 1 } : { y: "100%", opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={reduce ? { opacity: 0 } : { y: "-100%", opacity: 0 }}
          transition={reduce ? { duration: 0 } : SPRING_SWAP}
          className="inline-block"
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Opens and closes its content by animating height, and unmounts it when closed. */
export function AgentDisclosure({
  open,
  children,
  ...props
}: { readonly open: boolean; readonly children: ReactNode } & Omit<
  ComponentProps<typeof motion.div>,
  "children" | "initial" | "animate" | "exit" | "transition"
>) {
  const reduce = useReducedMotion() ?? false;
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div
          {...props}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={reduce ? { duration: 0 } : { duration: 0.24, ease: EASE_OUT }}
          className="overflow-hidden"
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
