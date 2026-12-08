import type { Note, Pedal } from "@segno/api-client";
import { describe, expect, it } from "vitest";
import { sustainedEnds } from "./sustain";

const note = (id: string, pitch: number, onset: number, offset: number): Note => ({
  id,
  pitch,
  onset,
  offset,
  velocity: null,
  hand: null,
  track: null,
  confidence: 1,
  sources: ["audio"],
});
const sustain = (onset: number, offset: number): Pedal => ({ pedal: "sustain", onset, offset });

describe("sustainedEnds", () => {
  it("keeps a note let go under the pedal sounding until the pedal comes up", () => {
    const held = note("a", 60, 0.5, 1.0);
    const ends = sustainedEnds([held], [sustain(0.4, 2.0)]);
    expect(ends.get(held)).toBe(2.0);
  });

  it("leaves notes let go before the pedal or after it alone", () => {
    const before = note("a", 60, 0.1, 0.3);
    const after = note("b", 62, 2.1, 2.5);
    const ends = sustainedEnds([before, after], [sustain(0.4, 2.0)]);
    expect(ends.size).toBe(0);
  });

  it("stops at the next strike of the same key", () => {
    const first = note("a", 60, 0.5, 0.7);
    const again = note("b", 60, 1.2, 1.4);
    const other = note("c", 64, 0.6, 0.8);
    const ends = sustainedEnds([first, again, other], [sustain(0.4, 3.0)]);
    expect(ends.get(first)).toBe(1.2);
    expect(ends.get(again)).toBe(3.0);
    expect(ends.get(other)).toBe(3.0);
  });

  it("ignores the soft pedal and finds the right pedal among many", () => {
    const pedals: Pedal[] = [
      sustain(3.0, 4.0),
      { pedal: "soft", onset: 0, offset: 10 },
      sustain(0.0, 1.0),
      sustain(1.1, 2.0),
    ];
    const one = note("a", 60, 1.2, 1.5);
    const two = note("b", 62, 2.0, 2.05);
    const ends = sustainedEnds([one, two], pedals);
    expect(ends.get(one)).toBe(2.0);
    expect(ends.has(two)).toBe(false);
  });
});
