import * as React from "react";
import {
  clamp,
  easeOutCubic,
  hash,
  mixRgb,
  prefersReducedMotion,
  rgba,
  ROLL_TIMING,
  smoothstep,
  springStep,
  TAU,
  useAnimationLoop,
  useCanvas,
  usePalette,
  useReducedMotion,
  type CanvasSurface,
  type ColorToken,
  type Palette,
  type RGB,
} from "./effortSliderUtils";

export interface EffortStop {
  readonly id: string;
  readonly label: string;
  readonly description?: string | undefined;
  readonly isDefault?: boolean | undefined;
}

export interface EffortSliderProps {
  readonly label?: string;
  readonly stops: ReadonlyArray<EffortStop>;
  readonly selectedIndex: number;
  readonly disabled?: boolean | undefined;
  readonly lockedNote?: string | undefined;
  readonly onSelectIndex: (index: number) => void;
}

export function EffortSlider({
  label = "Effort",
  stops,
  selectedIndex,
  disabled = false,
  lockedNote,
  onSelectIndex,
}: EffortSliderProps) {
  const last = Math.max(1, stops.length - 1);
  const committedIndex = clamp(selectedIndex, 0, last);
  const recommendedIndex = Math.max(
    0,
    stops.findIndex((s) => s.isDefault),
  );
  const reducedMotion = useReducedMotion();

  const [liveIndex, setLiveIndex] = React.useState<number | null>(null);
  const [lit, setLit] = React.useState(stops.length > 1 && committedIndex === last);
  const [noteOpen, setNoteOpen] = React.useState(false);
  const noteId = React.useId();
  const [captionHalfWidth, setCaptionHalfWidth] = React.useState(30);
  const [thumbOrigin] = React.useState(() => committedIndex / last);
  const dragging = liveIndex !== null;
  const shownIndex = clamp(liveIndex ?? committedIndex, 0, stops.length - 1);
  const currentStop = stops[shownIndex];

  const panelRef = React.useRef<HTMLDivElement>(null);
  const dotsRef = React.useRef<HTMLCanvasElement>(null);
  const effectsRef = React.useRef<HTMLCanvasElement>(null);
  const thumbRef = React.useRef<HTMLDivElement>(null);
  const knobRef = React.useRef<HTMLDivElement>(null);
  const flashRef = React.useRef<HTMLDivElement>(null);
  const ringRefs = React.useRef<(HTMLDivElement | null)[]>([]);
  const levelRef = React.useRef<HTMLSpanElement>(null);
  const captionRef = React.useRef<HTMLSpanElement>(null);

  const motionRef = React.useRef<SliderMotion | null>(null);
  const getMotion = () => {
    motionRef.current ??= createMotion(committedIndex, last);
    return motionRef.current;
  };
  const track = React.useRef<TrackLayout>({ width: 0, height: 0, dots: [] });
  const arrival = React.useRef<Animation[]>([]);
  const glow = React.useRef<Animation | null>(null);
  const colors = React.useRef<Palette<keyof typeof SLIDER_COLORS> | null>(null);
  const dots = React.useRef<CanvasSurface | null>(null);
  const effects = React.useRef<CanvasSurface | null>(null);

  const measureCaption = () => {
    const half = (captionRef.current?.offsetWidth ?? 0) / 2;
    if (half) setCaptionHalfWidth(half);
  };

  const stopGlow = () => {
    glow.current?.cancel();
    glow.current = null;
  };

  const startGlow = (delay: number) => {
    glow.current?.cancel();
    const knob = knobRef.current;
    glow.current =
      knob && typeof knob.animate === "function"
        ? knob.animate(GLOW_KEYFRAMES, {
            duration: 2600,
            iterations: Infinity,
            delay,
          })
        : null;
  };

  const fireArrival = (now: number, thumbX: number) => {
    const state = getMotion();
    state.ultraLive = true;
    if (prefersReducedMotion()) return;
    state.burstStart = now;

    for (const animation of arrival.current) animation.cancel();
    const played: Animation[] = [];
    const play = (
      element: Element | null | undefined,
      keyframes: Keyframe[],
      options: KeyframeAnimationOptions,
    ) => {
      if (element && typeof element.animate === "function") {
        played.push(element.animate(keyframes, options));
      }
    };
    play(flashRef.current, FLASH_KEYFRAMES, {
      duration: 550,
      easing: "cubic-bezier(.1,.8,.3,1)",
    });
    RING_TIMINGS.forEach((timing, i) =>
      play(ringRefs.current[i], RING_KEYFRAMES, {
        ...timing,
        easing: "cubic-bezier(.1,.75,.3,1)",
      }),
    );
    play(knobRef.current, POP_KEYFRAMES, { duration: 550 });
    play(panelRef.current?.querySelector('[data-fork-effort="track"]'), PANEL_KEYFRAMES, {
      duration: 900,
      easing: "cubic-bezier(.2,.8,.2,1)",
    });
    const word = levelRef.current?.lastElementChild;
    if (word instanceof HTMLElement) {
      word.style.transformOrigin = "left center";
      play(word, LEVEL_POP_KEYFRAMES, {
        duration: 560,
        easing: "cubic-bezier(.2,.8,.2,1)",
      });
    }
    arrival.current = played;
    startGlow(550);

    const { height } = track.current;
    state.sparks.push(...arrivalSparks(thumbX + FX_X, height / 2 + FX_Y));
  };

  const loop = useAnimationLoop((time, delta) => {
    const state = getMotion();
    const { width } = track.current;
    const now = time * 1000;
    const reduced = prefersReducedMotion();

    if (!state.dragging || state.grabGlide) {
      if (reduced) {
        state.position = state.target;
        state.velocity = 0;
      } else {
        springStep(state, state.target, delta);
        state.position = clamp(state.position, -0.15, last + 0.15);
      }
    }

    const ultraOn =
      stops.length > 1 &&
      (state.dragging ? Math.round(clamp(state.position, 0, last)) === last : state.index === last);
    const thumbX = xFor(clamp(state.position, 0, last), width, last);

    if (!ultraOn) state.ultraLive = false;
    else if (!state.ultraLive && state.position >= last - 0.12) {
      fireArrival(now, thumbX);
    }

    const goal = ultraOn && state.ultraLive ? 1 : 0;
    if (reduced) state.ultra = goal;
    else if (state.ultra < goal) {
      state.ultra = Math.min(goal, state.ultra + delta / GROW_SECONDS);
    } else if (state.ultra > goal) {
      state.ultra = Math.max(goal, state.ultra - delta / RETRACT_SECONDS);
    }
    state.growing = ultraOn;

    if (state.lit !== (goal === 1)) {
      state.lit = goal === 1;
      if (!state.lit) stopGlow();
      setLit(state.lit);
    }

    const thumb = thumbRef.current;
    if (thumb && width) {
      const offset = (clamp(state.position, 0, last) / last - thumbOrigin) * (width - THUMB_WIDTH);
      thumb.style.transform = `translate3d(${offset.toFixed(2)}px,0,0)`;
    }

    const palette = colors.current;
    const trail = palette ? trailColors(palette) : null;
    const dotsSurface = dots.current;
    if (trail && dotsSurface) {
      drawTrail(dotsSurface.context, track.current, trail, state, thumbX, now, reduced);
    }
    const effectsSurface = effects.current;
    const sparksLive =
      trail && effectsSurface
        ? drawEffects(effectsSurface, track.current, trail, state, thumbX, now, delta)
        : false;

    const bursting = sparksLive || (state.burstStart > 0 && now - state.burstStart < 1300);
    const settled =
      !state.dragging &&
      Math.abs(state.position - state.target) < 0.0005 &&
      Math.abs(state.velocity) < 0.001 &&
      state.ultra === goal;
    const ambient = !reduced && state.ultra > 0;
    return !settled || ambient || bursting;
  });

  usePalette(panelRef, colors, SLIDER_COLORS, () => loop.kick());
  useCanvas(dotsRef, dots, (surface) => {
    track.current = {
      width: surface.width,
      height: surface.height,
      dots: buildLattice(surface.width, surface.height),
    };
    measureCaption();
    loop.kick();
  });
  useCanvas(effectsRef, effects, () => loop.kick());

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs controlled prop changes into imperative spring animation state
  React.useEffect(() => {
    const state = getMotion();
    if (state.dragging || state.index === committedIndex) return;
    state.index = committedIndex;
    state.target = committedIndex;
    if (prefersReducedMotion()) {
      state.position = committedIndex;
      state.velocity = 0;
    }
    loop.kick();
  }, [committedIndex, getMotion, loop]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts and cancels imperative Web Animations API thumb glow
  React.useEffect(() => {
    if (!lit || reducedMotion) return;
    if (!glow.current) startGlow(0);
    return stopGlow;
  }, [lit, reducedMotion, startGlow, stopGlow]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restarts canvas animation loop when reduced-motion preference toggles
  React.useEffect(() => {
    if (reducedMotion) stopGlow();
    loop.kick();
  }, [reducedMotion, loop, stopGlow]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures rendered caption DOM width for clamping
  React.useLayoutEffect(() => {
    measureCaption();
  }, [measureCaption]);

  function dragTo(trackElement: HTMLElement, clientX: number, first: boolean) {
    const state = getMotion();
    const position = positionOnTrack(trackElement, clientX, last);
    if (first && !prefersReducedMotion()) {
      state.target = position;
      state.grabGlide = true;
    } else {
      state.grabGlide = false;
      state.position = position;
      state.velocity = 0;
    }
    const nearest = clamp(Math.round(position), 0, last);
    if (nearest !== state.lastInput) {
      state.lastInput = nearest;
      state.index = nearest;
      setLiveIndex(nearest);
    }
    loop.kick();
  }

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || disabled) return;
    event.preventDefault();
    const trackElement = event.currentTarget;
    trackElement.focus({ preventScroll: true });
    trackElement.setPointerCapture(event.pointerId);
    const state = getMotion();
    state.dragging = true;
    state.lastInput = state.index;
    setLiveIndex(state.index);
    dragTo(trackElement, event.clientX, true);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (getMotion().dragging) {
      dragTo(event.currentTarget, event.clientX, false);
    }
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const state = getMotion();
    if (!state.dragging) return;
    const glide = state.grabGlide;
    state.dragging = false;
    state.grabGlide = false;
    const trackElement = event.currentTarget;
    if (trackElement.hasPointerCapture(event.pointerId)) {
      trackElement.releasePointerCapture(event.pointerId);
    }
    const index = clamp(Math.round(glide ? state.target : state.position), 0, last);
    state.index = index;
    state.target = index;
    setLiveIndex(null);
    onSelectIndex(index);
    loop.kick();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    const next = keyTarget(event.key, committedIndex, last);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    const clamped = clamp(next, 0, last);
    if (clamped !== committedIndex) {
      onSelectIndex(clamped);
    }
  }

  const helpNote =
    lockedNote ??
    currentStop?.description ??
    "Higher effort thinks longer before answering. The highest stop unlocks maximum reasoning.";

  const stopOffset = (index: number) =>
    `calc(${TRACK_PAD}px + (100% - ${TRACK_PAD * 2}px) * ${index / last})`;

  return (
    <div data-fork-effort="root" data-disabled={disabled ? "" : undefined}>
      <div ref={panelRef} data-fork-effort="panel">
        <div data-fork-effort="header">
          <span className="text-muted-foreground">{label}</span>
          <LevelName
            ref={levelRef}
            index={shownIndex}
            isMax={stops.length > 1 && shownIndex === last}
            text={currentStop?.label ?? ""}
            reducedMotion={reducedMotion}
          />
          <button
            type="button"
            aria-label="About effort"
            aria-expanded={noteOpen}
            aria-controls={noteId}
            disabled={disabled}
            onClick={() => setNoteOpen((open) => !open)}
            data-fork-effort="help"
          >
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.3}
              strokeLinecap="round"
              aria-hidden="true"
              className="size-3.5"
            >
              <circle cx="8" cy="8" r="6.4" />
              <path d="M6.3 6.2a1.8 1.8 0 0 1 3.5.5c0 1.2-1.8 1.5-1.8 2.6" />
              <circle cx="8" cy="11.4" r=".5" fill="currentColor" stroke="none" />
            </svg>
          </button>
        </div>

        <p id={noteId} hidden={!noteOpen} data-fork-effort="note">
          {helpNote}
        </p>

        <div aria-hidden="true" data-fork-effort="endpoints">
          <span>Faster</span>
          <span>Smarter</span>
        </div>

        <div
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={shownIndex}
          aria-valuetext={currentStop?.label}
          aria-disabled={disabled || undefined}
          data-effort-row=""
          data-fork-effort="track"
          data-dragging={dragging ? "" : undefined}
          data-ultra={lit ? "" : undefined}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
        >
          <canvas ref={dotsRef} aria-hidden="true" data-fork-effort="dots" />
          <div data-fork-effort="ticks">
            {stops.map((stop, i) => (
              <div
                key={stop.id}
                data-fork-effort="tick"
                data-recommended={i === recommendedIndex ? "" : undefined}
                style={{ left: stopOffset(i) }}
              />
            ))}
          </div>
          <canvas ref={effectsRef} aria-hidden="true" data-fork-effort="effects" />
          <div
            ref={thumbRef}
            data-fork-effort="thumb"
            style={{ left: `calc((100% - ${THUMB_WIDTH}px) * ${thumbOrigin})` }}
          >
            <div ref={flashRef} data-fork-effort="flash" />
            {RING_TIMINGS.map((timing, i) => (
              <div
                key={timing.duration}
                ref={(node) => {
                  ringRefs.current[i] = node;
                }}
                data-fork-effort="ring"
              />
            ))}
            <div ref={knobRef} data-fork-effort="knob" />
          </div>
        </div>

        <div aria-hidden="true" data-fork-effort="caption-row">
          <span
            ref={captionRef}
            data-fork-effort="caption"
            style={{
              left: `clamp(${captionHalfWidth}px, ${stopOffset(recommendedIndex)}, calc(100% - ${captionHalfWidth}px))`,
            }}
          >
            Recommended
          </span>
        </div>
      </div>
    </div>
  );
}

interface WordMotion {
  direction: number;
  animate: boolean;
}

interface LevelWord {
  key: number;
  text: string;
  ultra: boolean;
  enter: WordMotion;
  exit: WordMotion | null;
}

const STILL: WordMotion = { direction: 1, animate: false };

function LevelName({
  index,
  isMax,
  text,
  reducedMotion,
  ref,
}: {
  index: number;
  isMax: boolean;
  text: string;
  reducedMotion: boolean;
  ref: React.Ref<HTMLSpanElement>;
}) {
  const [state, setState] = React.useState<{
    index: number;
    text: string;
    words: LevelWord[];
  }>(() => ({
    index,
    text,
    words: [{ key: 0, text, ultra: isMax, enter: STILL, exit: null }],
  }));

  if (state.text !== text) {
    const current = state.words[state.words.length - 1]!;
    const change: WordMotion = {
      direction: index > state.index ? 1 : -1,
      animate: index !== state.index && !reducedMotion,
    };
    const next: LevelWord = {
      key: current.key + 1,
      text,
      ultra: isMax,
      enter: change,
      exit: null,
    };
    const words = change.animate
      ? [...state.words.slice(-2, -1), { ...current, exit: change }, next]
      : [next];
    setState({ index, text, words });
  }

  const removeWord = (key: number) => {
    setState((value) => ({
      ...value,
      words: value.words.filter((word) => word.key !== key),
    }));
  };

  return (
    <span ref={ref} aria-hidden="true" data-fork-effort="level">
      {state.words.map((word) => (
        <LevelNameWord
          key={word.key}
          word={word}
          reducedMotion={reducedMotion}
          onExited={removeWord}
        />
      ))}
    </span>
  );
}

function LevelNameWord({
  word,
  reducedMotion,
  onExited,
}: {
  word: LevelWord;
  reducedMotion: boolean;
  onExited: (key: number) => void;
}) {
  const node = React.useRef<HTMLSpanElement>(null);
  const { key, ultra, enter, exit } = word;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- runs imperative Web Animations API roll-in animation on mount
  React.useLayoutEffect(() => {
    const element = node.current;
    if (!element || !enter.animate || typeof element.animate !== "function") return;
    const animation = ultra
      ? element.animate(ULTRA_ENTER_KEYFRAMES, {
          duration: 220,
          easing: "cubic-bezier(.2,.8,.2,1)",
        })
      : element.animate(rollInKeyframes(enter.direction), ROLL_TIMING);
    return () => animation.cancel();
  }, [enter, ultra]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- runs imperative Web Animations API roll-out animation before unmount
  React.useLayoutEffect(() => {
    if (!exit) return;
    const element = node.current;
    if (!element || typeof element.animate !== "function") {
      onExited(key);
      return;
    }
    const animation = ultra
      ? element.animate(ULTRA_EXIT_KEYFRAMES, {
          duration: 200,
          easing: "ease-out",
          fill: "forwards",
        })
      : element.animate(rollOutKeyframes(exit.direction), {
          ...ROLL_TIMING,
          fill: "forwards",
        });
    animation.onfinish = () => onExited(key);
    return () => {
      animation.onfinish = null;
      animation.cancel();
    };
  }, [exit, ultra, key, onExited]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives imperative Web Animations API shimmer on max-level word
  React.useEffect(() => {
    const element = node.current;
    if (!ultra || reducedMotion || !element || typeof element.animate !== "function") return;
    const animation = element.animate(SHIMMER_KEYFRAMES, {
      duration: 2600,
      iterations: Infinity,
    });
    return () => animation.cancel();
  }, [ultra, reducedMotion]);

  return (
    <span ref={node} data-fork-effort="word" data-ultra={ultra ? "" : undefined}>
      {word.text}
    </span>
  );
}

const THUMB_WIDTH = 16;
const TRACK_PAD = THUMB_WIDTH / 2;
const DOT_PITCH = 3.5;
const DOT_SIZE = 1.5;
const TRAIL_LENGTH = 0.75;
const GROW_SECONDS = 0.6;
const RETRACT_SECONDS = 0.35;
const FX_X = 32;
const FX_Y = 40;

const SLIDER_COLORS = {
  accent: ["--lumesec", "#6219f3"],
  glint: ["--lumesec-glint", "#c9bdff"],
  muted: ["--muted-foreground", "#71717b"],
  card: ["--card", "#ffffff"],
} as const satisfies Record<string, ColorToken>;

const KNOB_DROP = "0 1px 2px rgba(0,0,0,.28)";
const accentMix = (percent: number) =>
  `color-mix(in srgb, var(--lumesec) ${percent}%, transparent)`;

const GLOW_KEYFRAMES: Keyframe[] = [
  {
    boxShadow: `${KNOB_DROP}, 0 0 0 1px ${accentMix(55)}, 0 0 10px 1px ${accentMix(40)}`,
    easing: "ease-in-out",
  },
  {
    boxShadow: `${KNOB_DROP}, 0 0 0 1px ${accentMix(75)}, 0 0 18px 4px ${accentMix(60)}`,
    easing: "ease-in-out",
    offset: 0.5,
  },
  {
    boxShadow: `${KNOB_DROP}, 0 0 0 1px ${accentMix(55)}, 0 0 10px 1px ${accentMix(40)}`,
  },
];

const POP_EASING = "cubic-bezier(.2,1.5,.4,1)";
const POP_KEYFRAMES: Keyframe[] = [
  { transform: "scale(.82)", easing: POP_EASING },
  { transform: "scale(1.28, 1.16)", easing: POP_EASING, offset: 0.4 },
  { transform: "scale(1)" },
];

const RING_TIMINGS = [
  { duration: 900, delay: 80 },
  { duration: 1050, delay: 180 },
  { duration: 750, delay: 0 },
];
const RING_KEYFRAMES: Keyframe[] = [
  { opacity: 1, transform: "scale(1)" },
  { opacity: 0, transform: "scale(4.2, 2.8)" },
];
const FLASH_KEYFRAMES: Keyframe[] = [
  { opacity: 1, transform: "scale(.3)" },
  { opacity: 0, transform: "scale(1.9)" },
];
const PANEL_KEYFRAMES: Keyframe[] = [
  {
    borderColor: "var(--lumesec)",
    boxShadow: `0 0 0 1px ${accentMix(50)}, 0 0 28px 2px ${accentMix(30)}`,
  },
  {
    borderColor: "transparent",
    boxShadow: "0 0 0 0 transparent, 0 0 0 0 transparent",
  },
];
const LEVEL_POP_KEYFRAMES: Keyframe[] = [
  { transform: "scale(.75)", opacity: 0, filter: "blur(3px)" },
  {
    transform: "scale(1.16)",
    opacity: 1,
    filter: "blur(0) brightness(1.7)",
    offset: 0.45,
  },
  { transform: "scale(1)", opacity: 1, filter: "blur(0) brightness(1)" },
];
const SHIMMER_KEYFRAMES: Keyframe[] = [
  { backgroundPosition: "100% 0", easing: "cubic-bezier(.45,0,.25,1)" },
  { backgroundPosition: "0% 0", offset: 0.7 },
  { backgroundPosition: "0% 0" },
];
const ULTRA_ENTER_KEYFRAMES: Keyframe[] = [
  { opacity: 0, transform: "scale(.8)", filter: "blur(3px)" },
  { opacity: 1, transform: "scale(1)", filter: "blur(0)" },
];
const ULTRA_EXIT_KEYFRAMES: Keyframe[] = [
  { opacity: 1, transform: "scale(1)", filter: "blur(0)" },
  { opacity: 0, transform: "scale(.85)", filter: "blur(3px)" },
];

const rollInKeyframes = (direction: number): Keyframe[] => [
  {
    opacity: 0,
    transform: `rotateX(${-direction * 88}deg)`,
    filter: "blur(1.2px)",
    offset: 0,
  },
  { opacity: 1, filter: "blur(0)", offset: 0.55 },
  { opacity: 1, transform: "rotateX(0deg)", filter: "blur(0)", offset: 1 },
];

const rollOutKeyframes = (direction: number): Keyframe[] => [
  { opacity: 1, transform: "rotateX(0deg)", filter: "blur(0)", offset: 0 },
  { opacity: 0.35, offset: 0.45 },
  {
    opacity: 0,
    transform: `rotateX(${direction * 88}deg)`,
    filter: "blur(1.2px)",
    offset: 1,
  },
];

interface Dot {
  x: number;
  y: number;
  density: number;
  jitter: number;
  phase: number;
  speed: number;
}

interface TrackLayout {
  width: number;
  height: number;
  dots: Dot[];
}

interface TrailSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  mix: number;
}

interface TrailColors {
  dot: RGB;
  accent: RGB;
  glint: RGB;
}

interface SliderMotion {
  position: number;
  velocity: number;
  target: number;
  index: number;
  ultra: number;
  ultraLive: boolean;
  growing: boolean;
  burstStart: number;
  dragging: boolean;
  grabGlide: boolean;
  lastInput: number;
  lit: boolean;
  sparks: TrailSpark[];
  fxDirty: boolean;
}

function createMotion(index: number, last: number): SliderMotion {
  const atMax = last > 0 && index === last;
  return {
    position: index,
    velocity: 0,
    target: index,
    index,
    ultra: atMax ? 1 : 0,
    ultraLive: atMax,
    growing: atMax,
    burstStart: -1,
    dragging: false,
    grabGlide: false,
    lastInput: index,
    lit: atMax,
    sparks: [],
    fxDirty: false,
  };
}

function keyTarget(key: string, index: number, last: number): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return index + 1;
    case "ArrowLeft":
    case "ArrowDown":
      return index - 1;
    case "Home":
    case "PageDown":
      return 0;
    case "End":
    case "PageUp":
      return last;
    default:
      return null;
  }
}

const xFor = (position: number, width: number, last: number) =>
  TRACK_PAD + (position / last) * (width - 2 * TRACK_PAD);

function positionOnTrack(trackElement: HTMLElement, clientX: number, last: number) {
  const rect = trackElement.getBoundingClientRect();
  return clamp((clientX - rect.left - TRACK_PAD) / (rect.width - 2 * TRACK_PAD), 0, 1) * last;
}

const trailColors = (palette: Palette<keyof typeof SLIDER_COLORS>): TrailColors => ({
  dot: mixRgb(palette.muted, palette.card, 1 / 3),
  accent: palette.accent,
  glint: palette.glint,
});

function buildLattice(width: number, height: number): Dot[] {
  const columns = Math.floor((width - 4) / DOT_PITCH);
  const rows = Math.floor((height - 4) / DOT_PITCH);
  const left = (width - (columns - 1) * DOT_PITCH) / 2;
  const top = (height - (rows - 1) * DOT_PITCH) / 2;
  const dots: Dot[] = [];
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const seed = column * 31 + row * 7 + 1;
      dots.push({
        x: left + column * DOT_PITCH,
        y: top + row * DOT_PITCH,
        density: hash(seed),
        jitter: hash(seed + 1.13),
        phase: hash(seed + 0.37) * TAU,
        speed: 2 + hash(seed + 0.71) * 5,
      });
    }
  }
  return dots;
}

function arrivalSparks(x: number, y: number): TrailSpark[] {
  return Array.from({ length: 110 }, (_, i) => {
    const alongTrail = i < 78;
    const angle = alongTrail ? Math.PI + (Math.random() - 0.5) * 1.3 : Math.random() * TAU;
    const speed = alongTrail ? 160 + Math.random() * 520 : 70 + Math.random() * 230;
    return {
      x: x + (Math.random() - 0.5) * 6,
      y: y + (Math.random() - 0.5) * 14,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * (alongTrail ? 0.75 : 1),
      age: 0,
      life: 0.45 + Math.random() * 0.75,
      size: Math.random() < 0.25 ? 2.5 : 1.5,
      mix: Math.random(),
    };
  });
}

function drawTrail(
  context: CanvasRenderingContext2D,
  track: TrackLayout,
  colors: TrailColors,
  state: SliderMotion,
  thumbX: number,
  now: number,
  reduced: boolean,
) {
  const { width, height } = track;
  if (!width) return;
  context.clearRect(0, 0, width, height);
  if (state.ultra <= 0) return;

  const growth = state.growing ? easeOutCubic(state.ultra) : state.ultra;
  const { dot, accent, glint } = colors;
  const t = now / 1000;
  const start = thumbX - THUMB_WIDTH / 2;
  const length = width * TRAIL_LENGTH;

  const bloom = context.createLinearGradient(start, 0, start - length, 0);
  bloom.addColorStop(0, rgba(accent, 0.26 * smoothstep(0, 0.35, growth)));
  bloom.addColorStop(1, rgba(accent, 0));
  context.fillStyle = bloom;
  context.fillRect(Math.max(0, start - length), 0, Math.min(length, start), height);

  const pulses = reduced ? [] : [(t * 0.48) % 1.3, (t * 0.48 + 0.62) % 1.3];
  const pulseStrength = reduced ? 0 : smoothstep(0.55, 1, growth);
  const flashWindow = state.growing && !reduced ? 1 - smoothstep(0.9, 1, growth) : 0;
  const since = now - state.burstStart;
  const burstGlow = state.burstStart > 0 && since < 1500 && !reduced ? Math.exp(-since / 280) : 0;

  for (const d of track.dots) {
    const n = (start - d.x) / length;
    if (n < 0 || n > 1) continue;

    const threshold = n * 0.82 + d.jitter * 0.18;
    const appear = clamp((growth - threshold) / 0.07, 0, 1);
    if (appear <= 0) continue;

    let pulse = 0;
    for (const p of pulses) {
      const distance = n - p;
      pulse += Math.exp(-(distance * distance) / (2 * 0.045 * 0.045));
    }
    pulse = Math.min(1, pulse) * pulseStrength * (1 - n * 0.35);

    const density = 0.9 - 0.8 * Math.pow(n, 0.85) + pulse * 0.25 + burstGlow * 0.75;
    if (d.density > density) continue;

    let alpha = 0.95 - 0.68 * n;
    let tint = 1 - smoothstep(0.2, 1, n) * 0.85;
    let white = 0;

    if (flashWindow > 0) {
      const flash = Math.exp(-(growth - threshold) / 0.05) * flashWindow;
      alpha += flash * 0.5;
      white += flash * 0.7;
    }
    if (!reduced) alpha *= 0.66 + 0.34 * Math.sin(t * d.speed + d.phase);
    alpha += pulse * 0.6 + burstGlow * 0.7;
    white += pulse * 0.55 + burstGlow * 0.55;
    alpha *= appear * (1 - smoothstep(0.82, 1, n) * 0.6);

    alpha = clamp(alpha, 0, 1);
    if (alpha < 0.02) continue;
    tint = clamp(tint, 0, 1);
    white = clamp(white, 0, 1);

    const red = (dot[0] + (accent[0] - dot[0]) * tint) * (1 - white) + glint[0] * white;
    const green = (dot[1] + (accent[1] - dot[1]) * tint) * (1 - white) + glint[1] * white;
    const blue = (dot[2] + (accent[2] - dot[2]) * tint) * (1 - white) + glint[2] * white;
    context.globalAlpha = alpha;
    context.fillStyle = `rgb(${red | 0},${green | 0},${blue | 0})`;
    context.fillRect(d.x - DOT_SIZE / 2, d.y - DOT_SIZE / 2, DOT_SIZE, DOT_SIZE);
  }
  context.globalAlpha = 1;
}

function drawEffects(
  surface: CanvasSurface,
  track: TrackLayout,
  colors: TrailColors,
  state: SliderMotion,
  thumbX: number,
  now: number,
  delta: number,
): boolean {
  const { context, width, height } = surface;
  const since = now - state.burstStart;
  const shock = state.burstStart > 0 && since < 420;
  if (!state.sparks.length && !shock) {
    if (state.fxDirty) {
      context.clearRect(0, 0, width, height);
      state.fxDirty = false;
    }
    return false;
  }
  state.fxDirty = true;
  const { accent, glint } = colors;
  context.clearRect(0, 0, width, height);
  const cx = thumbX + FX_X;
  const cy = track.height / 2 + FX_Y;

  if (shock) {
    const k = since / 420;
    const reach = easeOutCubic(k * 1.6) * track.width * 0.9;
    const alpha = 0.55 * (1 - k);
    const beam = context.createLinearGradient(cx, 0, cx - reach, 0);
    beam.addColorStop(0, rgba(glint, alpha));
    beam.addColorStop(0.25, rgba(accent, alpha * 0.8));
    beam.addColorStop(1, rgba(accent, 0));
    context.fillStyle = beam;
    const thickness = 3 + 8 * (1 - k);
    context.fillRect(cx - reach, cy - thickness / 2, reach, thickness);
  }

  const drag = Math.exp(-delta * 3.4);
  const alive: TrailSpark[] = [];
  for (const spark of state.sparks) {
    spark.age += delta;
    if (spark.age >= spark.life) continue;
    spark.vx *= drag;
    spark.vy *= drag;
    spark.x += spark.vx * delta;
    spark.y += spark.vy * delta;
    const life = 1 - spark.age / spark.life;
    const hot = Math.max(0, 1 - spark.age / 0.12);
    const color = mixRgb(accent, glint, Math.min(1, spark.mix * 0.6 + hot));
    context.globalAlpha = Math.pow(life, 1.3);
    context.fillStyle = `rgb(${color[0] | 0},${color[1] | 0},${color[2] | 0})`;
    context.fillRect(
      Math.round(spark.x * 2) / 2,
      Math.round(spark.y * 2) / 2,
      spark.size,
      spark.size,
    );
    alive.push(spark);
  }
  context.globalAlpha = 1;
  state.sparks = alive;
  return alive.length > 0 || shock;
}
