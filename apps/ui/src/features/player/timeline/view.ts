import type { Bounds } from "../trim";

/** The stretch of the song the detail timeline shows, in seconds. */
export interface View {
  readonly start: number;
  readonly span: number;
}

/** How the detail timeline follows playback: page by page, scrolling with it, or not at all. */
export type FollowMode = "page" | "continuous" | "off";
export const FOLLOW_MODES: readonly FollowMode[] = ["page", "continuous", "off"];

/** Half a second: 30 frames of a 60 fps video across the timeline. */
export const MIN_SPAN = 0.5;
export const DEFAULT_SPAN = 10;
/** Paging leaves this share of the old page visible at the left of the new one. */
const PAGE_OVERLAP = 0.05;

/**
 * Keeps the span between `MIN_SPAN` and the song (`bounds`: all of it, or its trim), and the
 * view inside it.
 */
export function clampView(view: View, bounds: Bounds): View {
  const length = bounds.end - bounds.start;
  if (!(length > 0 && Number.isFinite(length))) {
    return { start: bounds.start, span: Math.max(view.span, MIN_SPAN) };
  }
  const span = Math.min(Math.max(view.span, Math.min(MIN_SPAN, length)), length);
  const start = Math.min(Math.max(view.start, bounds.start), bounds.end - span);
  return { start, span };
}

/** The whole song (or its trim). */
export function fitView(bounds: Bounds): View {
  return clampView({ start: bounds.start, span: bounds.end - bounds.start }, bounds);
}

/** Zooms by `factor` (below 1 zooms in) keeping the time `anchor` at the same place. */
export function zoomView(view: View, factor: number, anchor: number, bounds: Bounds): View {
  const span = clampView({ start: bounds.start, span: view.span * factor }, bounds).span;
  const start = anchor - ((anchor - view.start) * span) / view.span;
  return clampView({ start, span }, bounds);
}

export function panView(view: View, seconds: number, bounds: Bounds): View {
  return clampView({ start: view.start + seconds, span: view.span }, bounds);
}

/**
 * The view after playback reached `time`: a new page once the playhead leaves the old one,
 * or centred on it when scrolling continuously.
 */
export function followView(view: View, time: number, mode: FollowMode, bounds: Bounds): View {
  if (mode === "continuous") {
    return clampView({ start: time - view.span / 2, span: view.span }, bounds);
  }
  if (mode === "page" && (time < view.start || time > view.start + view.span)) {
    return clampView({ start: time - view.span * PAGE_OVERLAP, span: view.span }, bounds);
  }
  return view;
}

/** The view after a jump to `time`: jumps always bring the playhead into view. */
export function revealView(view: View, time: number, mode: FollowMode, bounds: Bounds): View {
  return followView(view, time, mode === "off" ? "page" : mode, bounds);
}

export function timeAt(view: View, x: number, width: number): number {
  return view.start + (x / width) * view.span;
}

export function xAt(view: View, time: number, width: number): number {
  return ((time - view.start) / view.span) * width;
}

/** Ruler steps in seconds, each with the number of minor divisions between labels. */
/** Labels show tenths of a second at most, so the finest step is 0.1 s. */
const STEPS: readonly (readonly [number, number])[] = [
  [0.1, 5],
  [0.2, 4],
  [0.5, 5],
  [1, 5],
  [2, 4],
  [5, 5],
  [10, 5],
  [15, 3],
  [30, 6],
  [60, 6],
  [120, 4],
  [300, 5],
  [600, 5],
  [1200, 4],
  [1800, 6],
  [3600, 6],
];
const COARSEST_STEP = [3600, 6] as const;

export interface Ruler {
  /** Seconds between labelled ticks. */
  readonly step: number;
  /** Seconds between minor ticks. */
  readonly minor: number;
  /** The labelled ticks in view, in seconds from `origin` (what their labels say). */
  readonly labels: readonly number[];
}

/**
 * The finest ruler whose labels stay `minSpacing` pixels apart. It counts from `origin` (the
 * trim's start, where the clock reads 0:00); a label's place is `origin + label`.
 */
export function ruler(view: View, width: number, minSpacing: number, origin = 0): Ruler {
  const pixelsPerSecond = width / view.span;
  const [step, divisions] =
    STEPS.find(([candidate]) => candidate * pixelsPerSecond >= minSpacing) ?? COARSEST_STEP;
  const labels: number[] = [];
  const start = view.start - origin;
  const first = Math.ceil(start / step - 1e-9);
  for (let index = first; index * step <= start + view.span + 1e-9; index++) {
    labels.push(roundTo(index * step, step));
  }
  return { step, minor: step / divisions, labels };
}

/** A ruler label: "1:05" for whole seconds, "1:05.5" below. */
export function rulerLabel(time: number, step: number): string {
  const decimals = step >= 1 ? 0 : 1;
  const totalSeconds = Math.floor(time + 1e-9);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  if (decimals === 0) return `${minutes}:${seconds}`;
  const fraction = (time - totalSeconds).toFixed(decimals).slice(1);
  return `${minutes}:${seconds}${fraction}`;
}

function roundTo(value: number, step: number): number {
  const decimals = Math.max(0, -Math.floor(Math.log10(step)) + 1);
  return Number(value.toFixed(decimals));
}
