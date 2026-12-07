import type { Note } from "@segno/api-client";

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const BLACK = new Set([1, 3, 6, 8, 10]);

/** "C4" for 60 (middle C), "A0" for 21. */
export function noteName(pitch: number): string {
  return `${NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
}

export function isBlack(pitch: number): boolean {
  return BLACK.has(pitch % 12);
}

/** Pitches from `low` to `high`, both included. */
export interface PitchRange {
  readonly low: number;
  readonly high: number;
}

/** Shown around the notes, above and below. */
const MARGIN = 2;
/** At least this many pitches: a few notes still sit in a keyboard, not on a ladder. */
const FEWEST = 25;

/**
 * The pitches to show: the notes' lowest to highest with a little room around, at least two
 * octaves, inside the keyboard they were read from (or a piano's 88 keys).
 */
export function pitchRange(
  notes: readonly Note[],
  keys: { readonly lowest: number; readonly highest: number } | null,
): PitchRange {
  const floor = keys?.lowest ?? 21;
  const ceiling = keys?.highest ?? 108;
  if (notes.length === 0) return { low: floor, high: ceiling };
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const note of notes) {
    low = Math.min(low, note.pitch);
    high = Math.max(high, note.pitch);
  }
  low -= MARGIN;
  high += MARGIN;
  const missing = FEWEST - (high - low + 1);
  if (missing > 0) {
    low -= Math.ceil(missing / 2);
    high += Math.floor(missing / 2);
  }
  // Inside the keyboard, keeping the size where it can.
  if (low < floor) [low, high] = [floor, Math.min(ceiling, high + floor - low)];
  if (high > ceiling) [low, high] = [Math.max(floor, low - (high - ceiling)), ceiling];
  return { low, high };
}

/** Notes by onset, for finding fast those in a stretch of time or sounding at a moment. */
export class NoteIndex {
  readonly notes: readonly Note[];
  /** The longest note's length: no note starting earlier than that before a time still sounds. */
  readonly longest: number;

  constructor(notes: readonly Note[]) {
    this.notes = [...notes].sort((a, b) => a.onset - b.onset || a.pitch - b.pitch);
    this.longest = this.notes.reduce(
      (longest, note) => Math.max(longest, note.offset - note.onset),
      0,
    );
  }

  /** The notes sounding at some point between `start` and `end`, by onset. */
  between(start: number, end: number): Note[] {
    const found: Note[] = [];
    for (let index = this.#firstFrom(start - this.longest); index < this.notes.length; index++) {
      const note = this.notes[index];
      if (!note || note.onset > end) break;
      if (note.offset >= start) found.push(note);
    }
    return found;
  }

  /** The notes sounding at `time`. */
  at(time: number): Note[] {
    return this.between(time, time).filter((note) => note.onset <= time && time < note.offset);
  }

  /** The note of `pitch` around `time`, within `slack` seconds of its ends; the nearest. */
  find(pitch: number, time: number, slack = 0): Note | null {
    let best: Note | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const note of this.between(time - slack, time + slack)) {
      if (note.pitch !== pitch) continue;
      const distance =
        time < note.onset ? note.onset - time : time > note.offset ? time - note.offset : 0;
      if (distance <= slack && distance < bestDistance) {
        best = note;
        bestDistance = distance;
      }
    }
    return best;
  }

  /** Index of the first note starting at or after `time`. */
  #firstFrom(time: number): number {
    let low = 0;
    let high = this.notes.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((this.notes[middle]?.onset ?? 0) < time) low = middle + 1;
      else high = middle;
    }
    return low;
  }
}
