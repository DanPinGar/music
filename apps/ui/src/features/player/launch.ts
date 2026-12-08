import { type BeatGrid, beatPosition, beatTime } from "./beat-grid";

/**
 * How jumps to markers line up with the music while playing, as Ableton Live's launch
 * quantization: the jump waits for the next beat, bar or phrase, so playback lands on the
 * marker in time. Without a beat grid, or with `none`, jumps happen at once.
 */
export type Quantize = "none" | "4bars" | "2bars" | "bar" | "beat";
export const QUANTIZES: readonly Quantize[] = ["none", "4bars", "2bars", "bar", "beat"];
/** Ableton Live's default: a bar. */
export const DEFAULT_QUANTIZE: Quantize = "bar";

/** A jump waiting for its moment: at `at` (seconds of music), playback goes to `to`. */
export interface PendingLaunch {
  readonly at: number;
  readonly to: number;
}

const SAME_TIME = 0.001;

export function isQuantize(value: unknown): value is Quantize {
  return QUANTIZES.includes(value as Quantize);
}

/** Beats between two moments a jump may happen at, or `null` for at once. */
function unitBeats(grid: BeatGrid, quantize: Quantize): number | null {
  switch (quantize) {
    case "none":
      return null;
    case "beat":
      return 1;
    case "bar":
      return grid.beatsPerBar;
    case "2bars":
      return 2 * grid.beatsPerBar;
    case "4bars":
      return 4 * grid.beatsPerBar;
  }
}

/**
 * When a jump asked for at `time` happens: the next beat, bar or phrase (counted from bar 1)
 * after it, or `null` for at once.
 */
export function launchTime(grid: BeatGrid | null, time: number, quantize: Quantize): number | null {
  const unit = grid && unitBeats(grid, quantize);
  if (!grid || !unit) return null;
  const relative = beatPosition(grid, time + SAME_TIME) - grid.downbeat;
  const index = Math.floor(relative / unit + 1e-9) + 1;
  return beatTime(grid, grid.downbeat + index * unit);
}

/** Where a marker set at `time` while playing goes: the nearest beat, bar or phrase. */
export function quantizedTime(grid: BeatGrid | null, time: number, quantize: Quantize): number {
  const unit = grid && unitBeats(grid, quantize);
  if (!grid || !unit) return time;
  const relative = beatPosition(grid, time) - grid.downbeat;
  return beatTime(grid, grid.downbeat + Math.round(relative / unit) * unit);
}
