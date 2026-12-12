/**
 * How a chord sounds on the piano when the app plays it out of context (a chord of an analysis,
 * a progression): its bass low, the rest close together around middle C.
 */

import type { TimedNote } from "./note-player";
import { type Chord, pitchClass } from "./theory";

/** The bass goes between E2 and D♯3. */
const LOWEST_BASS = 40;
/** The other notes go between F3 and E4, in close position. */
const LOWEST_UPPER = 53;

/** The keys to strike for a chord, low to high: its bass, then each of its notes once. */
export function voiced(chord: Chord): number[] {
  const bass = LOWEST_BASS + ((pitchClass(chord.bass) - LOWEST_BASS + 120) % 12);
  const upper = new Set(
    chord.pitches.map((pitch) => LOWEST_UPPER + ((pitchClass(pitch) - LOWEST_UPPER + 120) % 12)),
  );
  return [bass, ...[...upper].sort((a, b) => a - b)];
}

/** A chord to play and how long it lasts, in beats. */
export interface Timed {
  readonly chord: Chord;
  readonly beats: number;
}

/** Chords one after another, each step lit while it sounds. */
export function progressionNotes(chords: readonly Timed[], velocity = 64): TimedNote[] {
  const notes: TimedNote[] = [];
  let start = 0;
  for (const [step, { chord, beats }] of chords.entries()) {
    for (const midi of voiced(chord)) notes.push({ midi, start, beats, velocity, step });
    start += beats;
  }
  return notes;
}
