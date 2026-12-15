/**
 * How a harmonic analysis is written on screen: chord symbols with ♭ and ♯, Roman numerals with
 * their figures stacked, note names in the reader's language, the key in force at each chord,
 * and the analysis laid out bar by bar. The analysis itself is written by hand and stored by
 * the core; nothing here works it out from the music.
 */

import type {
  Cadence,
  HarmonyChord,
  HarmonySection,
  Modulation,
  NonChordTone,
  VoiceLeading,
} from "@segno/api-client";
import { type Letter, noteName, type Pitch } from "@/features/library/musical-keys";

const SIGNS: Record<string, string> = { b: "♭", "#": "♯", "♭": "♭", "♯": "♯" };

/** A note's letter and accidentals ("Bb", "F#", "C##") with real signs: "B♭", "F♯", "C♯♯". */
function spelled(letter: string, accidentals: string): string {
  return letter + [...accidentals].map((sign) => SIGNS[sign] ?? sign).join("");
}

/**
 * A chord symbol as printed: "Bb7/D" → "B♭7/D", "F#m7b5" → "F♯m7♭5", "Bo7" → "B°7". Text
 * that is not a chord symbol comes back as it is.
 */
export function chordSymbol(symbol: string): string {
  const [head = "", ...basses] = symbol.split("/");
  const match = /^([A-G])([b#♭♯]*)(.*)$/.exec(head);
  if (!match) return symbol;
  const [, letter = "", accidentals = "", rest = ""] = match;
  const quality = rest
    .replace(/^o/, "°")
    .replace(/#/g, "♯")
    .replace(/b(?=\d)/g, "♭");
  const bass = basses.map((part) => {
    const note = /^([A-G])([b#♭♯]*)$/.exec(part);
    return note ? spelled(note[1] ?? "", note[2] ?? "") : part;
  });
  return [spelled(letter, accidentals) + quality, ...bass].join("/");
}

/** A Roman numeral read into its parts, to print its figures stacked. */
export interface Numeral {
  /** "♭" or "♯" before the numeral (♭VI, ♯iv), or "". */
  readonly accidental: string;
  /** The numeral ("V", "vii") or the name of a special chord ("N", "It", "Fr", "Ger", "Cad"). */
  readonly base: string;
  /** "°" (diminished), "ø" (half-diminished), "+" (augmented) or "". */
  readonly quality: string;
  /** The figures, from the top: ["6", "5"], ["7"], or none. */
  readonly figures: readonly string[];
  /** The degrees it is applied to, from the nearest: "V7/V/V" → ["V", "V"]. */
  readonly of: readonly string[];
}

const ROMAN = "(?:VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)";
const NUMERAL = new RegExp(
  `^([b#♭♯]?)(${ROMAN}|N|It|Fr|Ger|Cad)(o|°|ø|\\+)?(\\d{1,2})?((?:/[b#♭♯]?${ROMAN})*)$`,
);
/** Figures written as two numbers stacked (6/5, 4/3…); the rest are one number (7, 9, 11). */
const STACKED = new Set(["65", "64", "43", "42", "53"]);
const QUALITIES: Record<string, string> = { o: "°", "°": "°", ø: "ø", "+": "+" };

/** The parts of a Roman numeral ("V65/V", "viio7", "bVI", "Ger65"), or null if it is not one. */
export function parseNumeral(text: string): Numeral | null {
  const match = NUMERAL.exec(text.trim());
  if (!match) return null;
  const [, accidental = "", base = "", quality = "", figures = "", applied = ""] = match;
  return {
    accidental: SIGNS[accidental] ?? "",
    base,
    quality: QUALITIES[quality] ?? "",
    figures: STACKED.has(figures) ? [...figures] : figures ? [figures] : [],
    of: applied
      .split("/")
      .filter(Boolean)
      .map((degree) => degree.replace(/^[b#♭♯]/, (sign) => SIGNS[sign] ?? sign)),
  };
}

/** A note written like "F#", "Bb" or "C#5" (the octave is left out), in `language`. */
export function pitchName(text: string, language: string): string {
  const match = /^([A-G])([b#♭♯]*)\d*$/.exec(text.trim());
  if (!match) return text;
  const alter = [...(match[2] ?? "")].reduce(
    (sum, sign) => sum + (sign === "#" || sign === "♯" ? 1 : -1),
    0,
  );
  const pitch: Pitch = { letter: match[1] as Letter, alter };
  return noteName(pitch, language);
}

/** Where something happens, to put things in order: bar, then beat (1 when not given). */
function position(item: { bar: number; beat?: number | null }): number {
  return item.bar * 64 + (item.beat ?? 1);
}

/** The key in force at a place of the section: its own, or that of the last modulation there. */
export function keyAt(section: HarmonySection, bar: number, beat = 1): string {
  let key = section.key;
  const at = position({ bar, beat });
  for (const modulation of [...section.modulations].sort((a, b) => position(a) - position(b))) {
    if (position(modulation) <= at) key = modulation.to;
  }
  return key;
}

/** The key a chord's numeral is read in. */
export function chordKey(section: HarmonySection, chord: HarmonyChord): string {
  return chord.key ?? keyAt(section, chord.bar, chord.beat);
}

/** Everything the analysis says about one bar of a section. */
export interface Bar {
  readonly bar: number;
  readonly chords: readonly HarmonyChord[];
  readonly cadences: readonly Cadence[];
  readonly modulations: readonly Modulation[];
  readonly tones: readonly NonChordTone[];
  readonly voiceLeading: readonly VoiceLeading[];
}

/** The section bar by bar, from its first bar to its last. */
export function barsOf(section: HarmonySection): Bar[] {
  const count = Math.max(0, section.last_bar - section.first_bar + 1);
  if (count === 0) return [];
  const byBar = new Map<
    number,
    {
      bar: number;
      chords: HarmonyChord[];
      cadences: Cadence[];
      modulations: Modulation[];
      tones: NonChordTone[];
      voiceLeading: VoiceLeading[];
    }
  >();
  const bars: Bar[] = [];
  for (let index = 0; index < count; index++) {
    const number = section.first_bar + index;
    const entry = {
      bar: number,
      chords: [] as HarmonyChord[],
      cadences: [] as Cadence[],
      modulations: [] as Modulation[],
      tones: [] as NonChordTone[],
      voiceLeading: [] as VoiceLeading[],
    };
    byBar.set(number, entry);
    bars.push(entry);
  }
  for (const item of section.chords) byBar.get(item.bar)?.chords.push(item);
  for (const item of section.cadences) byBar.get(item.bar)?.cadences.push(item);
  for (const item of section.modulations) byBar.get(item.bar)?.modulations.push(item);
  for (const item of section.non_chord_tones) byBar.get(item.bar)?.tones.push(item);
  for (const item of section.voice_leading) byBar.get(item.bar)?.voiceLeading.push(item);
  return bars;
}

/** The layers of an analysis a reader can show or hide. */
export const LAYERS = [
  "chords",
  "numerals",
  "functions",
  "cadences",
  "modulations",
  "tones",
  "voiceLeading",
] as const;

export type Layer = (typeof LAYERS)[number];

/** A remark on the analysis, in the list under each section's bars. */
export type Remark =
  | {
      readonly layer: "chords";
      readonly bar: number;
      readonly beat: number;
      readonly chord: HarmonyChord;
    }
  | {
      readonly layer: "cadences";
      readonly bar: number;
      readonly beat: number;
      readonly cadence: Cadence;
    }
  | {
      readonly layer: "modulations";
      readonly bar: number;
      readonly beat: number;
      readonly modulation: Modulation;
    }
  | {
      readonly layer: "tones";
      readonly bar: number;
      readonly beat: number;
      readonly tone: NonChordTone;
    }
  | {
      readonly layer: "voiceLeading";
      readonly bar: number;
      readonly beat: number;
      readonly remark: VoiceLeading;
    };

const REMARK_ORDER: Record<Remark["layer"], number> = {
  modulations: 0,
  chords: 1,
  tones: 2,
  voiceLeading: 3,
  cadences: 4,
};

/**
 * The section's remarks in the order of the music: modulations, chords with a note, non-chord
 * tones, voice leading and cadences, keeping only the layers in `shown`.
 */
export function remarksOf(section: HarmonySection, shown: ReadonlySet<Layer>): Remark[] {
  const remarks: Remark[] = [];
  const beat = (value: number | null | undefined) => value ?? 1;
  // A chord's note is about its symbol or its numeral: it shows with either.
  if (shown.has("chords") || shown.has("numerals")) {
    for (const chord of section.chords) {
      if (chord.note) remarks.push({ layer: "chords", bar: chord.bar, beat: chord.beat, chord });
    }
  }
  if (shown.has("cadences")) {
    for (const cadence of section.cadences) {
      remarks.push({ layer: "cadences", bar: cadence.bar, beat: beat(cadence.beat), cadence });
    }
  }
  if (shown.has("modulations")) {
    for (const modulation of section.modulations) {
      remarks.push({
        layer: "modulations",
        bar: modulation.bar,
        beat: beat(modulation.beat),
        modulation,
      });
    }
  }
  if (shown.has("tones")) {
    for (const tone of section.non_chord_tones) {
      remarks.push({ layer: "tones", bar: tone.bar, beat: beat(tone.beat), tone });
    }
  }
  if (shown.has("voiceLeading")) {
    for (const remark of section.voice_leading) {
      remarks.push({ layer: "voiceLeading", bar: remark.bar, beat: beat(remark.beat), remark });
    }
  }
  return remarks.sort(
    (a, b) => position(a) - position(b) || REMARK_ORDER[a.layer] - REMARK_ORDER[b.layer],
  );
}
