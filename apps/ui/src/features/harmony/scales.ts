/**
 * The scales of a song's keys, one octave up and back down, with the fingering Hanon gives
 * them in *The Virtuoso Pianist*, No. 39, "The 12 Major Scales, and the 12 Minor Scales"
 * (G. Schirmer, 1928): each major scale followed by its relative minor in two forms, which he
 * numbers 1 (harmonic) and 2 (melodic). He runs them over four octaves, the hands an octave
 * apart; here they span one, and the top note takes the finger he gives it where the scale
 * turns. The fingerings were read off his pages by hand.
 */

import {
  isKey,
  type KeyInfo,
  keyInfo,
  type Letter,
  type MusicalKey,
  type Pitch,
} from "@/features/library/musical-keys";

export type ScaleForm = "major" | "harmonic" | "melodic";

export interface ScaleNote {
  readonly pitch: Pitch;
  /** Its octave in scientific pitch notation: middle C starts octave 4. */
  readonly octave: number;
  /** The right hand's note as a MIDI number; the left hand plays it an octave lower. */
  readonly midi: number;
  /** The fingers that play it, 1 (the thumb) to 5. */
  readonly right: number;
  readonly left: number;
}

export interface Scale {
  readonly key: MusicalKey;
  readonly form: ScaleForm;
  /** How Hanon numbers the minor forms: 1 the harmonic, 2 the melodic; null for major. */
  readonly hanonForm: 1 | 2 | null;
  /** The key Hanon writes it in when he spells it the other way (F♯ major as G♭ major). */
  readonly hanonKey: MusicalKey | null;
  /** Fifteen notes: from the tonic up the octave, then back down, the top note once. */
  readonly notes: readonly ScaleNote[];
}

/**
 * Fingers for one octave, right hand then left, as eight digits from the tonic up: the last
 * is the top note's. A third and fourth string give the way down, from the top, where it is not
 * the way up backwards (melodic minors whose descent changes black keys for white).
 */
type Fingers = readonly [right: string, left: string, rightDown?: string, leftDown?: string];

/** Hanon's major scales, in his order. */
const MAJOR: Readonly<Record<string, Fingers>> = {
  "C major": ["12312345", "54321321"],
  "F major": ["12341234", "54321321"],
  "Bb major": ["21231234", "32143212"],
  "Eb major": ["21234123", "32143212"],
  "Ab major": ["23123123", "32143212"],
  "Db major": ["23123412", "32143212"],
  "Gb major": ["23412313", "43213212"],
  "B major": ["12312345", "43214321"],
  "E major": ["12312345", "54321321"],
  "A major": ["12312345", "54321321"],
  "D major": ["12312345", "54321321"],
  "G major": ["12312345", "54321321"],
};

/** Hanon's minor scales: the harmonic form, and the melodic one where its fingers differ. */
const MINOR: Readonly<Record<string, { harmonic: Fingers; melodic?: Fingers }>> = {
  "A minor": { harmonic: ["12312345", "54321321"] },
  "D minor": { harmonic: ["12312345", "54321321"] },
  "G minor": { harmonic: ["12312345", "54321321"] },
  "C minor": { harmonic: ["12312345", "54321321"] },
  "F minor": { harmonic: ["12341234", "54321321"] },
  "Bb minor": { harmonic: ["21231234", "21321432"] },
  "Eb minor": { harmonic: ["21234123", "21432132"] },
  "G# minor": {
    harmonic: ["23123123", "32143212"],
    melodic: ["23123123", "32143212", "32132143", "23123123"],
  },
  "C# minor": {
    harmonic: ["23123123", "32143212"],
    melodic: ["23123413", "32143212", "32132143"],
  },
  "F# minor": {
    harmonic: ["23123123", "43213212"],
    melodic: ["23123413", "43213212", "32132143"],
  },
  "B minor": { harmonic: ["12312345", "43214321"] },
  "E minor": { harmonic: ["12312345", "54321321"] },
};

/** Hanon's 24 keys in his order: each major key, then its relative minor. */
export const HANON_KEYS: readonly MusicalKey[] = [
  "C major",
  "A minor",
  "F major",
  "D minor",
  "Bb major",
  "G minor",
  "Eb major",
  "C minor",
  "Ab major",
  "F minor",
  "Db major",
  "Bb minor",
  "Gb major",
  "Eb minor",
  "B major",
  "G# minor",
  "E major",
  "C# minor",
  "A major",
  "F# minor",
  "D major",
  "B minor",
  "G major",
  "E minor",
];

/** Keys Hanon writes under their other name: the same keys of the piano, the same fingers. */
const HANON_SPELLING: Readonly<Partial<Record<MusicalKey, MusicalKey>>> = {
  "Cb major": "B major",
  "Ab minor": "G# minor",
  "F# major": "Gb major",
  "D# minor": "Eb minor",
  "C# major": "Db major",
  "A# minor": "Bb minor",
};

const LETTERS: readonly Letter[] = ["C", "D", "E", "F", "G", "A", "B"];
const SEMITONES: Readonly<Record<Letter, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** The octave the right hand starts in: the tonic just above middle C. */
const START_OCTAVE = 4;

/** A written note in an octave as a MIDI number: C4 (middle C) is 60, C♭4 is 59. */
export function midiOf(pitch: Pitch, octave: number): number {
  return 12 * (octave + 1) + SEMITONES[pitch.letter] + pitch.alter;
}

/** Whether a MIDI note is a black key. */
export function isBlackKey(midi: number): boolean {
  return [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12);
}

function raised(pitch: Pitch | undefined): Pitch {
  if (!pitch) throw new Error("a scale has seven notes");
  return { letter: pitch.letter, alter: pitch.alter + 1 };
}

/** The seven notes of a form from the tonic, going up and coming down. */
function degrees(info: KeyInfo, form: ScaleForm): { up: Pitch[]; down: Pitch[] } {
  const natural = [...info.scale];
  if (form === "major") return { up: natural, down: natural };
  const harmonic = natural.map((pitch, step) => (step === 6 ? raised(pitch) : pitch));
  if (form === "harmonic") return { up: harmonic, down: harmonic };
  const melodic = natural.map((pitch, step) => (step >= 5 ? raised(pitch) : pitch));
  return { up: melodic, down: natural };
}

function fingersOf(key: MusicalKey, form: ScaleForm): Fingers {
  const fingers =
    form === "major"
      ? MAJOR[key]
      : form === "melodic"
        ? (MINOR[key]?.melodic ?? MINOR[key]?.harmonic)
        : MINOR[key]?.harmonic;
  if (!fingers) throw new Error(`Hanon has no ${form} scale of ${key}`);
  return fingers;
}

function digits(text: string): number[] {
  return [...text].map(Number);
}

/** One of Hanon's scales of `key` (one of the 30 keys a signature can show) in `form`. */
export function scaleOf(key: MusicalKey, form: ScaleForm): Scale {
  const info = keyInfo(key);
  if (!info) throw new Error(`unknown key ${key}`);
  if ((info.mode === "major") !== (form === "major")) throw new Error(`${key} has no ${form}`);
  const hanonKey = HANON_SPELLING[key] ?? key;
  const [right, left, rightDown, leftDown] = fingersOf(hanonKey, form);
  const fingers = {
    right: { up: digits(right), down: digits(rightDown ?? [...right].reverse().join("")) },
    left: { up: digits(left), down: digits(leftDown ?? [...left].reverse().join("")) },
  };
  for (const hand of [fingers.right, fingers.left]) {
    if (hand.up.length !== 8 || hand.down.length !== 8 || hand.up[7] !== hand.down[0]) {
      throw new Error(`the fingers of ${hanonKey} ${form} do not turn on one top note`);
    }
  }
  const { up, down } = degrees(info, form);
  const tonicLetter = LETTERS.indexOf(info.tonic.letter);
  const note = (pitch: Pitch | undefined, step: number, right?: number, left?: number) => {
    if (!pitch || !right || !left) throw new Error(`no note or finger at step ${step}`);
    const octave = START_OCTAVE + Math.floor((tonicLetter + step) / 7);
    return { pitch, octave, midi: midiOf(pitch, octave), right, left };
  };
  const notes: ScaleNote[] = [];
  for (let step = 0; step <= 7; step++) {
    notes.push(note(up[step % 7], step, fingers.right.up[step], fingers.left.up[step]));
  }
  for (let step = 6; step >= 0; step--) {
    notes.push(note(down[step], step, fingers.right.down[7 - step], fingers.left.down[7 - step]));
  }
  return {
    key,
    form,
    hanonForm: form === "harmonic" ? 1 : form === "melodic" ? 2 : null,
    hanonKey: hanonKey === key ? null : hanonKey,
    notes,
  };
}

/** The scales Hanon practises in a key: the major scale, or the harmonic and melodic minors. */
export function scalesOfKey(key: MusicalKey): Scale[] {
  return keyInfo(key)?.mode === "minor"
    ? [scaleOf(key, "harmonic"), scaleOf(key, "melodic")]
    : [scaleOf(key, "major")];
}

/** A key the song is in, and where: its main key, or the sections of its analysis. */
export interface SongKey {
  readonly key: MusicalKey;
  readonly main: boolean;
  /** The labels of the analysed sections in this key, in order. */
  readonly sections: readonly string[];
}

/**
 * The keys of a song, each once: its main key first, then the others it passes through, then
 * those of the analysed sections not listed yet. Text that is not a key is left out.
 */
export function songKeys(
  main: string | null | undefined,
  others: readonly string[],
  sections: readonly { readonly label: string; readonly key: string }[],
): SongKey[] {
  const order = [main, ...others, ...sections.map((section) => section.key)].filter(isKey);
  return [...new Set(order)].map((key) => ({
    key,
    main: key === main,
    sections: [...new Set(sections.filter((section) => section.key === key).map((s) => s.label))],
  }));
}

/**
 * The accidental each note needs, written as a score would: the key signature holds through
 * the scale, and a note altered otherwise shows its sign, which then holds for that note (♮
 * cancels the signature or an earlier sign). Alterations: 1 a sharp, -1 a flat, 0 a natural.
 */
export function accidentalsOf(notes: readonly ScaleNote[], key: KeyInfo): (number | null)[] {
  const held = new Map<string, number>();
  // The natural scale holds each letter as the signature alters it.
  const signed = (letter: Letter) => key.scale.find((pitch) => pitch.letter === letter)?.alter ?? 0;
  return notes.map(({ pitch, octave }) => {
    const place = `${pitch.letter}${octave}`;
    const current = held.get(place) ?? signed(pitch.letter);
    if (current === pitch.alter) return null;
    held.set(place, pitch.alter);
    return pitch.alter;
  });
}

/** Seconds a note lasts at `tempo` quarter notes a minute: Hanon's sixteenths, four a beat. */
export function noteLength(tempo: number): number {
  return 60 / tempo / 4;
}

/** The tempos offered, quarter notes a minute: Hanon asks for 60 to 120. */
export const TEMPOS = [40, 60, 80, 100, 120] as const;
