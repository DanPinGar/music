/**
 * Short musical examples written as text, to draw on a staff and play: a few chords, a cadence,
 * a melody over a bass. The notation:
 *
 * - Columns (what starts at the same moment) are separated by commas, bars by `|`.
 * - A column holds notes and labels separated by spaces. A note is a pitch with its octave
 *   (`C4` is middle C, `Bb3`, `F#5`), then optionally `:beats` (a quarter note is 1, the
 *   default), `~` to tie it to the same note in a later column, and `!` to point it out, with
 *   an optional label after it (`D5!P` for a passing tone).
 * - `=V65/V` labels the column with a Roman numeral, `^D7/F#` with a chord symbol.
 *
 * A column lasts as long as its shortest note: longer notes keep sounding under the next ones.
 */

import type { TimedNote } from "./note-player";
import { type Note, noteMidi, parseNote } from "./theory";

export interface ExampleNote {
  readonly note: Note;
  readonly midi: number;
  readonly beats: number;
  /** Tied into the same note in a later column. */
  readonly tie: boolean;
  /** Continues a note tied from an earlier column: drawn, not struck again. */
  readonly tied: boolean;
  /** Pointed out ("" with no label), or null. */
  readonly mark: string | null;
}

export interface ExampleColumn {
  /** Beats from the start. */
  readonly start: number;
  /** Beats until the next column. */
  readonly beats: number;
  readonly notes: readonly ExampleNote[];
  readonly numeral: string | null;
  readonly symbol: string | null;
  /** Which bar it is in, from 0. */
  readonly bar: number;
}

export interface Example {
  readonly columns: readonly ExampleColumn[];
  /** Beats from the first column to the end of the last note. */
  readonly beats: number;
}

const NOTE = /^([A-G](?:##|#|x|bb|b)?-?\d)(?::(\d+(?:\.\d+)?))?(~)?(?:!(\S*))?$/;

/** Reads an example written in the notation above; throws, saying where, if it cannot. */
export function parseExample(text: string): Example {
  const columns: {
    start: number;
    beats: number;
    notes: ExampleNote[];
    numeral: string | null;
    symbol: string | null;
    bar: number;
  }[] = [];
  let start = 0;
  text.split("|").forEach((barText, bar) => {
    for (const columnText of barText.split(",")) {
      const tokens = columnText.trim().split(/\s+/).filter(Boolean);
      if (tokens.length === 0) throw new Error(`empty column in "${text}"`);
      const notes: ExampleNote[] = [];
      let numeral: string | null = null;
      let symbol: string | null = null;
      for (const token of tokens) {
        if (token.startsWith("=")) {
          numeral = token.slice(1);
          continue;
        }
        if (token.startsWith("^")) {
          symbol = token.slice(1);
          continue;
        }
        const match = NOTE.exec(token);
        const note = match ? parseNote(match[1] ?? "") : null;
        if (!match || !note) throw new Error(`"${token}" is not a note, in "${text}"`);
        const beats = match[2] ? Number(match[2]) : 1;
        if (!(beats > 0)) throw new Error(`"${token}" lasts no time, in "${text}"`);
        notes.push({
          note,
          midi: noteMidi(note),
          beats,
          tie: match[3] === "~",
          tied: false,
          mark: match[4] ?? (token.includes("!") ? "" : null),
        });
      }
      if (notes.length === 0) throw new Error(`a column without notes, in "${text}"`);
      const beats = Math.min(...notes.map((note) => note.beats));
      columns.push({ start, beats, notes, numeral, symbol, bar });
      start += beats;
    }
  });
  // Mark the notes that continue a tie.
  for (const [index, column] of columns.entries()) {
    for (const note of column.notes) {
      if (!note.tie) continue;
      const end = column.start + note.beats;
      const next = columns.slice(index + 1).find((later) => later.start === end);
      const target = next?.notes.findIndex((other) => other.midi === note.midi) ?? -1;
      if (!next || target < 0) {
        throw new Error(`a tie from ${note.midi} goes nowhere, in "${text}"`);
      }
      const tied = next.notes[target] as ExampleNote;
      next.notes[target] = { ...tied, tied: true };
    }
  }
  const beats = Math.max(
    ...columns.flatMap((column) => column.notes.map((note) => column.start + note.beats)),
  );
  return { columns, beats };
}

/** The notes sounding when a column starts: its own, and longer ones still held. */
export function soundingAt(example: Example, index: number): ExampleNote[] {
  const column = example.columns[index];
  if (!column) return [];
  return example.columns
    .slice(0, index + 1)
    .flatMap((earlier) =>
      earlier.notes.filter((note) => earlier.start + note.beats > column.start + 1e-9),
    );
}

/**
 * The notes to play, ties joined into one, each told which column it starts in so the staff
 * can light it. Notes pointed out sound a little louder.
 */
export function timedNotes(example: Example, velocity = 70): TimedNote[] {
  const notes: TimedNote[] = [];
  for (const [step, column] of example.columns.entries()) {
    for (const note of column.notes) {
      if (note.tied) continue;
      let beats = note.beats;
      let end = column.start + note.beats;
      let tie = note.tie;
      // Follow the tie through the columns it reaches.
      while (tie) {
        const next = example.columns.find((later) => later.start === end);
        const held = next?.notes.find((other) => other.midi === note.midi && other.tied);
        if (!held) break;
        beats += held.beats;
        end += held.beats;
        tie = held.tie;
      }
      notes.push({
        midi: note.midi,
        start: column.start,
        beats,
        velocity: note.mark !== null ? velocity + 10 : velocity,
        step,
      });
    }
  }
  return notes;
}
