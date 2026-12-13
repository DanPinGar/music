import { firstAtOrAfter, nextAttack, previousAttack } from "./attacks";
import {
  type BeatGrid,
  beatPosition,
  beatTime,
  nextBar,
  nextBeat,
  previousBar,
  previousBeat,
} from "./beat-grid";
import type { StepUnit } from "./session";
import type { Bounds } from "./trim";

/** Without a beat grid, a pre-roll beat lasts half a second (120 bpm). */
const DEFAULT_BEAT_SECONDS = 0.5;
/** Fine fallback nudge step (seconds) when no grid or nearby attack applies. */
const FALLBACK_NUDGE_SECONDS = 0.1;

/** The stretch played over and over (A-B). */
export interface Loop {
  readonly start: number;
  readonly end: number;
  readonly enabled: boolean;
}

/** Speeds the loop up on every repetition: `from`, then `step` more each time, up to `to`. */
export interface SpeedTrainer {
  readonly from: number;
  readonly step: number;
  readonly to: number;
}

export const DEFAULT_TRAINER: SpeedTrainer = { from: 0.6, step: 0.05, to: 1 };
/** A loop is at least this long. */
export const MIN_LOOP_SECONDS = 0.1;

/**
 * The loop after setting its start (A) at `time`. Without a valid end yet, it gets one
 * `length` later, ready for B to adjust.
 */
export function withStart(loop: Loop | null, time: number, length: number, duration: number): Loop {
  const end =
    loop && loop.end > time + MIN_LOOP_SECONDS ? loop.end : Math.min(duration, time + length);
  return { start: time, end: Math.max(end, time + MIN_LOOP_SECONDS), enabled: true };
}

/** The loop after setting its end (B) at `time`; without a valid start, one `length` earlier. */
export function withEnd(loop: Loop | null, time: number, length: number): Loop {
  const start =
    loop && loop.start < time - MIN_LOOP_SECONDS ? loop.start : Math.max(0, time - length);
  return { start: Math.min(start, time - MIN_LOOP_SECONDS), end: time, enabled: true };
}

/**
 * Whether playback must wrap round to the loop start: it was inside the loop (or its
 * pre-roll) and has reached the end. Playing on from outside the loop is never stopped.
 */
export function mustWrap(loop: Loop, previous: number, time: number, preRoll: number): boolean {
  if (!loop.enabled) return false;
  const wasInside = previous >= loop.start - preRoll - 0.05 && previous < loop.end;
  return wasInside && time >= loop.end;
}

/** The speed for repetition number `repetition` (0 is the first pass). */
export function trainerSpeed(trainer: SpeedTrainer, repetition: number): number {
  return Math.round(Math.min(trainer.to, trainer.from + trainer.step * repetition) * 100) / 100;
}

/**
 * `time` moved onto the nearest of `candidates` (in order) within `radius` seconds, or left
 * where it is.
 */
export function snapTo(time: number, candidates: readonly number[], radius: number): number {
  const after = firstAtOrAfter(candidates, time);
  let best = time;
  let distance = radius;
  for (const candidate of [candidates[after - 1], candidates[after]]) {
    if (candidate !== undefined && Math.abs(candidate - time) <= distance) {
      best = candidate;
      distance = Math.abs(candidate - time);
    }
  }
  return best;
}

/**
 * Seconds of pre-roll before `target`: whole beats of the grid, or of 120 bpm without one.
 */
export function preRollDuration(
  target: number,
  preRollBeats: number,
  grid: BeatGrid | null,
): number {
  if (preRollBeats <= 0) return 0;
  if (!grid) return preRollBeats * DEFAULT_BEAT_SECONDS;
  const beat = Math.round(beatPosition(grid, target));
  return Math.max(0, target - beatTime(grid, beat - preRollBeats));
}

/** Target time shifted earlier by `preRollBeats`, clamped to `boundsStart`. */
export function preRollStart(
  target: number,
  preRollBeats: number,
  grid: BeatGrid | null,
  boundsStart: number,
): number {
  return Math.max(boundsStart, target - preRollDuration(target, preRollBeats, grid));
}

export interface NudgeOptions {
  readonly stepUnit: StepUnit;
  readonly grid: BeatGrid | null;
  readonly attacks: readonly number[] | null;
  readonly fps: number;
  readonly bounds: Bounds;
}

/**
 * Moves a loop edge (`start` or `end`) earlier (`-1`) or later (`+1`) by the active musical
 * step: beat or bar when a grid is set, otherwise the next/previous attack within 2 s or a
 * frame/fine step. Always keeps the loop inside `bounds` and at least `MIN_LOOP_SECONDS` long.
 */
export function nudgeLoop(
  loop: Loop,
  edge: "start" | "end",
  direction: 1 | -1,
  { stepUnit, grid, attacks, fps, bounds }: NudgeOptions,
): Loop {
  const current = loop[edge];
  let moved: number;
  if (grid && stepUnit === "beat") {
    moved = direction > 0 ? nextBeat(grid, current) : previousBeat(grid, current, false);
  } else if (grid && stepUnit === "bar") {
    moved = direction > 0 ? nextBar(grid, current) : previousBar(grid, current, false);
  } else if (attacks && attacks.length > 0) {
    const candidate =
      direction > 0 ? nextAttack(attacks, current) : previousAttack(attacks, current, false);
    if (candidate !== undefined && Math.abs(candidate - current) <= 2) {
      moved = candidate;
    } else {
      moved = current + direction * FALLBACK_NUDGE_SECONDS;
    }
  } else {
    const step = fps > 0 ? Math.max(1 / fps, FALLBACK_NUDGE_SECONDS) : FALLBACK_NUDGE_SECONDS;
    moved = current + direction * step;
  }

  const clamped = Math.min(Math.max(moved, bounds.start), bounds.end);
  if (edge === "start") {
    return { ...loop, start: Math.min(clamped, loop.end - MIN_LOOP_SECONDS) };
  }
  return { ...loop, end: Math.max(clamped, loop.start + MIN_LOOP_SECONDS) };
}
