import type { Harmony } from "@segno/api-client";
import { describe, expect, it } from "vitest";
import type { BeatGrid } from "./beat-grid";
import { barBeatTime, chordAt, chordPoints, nextChordTime, previousChordTime } from "./chord-nav";

// 120 bpm, 4/4, bar 1 starts at 0.0 s (each beat = 0.5 s, each bar = 2.0 s).
const GRID: BeatGrid = {
  beats: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4],
  beatsPerBar: 4,
  downbeat: 0,
};

const HARMONY: Harmony = {
  summary: "Test",
  time_signature: "4/4",
  sources: [],
  sections: [
    {
      label: "A",
      first_bar: 1,
      last_bar: 2,
      key: "C major",
      summary: null,
      page: 1,
      chords: [
        { bar: 1, beat: 1, symbol: "C", numeral: "I", function: "tonic", note: null },
        { bar: 1, beat: 3, symbol: "F", numeral: "IV", function: "subdominant", note: null },
        { bar: 2, beat: 1, symbol: "G7", numeral: "V7", function: "dominant", note: null },
        { bar: 2, beat: 3.5, symbol: "C", numeral: "I", function: "tonic", note: null },
      ],
      cadences: [],
      modulations: [],
      non_chord_tones: [],
      voice_leading: [],
    },
  ],
};

describe("chord navigation over a beat grid", () => {
  it("interpolates fractional beats cleanly", () => {
    expect(barBeatTime(GRID, 1, 1)).toBeCloseTo(0.0);
    expect(barBeatTime(GRID, 2, 3.5)).toBeCloseTo(3.25);
  });

  it("maps harmony chords to times and navigates forward and backward", () => {
    const points = chordPoints(HARMONY, GRID);
    expect(points.map((p) => [p.symbol, p.time])).toEqual([
      ["C", 0],
      ["F", 1],
      ["G7", 2],
      ["C", 3.25],
    ]);

    expect(chordAt(points, 0.5)?.symbol).toBe("C");
    expect(chordAt(points, 1.4)?.symbol).toBe("F");
    expect(chordAt(points, 2.0)?.symbol).toBe("G7");
    expect(chordAt(points, -1)).toBeNull();

    expect(nextChordTime(points, 0)).toBeCloseTo(1);
    expect(nextChordTime(points, 1.2)).toBeCloseTo(2);
    expect(nextChordTime(points, 3.25)).toBeUndefined();

    expect(previousChordTime(points, 2.0, false)).toBeCloseTo(1);
    expect(previousChordTime(points, 2.1, true)).toBeCloseTo(1);
    expect(previousChordTime(points, 0, false)).toBeUndefined();
  });
});
