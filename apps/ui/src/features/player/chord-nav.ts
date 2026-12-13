import type { Harmony } from "@segno/api-client";
import { type BeatGrid, barTime } from "./beat-grid";

/** A chord from the song's harmonic analysis positioned onto the video's beat grid. */
export interface ChordPoint {
  readonly time: number;
  readonly sectionIndex: number;
  readonly bar: number;
  readonly beat: number;
  readonly symbol: string;
  readonly numeral: string | null;
}

const SAME_TIME = 0.01;
const PLAYING_GRACE = 0.25;

/** Time of a (possibly fractional) beat in `bar`, e.g. beat 2.5 = halfway between beats 2 and 3. */
export function barBeatTime(grid: BeatGrid, bar: number, beat = 1): number {
  const whole = Math.floor(beat);
  const fraction = beat - whole;
  const start = barTime(grid, bar, whole);
  if (fraction <= 0) return start;
  const next = barTime(grid, bar, whole + 1);
  return start + fraction * (next - start);
}

/**
 * Maps every chord of `harmony` onto `grid` in time order. Sections whose bars restart (e.g. a
 * fugue after a prelude) keep their bar numbers offset continuously after the previous section.
 */
export function chordPoints(harmony: Harmony | null, grid: BeatGrid | null): ChordPoint[] {
  if (!harmony || !grid) return [];
  const points: ChordPoint[] = [];
  let barOffset = 0;
  let lastEndBar = 0;

  harmony.sections.forEach((section, sectionIndex) => {
    if (sectionIndex > 0 && section.first_bar <= lastEndBar) {
      barOffset = lastEndBar;
    }
    const localOffset = barOffset;
    lastEndBar = Math.max(lastEndBar, localOffset + section.last_bar);

    for (const chord of section.chords) {
      const beat = chord.beat ?? 1;
      const time = barBeatTime(grid, localOffset + chord.bar, beat);
      points.push({
        time,
        sectionIndex,
        bar: chord.bar,
        beat,
        symbol: chord.symbol,
        numeral: chord.numeral ?? null,
      });
    }
  });

  points.sort((a, b) => a.time - b.time);
  return points;
}

/** The chord sounding at `time`, or `null` before the first chord. */
export function chordAt(points: readonly ChordPoint[], time: number): ChordPoint | null {
  if (points.length === 0) return null;
  let match: ChordPoint | null = null;
  for (const point of points) {
    if (point.time <= time + SAME_TIME) match = point;
    else break;
  }
  return match;
}

/** Time of the next chord change strictly after `time`, or `undefined` at the end. */
export function nextChordTime(points: readonly ChordPoint[], time: number): number | undefined {
  return points.find((point) => point.time > time + SAME_TIME)?.time;
}

/** Time of the previous chord change before `time`, or `undefined` before the first. */
export function previousChordTime(
  points: readonly ChordPoint[],
  time: number,
  playing = false,
): number | undefined {
  const limit = time - (playing ? PLAYING_GRACE : SAME_TIME);
  for (let i = points.length - 1; i >= 0; i -= 1) {
    const point = points[i];
    if (point && point.time < limit) return point.time;
  }
  return undefined;
}
