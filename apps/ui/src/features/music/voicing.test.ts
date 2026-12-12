import { describe, expect, it } from "vitest";
import { parseSymbol } from "./theory";
import { progressionNotes, voiced } from "./voicing";

function chord(symbol: string) {
  const parsed = parseSymbol(symbol);
  if (!parsed) throw new Error(symbol);
  return parsed;
}

describe("voicing chords", () => {
  it("puts the bass low and the rest close together around middle C", () => {
    expect(voiced(chord("C7"))).toEqual([48, 55, 58, 60, 64]);
    expect(voiced(chord("E"))).toEqual([40, 56, 59, 64]);
    expect(voiced(chord("C/G"))).toEqual([43, 55, 60, 64]);
  });

  it("plays chords one after another, each its own step", () => {
    const notes = progressionNotes([
      { chord: chord("C"), beats: 2 },
      { chord: chord("G7"), beats: 1 },
    ]);
    expect(notes.filter((note) => note.step === 0).map((note) => note.start)).toEqual([0, 0, 0, 0]);
    expect(new Set(notes.filter((note) => note.step === 1).map((note) => note.start))).toEqual(
      new Set([2]),
    );
    expect(notes.every((note) => note.beats === (note.step === 0 ? 2 : 1))).toBe(true);
  });
});
