import type { Note, Pedal } from "@segno/api-client";

/** A note sounds at least this long after it is struck, in seconds, even re-struck at once. */
const SHORTEST = 0.03;

/**
 * When each note stops sounding on a piano with these pedals: a note let go while the sustain
 * pedal is down goes on until the pedal comes up, or until the same key is struck again (the
 * sampled piano has one voice per strike, and the next strike takes over the string).
 */
export function sustainedEnds(notes: readonly Note[], pedals: readonly Pedal[]): Map<Note, number> {
  const sustains = pedals
    .filter((pedal) => pedal.pedal === "sustain" && pedal.offset > pedal.onset)
    .sort((a, b) => a.onset - b.onset);
  const ends = new Map<Note, number>();
  if (sustains.length === 0) return ends;
  const nextStrike = nextStrikes(notes);
  for (const note of notes) {
    const held = heldAt(sustains, note.offset);
    if (held === undefined) continue;
    const next = nextStrike.get(note) ?? Number.POSITIVE_INFINITY;
    const end = Math.min(held.offset, Math.max(next, note.onset + SHORTEST));
    if (end > note.offset) ends.set(note, end);
  }
  return ends;
}

/** The sustain pedal held down at `time` (pressed at or before it, let go after it). */
function heldAt(sustains: readonly Pedal[], time: number): Pedal | undefined {
  // The last pedal pressed at or before `time`; pedals do not overlap one another.
  let low = 0;
  let high = sustains.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((sustains[middle]?.onset ?? 0) <= time) low = middle + 1;
    else high = middle;
  }
  const pedal = sustains[low - 1];
  return pedal && pedal.offset > time ? pedal : undefined;
}

/** For each note, when its key is struck next. */
function nextStrikes(notes: readonly Note[]): Map<Note, number> {
  const byPitch = new Map<number, Note[]>();
  for (const note of notes) {
    const same = byPitch.get(note.pitch);
    if (same) same.push(note);
    else byPitch.set(note.pitch, [note]);
  }
  const next = new Map<Note, number>();
  for (const same of byPitch.values()) {
    same.sort((a, b) => a.onset - b.onset);
    for (let index = 0; index + 1 < same.length; index++) {
      const note = same[index];
      const after = same[index + 1];
      if (note && after) next.set(note, after.onset);
    }
  }
  return next;
}
