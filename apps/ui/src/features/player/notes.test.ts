import type { Note } from "@segno/api-client";
import { describe, expect, it } from "vitest";
import { isBlack, NoteIndex, noteName, pitchRange } from "./notes";

function note(pitch: number, onset: number, offset: number): Note {
  return {
    id: `n_${pitch}_${onset}`,
    pitch,
    onset,
    offset,
    velocity: null,
    hand: "R",
    track: 0,
    confidence: 0.95,
    sources: ["vision"],
  };
}

describe("note names", () => {
  it("count octaves from C, with middle C as C4", () => {
    expect(noteName(60)).toBe("C4");
    expect(noteName(21)).toBe("A0");
    expect(noteName(108)).toBe("C8");
    expect(noteName(61)).toBe("C#4");
    expect([60, 61, 63, 64, 70].map(isBlack)).toEqual([false, true, true, false, true]);
  });
});

describe("the pitches shown", () => {
  it("cover the notes with room around, at least two octaves", () => {
    expect(pitchRange([note(60, 0, 1), note(64, 1, 2)], null)).toEqual({ low: 50, high: 74 });
    expect(pitchRange([note(40, 0, 1), note(90, 1, 2)], null)).toEqual({ low: 38, high: 92 });
  });

  it("stay inside the keyboard", () => {
    expect(pitchRange([note(22, 0, 1)], { lowest: 21, highest: 108 })).toEqual({
      low: 21,
      high: 45,
    });
    expect(pitchRange([note(107, 0, 1)], { lowest: 21, highest: 108 })).toEqual({
      low: 84,
      high: 108,
    });
    expect(pitchRange([], { lowest: 36, highest: 96 })).toEqual({ low: 36, high: 96 });
  });
});

describe("the note index", () => {
  const index = new NoteIndex([note(64, 2, 2.5), note(48, 0, 4), note(60, 1, 1.5)]);

  it("sorts by onset and finds the notes in a stretch, long ones included", () => {
    expect(index.notes.map((n) => n.pitch)).toEqual([48, 60, 64]);
    expect(index.between(1.8, 3).map((n) => n.pitch)).toEqual([48, 64]);
    expect(index.between(5, 6)).toEqual([]);
  });

  it("knows what sounds at a moment, the end excluded", () => {
    expect(index.at(1.2).map((n) => n.pitch)).toEqual([48, 60]);
    expect(index.at(1.5).map((n) => n.pitch)).toEqual([48]);
  });

  it("finds the note under the pointer, with some slack", () => {
    expect(index.find(60, 1.2)?.onset).toBe(1);
    expect(index.find(60, 1.55)).toBeNull();
    expect(index.find(60, 1.55, 0.1)?.onset).toBe(1);
    expect(index.find(61, 1.2, 0.5)).toBeNull();
  });
});
