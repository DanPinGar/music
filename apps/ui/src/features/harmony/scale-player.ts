import type { TimedNote } from "@/features/music/note-player";
import type { ScaleNote } from "./scales";

export type Hands = "both" | "right" | "left";

/** How loud notes are: a little more on each beat, as Hanon's sixteenths are grouped. */
const BEAT_VELOCITY = 78;
const VELOCITY = 64;
/** Beats the last note is held. */
const LAST_HOLD = 1;
/** Hanon's scales run in sixteenths: four notes a beat. */
const NOTE_BEATS = 0.25;

/**
 * A scale as notes to play, in sixteenths, the left hand an octave under the right; each note
 * is its own step, for the staff to light it.
 */
export function scaleNotes(notes: readonly ScaleNote[], hands: Hands): TimedNote[] {
  return notes.flatMap((note, index) => {
    const last = index === notes.length - 1;
    const timing = {
      start: index * NOTE_BEATS,
      beats: last ? LAST_HOLD : NOTE_BEATS,
      step: index,
    };
    const velocity = index % 4 === 0 ? BEAT_VELOCITY : VELOCITY;
    const played: TimedNote[] = [];
    if (hands !== "left") played.push({ ...timing, midi: note.midi, velocity });
    if (hands !== "right") played.push({ ...timing, midi: note.midi - 12, velocity: velocity - 4 });
    return played;
  });
}
