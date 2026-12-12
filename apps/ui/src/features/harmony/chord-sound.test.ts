import type { HarmonySection } from "@segno/api-client";
import { describe, expect, it } from "vitest";
import { symbolOf } from "@/features/music/theory";
import { beatsPerBar, cadenceSteps, type Step, sectionSteps, soundOf } from "./chord-sound";

const SECTION: HarmonySection = {
  label: "A",
  first_bar: 1,
  last_bar: 4,
  key: "C major",
  chords: [
    { bar: 1, beat: 1, symbol: "C", numeral: "I" },
    { bar: 2, beat: 1, symbol: "Dm7", numeral: "ii7" },
    { bar: 2, beat: 3, symbol: "", numeral: "V7" },
    { bar: 3, beat: 1, symbol: "C", numeral: "I" },
    { bar: 4, beat: 1, symbol: "???", numeral: null },
  ],
  cadences: [{ bar: 3, kind: "perfect_authentic" }],
  modulations: [],
  non_chord_tones: [],
  voice_leading: [],
};

function named(steps: readonly Step[]): string[] {
  return steps.map(({ sound }) =>
    sound.root && sound.quality !== null ? symbolOf(sound.root, sound.quality) : "?",
  );
}

describe("hearing an analysis", () => {
  it("sounds a chord's symbol, or its numeral when the symbol is missing", () => {
    const [first, , dominant, , unknown] = SECTION.chords;
    if (!first || !dominant || !unknown) throw new Error("chords");
    expect(soundOf(SECTION, first)?.pitches).toHaveLength(3);
    expect(soundOf(SECTION, dominant)?.root).toEqual({ letter: "G", alter: 0 });
    expect(soundOf(SECTION, unknown)).toBeNull();
  });

  it("reads the beats of a bar from the time signature", () => {
    expect(beatsPerBar("3/4")).toBe(3);
    expect(beatsPerBar("6/8")).toBe(6);
    expect(beatsPerBar(null)).toBe(4);
    expect(beatsPerBar("free")).toBe(4);
  });

  it("plays a section's chords for as long as each lasts, leaving out what cannot sound", () => {
    const steps = sectionSteps(SECTION, 4);
    expect(named(steps)).toEqual(["C", "Dm7", "G7", "C"]);
    expect(steps.map((step) => step.beats)).toEqual([4, 2, 2, 4]);
  });

  it("plays the chords that lead to a cadence", () => {
    const [cadence] = SECTION.cadences;
    if (!cadence) throw new Error("cadence");
    expect(named(cadenceSteps(SECTION, cadence, 4))).toEqual(["Dm7", "G7", "C"]);
  });
});
