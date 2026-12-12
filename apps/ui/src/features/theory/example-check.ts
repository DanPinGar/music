import { isKey } from "@/features/library/musical-keys";
import { parseExample, soundingAt } from "@/features/music/example";
import {
  numeralChord,
  parseSymbol,
  parseTonality,
  pitchClass,
  pitchClasses,
  sameSound,
} from "@/features/music/theory";
import { MARKS } from "./content";
import type { ExampleSpec } from "./topics";

/**
 * What is wrong with an example, for the tests: notes it cannot read or out of the piano's
 * middle, marks with no meaning, and labelled columns that do not sound the chord they name
 * (bar the notes pointed out) or whose numeral and symbol disagree. Empty when it is right.
 */
export function exampleProblems(example: ExampleSpec): string[] {
  const problems: string[] = [];
  let parsed: ReturnType<typeof parseExample>;
  try {
    parsed = parseExample(example.notes);
  } catch (error) {
    return [String(error)];
  }
  if (example.key && !isKey(example.key)) problems.push(`unknown key ${example.key}`);
  if (example.labels && example.labels.length !== parsed.columns.length) {
    problems.push(`${example.labels.length} labels for ${parsed.columns.length} columns`);
  }
  const key = example.key ? parseTonality(example.key) : null;
  parsed.columns.forEach((column, index) => {
    const where = `${example.notes} @${index}`;
    for (const note of column.notes) {
      if (note.midi < 24 || note.midi > 96) problems.push(`${where}: ${note.midi} out of range`);
      if (note.mark && !(note.mark in MARKS) && !/\d|♯|♭/.test(note.mark)) {
        problems.push(`${where}: unknown mark ${note.mark}`);
      }
    }
    const fromSymbol = column.symbol ? parseSymbol(column.symbol) : null;
    if (column.symbol && !fromSymbol) problems.push(`${where}: unknown symbol ${column.symbol}`);
    const fromNumeral = column.numeral && key ? numeralChord(column.numeral, key) : null;
    if (column.numeral && !fromNumeral) problems.push(`${where}: no chord for ${column.numeral}`);
    if (fromSymbol && fromNumeral && !sameSound(fromSymbol, fromNumeral)) {
      problems.push(`${where}: ${column.numeral} ≠ ${column.symbol}`);
    }
    const chord = fromSymbol ?? fromNumeral;
    if (!chord) return;
    const allowed = pitchClasses(chord.pitches);
    const sounding = soundingAt(parsed, index);
    for (const note of sounding) {
      if (note.mark === null && !allowed.has(pitchClass(note.note.pitch))) {
        problems.push(
          `${where}: ${pitchClass(note.note.pitch)} not in ${column.symbol ?? column.numeral}`,
        );
      }
    }
    // The bass is the chord's, unless a pedal (pointed out) holds under it.
    const lowest = sounding.reduce((low, note) => (note.midi < low.midi ? note : low));
    if (lowest.mark === null && pitchClass(lowest.note.pitch) !== pitchClass(chord.bass)) {
      problems.push(`${where}: the bass is not the chord's`);
    }
  });
  return problems;
}
