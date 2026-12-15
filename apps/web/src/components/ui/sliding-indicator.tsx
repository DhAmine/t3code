import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";

const OBSERVED_ATTRIBUTES = [
  "aria-current",
  "aria-selected",
  "data-active",
  "data-active-tab",
  "data-dragging",
  "data-pressed",
  "data-selected-tab",
];

const indicatorVariants = {
  segmented:
    "rounded-sm border border-transparent bg-background shadow-xs/10 dark:border-input dark:bg-secondary",
  "panel-tab": "rounded-panel-tab bg-accent",
  accent: "rounded-sm bg-accent",
  secondary: "rounded-sm bg-secondary",
  rail: "rounded-(--rail-button-radius) bg-(--toolbar-control)",
} as const;

export type SlidingIndicatorVariant = keyof typeof indicatorVariants;

interface IndicatorRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface StoredIndicatorRect extends IndicatorRect {
  readonly timestamp: number;
}

const LAST_INDICATOR_RECTS = new Map<string, StoredIndicatorRect>();
const HANDOFF_MAX_AGE_MS = 1500;
const DEFAULT_INDICATOR_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";

function rectsEqual(a: IndicatorRect, b: IndicatorRect): boolean {
  return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

function readAnimationDurationMs(element: HTMLElement): number {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return 0;
  const raw = getComputedStyle(element).getPropertyValue("--panel-animation-duration").trim();
  if (!raw) return 0;
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return raw.endsWith("ms") ? value : value * 1000;
}

function measureWithinContainer(container: HTMLElement, target: HTMLElement): IndicatorRect {
  let left = 0;
  let top = 0;
  let node: HTMLElement | null = target;
  while (node && node !== container) {
    left += node.offsetLeft - node.scrollLeft;
    top += node.offsetTop - node.scrollTop;
    node = node.offsetParent as HTMLElement | null;
  }
  if (node === container) {
    return { left, top, width: target.offsetWidth, height: target.offsetHeight };
  }
  const containerRect = container.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  return {
    left: targetRect.left - containerRect.left + container.scrollLeft - container.clientLeft,
    top: targetRect.top - containerRect.top + container.scrollTop - container.clientTop,
    width: targetRect.width,
    height: targetRect.height,
  };
}

/**
 * Slides a background pill behind whichever single descendant matches `activeSelector`.
 * Sets `data-indicator-active` on the parent container while positioned so active items
 * can suppress their static fill and fall back automatically when unmeasured or multi-selected.
 */
export function SlidingIndicator({
  activeSelector,
  pauseSelector,
  transitionId,
  variant = "segmented",
}: {
  activeSelector: string;
  pauseSelector?: string;
  transitionId?: string;
  variant?: SlidingIndicatorVariant;
}) {
  const attachIndicator = (indicator: HTMLSpanElement | null) => {
    const container = indicator?.parentElement;
    if (!indicator || !container) return;

    const handoffKey =
      transitionId ??
      container.getAttribute("data-indicator-id") ??
      container.getAttribute("aria-label") ??
      null;

    let positioned = false;
    let lastRect: IndicatorRect | null = null;
    let readyFrameId: number | null = null;
    let handoffAnimation: Animation | null = null;
    let observedTarget: HTMLElement | null = null;
    let stopObservingTarget: (() => void) | null = null;

    const clearReadyFrame = () => {
      if (readyFrameId !== null) {
        cancelAnimationFrame(readyFrameId);
        readyFrameId = null;
      }
    };

    const cancelHandoffAnimation = () => {
      if (handoffAnimation !== null) {
        handoffAnimation.cancel();
        handoffAnimation = null;
      }
    };

    const applyRect = (rect: IndicatorRect) => {
      indicator.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;
      indicator.style.width = `${rect.width}px`;
      indicator.style.height = `${rect.height}px`;
      indicator.style.opacity = "1";
    };

    const hide = () => {
      clearReadyFrame();
      cancelHandoffAnimation();
      positioned = false;
      lastRect = null;
      indicator.removeAttribute("data-ready");
      indicator.style.opacity = "0";
      container.removeAttribute("data-indicator-active");
    };

    const sync = () => {
      if (pauseSelector && container.querySelector(pauseSelector) !== null) {
        hide();
        return;
      }

      const matches = container.querySelectorAll<HTMLElement>(activeSelector);
      if (matches.length !== 1) {
        hide();
        return;
      }

      const target = matches[0];
      if (!target) {
        hide();
        return;
      }

      if (observedTarget !== target) {
        stopObservingTarget?.();
        observedTarget = target;
        stopObservingTarget = observeResize(target, sync);
      }

      const rect = measureWithinContainer(container, target);
      if (rect.width <= 0 || rect.height <= 0) {
        hide();
        return;
      }

      container.setAttribute("data-indicator-active", "");

      if (!positioned) {
        positioned = true;
        lastRect = rect;
        const stored = handoffKey ? LAST_INDICATOR_RECTS.get(handoffKey) : undefined;
        const canHandoff =
          stored !== undefined &&
          performance.now() - stored.timestamp < HANDOFF_MAX_AGE_MS &&
          !rectsEqual(stored, rect);

        applyRect(rect);

        if (canHandoff) {
          if (handoffKey) LAST_INDICATOR_RECTS.delete(handoffKey);
          const durationMs = readAnimationDurationMs(indicator);
          if (durationMs > 0 && typeof indicator.animate === "function") {
            const easing =
              getComputedStyle(indicator).getPropertyValue("--ease-drawer").trim() ||
              DEFAULT_INDICATOR_EASING;
            const anim = indicator.animate(
              [
                {
                  transform: `translate3d(${stored.left}px, ${stored.top}px, 0)`,
                  width: `${stored.width}px`,
                  height: `${stored.height}px`,
                },
                {
                  transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`,
                  width: `${rect.width}px`,
                  height: `${rect.height}px`,
                },
              ],
              { duration: durationMs, easing },
            );
            handoffAnimation = anim;
            anim.addEventListener(
              "finish",
              () => {
                if (handoffAnimation === anim) handoffAnimation = null;
              },
              { once: true },
            );
          }
        }

        clearReadyFrame();
        readyFrameId = requestAnimationFrame(() => {
          readyFrameId = null;
          if (positioned) indicator.setAttribute("data-ready", "");
        });
      } else if (!lastRect || !rectsEqual(lastRect, rect)) {
        cancelHandoffAnimation();
        lastRect = rect;
        applyRect(rect);
      }

      if (handoffKey) {
        LAST_INDICATOR_RECTS.set(handoffKey, { ...rect, timestamp: performance.now() });
      }
    };

    const stopObservingContainer = observeResize(container, sync);

    const mutationObserver = new MutationObserver(sync);
    mutationObserver.observe(container, {
      attributes: true,
      attributeFilter: OBSERVED_ATTRIBUTES,
      childList: true,
      subtree: true,
    });

    sync();

    return () => {
      if (handoffKey && lastRect) {
        LAST_INDICATOR_RECTS.set(handoffKey, { ...lastRect, timestamp: performance.now() });
      }
      clearReadyFrame();
      cancelHandoffAnimation();
      stopObservingTarget?.();
      stopObservingContainer();
      mutationObserver.disconnect();
      container.removeAttribute("data-indicator-active");
    };
  };

  return (
    <span
      ref={attachIndicator}
      aria-hidden="true"
      data-slot="sliding-indicator"
      className={cn(
        "pointer-events-none absolute top-0 left-0 z-0 opacity-0 forced-colors:hidden data-ready:transition-[transform,width,height,opacity] data-ready:duration-(--ui-animation-duration) data-ready:ease-(--ease-drawer) motion-reduce:transition-none",
        indicatorVariants[variant],
      )}
    />
  );
}
