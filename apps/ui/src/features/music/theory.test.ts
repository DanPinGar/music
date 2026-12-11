import { describe, expect, it } from "vitest";
import {
  type Chord,
  intervalBetween,
  numeralChord,
  parseInterval,
  parseNote,
  parseSymbol,
  parseTonality,
  pitchText,
  sameSound,
  scaleFrom,
  symbolOf,
  transpose,
  usualFunction,
} from "./theory";

const note = (text: string) => {
  const parsed = parseNote(text);
  if (!parsed) throw new Error(text);
  return parsed;
};
const key = (text: string) => {
  const parsed = parseTonality(text);
  if (!parsed) throw new Error(text);
  return parsed;
};
const spelled = (chord: Chord | null) => chord?.pitches.map(pitchText).join(" ");
const bass = (chord: Chord | null) => (chord ? pitchText(chord.bass) : null);

describe("intervals", () => {
  it.each([
    ["C4", "E4", "M3"],
    ["E4", "C5", "m6"],
    ["B3", "F4", "d5"],
    ["F4", "B4", "A4"],
    ["C4", "C5", "P8"],
    ["D4", "F#4", "M3"],
    ["C4", "D5", "M9"],
    ["G#4", "F5", "d7"],
    ["Ab3", "F#4", "A6"],
  ])("%s up to %s is a %s", (lower, upper, expected) => {
    const found = intervalBetween(note(lower), note(upper));
    expect(found && `${found.quality}${found.number}`).toBe(expected);
  });

  it("transposes by letter, spelling the result", () => {
    const up = (from: string, by: string) => {
      const interval = parseInterval(by);
      if (!interval) throw new Error(by);
      const to = transpose(note(from), interval);
      return `${pitchText(to.pitch)}${to.octave}`;
    };
    expect(up("E4", "m3")).toBe("G4");
    expect(up("Bb3", "M3")).toBe("D4");
    expect(up("F#4", "P5")).toBe("C#5");
    expect(up("C#4", "M7")).toBe("B#4");
    expect(up("B4", "m2")).toBe("C5");
    expect(parseInterval("P3")).toBeNull();
  });
});

describe("scales", () => {
  it("spells major and natural minor scales", () => {
    const scale = (text: string) => {
      const { tonic, mode } = key(text);
      return scaleFrom(tonic, mode).map(pitchText).join(" ");
    };
    expect(scale("G major")).toBe("G A B C D E F#");
    expect(scale("Ab major")).toBe("Ab Bb C Db Eb F G");
    expect(scale("F# minor")).toBe("F# G# A B C# D E");
    expect(scale("G# major")).toBe("G# A# B# C# D# E# F##");
  });
});

describe("chord symbols", () => {
  it.each([
    ["Bb7/D", "Bb D F Ab", "D"],
    ["F#ø7", "F# A C E", "F#"],
    ["Bo7", "B D F Ab", "B"],
    ["Am", "A C E", "A"],
    ["E7b9", "E G# B D F", "E"],
    ["C5", "C G", "C"],
    ["Dm(maj7)", "D F A C#", "D"],
    ["G7sus4(b9)", "G C D F Ab", "G"],
    ["Ebmaj7/G", "Eb G Bb D", "G"],
    ["C#m7b5", "C# E G B", "C#"],
  ])("%s is %s over %s", (symbol, pitches, low) => {
    const chord = parseSymbol(symbol);
    expect(spelled(chord)).toBe(pitches);
    expect(bass(chord)).toBe(low);
  });

  it("refuses what it cannot read", () => {
    expect(parseSymbol("Cxyz")).toBeNull();
    expect(parseSymbol("H7")).toBeNull();
  });

  it("writes symbols back", () => {
    expect(symbolOf({ letter: "B", alter: -1 }, "7", { letter: "D", alter: 0 })).toBe("Bb7/D");
    expect(symbolOf({ letter: "C", alter: 0 }, "maj7")).toBe("Cmaj7");
  });
});

describe("Roman numerals", () => {
  it.each([
    ["V7", "C major", "G B D F", "G"],
    ["V65/V", "C major", "D F# A C", "F#"],
    ["viio7/V", "C major", "F# A C Eb", "F#"],
    ["viio7", "A minor", "G# B D F", "G#"],
    ["iio6", "A minor", "B D F", "D"],
    ["iiø7", "C minor", "D F Ab C", "D"],
    ["iiø65", "C major", "D F Ab C", "F"],
    ["N6", "A minor", "Bb D F", "D"],
    ["Ger65", "C minor", "Ab C Eb F#", "Ab"],
    ["It6", "A minor", "F A D#", "F"],
    ["Fr43", "E minor", "C E F# A#", "C"],
    ["Cad64", "C major", "C E G", "G"],
    ["Cad64", "D minor", "D F A", "A"],
    ["bII7", "D minor", "Eb G Bb Db", "Eb"],
    ["bIII", "C major", "Eb G Bb", "Eb"],
    ["bVI", "C major", "Ab C Eb", "Ab"],
    ["bVII7", "C major", "Bb D F Ab", "Bb"],
    ["V/bII", "D minor", "Bb D F", "Bb"],
    ["iv/VI", "A minor", "Bb Db F", "Bb"],
    ["V+", "C major", "G B D#", "G"],
    ["V7/V/V", "C major", "A C# E G", "A"],
    ["I7", "C major", "C E G B", "C"],
    ["IV7", "C major", "F A C E", "F"],
    ["VI7", "A minor", "F A C E", "F"],
    ["VII7", "A minor", "G B D F", "G"],
    ["ii42", "C major", "D F A C", "C"],
    ["i", "F# minor", "F# A C#", "F#"],
    ["V43", "Eb major", "Bb D F Ab", "F"],
    ["V9", "C major", "G B D F A", "G"],
  ])("%s in %s is %s over %s", (numeral, home, pitches, low) => {
    const chord = numeralChord(numeral, key(home));
    expect(spelled(chord)).toBe(pitches);
    expect(bass(chord)).toBe(low);
  });

  it("matches the chord symbols the analyses write beside them", () => {
    const pairs: [string, string, string][] = [
      ["V65/V", "C major", "D7/F#"],
      ["N6", "D minor", "Eb/G"],
      ["viio42", "A minor", "G#o7/F"],
      ["iv6", "A minor", "Dm/F"],
    ];
    for (const [numeral, home, symbol] of pairs) {
      const a = numeralChord(numeral, key(home));
      const b = parseSymbol(symbol);
      expect(a && b && sameSound(a, b), `${numeral} in ${home} = ${symbol}`).toBe(true);
    }
  });

  it("gives the usual function of the plain degrees", () => {
    expect(usualFunction("I")).toBe("tonic");
    expect(usualFunction("vi")).toBe("tonic");
    expect(usualFunction("ii65")).toBe("subdominant");
    expect(usualFunction("iv")).toBe("subdominant");
    expect(usualFunction("V7")).toBe("dominant");
    expect(usualFunction("viio7")).toBe("dominant");
    expect(usualFunction("V7/IV")).toBe("dominant");
    expect(usualFunction("N6")).toBe("subdominant");
    expect(usualFunction("Cad64")).toBe("dominant");
  });
});
