// Fork: reusable sliding segmented tab control with keyboard navigation and smooth
// Web Animations API pill glide (also persists across route swaps when `transitionId` is set).
import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef } from "react";

import { cn } from "~/lib/utils";

export interface ForkSegmentedTabOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly icon?: ReactNode;
}

interface PillSnapshot {
  readonly value: string;
  readonly left: number;
  readonly width: number;
}

const persistedPills = new Map<string, PillSnapshot>();
const persistedPending = new Map<string, { from: PillSnapshot; toValue: string }>();

function recordPersistedSlide(id: string, from: PillSnapshot | null, toValue: string) {
  const source = from ?? persistedPills.get(id) ?? null;
  if (source && source.value !== toValue) {
    persistedPending.set(id, { from: source, toValue });
  }
}

function resolvePersistedSlide(id: string, next: PillSnapshot): PillSnapshot | null {
  const pending = persistedPending.get(id);
  const last = persistedPills.get(id);
  const slideFrom =
    pending && pending.toValue === next.value
      ? pending.from
      : last && last.value !== next.value
        ? last
        : null;
  persistedPills.set(id, next);
  if (slideFrom) {
    persistedPending.delete(id);
  }
  return slideFrom;
}

export function ForkSegmentedTabs<T extends string>(props: {
  readonly ariaLabel: string;
  readonly value: T;
  readonly options: ReadonlyArray<ForkSegmentedTabOption<T>>;
  readonly onValueChange: (value: T) => void;
  /** Optional key to persist the pill's slide across route unmounts/remounts. */
  readonly transitionId?: string;
  readonly size?: "sm" | "md";
  readonly className?: string;
}) {
  const { ariaLabel, value, options, onValueChange, transitionId, size = "md", className } = props;
  const trackRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const localLastRef = useRef<PillSnapshot | null>(null);
  const localPendingRef = useRef<{ from: PillSnapshot; toValue: string } | null>(null);
  const runningAnimRef = useRef<Animation | null>(null);

  const activeIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  const selectOption = (nextValue: T) => {
    if (nextValue === value) return;
    const track = trackRef.current;
    const activeButton = track?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    const from: PillSnapshot | null = activeButton
      ? {
          value,
          left: activeButton.offsetLeft,
          width: activeButton.offsetWidth,
        }
      : null;

    if (transitionId) {
      recordPersistedSlide(transitionId, from, nextValue);
    } else {
      const source = from ?? localLastRef.current;
      if (source && source.value !== nextValue) {
        localPendingRef.current = { from: source, toValue: nextValue };
      }
    }
    onValueChange(nextValue);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures active tab geometry and glides the sliding indicator via Web Animations API
  useLayoutEffect(() => {
    const track = trackRef.current;
    const pill = pillRef.current;
    if (!track || !pill) return;
    const activeButton = track.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    if (!activeButton) return;

    const next: PillSnapshot = {
      value,
      left: activeButton.offsetLeft,
      width: activeButton.offsetWidth,
    };

    pill.style.transform = `translate3d(${next.left}px, 0, 0)`;
    pill.style.width = `${next.width}px`;
    pill.style.opacity = "1";

    let slideFrom: PillSnapshot | null = null;
    if (transitionId) {
      slideFrom = resolvePersistedSlide(transitionId, next);
    } else {
      const pending = localPendingRef.current;
      const last = localLastRef.current;
      slideFrom =
        pending && pending.toValue === next.value
          ? pending.from
          : last && last.value !== next.value
            ? last
            : null;
      localLastRef.current = next;
      if (slideFrom) {
        localPendingRef.current = null;
      }
    }

    if (
      slideFrom &&
      (slideFrom.left !== next.left || slideFrom.width !== next.width) &&
      typeof pill.animate === "function" &&
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      runningAnimRef.current?.cancel();
      runningAnimRef.current = pill.animate(
        [
          {
            transform: `translate3d(${slideFrom.left}px, 0, 0)`,
            width: `${slideFrom.width}px`,
          },
          {
            transform: `translate3d(${next.left}px, 0, 0)`,
            width: `${next.width}px`,
          },
        ],
        {
          duration: 300,
          easing: "cubic-bezier(0.32, 0.72, 0, 1)",
        },
      );
    }
  });

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (activeIndex + 1) % options.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (activeIndex - 1 + options.length) % options.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = options.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const target = options[nextIndex];
    if (target) selectOption(target.value);
  };

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className={cn(
        "relative inline-flex max-w-full items-center overflow-x-auto rounded-lg border border-border/70 bg-muted/70 p-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        size === "sm" ? "h-9 sm:h-8" : "h-8",
        className,
      )}
    >
      <span
        ref={pillRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0.5 left-0 rounded-md bg-foreground opacity-0 shadow-xs"
      />

      {options.map((option) => {
        const isActive = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            onClick={() => selectOption(option.value)}
            className={cn(
              "relative z-10 inline-flex h-full shrink-0 cursor-pointer items-center gap-1.5 rounded-md text-xs font-medium transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              size === "sm" ? "px-2.5" : "px-3.5",
              isActive ? "text-background" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.icon}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
