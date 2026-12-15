import type { Hand, Note } from "@segno/api-client";

/**
 * The note editor's changes, as pure functions from notes to notes. A note the user changes
 * becomes theirs: certain (confidence 1) and with "user" among its sources, so the notes left
 * to review are those still doubtful.
 */

/** No edit makes a note shorter than this, in seconds. */
export const SHORTEST = 0.02;
/** Notes this much less certain are doubtful: drawn faded, and reviewed first. */
export const DOUBTFUL = 0.7;

export type Edge = "onset" | "offset";

/** What a new note needs; the rest is the user's. */
export interface NewNote {
  readonly pitch: number;
  readonly onset: number;
  readonly offset: number;
  readonly hand: Hand | null;
  readonly velocity: number | null;
}

/** By onset, then pitch: the order of the notes everywhere. */
export function byOnset(a: Note, b: Note): number {
  return a.onset - b.onset || a.pitch - b.pitch;
}

/** The note as the user left it: certain, and theirs. */
export function touched(note: Note): Note {
  return {
    ...note,
    confidence: 1,
    sources: note.sources.includes("user") ? note.sources : [...note.sources, "user"],
  };
}

export function isDoubtful(note: Note): boolean {
  return note.confidence < DOUBTFUL;
}

function change(
  notes: readonly Note[],
  ids: ReadonlySet<string>,
  edit: (note: Note) => Note,
): Note[] {
  return notes.map((note) => (ids.has(note.id) ? touched(edit(note)) : note)).sort(byOnset);
}

function chosen(notes: readonly Note[], ids: ReadonlySet<string>): Note[] {
  return notes.filter((note) => ids.has(note.id));
}

function round(time: number): number {
  return Math.round(time * 1e6) / 1e6;
}

/**
 * The notes `ids` moved by `seconds` and `semitones`, all alike: as far as they can go
 * without starting before 0 or leaving the MIDI range.
 */
export function moveNotes(
  notes: readonly Note[],
  ids: ReadonlySet<string>,
  seconds: number,
  semitones: number,
): Note[] {
  const moving = chosen(notes, ids);
  if (moving.length === 0 || (seconds === 0 && semitones === 0)) return [...notes];
  let earliest = Number.POSITIVE_INFINITY;
  let lowest = Number.POSITIVE_INFINITY;
  let highest = Number.NEGATIVE_INFINITY;
  for (const note of moving) {
    if (note.onset < earliest) earliest = note.onset;
    if (note.pitch < lowest) lowest = note.pitch;
    if (note.pitch > highest) highest = note.pitch;
  }
  const shift = Math.max(seconds, -earliest);
  const step = Math.min(Math.max(semitones, -lowest), 127 - highest);
  return change(notes, ids, (note) => ({
    ...note,
    pitch: note.pitch + step,
    onset: round(note.onset + shift),
    offset: round(note.offset + shift),
  }));
}

/** The start or the end of the notes `ids` moved by `seconds`, keeping each a note. */
export function resizeNotes(
  notes: readonly Note[],
  ids: ReadonlySet<string>,
  edge: Edge,
  seconds: number,
): Note[] {
  if (seconds === 0) return [...notes];
  return change(notes, ids, (note) =>
    edge === "onset"
      ? {
          ...note,
          onset: round(Math.min(Math.max(note.onset + seconds, 0), note.offset - SHORTEST)),
        }
      : { ...note, offset: round(Math.max(note.offset + seconds, note.onset + SHORTEST)) },
  );
}

export function deleteNotes(notes: readonly Note[], ids: ReadonlySet<string>): Note[] {
  return notes.filter((note) => !ids.has(note.id));
}

/** A free id: one past the highest `n_0412` (ids from elsewhere are left alone). */
export function nextNoteId(notes: readonly Note[]): string {
  let highest = 0;
  for (const note of notes) {
    const number = /^n_(\d+)$/.exec(note.id)?.[1];
    if (number !== undefined) highest = Math.max(highest, Number(number));
  }
  return `n_${String(highest + 1).padStart(4, "0")}`;
}

/** The notes with a new one, and its id. */
export function addNote(notes: readonly Note[], fields: NewNote): { notes: Note[]; id: string } {
  const id = nextNoteId(notes);
  const onset = round(Math.max(fields.onset, 0));
  const note: Note = {
    id,
    pitch: Math.min(Math.max(Math.round(fields.pitch), 0), 127),
    onset,
    offset: round(Math.max(fields.offset, onset + SHORTEST)),
    velocity: fields.velocity,
    hand: fields.hand,
    track: null,
    confidence: 1,
    sources: ["user"],
  };
  return { notes: [...notes, note].sort(byOnset), id };
}

/**
 * The notes `ids` that sound at `time` cut in two there; the second halves get new ids,
 * returned in `created`.
 */
export function splitNotes(
  notes: readonly Note[],
  ids: ReadonlySet<string>,
  time: number,
): { notes: Note[]; created: string[] } {
  const result: Note[] = [];
  const created: string[] = [];
  let next = Number(nextNoteId(notes).slice(2));
  for (const note of notes) {
    const cuts =
      ids.has(note.id) && note.onset + SHORTEST <= time && time <= note.offset - SHORTEST;
    if (!cuts) {
      result.push(note);
      continue;
    }
    const id = `n_${String(next++).padStart(4, "0")}`;
    created.push(id);
    result.push(touched({ ...note, offset: round(time) }));
    result.push(touched({ ...note, id, onset: round(time) }));
  }
  return { notes: result.sort(byOnset), created };
}

/**
 * The notes `ids` of each pitch joined into one, from the first's start to the last's end,
 * keeping the first's id, hand and velocity. Returns the ids kept.
 */
export function mergeNotes(
  notes: readonly Note[],
  ids: ReadonlySet<string>,
): { notes: Note[]; kept: string[] } {
  const byPitch = new Map<number, Note[]>();
  for (const note of chosen(notes, ids)) {
    const group = byPitch.get(note.pitch) ?? [];
    group.push(note);
    byPitch.set(note.pitch, group);
  }
  const joined = new Map<string, Note>();
  const gone = new Set<string>();
  for (const group of byPitch.values()) {
    if (group.length < 2) continue;
    group.sort(byOnset);
    const [first] = group;
    if (!first) continue;
    let end = first.offset;
    for (const note of group) {
      if (note.offset > end) end = note.offset;
    }
    joined.set(first.id, touched({ ...first, offset: end }));
    for (const note of group.slice(1)) gone.add(note.id);
  }
  return {
    notes: notes
      .filter((note) => !gone.has(note.id))
      .map((note) => joined.get(note.id) ?? note)
      .sort(byOnset),
    kept: [...joined.keys()],
  };
}

export function setHand(
  notes: readonly Note[],
  ids: ReadonlySet<string>,
  hand: Hand | null,
): Note[] {
  return change(notes, ids, (note) => ({ ...note, hand }));
}

/** The hand after `hand`: left, right, none, left again. */
export function nextHand(hand: Hand | null): Hand | null {
  return hand === "L" ? "R" : hand === "R" ? null : "L";
}

/** The hand or velocity the notes `ids` share; `undefined` when they differ or there are none. */
export function sharedValue<K extends "hand" | "velocity">(
  notes: readonly Note[],
  ids: ReadonlySet<string>,
  key: K,
): Note[K] | undefined {
  let value: Note[K] | undefined;
  let first = true;
  for (const note of notes) {
    if (!ids.has(note.id)) continue;
    if (first) {
      value = note[key];
      first = false;
    } else if (note[key] !== value) {
      return undefined;
    }
  }
  return value;
}

export function setVelocity(
  notes: readonly Note[],
  ids: ReadonlySet<string>,
  velocity: number | null,
): Note[] {
  const value = velocity === null ? null : Math.min(Math.max(Math.round(velocity), 1), 127);
  return change(notes, ids, (note) => ({ ...note, velocity: value }));
}

/** The notes `ids` checked by the user: no longer doubtful. */
export function confirmNotes(notes: readonly Note[], ids: ReadonlySet<string>): Note[] {
  return change(notes, ids, (note) => note);
}

/**
 * The next doubtful note after `from` (or the previous one, going back), in onset order, from
 * notes in that order; wraps around. `from` is a note, or a time before which to look.
 */
export function nextDoubtful(
  notes: readonly Note[],
  from: Note | number,
  forward: boolean,
): Note | null {
  const doubtful = notes.filter(isDoubtful);
  if (doubtful.length === 0) return null;
  const after = (note: Note) =>
    typeof from === "number"
      ? note.onset > from
      : byOnset(note, from) > 0 || (byOnset(note, from) === 0 && note.id > from.id);
  const before = (note: Note) =>
    typeof from === "number"
      ? note.onset < from
      : byOnset(note, from) < 0 || (byOnset(note, from) === 0 && note.id < from.id);
  if (forward) return doubtful.find(after) ?? doubtful[0] ?? null;
  return doubtful.filter(before).at(-1) ?? doubtful.at(-1) ?? null;
}
