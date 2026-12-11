/**
 * Fork: FLIP flight animation from the prompt composer into the newly sent user message bubble.
 * Uses GPU-only Web Animations API (`transform` + `opacity`), runs once per send, and respects
 * `prefers-reduced-motion`.
 */

interface PendingFlight {
  readonly messageId: string;
  readonly rect: DOMRect;
  readonly at: number;
}

const FLIGHT_TTL_MS = 900;
let pendingFlight: PendingFlight | null = null;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function capturePromptFlight(messageId: string): void {
  if (typeof document === "undefined" || prefersReducedMotion()) return;
  const composer =
    document.querySelector<HTMLElement>('[data-slot="composer-host"]') ??
    document.querySelector<HTMLElement>("[data-chat-composer-main-surface]");
  if (!composer) return;

  pendingFlight = {
    messageId,
    rect: composer.getBoundingClientRect(),
    at: performance.now(),
  };

  // Subtle upward launch recoil on the composer card itself.
  if (typeof composer.animate === "function") {
    composer.animate(
      [
        { transform: "translate3d(0, 0, 0) scale(1)" },
        { transform: "translate3d(0, -4px, 0) scale(0.992)", offset: 0.35 },
        { transform: "translate3d(0, 0, 0) scale(1)" },
      ],
      {
        duration: 240,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
    );
  }
}

function runBubbleFlight(bubble: HTMLElement, origin: DOMRect): void {
  if (typeof bubble.animate !== "function") return;
  const target = bubble.getBoundingClientRect();
  if (target.width === 0 && target.height === 0) return;

  const deltaY = clamp(origin.top - target.top, 36, 360);
  const deltaX = clamp(
    (origin.left + origin.width * 0.5 - (target.left + target.width * 0.5)) * 0.35,
    -140,
    140,
  );

  bubble.animate(
    [
      {
        transform: `translate3d(${deltaX}px, ${deltaY}px, 0) scale(0.93)`,
        opacity: 0.4,
      },
      {
        transform: "translate3d(0, 0, 0) scale(1)",
        opacity: 1,
      },
    ],
    {
      duration: 340,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    },
  );
}

export function animatePromptFlight(bubble: HTMLElement | null, messageId: string): void {
  if (!bubble || !pendingFlight || pendingFlight.messageId !== messageId) return;
  const flight = pendingFlight;
  pendingFlight = null;

  if (performance.now() - flight.at > FLIGHT_TTL_MS || prefersReducedMotion()) return;

  const rect = bubble.getBoundingClientRect();
  if (rect.height > 0) {
    runBubbleFlight(bubble, flight.rect);
  } else {
    requestAnimationFrame(() => runBubbleFlight(bubble, flight.rect));
  }
}
