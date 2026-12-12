/**
 * The music theory the Theory and Exams tabs teach, worked out on spelled notes: intervals,
 * scales, chords from their symbols ("Bb7/D") and from their Roman numerals in a key
 * ("V65/V"). It explains and checks analyses written by hand; it never reads one off the music.
 */

import { parseNumeral } from "@/features/harmony/notation";
import { midiOf } from "@/features/harmony/scales";
import type { Letter, Pitch } from "@/features/library/musical-keys";

export const LETTERS: readonly Letter[] = ["C", "D", "E", "F", "G", "A", "B"];
const NATURAL: Readonly<Record<Letter, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** A written note in an octave: C4 is middle C. */
export interface Note {
  readonly pitch: Pitch;
  readonly octave: number;
}

export type Mode = "major" | "minor";

/** Where a pitch sits in the octave, 0 (C) to 11 (B), whatever its spelling. */
export function pitchClass(pitch: Pitch): number {
  return (((NATURAL[pitch.letter] + pitch.alter) % 12) + 12) % 12;
}

export function noteMidi(note: Note): number {
  return midiOf(note.pitch, note.octave);
}

export function samePitch(a: Pitch, b: Pitch): boolean {
  return a.letter === b.letter && a.alter === b.alter;
}

const SIGN_ALTER: Readonly<Record<string, number>> = {
  "": 0,
  "#": 1,
  "♯": 1,
  "##": 2,
  x: 2,
  "𝄪": 2,
  b: -1,
  "♭": -1,
  bb: -2,
  "𝄫": -2,
};

/** A pitch written "Bb", "F#", "C##" or "E♭", or null. */
export function parsePitch(text: string): Pitch | null {
  const match = /^([A-G])(##|#|x|bb|b|♯|♭|𝄪|𝄫)?$/.exec(text.trim());
  if (!match) return null;
  return { letter: match[1] as Letter, alter: SIGN_ALTER[match[2] ?? ""] ?? 0 };
}

/** A note written "Bb3", "F#5" or "C4", or null. */
export function parseNote(text: string): Note | null {
  const match = /^([A-G](?:##|#|x|bb|b)?)(-?\d)$/.exec(text.trim());
  const pitch = match ? parsePitch(match[1] ?? "") : null;
  return pitch && match ? { pitch, octave: Number(match[2]) } : null;
}

/** A pitch as chord symbols write it, with plain letters: "Bb", "F#". */
export function pitchText(pitch: Pitch): string {
  return pitch.letter + (pitch.alter > 0 ? "#" : "b").repeat(Math.abs(pitch.alter));
}

// ---------------------------------------------------------------------------------------------
// Intervals

export type IntervalQuality = "P" | "M" | "m" | "A" | "d";

/** An interval: its number (1 a unison, 3 a third, 8 an octave, 9 a ninth) and quality. */
export interface Interval {
  readonly number: number;
  readonly quality: IntervalQuality;
}

/** Semitones of the major or perfect interval of each simple number, from the unison. */
const BASE = [0, 2, 4, 5, 7, 9, 11];
const PERFECT = new Set([0, 3, 4]);

export function isPerfectNumber(number: number): boolean {
  return PERFECT.has((number - 1) % 7);
}

/** "M3", "P5", "d7", "A4", "m9" → the interval, or null. */
export function parseInterval(text: string): Interval | null {
  const match = /^([PMmAd])(\d{1,2})$/.exec(text);
  if (!match) return null;
  const interval = { quality: match[1] as IntervalQuality, number: Number(match[2]) };
  return intervalSemitones(interval) === null ? null : interval;
}

function interval(text: string): Interval {
  const parsed = parseInterval(text);
  if (!parsed) throw new Error(`not an interval: ${text}`);
  return parsed;
}

/** How many semitones an interval spans, or null for a quality its number cannot have. */
export function intervalSemitones({ number, quality }: Interval): number | null {
  if (number < 1) return null;
  const simple = (number - 1) % 7;
  const base = (BASE[simple] ?? 0) + 12 * Math.floor((number - 1) / 7);
  const offsets: Partial<Record<IntervalQuality, number>> = PERFECT.has(simple)
    ? { P: 0, A: 1, d: -1 }
    : { M: 0, m: -1, A: 1, d: -2 };
  const offset = offsets[quality];
  return offset === undefined ? null : base + offset;
}

/** The interval from `lower` up to `upper`, or null if upper is lower or it is unusual. */
export function intervalBetween(lower: Note, upper: Note): Interval | null {
  const steps =
    LETTERS.indexOf(upper.pitch.letter) +
    7 * upper.octave -
    (LETTERS.indexOf(lower.pitch.letter) + 7 * lower.octave);
  if (steps < 0) return null;
  const number = steps + 1;
  const simple = steps % 7;
  const semitones = noteMidi(upper) - noteMidi(lower);
  const difference = semitones - ((BASE[simple] ?? 0) + 12 * Math.floor(steps / 7));
  const qualities: Readonly<Record<number, IntervalQuality>> = PERFECT.has(simple)
    ? { 0: "P", 1: "A", [-1]: "d" }
    : { 0: "M", [-1]: "m", 1: "A", [-2]: "d" };
  const quality = qualities[difference];
  return quality ? { number, quality } : null;
}

/** The pitch an interval above (or below) `pitch`, spelled by letter: E + m3 = G. */
export function transposePitch(pitch: Pitch, by: Interval, down = false): Pitch {
  return transpose({ pitch, octave: 4 }, by, down).pitch;
}

/** The note an interval above (or below) `note`, spelled by letter. */
export function transpose(note: Note, by: Interval, down = false): Note {
  const semitones = intervalSemitones(by);
  if (semitones === null) throw new Error(`no ${by.quality}${by.number}`);
  const sign = down ? -1 : 1;
  const from = LETTERS.indexOf(note.pitch.letter) + 7 * note.octave;
  const to = from + sign * (by.number - 1);
  const letter = LETTERS[((to % 7) + 7) % 7] as Letter;
  const octave = Math.floor(to / 7);
  const target = noteMidi(note) + sign * semitones;
  const natural = midiOf({ letter, alter: 0 }, octave);
  return { pitch: { letter, alter: target - natural }, octave };
}

// ---------------------------------------------------------------------------------------------
// Scales

const MAJOR_SCALE = ["P1", "M2", "M3", "P4", "P5", "M6", "M7"].map(interval);
const MINOR_SCALE = ["P1", "M2", "m3", "P4", "P5", "m6", "m7"].map(interval);

/** The seven notes of a key from its tonic: the major scale, or the natural minor. */
export function scaleFrom(tonic: Pitch, mode: Mode): Pitch[] {
  return (mode === "major" ? MAJOR_SCALE : MINOR_SCALE).map((step) => transposePitch(tonic, step));
}

/** A key as written: its tonic and its mode. */
export interface Tonality {
  readonly tonic: Pitch;
  readonly mode: Mode;
}

/** "Eb major", "F# minor" → the key; also keys no signature shows ("G# major"). */
export function parseTonality(text: string): Tonality | null {
  const [name = "", mode = ""] = text.trim().split(/\s+/);
  const tonic = parsePitch(name);
  if (!tonic || (mode !== "major" && mode !== "minor")) return null;
  return { tonic, mode };
}

export function tonalityText(key: Tonality): string {
  return `${pitchText(key.tonic)} ${key.mode}`;
}

// ---------------------------------------------------------------------------------------------
// Chords

/** The chords the analyses write, by their symbol's quality, as intervals above the root. */
export const CHORD_QUALITIES = {
  "": ["M3", "P5"],
  m: ["m3", "P5"],
  o: ["m3", "d5"],
  "+": ["M3", "A5"],
  "5": ["P5"],
  sus4: ["P4", "P5"],
  "6": ["M3", "P5", "M6"],
  m6: ["m3", "P5", "M6"],
  "7": ["M3", "P5", "m7"],
  maj7: ["M3", "P5", "M7"],
  m7: ["m3", "P5", "m7"],
  "m(maj7)": ["m3", "P5", "M7"],
  ø7: ["m3", "d5", "m7"],
  m7b5: ["m3", "d5", "m7"],
  o7: ["m3", "d5", "d7"],
  dim7: ["m3", "d5", "d7"],
  "+7": ["M3", "A5", "m7"],
  "7#5": ["M3", "A5", "m7"],
  "7b5": ["M3", "d5", "m7"],
  "7sus4": ["P4", "P5", "m7"],
  "9": ["M3", "P5", "m7", "M9"],
  "7b9": ["M3", "P5", "m7", "m9"],
  "7#9": ["M3", "P5", "m7", "A9"],
  "7sus4(b9)": ["P4", "P5", "m7", "m9"],
  "9sus4": ["P4", "P5", "m7", "M9"],
} as const satisfies Record<string, readonly string[]>;

export type ChordQuality = keyof typeof CHORD_QUALITIES;

export function isChordQuality(text: string): text is ChordQuality {
  return Object.hasOwn(CHORD_QUALITIES, text);
}

/** A chord: its root and quality, the note in the bass and every pitch from the root up. */
export interface Chord {
  /** Null for the augmented sixths, which are not built on a root. */
  readonly root: Pitch | null;
  readonly quality: ChordQuality | null;
  readonly bass: Pitch;
  readonly pitches: readonly Pitch[];
}

/** The pitches of a chord from its root: C and "7" → C E G B♭. */
export function chordPitches(root: Pitch, quality: ChordQuality): Pitch[] {
  return [root, ...CHORD_QUALITIES[quality].map((step) => transposePitch(root, interval(step)))];
}

const QUALITY_SPELLINGS: Readonly<Record<string, ChordQuality>> = {
  "°": "o",
  dim: "o",
  "°7": "o7",
  aug: "+",
  M7: "maj7",
  Δ7: "maj7",
  "-": "m",
  "-7": "m7",
  min: "m",
  "m7♭5": "m7b5",
  "7♭9": "7b9",
  "7♯9": "7#9",
  "7♭5": "7b5",
  "7♯5": "7#5",
  "7sus4(♭9)": "7sus4(b9)",
};

/**
 * A chord symbol ("Bb7/D", "F#ø7", "Bo7", "Am"), or null when its quality is not known. A
 * bass outside the chord ("Eb/D") is one of its pitches.
 */
export function parseSymbol(symbol: string): Chord | null {
  const [head = "", bassText, ...rest] = symbol.trim().split("/");
  if (rest.length > 0) return null;
  const match = /^([A-G](?:##|#|bb|b|♯|♭)?)(.*)$/.exec(head);
  const root = match ? parsePitch(match[1] ?? "") : null;
  if (!match || !root) return null;
  const written = match[2] ?? "";
  const quality = isChordQuality(written) ? written : QUALITY_SPELLINGS[written];
  if (quality === undefined) return null;
  const pitches = chordPitches(root, quality);
  const bass = bassText === undefined ? root : parsePitch(bassText);
  if (!bass) return null;
  // A bass outside the chord ("Eb/D") sounds too.
  const outside = !pitches.some((pitch) => pitchClass(pitch) === pitchClass(bass));
  return { root, quality, bass, pitches: outside ? [...pitches, bass] : pitches };
}

/** A chord's symbol with plain letters ("Bb7/D"), to be printed with `chordSymbol`. */
export function symbolOf(root: Pitch, quality: ChordQuality, bass?: Pitch): string {
  const head = pitchText(root) + quality;
  return bass && !samePitch(bass, root) ? `${head}/${pitchText(bass)}` : head;
}

/** The pitch classes a chord sounds, in no order. */
export function pitchClasses(pitches: readonly Pitch[]): Set<number> {
  return new Set(pitches.map(pitchClass));
}

/** Whether two chords sound the same notes over the same bass (spelling aside). */
export function sameSound(a: Chord, b: Chord): boolean {
  const left = pitchClasses(a.pitches);
  const right = pitchClasses(b.pitches);
  return (
    pitchClass(a.bass) === pitchClass(b.bass) &&
    left.size === right.size &&
    [...left].every((pc) => right.has(pc))
  );
}

// ---------------------------------------------------------------------------------------------
// Roman numerals

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII"];

/** The scale degree a numeral stands on, 0 (I) to 6 (VII), or -1. */
export function degreeOf(base: string): number {
  return ROMAN.indexOf(base.toUpperCase());
}

/** The triad quality a numeral's case and sign give. */
function triadQuality(base: string, sign: string): ChordQuality {
  if (sign === "°") return "o";
  if (sign === "ø") return "o";
  if (sign === "+") return "+";
  return base === base.toUpperCase() ? "" : "m";
}

const SEVENTH_FIGURES = new Set(["7", "6/5", "4/3", "4/2", "2"]);

/** The degree a key's chord stands on, as its numeral reads: "V", "bVI", "vii". */
function degreeRoot(key: Tonality, base: string, accidental: string, sign: string): Pitch {
  const degree = degreeOf(base);
  // ♭III, ♭VI and ♭VII come from the minor mode; the rest from the key's own scale.
  const scale = scaleFrom(key.tonic, key.mode);
  let root = scale[degree] as Pitch;
  // In minor, the diminished chords on VII stand on the raised seventh, the leading tone.
  if (key.mode === "minor" && degree === 6 && (sign === "°" || sign === "ø") && !accidental) {
    root = { letter: root.letter, alter: root.alter + 1 };
  }
  if (accidental === "♭") root = { letter: root.letter, alter: root.alter - 1 };
  if (accidental === "♯") root = { letter: root.letter, alter: root.alter + 1 };
  return root;
}

/** The key a degree tonicizes: "V" of C major is G major, "iv" of A minor is D minor. */
function tonicized(key: Tonality, target: string): Tonality | null {
  const match = /^([♭♯]?)([IViv]+)$/.exec(target);
  if (!match || degreeOf(match[2] ?? "") < 0) return null;
  const base = match[2] ?? "";
  return {
    tonic: degreeRoot(key, base, match[1] ?? "", ""),
    mode: base === base.toUpperCase() ? "major" : "minor",
  };
}

/**
 * The chord a Roman numeral names in a key: "V65/V" in C major is D7 over F♯, "N6" in A minor
 * B♭ over D, "Ger" in C minor A♭ C E♭ F♯. Sevenths are the key's own above the root (major
 * on I and IV, minor on V), except over diminished (°7: diminished) and half-diminished (ø7)
 * chords, minor triads (always a minor seventh) and ♭II (a dominant seventh, as the tritone
 * substitute). Null for text that is not a numeral.
 */
export function numeralChord(numeral: string, home: Tonality): Chord | null {
  const parsed = parseNumeral(numeral);
  if (!parsed) return null;
  let key: Tonality = home;
  for (const target of [...parsed.of].reverse()) {
    const next = tonicized(key, target);
    if (!next) return null;
    key = next;
  }
  const figures = parsed.figures.join("/");
  const tonic = key.tonic;
  if (parsed.base === "It" || parsed.base === "Fr" || parsed.base === "Ger") {
    const flatSixth = transposePitch(tonic, interval("m6"));
    const raisedFourth = transposePitch(tonic, interval("A4"));
    const middle = { It: [], Fr: ["M2"], Ger: ["m3"] }[parsed.base].map((step) =>
      transposePitch(tonic, interval(step)),
    );
    return {
      root: null,
      quality: null,
      bass: flatSixth,
      pitches: [flatSixth, tonic, ...middle, raisedFourth],
    };
  }
  let root: Pitch;
  let quality: ChordQuality;
  if (parsed.base === "Cad") {
    // The tonic triad over the dominant, standing for V with two appoggiaturas.
    root = tonic;
    quality = key.mode === "major" ? "" : "m";
  } else if (parsed.base === "N") {
    // The major triad on the lowered second degree.
    root = transposePitch(tonic, interval("m2"));
    quality = "";
  } else {
    if (degreeOf(parsed.base) < 0) return null;
    root = degreeRoot(key, parsed.base, parsed.accidental, parsed.quality);
    quality = chordQuality(key, parsed, root, figures);
  }
  const pitches = chordPitches(root, quality);
  const bassIndex: Readonly<Record<string, number>> = {
    "6": 1,
    "6/5": 1,
    "6/4": 2,
    "4/3": 2,
    "4/2": 3,
    "2": 3,
  };
  const bass = pitches[bassIndex[figures] ?? 0] as Pitch;
  return { root, quality, bass, pitches };
}

/** The quality of a degree's chord: its triad from the numeral, and its seventh if figured. */
function chordQuality(
  key: Tonality,
  parsed: NonNullable<ReturnType<typeof parseNumeral>>,
  root: Pitch,
  figures: string,
): ChordQuality {
  const triad = triadQuality(parsed.base, parsed.quality);
  if (figures === "9") return "9";
  if (!SEVENTH_FIGURES.has(figures)) return parsed.quality === "ø" ? "ø7" : triad;
  if (parsed.quality === "°") return "o7";
  if (parsed.quality === "ø") return "ø7";
  if (parsed.quality === "+") return "+7";
  if (triad === "m") return "m7";
  // ♭II7 is the dominant seventh a tritone from V, standing in for it.
  if (parsed.accidental && degreeOf(parsed.base) === 1) return "7";
  // The key's own seventh above the root: ♭III, ♭VI and ♭VII take the minor mode's.
  const mode: Mode = parsed.accidental === "♭" ? "minor" : key.mode;
  const step = scaleFrom(key.tonic, mode)[(degreeOf(parsed.base) + 6) % 7] as Pitch;
  const above = intervalBetween({ pitch: root, octave: 4 }, nearestAbove(root, step));
  return above?.quality === "M" ? "maj7" : "7";
}

/** `pitch` in the first octave above `from` (octave 4). */
function nearestAbove(from: Pitch, pitch: Pitch): Note {
  const fromIndex = LETTERS.indexOf(from.letter);
  const index = LETTERS.indexOf(pitch.letter);
  return { pitch, octave: index > fromIndex ? 4 : 5 };
}

/** The harmonic function a diatonic numeral usually has in a key. */
export type HarmonicFunction = "tonic" | "subdominant" | "dominant";

export function usualFunction(numeral: string): HarmonicFunction | null {
  const parsed = parseNumeral(numeral);
  if (!parsed) return null;
  if (parsed.of.length > 0) return "dominant";
  if (parsed.base === "Cad") return "dominant";
  if (["N", "It", "Fr", "Ger"].includes(parsed.base)) return "subdominant";
  const degree = degreeOf(parsed.base);
  if (degree === 4 || degree === 6) return parsed.accidental ? "subdominant" : "dominant";
  if (degree === 1 || degree === 3) return "subdominant";
  if (degree === 0 || degree === 2 || degree === 5) {
    return degree === 5 && parsed.accidental ? "subdominant" : "tonic";
  }
  return null;
}
