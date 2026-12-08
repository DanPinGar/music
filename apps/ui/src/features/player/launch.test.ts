import { describe, expect, it } from "vitest";
import type { BeatGrid } from "./beat-grid";
import { launchTime, quantizedTime } from "./launch";

/** 120 bpm in 4/4, bar 1 on the beat at 1 s: bars start at 1, 3, 5, 7… */
const GRID: BeatGrid = { beats: [0, 0.5, 1, 1.5, 2], beatsPerBar: 4, downbeat: 2 };

describe("launchTime", () => {
  it("waits for the next beat, bar or phrase", () => {
    expect(launchTime(GRID, 1.2, "beat")).toBeCloseTo(1.5);
    expect(launchTime(GRID, 1.2, "bar")).toBeCloseTo(3);
    expect(launchTime(GRID, 1.2, "2bars")).toBeCloseTo(5);
    expect(launchTime(GRID, 5.2, "4bars")).toBeCloseTo(9);
  });

  it("goes on to the next one when asked right on a boundary", () => {
    expect(launchTime(GRID, 3, "bar")).toBeCloseTo(5);
  });

  it("counts the bars before bar 1 too", () => {
    expect(launchTime(GRID, 0.2, "bar")).toBeCloseTo(1);
  });

  it("jumps at once without quantization or a grid", () => {
    expect(launchTime(GRID, 1.2, "none")).toBeNull();
    expect(launchTime(null, 1.2, "bar")).toBeNull();
  });
});

describe("quantizedTime", () => {
  it("takes a marker set while playing to the nearest beat or bar", () => {
    expect(quantizedTime(GRID, 2.9, "bar")).toBeCloseTo(3);
    expect(quantizedTime(GRID, 3.9, "bar")).toBeCloseTo(3);
    expect(quantizedTime(GRID, 4.1, "bar")).toBeCloseTo(5);
    expect(quantizedTime(GRID, 1.3, "beat")).toBeCloseTo(1.5);
  });

  it("leaves the time alone without quantization or a grid", () => {
    expect(quantizedTime(GRID, 2.9, "none")).toBe(2.9);
    expect(quantizedTime(null, 2.9, "bar")).toBe(2.9);
  });
});
