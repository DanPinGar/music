import type { HarmonySection } from "@segno/api-client";
import { describe, expect, it } from "vitest";
import {
  barsOf,
  chordKey,
  chordSymbol,
  keyAt,
  LAYERS,
  type Layer,
  parseNumeral,
  pitchName,
  remarksOf,
} from "./notation";

describe("chordSymbol", () => {
  it("prints flats, sharps and diminished chords with their signs", () => {
    expect(chordSymbol("Bb7/D")).toBe("B♭7/D");
    expect(chordSymbol("F#m7b5")).toBe("F♯m7♭5");
    expect(chordSymbol("Bo7")).toBe("B°7");
    expect(chordSymbol("Ebmaj7/Bb")).toBe("E♭maj7/B♭");
    expect(chordSymbol("C7#9")).toBe("C7♯9");
    expect(chordSymbol("Gsus4")).toBe("Gsus4");
  });

  it("leaves what is not a chord symbol alone", () => {
    expect(chordSymbol("N.C.")).toBe("N.C.");
    expect(chordSymbol("")).toBe("");
  });
});

describe("parseNumeral", () => {
  it("reads numerals, their quality, figures and the degrees they are applied to", () => {
    expect(parseNumeral("V65/V")).toEqual({
      accidental: "",
      base: "V",
      quality: "",
      figures: ["6", "5"],
      of: ["V"],
    });
    expect(parseNumeral("viio7/ii")).toMatchObject({ base: "vii", quality: "°", figures: ["7"] });
    expect(parseNumeral("viiø7")).toMatchObject({ quality: "ø", figures: ["7"] });
    expect(parseNumeral("bVI")).toMatchObject({ accidental: "♭", base: "VI", figures: [] });
    expect(parseNumeral("V7/V/V")?.of).toEqual(["V", "V"]);
    expect(parseNumeral("V/bVI")?.of).toEqual(["♭VI"]);
    expect(parseNumeral("III+")).toMatchObject({ base: "III", quality: "+" });
  });

  it("reads the special chords", () => {
    expect(parseNumeral("N6")).toMatchObject({ base: "N", figures: ["6"] });
    expect(parseNumeral("Ger65")).toMatchObject({ base: "Ger", figures: ["6", "5"] });
    expect(parseNumeral("It6")).toMatchObject({ base: "It", figures: ["6"] });
    expect(parseNumeral("Cad64")).toMatchObject({ base: "Cad", figures: ["6", "4"] });
  });

  it("keeps two-digit extensions whole", () => {
    expect(parseNumeral("V9")?.figures).toEqual(["9"]);
    expect(parseNumeral("V13")?.figures).toEqual(["13"]);
  });

  it("refuses what is not a numeral", () => {
    expect(parseNumeral("X7")).toBeNull();
    expect(parseNumeral("V7 de V")).toBeNull();
    expect(parseNumeral("")).toBeNull();
  });
});

describe("pitchName", () => {
  it("names notes in the reader's language", () => {
    expect(pitchName("F#", "es")).toBe("Fa♯");
    expect(pitchName("Bb4", "en")).toBe("B♭");
    expect(pitchName("Cbb", "es")).toBe("Do𝄫");
    expect(pitchName("do", "es")).toBe("do");
  });
});

function section(): HarmonySection {
  return {
    label: "A",
    first_bar: 1,
    last_bar: 4,
    key: "A minor",
    chords: [
      { bar: 1, beat: 1, symbol: "Am", numeral: "i", function: "tonic" },
      { bar: 2, beat: 1, symbol: "E7", numeral: "V7", note: "Dominante." },
      { bar: 3, beat: 1, symbol: "C", numeral: "I" },
      { bar: 4, beat: 3, symbol: "G7", numeral: "V7", key: "C major" },
    ],
    cadences: [{ bar: 4, kind: "half" }],
    modulations: [{ bar: 3, to: "C major", kind: "pivot", pivot: "III = I" }],
    non_chord_tones: [{ bar: 2, beat: 2, kind: "passing", pitch: "B" }],
    voice_leading: [{ bar: 2, kind: "leading_tone", note: "G# sube." }],
  };
}

describe("keys and bars", () => {
  it("follows modulations from their place on", () => {
    const s = section();
    const chord = (index: number) => {
      const found = s.chords[index];
      if (!found) throw new Error(`no chord ${index}`);
      return found;
    };
    expect(keyAt(s, 2, 4)).toBe("A minor");
    expect(keyAt(s, 3)).toBe("C major");
    expect(chordKey(s, chord(0))).toBe("A minor");
    expect(chordKey(s, chord(2))).toBe("C major");
    expect(chordKey(s, chord(3))).toBe("C major");
  });

  it("lays the section out bar by bar", () => {
    const bars = barsOf(section());
    expect(bars.map((bar) => bar.bar)).toEqual([1, 2, 3, 4]);
    expect(bars[1]?.chords.map((chord) => chord.symbol)).toEqual(["E7"]);
    expect(bars[1]?.tones).toHaveLength(1);
    expect(bars[3]?.cadences).toHaveLength(1);

    const multi: HarmonySection = {
      ...section(),
      chords: [
        { bar: 2, beat: 1, symbol: "Dm7", numeral: "ii7" },
        { bar: 2, beat: 3, symbol: "G7", numeral: "V7" },
        { bar: 99, beat: 1, symbol: "C", numeral: "I" },
      ],
    };
    const grouped = barsOf(multi);
    expect(grouped[1]?.chords.map((chord) => chord.symbol)).toEqual(["Dm7", "G7"]);
    expect(barsOf({ ...section(), first_bar: 5, last_bar: 4 })).toEqual([]);
  });

  it("lists the remarks of the layers shown, in the order of the music", () => {
    const all = remarksOf(section(), new Set<Layer>(LAYERS));
    expect(all.map((remark) => `${remark.bar}:${remark.layer}`)).toEqual([
      "2:chords",
      "2:voiceLeading",
      "2:tones",
      "3:modulations",
      "4:cadences",
    ]);
    const some = remarksOf(section(), new Set<Layer>(["cadences", "tones"]));
    expect(some.map((remark) => remark.layer)).toEqual(["tones", "cadences"]);
  });
});
