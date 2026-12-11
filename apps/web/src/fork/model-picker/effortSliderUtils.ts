import * as React from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { observeResize } from "~/lib/observeResize";

export type RGB = readonly [number, number, number];
export type ColorToken = readonly [cssVar: string, fallback: string];
export type Palette<K extends string> = Record<K, RGB>;

export const TAU = Math.PI * 2;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function easeOutCubic(t: number): number {
  const k = clamp(t, 0, 1);
  return 1 - (1 - k) * (1 - k) * (1 - k);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function hash(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function mixRgb(a: RGB, b: RGB, t: number): RGB {
  const k = clamp(t, 0, 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export function rgba(rgb: RGB, alpha: number): string {
  return `rgba(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0},${clamp(alpha, 0, 1).toFixed(3)})`;
}

export const ROLL_TIMING: KeyframeAnimationOptions = {
  duration: 240,
  easing: "cubic-bezier(.2,.8,.2,1)",
};

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState(prefersReducedMotion);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to external prefers-reduced-motion media query
  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

/** Under-damped spring integration (slight crisp overshoot on snap). */
export function springStep(
  state: { position: number; velocity: number },
  target: number,
  delta: number,
  stiffness = 440,
  damping = 26,
): void {
  const dt = Math.min(delta, 0.032);
  const force = (target - state.position) * stiffness;
  const drag = state.velocity * damping;
  state.velocity += (force - drag) * dt;
  state.position += state.velocity * dt;
}

export interface AnimationLoopHandle {
  kick: () => void;
}

export function useAnimationLoop(
  step: (timeSeconds: number, deltaSeconds: number) => boolean,
): AnimationLoopHandle {
  const onStep = React.useEffectEvent(step);
  const rafRef = React.useRef<number | null>(null);
  const lastTimeRef = React.useRef<number | null>(null);

  const kick = useStableCallback(() => {
    if (rafRef.current !== null || typeof requestAnimationFrame !== "function") return;
    lastTimeRef.current = null;
    const tick = (nowMs: number) => {
      rafRef.current = null;
      const now = nowMs / 1000;
      const prev = lastTimeRef.current ?? now;
      lastTimeRef.current = now;
      const delta = clamp(now - prev, 0.001, 0.05);
      const keepGoing = onStep(now, delta);
      if (keepGoing) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        lastTimeRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels active requestAnimationFrame handle on unmount
  React.useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, []);

  return { kick };
}

export interface CanvasSurface {
  context: CanvasRenderingContext2D;
  width: number;
  height: number;
}

export function useCanvas(
  canvasRef: React.RefObject<HTMLCanvasElement | null>,
  surfaceRef: React.RefObject<CanvasSurface | null>,
  onResize: (surface: CanvasSurface) => void,
): void {
  const handleResize = React.useEffectEvent(onResize);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes canvas element size via observeResize
  React.useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const sync = () => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(0, rect.width);
      const height = Math.max(0, rect.height);
      if (width === 0 || height === 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const context = canvas.getContext("2d");
      if (!context) return;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      const surface: CanvasSurface = { context, width, height };
      surfaceRef.current = surface;
      handleResize(surface);
    };

    sync();
    const unobserve = observeResize(canvas, sync);
    return () => {
      unobserve();
      surfaceRef.current = null;
    };
  }, [canvasRef, surfaceRef]);
}

function parseColorToRgb(input: string, fallback: string): RGB {
  if (typeof document === "undefined") return [98, 25, 243];
  const probe = document.createElement("canvas");
  probe.width = 1;
  probe.height = 1;
  const ctx = probe.getContext("2d");
  if (!ctx) return [98, 25, 243];
  ctx.fillStyle = fallback;
  ctx.fillStyle = input.trim() || fallback;
  ctx.fillRect(0, 0, 1, 1);
  const data = ctx.getImageData(0, 0, 1, 1).data;
  return [data[0] ?? 98, data[1] ?? 25, data[2] ?? 243];
}

export function usePalette<T extends Record<string, ColorToken>>(
  hostRef: React.RefObject<HTMLElement | null>,
  paletteRef: React.RefObject<Palette<keyof T & string> | null>,
  tokens: T,
  onChange: () => void,
): void {
  const handleChange = React.useEffectEvent(onChange);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes theme class changes on documentElement via MutationObserver
  React.useLayoutEffect(() => {
    const resolve = () => {
      const el = hostRef.current ?? document.documentElement;
      const styles = getComputedStyle(el);
      const out = {} as Palette<keyof T & string>;
      for (const key of Object.keys(tokens) as Array<keyof T & string>) {
        const [cssVar, fallback] = tokens[key]!;
        const raw = styles.getPropertyValue(cssVar);
        out[key] = parseColorToRgb(raw, fallback);
      }
      paletteRef.current = out;
      handleChange();
    };

    resolve();
    const observer = new MutationObserver(resolve);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style"],
    });
    return () => observer.disconnect();
  }, [hostRef, paletteRef, tokens]);
}
