/**
 * The Exams tab's questions: made up on the spot from the theory (keys, intervals, chords,
 * numerals, cadences… in any key), some to answer by ear, the ones written by hand in each
 * theory section, and questions on the user's own analysed songs. Every question is written in
 * both languages and has one right answer among two to four options.
 */

import { mentionsOf } from "@/features/glossary/find-terms";
import { TERMS, type Term } from "@/features/glossary/terms";
import { chordKey } from "@/features/harmony/notation";
import { HANON_KEYS, midiOf, scaleOf } from "@/features/harmony/scales";
import {
  matchMusician,
  matchPeriod,
  matchStyle,
  normaliseName,
  type SongMeta,
} from "@/features/history/match";
import { MUSICIANS, type Musician } from "@/features/history/musicians";
import {
  allHistoryQuestions,
  allStyles,
  type HistoryQuestion,
  PERIODS,
  type Period,
  type PeriodId,
  periodById,
} from "@/features/history/periods";
import {
  alteredBySignature,
  isKey,
  KEYS,
  type KeyInfo,
  keyInfo,
  type MusicalKey,
  noteName,
  type Pitch,
} from "@/features/library/musical-keys";
import {
  type Chord,
  type ChordQuality,
  chordPitches,
  type Interval,
  intervalBetween,
  intervalSemitones,
  LETTERS,
  type Mode,
  type Note,
  noteMidi,
  numeralChord,
  parseInterval,
  parseNote,
  parsePitch,
  parseSymbol,
  parseTonality,
  pitchClass,
  pitchText,
  sameSound,
  scaleFrom,
  symbolOf,
  type Tonality,
  tonalityText,
  transpose,
  transposePitch,
  usualFunction,
} from "@/features/music/theory";
import { numeralTopic, REMARK_TOPICS, SECTIONS, topicById } from "@/features/theory/content";
import type { AnalysedSong } from "@/features/theory/occurrences";
import { type Text, tx } from "@/features/theory/text";
import type { BankQuestion, ExampleSpec, Section } from "@/features/theory/topics";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import { type Random, randomFrom } from "./random";

/** The area of the questions on the user's songs (the others are the theory's sections). */
export const SONGS_AREA = "songs";
/** The area of the questions on the Glossary tab's words. */
export const GLOSSARY_AREA = "glossary";
/** The area of the questions on the History tab's periods, styles and musicians. */
export const HISTORY_AREA = "history";
/** The area of the user's own written questions. */
export const CUSTOM_AREA = "custom";

/** Every built-in area an exam can cover, in the order the tab shows them. */
export const AREAS: readonly string[] = [
  ...SECTIONS.map((section) => section.id),
  GLOSSARY_AREA,
  HISTORY_AREA,
  SONGS_AREA,
];

/** Every area the Exams tab offers, including user-authored questions. */
export const ALL_AREAS: readonly string[] = [...AREAS, CUSTOM_AREA];

/** An area's name. */
export function areaTitle(area: string): Text {
  const section = SECTIONS.find((candidate) => candidate.id === area);
  if (section) return section.title;
  if (area === GLOSSARY_AREA) return tx("Diccionario", "Glossary");
  if (area === HISTORY_AREA) return tx("Historia", "History");
  if (area === CUSTOM_AREA) return tx("Tus preguntas", "Your questions");
  return tx("Tus canciones", "Your songs");
}

/** A bar of a song's analysis. */
export interface Place {
  readonly videoId: string;
  readonly section: number;
  readonly bar: number;
}

/** An entry in the History tab that explains a question. */
export interface HistoryRef {
  readonly period: PeriodId;
  readonly style?: string;
  readonly musician?: string;
}

export interface Question {
  /** What it asks, so that one exam never asks it twice. */
  readonly id: string;
  /** The theory section it reviews, or {@link SONGS_AREA}. */
  readonly area: string;
  /** Where the Theory tab explains it. */
  readonly topic?: string;
  /** Markdown; code is notation. */
  readonly prompt: Text;
  readonly options: readonly Text[];
  /** The right option's index. */
  readonly answer: number;
  readonly explanation?: Text;
  readonly example?: ExampleSpec;
  /** Its example is heard, not seen, until it is answered. */
  readonly ear?: boolean;
  /** The bar of a song's analysis it asks about. */
  readonly place?: Place;
  /** The Glossary tab's entry that explains it. */
  readonly term?: string;
  /** The History tab's entry that explains it. */
  readonly history?: HistoryRef;
}

// ---------------------------------------------------------------------------------------------
// Writing in both languages

type Language = "es" | "en";

function both(make: (language: Language) => string): Text {
  return tx(make("es"), make("en"));
}

const code = (text: string) => `\`${text}\``;

function listed(items: readonly string[], language: Language): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} ${language === "es" ? "y" : "and"} ${items.at(-1)}`;
}

function names(pitches: readonly Pitch[], language: Language): string {
  return pitches.map((pitch) => noteName(pitch, language)).join(" ");
}

const MODE_WORDS = {
  es: { major: "mayor", minor: "menor" },
  en: { major: "major", minor: "minor" },
} as const;

function tonalityName(key: Tonality, language: Language): string {
  return `${noteName(key.tonic, language)} ${MODE_WORDS[language][key.mode]}`;
}

function keyText(info: KeyInfo): Text {
  return both((language) => tonalityName(info, language));
}

function known(key: MusicalKey): KeyInfo {
  const info = keyInfo(key);
  if (!info) throw new Error(`unknown key ${key}`);
  return info;
}

/** The keys with at most `accidentals` sharps or flats, of one mode or both. */
function keysWithin(accidentals: number, mode?: Mode): KeyInfo[] {
  return KEYS.map(known).filter(
    (info) => Math.abs(info.signature) <= accidentals && (!mode || info.mode === mode),
  );
}

function signatureText(signature: number, language: Language): string {
  const count = Math.abs(signature);
  if (language === "es") {
    if (count === 0) return "ninguna alteración";
    const word = signature > 0 ? "sostenido" : "bemol";
    return `${count} ${count === 1 ? word : signature > 0 ? "sostenidos" : "bemoles"}`;
  }
  if (count === 0) return "no sharps or flats";
  return `${count} ${signature > 0 ? "sharp" : "flat"}${count === 1 ? "" : "s"}`;
}

function ordinal(number: number, language: Language): string {
  if (language === "es") return `${number}º`;
  const suffix = number === 1 ? "st" : number === 2 ? "nd" : number === 3 ? "rd" : "th";
  return `${number}${suffix}`;
}

const INTERVAL_QUALITY = {
  es: { P: "justa", M: "mayor", m: "menor", A: "aumentada", d: "disminuida" },
  en: { P: "Perfect", M: "Major", m: "Minor", A: "Augmented", d: "Diminished" },
} as const;

/** "3ª mayor", "Major 3rd". */
export function intervalName(interval: Interval): Text {
  return both((language) => {
    if (language === "es") return `${interval.number}ª ${INTERVAL_QUALITY.es[interval.quality]}`;
    const number = interval.number === 8 ? "octave" : ordinal(interval.number, "en");
    return `${INTERVAL_QUALITY.en[interval.quality]} ${number}`;
  });
}

/** "a major 3rd", "an augmented 4th", "an F". */
function article(text: string): string {
  return `${/^([aeiou]|[AEF](?![a-z]))/i.test(text) ? "an" : "a"} ${text}`;
}

/** "1 semitono", "3 semitonos"; "1 half step", "3 half steps". */
function steps(count: number, language: Language): string {
  if (language === "es") return `${count} semitono${count === 1 ? "" : "s"}`;
  return `${count} half step${count === 1 ? "" : "s"}`;
}

// ---------------------------------------------------------------------------------------------
// Notes on the staff

function noteText(note: Note): string {
  return `${pitchText(note.pitch)}${note.octave}`;
}

/** `pitch` in the lowest octave that reaches `floor` (a MIDI number). */
function noteFrom(pitch: Pitch, floor: number): Note {
  for (let octave = 0; octave < 9; octave++) {
    if (midiOf(pitch, octave) >= floor) return { pitch, octave };
  }
  throw new Error(`no octave of ${pitchText(pitch)} reaches ${floor}`);
}

/** Pitches stacked upwards: the first from `floor`, each of the others above the one before. */
function stacked(pitches: readonly Pitch[], floor: number): Note[] {
  const notes: Note[] = [];
  let next = floor;
  for (const pitch of pitches) {
    const note = noteFrom(pitch, next);
    notes.push(note);
    next = noteMidi(note) + 1;
  }
  return notes;
}

/** Notes sounding together for `beats`. */
function together(notes: readonly Note[], beats: number): string {
  return notes.map((note) => `${noteText(note)}${beats === 1 ? "" : `:${beats}`}`).join(" ");
}

/** A chord on the grand staff: its bass in the bass clef, three notes close above middle C. */
function voiced(chord: Chord): string {
  const start = chord.pitches.findIndex((pitch) => pitchClass(pitch) === pitchClass(chord.bass));
  const after = [...chord.pitches.slice(start + 1), ...chord.pitches.slice(0, start + 1)];
  const upper = stacked(after.slice(0, 3), 60);
  return together([noteFrom(chord.bass, 43), ...upper], 2);
}

/** Whether every pitch is written with one accidental at most. */
function plain(pitches: readonly Pitch[]): boolean {
  return pitches.every((pitch) => Math.abs(pitch.alter) <= 1);
}

const ROOTS = ["C", "D", "E", "F", "G", "A", "B", "Bb", "Eb", "Ab", "F#", "Db"].flatMap(
  (text) => parsePitch(text) ?? [],
);
const WHITE = LETTERS.map((letter): Pitch => ({ letter, alter: 0 }));

/**
 * An example moved by an interval: its notes, its chord symbols and its key (the numerals stay
 * as they are). Null when a note or the key would need a double sharp or flat, or the key no
 * signature shows.
 */
export function transposeExample(
  spec: ExampleSpec,
  by: Interval,
  down = false,
): ExampleSpec | null {
  const tonality = spec.key ? parseTonality(spec.key) : null;
  const key = tonality
    ? tonalityText({ tonic: transposePitch(tonality.tonic, by, down), mode: tonality.mode })
    : undefined;
  if (key !== undefined && !isKey(key)) return null;
  let fails = false;
  const move = (pitch: Pitch) => {
    const moved = transposePitch(pitch, by, down);
    if (Math.abs(moved.alter) > 1) fails = true;
    return moved;
  };
  const token = (text: string): string => {
    if (text.startsWith("=")) return text;
    if (text.startsWith("^")) {
      const chord = parseSymbol(text.slice(1));
      if (!chord?.root || chord.quality === null) {
        fails = true;
        return text;
      }
      return `^${symbolOf(move(chord.root), chord.quality, move(chord.bass))}`;
    }
    const match = /^([A-G](?:##|#|x|bb|b)?-?\d)(.*)$/.exec(text);
    const note = match ? parseNote(match[1] ?? "") : null;
    if (!match || !note) {
      fails = true;
      return text;
    }
    const moved = transpose(note, by, down);
    if (Math.abs(moved.pitch.alter) > 1) fails = true;
    return `${noteText(moved)}${match[2] ?? ""}`;
  };
  const notes = spec.notes
    .split("|")
    .map((bar) =>
      bar
        .split(",")
        .map((column) => column.trim().split(/\s+/).map(token).join(" "))
        .join(", "),
    )
    .join(" | ");
  return fails ? null : { ...spec, notes, ...(key && { key: key as MusicalKey }) };
}

// ---------------------------------------------------------------------------------------------
// Questions

interface Draft {
  readonly id: string;
  readonly area: string;
  readonly topic?: string;
  readonly prompt: Text;
  readonly right: Text;
  readonly wrong: readonly Text[];
  readonly explanation?: Text;
  readonly example?: ExampleSpec;
  readonly ear?: boolean;
  readonly place?: Place;
  readonly term?: string;
  readonly history?: HistoryRef;
}

/** A question with the right answer and up to three wrong ones, in random order. */
function ask(rng: Random, { right, wrong, ...question }: Draft): Question | null {
  const seen = { es: new Set([right.es]), en: new Set([right.en]) };
  const chosen: Text[] = [];
  for (const option of rng.shuffle(wrong)) {
    if (seen.es.has(option.es) || seen.en.has(option.en)) continue;
    seen.es.add(option.es);
    seen.en.add(option.en);
    chosen.push(option);
    if (chosen.length === 3) break;
  }
  if (chosen.length === 0) return null;
  const options = rng.shuffle([right, ...chosen]);
  return { ...question, options, answer: options.indexOf(right) };
}

/** The same question with its options in a new order. */
export function reshuffled(question: Question, rng: Random): Question {
  const right = question.options[question.answer];
  const options = rng.shuffle(question.options);
  return { ...question, options, answer: right ? options.indexOf(right) : question.answer };
}

function fromBank(rng: Random, section: Section, question: BankQuestion, index: number) {
  const [right, ...wrong] = question.options;
  if (!right) return null;
  return ask(rng, {
    id: `bank:${section.id}:${index}`,
    area: section.id,
    topic: question.topic,
    prompt: question.prompt,
    right,
    wrong,
    explanation: question.explanation,
    example: question.example,
  });
}

function fromHistoryBank(rng: Random, question: HistoryQuestion, index: number) {
  const [right, ...wrong] = question.options;
  if (!right) return null;
  return ask(rng, {
    id: `history-bank:${question.period}:${index}`,
    area: HISTORY_AREA,
    history: {
      period: question.period,
      ...(question.style && { style: question.style }),
      ...(question.musician && { musician: question.musician }),
    },
    prompt: question.prompt,
    right,
    wrong,
    explanation: question.explanation,
  });
}

export interface Generator {
  readonly area: string;
  /** Its questions are answered by ear. */
  readonly ear?: boolean;
  /** Tries at it per exam, when it can ask many different things (the default is {@link ATTEMPTS}). */
  readonly attempts?: number;
  readonly make: (
    rng: Random,
    songs: readonly AnalysedSong[],
    library?: readonly SongMeta[],
  ) => Question | null;
}

// Basics ---------------------------------------------------------------------------------------

const INTERVALS = ["m2", "M2", "m3", "M3", "P4", "A4", "d5", "P5", "m6", "M6", "m7", "M7", "P8"]
  .map(parseInterval)
  .filter((interval): interval is Interval => interval !== null);
const EAR_INTERVALS = INTERVALS.filter((interval) => interval.quality !== "d");

function semitones(interval: Interval): number {
  return intervalSemitones(interval) ?? 0;
}

const readNote: Generator = {
  area: "basics",
  make: (rng) => {
    const clef = rng.pick(["treble", "bass"] as const);
    const [low, high] = clef === "treble" ? [60, 81] : [40, 60];
    const candidates = WHITE.flatMap((pitch) =>
      [2, 3, 4, 5].map((octave): Note => ({ pitch, octave })),
    ).filter((note) => noteMidi(note) >= low && noteMidi(note) <= high);
    const { pitch: white, octave } = rng.pick(candidates);
    const alter = rng.chance(0.25) ? rng.pick([1, -1]) : 0;
    const pitch: Pitch = { letter: white.letter, alter };
    const index = LETTERS.indexOf(pitch.letter);
    const wrong = [-2, -1, 1, 2].map(
      (step): Pitch => ({
        letter: LETTERS[(index + step + 7) % 7] ?? "C",
        alter,
      }),
    );
    if (alter !== 0) wrong.push({ letter: pitch.letter, alter: 0 });
    return ask(rng, {
      id: `read:${clef}:${noteText({ pitch, octave })}`,
      area: "basics",
      topic: "basics.notes",
      prompt: tx("¿Qué nota es?", "Which note is this?"),
      right: both((language) => noteName(pitch, language)),
      wrong: wrong.map((other) => both((language) => noteName(other, language))),
      explanation:
        clef === "treble"
          ? tx(
              "En clave de sol, las líneas son, de abajo arriba, Mi Sol Si Re Fa, y los espacios Fa La Do Mi. Do central lleva una línea adicional por debajo.",
              "In the treble clef the lines are, from the bottom, E G B D F, and the spaces F A C E. Middle C takes a ledger line below.",
            )
          : tx(
              "En clave de fa, las líneas son, de abajo arriba, Sol Si Re Fa La, y los espacios La Do Mi Sol. Do central lleva una línea adicional por encima.",
              "In the bass clef the lines are, from the bottom, G B D F A, and the spaces A C E G. Middle C takes a ledger line above.",
            ),
      example: { notes: `${noteText({ pitch, octave })}:4`, staves: clef },
    });
  },
};

const nameInterval: Generator = {
  area: "basics",
  make: (rng) => {
    const interval = rng.pick(INTERVALS);
    const from: Note = {
      pitch: { letter: rng.pick(LETTERS), alter: rng.chance(0.2) ? rng.pick([1, -1]) : 0 },
      octave: 4,
    };
    const to = transpose(from, interval);
    if (!plain([from.pitch, to.pitch])) return null;
    const letters = Array.from(
      { length: interval.number },
      (_, step): Pitch => ({
        letter: LETTERS[(LETTERS.indexOf(from.pitch.letter) + step) % 7] ?? "C",
        alter: 0,
      }),
    );
    const wrong = INTERVALS.filter(
      (other) =>
        other !== interval &&
        (other.number === interval.number || Math.abs(semitones(other) - semitones(interval)) <= 1),
    );
    const name = intervalName(interval);
    return ask(rng, {
      id: `interval:${interval.quality}${interval.number}:${noteText(from)}`,
      area: "basics",
      topic: "basics.intervals",
      prompt: tx("¿Qué intervalo es?", "Which interval is this?"),
      right: name,
      wrong: wrong.map(intervalName),
      explanation: both((language) =>
        language === "es"
          ? `${noteName(from.pitch, "es")}–${noteName(to.pitch, "es")}: ${interval.number} notas contando las dos (${names(letters, "es")}) y ${steps(semitones(interval), "es")}, una ${name.es}.`
          : `${noteName(from.pitch, "en")}–${noteName(to.pitch, "en")}: ${interval.number} letter names counting both (${names(letters, "en")}) and ${steps(semitones(interval), "en")}, ${article(name.en.toLowerCase())}.`,
      ),
      example: { notes: `${noteText(from)}, ${noteText(to)}, ${together([from, to], 2)}` },
    });
  },
};

const intervalSize: Generator = {
  area: "basics",
  make: (rng) => {
    const interval = rng.pick(INTERVALS);
    const size = semitones(interval);
    const name = intervalName(interval);
    const count = (number: number) => both(() => String(number));
    return ask(rng, {
      id: `semitones:${interval.quality}${interval.number}`,
      area: "basics",
      topic: "basics.intervals",
      prompt: both((language) =>
        language === "es"
          ? `¿Cuántos semitonos tiene una ${name.es}?`
          : `How many half steps are in ${article(name.en.toLowerCase())}?`,
      ),
      right: count(size),
      wrong: [size - 2, size - 1, size + 1, size + 2].filter((other) => other > 0).map(count),
      explanation: both((language) => {
        const example = transpose({ pitch: { letter: "C", alter: 0 }, octave: 4 }, interval);
        const pair = `${noteName({ letter: "C", alter: 0 }, language)}–${noteName(example.pitch, language)}`;
        return language === "es"
          ? `${steps(size, "es")}, como ${pair}.`
          : `${steps(size, "en")}, as ${pair}.`;
      }),
    });
  },
};

const hearInterval: Generator = {
  area: "basics",
  ear: true,
  make: (rng) => {
    const interval = rng.pick(EAR_INTERVALS);
    const from = noteFrom(rng.pick(WHITE.slice(0, 5)), 60);
    const to = transpose(from, interval);
    const wrong = EAR_INTERVALS.filter(
      (other) => other !== interval && Math.abs(semitones(other) - semitones(interval)) <= 3,
    );
    return ask(rng, {
      id: `ear-interval:${interval.quality}${interval.number}`,
      area: "basics",
      topic: "basics.intervals",
      prompt: tx("Escucha: ¿qué intervalo suena?", "Listen: which interval is it?"),
      right: intervalName(interval),
      wrong: wrong.map(intervalName),
      explanation: both((language) =>
        language === "es"
          ? `${noteName(from.pitch, "es")}–${noteName(to.pitch, "es")}: ${steps(semitones(interval), "es")}.`
          : `${noteName(from.pitch, "en")}–${noteName(to.pitch, "en")}: ${steps(semitones(interval), "en")}.`,
      ),
      example: { notes: `${noteText(from)}, ${noteText(to)}, ${together([from, to], 2)}` },
      ear: true,
    });
  },
};

// Scales ---------------------------------------------------------------------------------------

const DEGREES: readonly Text[] = [
  tx("Tónica", "Tonic"),
  tx("Supertónica", "Supertonic"),
  tx("Mediante", "Mediant"),
  tx("Subdominante", "Subdominant"),
  tx("Dominante", "Dominant"),
  tx("Superdominante", "Submediant"),
  tx("Sensible", "Leading tone"),
];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII"];

function degreeName(degree: number): Text {
  return DEGREES[degree] ?? tx("", "");
}

const signatureKey: Generator = {
  area: "scales",
  make: (rng) => {
    const info = rng.pick(keysWithin(6));
    const wrong = keysWithin(7, info.mode).filter((other) =>
      [
        info.signature - 2,
        info.signature - 1,
        info.signature + 1,
        info.signature + 2,
        -info.signature,
      ]
        .filter((signature) => signature !== info.signature)
        .includes(other.signature),
    );
    const relative = known(info.relative);
    return ask(rng, {
      id: `signature-key:${info.key}`,
      area: "scales",
      topic: "scales.signatures",
      prompt: both((language) => {
        const mode = MODE_WORDS[language][info.mode];
        if (language === "es") {
          return info.signature === 0
            ? `¿Qué tonalidad **${mode}** no lleva alteraciones en la armadura?`
            : `¿Qué tonalidad **${mode}** tiene ${signatureText(info.signature, "es")} en la armadura?`;
        }
        return `Which **${mode}** key has ${signatureText(info.signature, "en")} in its key signature?`;
      }),
      right: keyText(info),
      wrong: wrong.map(keyText),
      explanation: both((language) => {
        const altered = info.accidentals.map((pitch) => noteName(pitch, language));
        const other = tonalityName(relative, language);
        if (language === "es") {
          return `${tonalityName(info, "es")}: ${altered.length ? listed(altered, "es") : "sin alteraciones"}. Su relativo, ${other}, tiene la misma armadura.`;
        }
        return `${tonalityName(info, "en")}: ${altered.length ? listed(altered, "en") : "no sharps or flats"}. Its relative, ${other}, has the same signature.`;
      }),
    });
  },
};

const keySignature: Generator = {
  area: "scales",
  make: (rng) => {
    const info = rng.pick(keysWithin(6));
    const option = (signature: number) =>
      both((language) =>
        signature === 0
          ? language === "es"
            ? "Ninguna"
            : "None"
          : signatureText(signature, language),
      );
    const s = info.signature;
    return ask(rng, {
      id: `key-signature:${info.key}`,
      area: "scales",
      topic: "scales.signatures",
      prompt: both((language) =>
        language === "es"
          ? `¿Cuántas alteraciones tiene la armadura de ${tonalityName(info, "es")}?`
          : `How many sharps or flats are in the key signature of ${tonalityName(info, "en")}?`,
      ),
      right: option(s),
      wrong: [s - 2, s - 1, s + 1, s + 2, -s]
        .filter((other) => other !== s && Math.abs(other) <= 7)
        .map(option),
      explanation: both((language) => {
        const altered = info.accidentals.map((pitch) => noteName(pitch, language));
        if (altered.length === 0) {
          return language === "es" ? "No lleva ninguna." : "It has none.";
        }
        return `${tonalityName(info, language)}: ${listed(altered, language)}.`;
      }),
    });
  },
};

const relativeKey: Generator = {
  area: "scales",
  make: (rng) => {
    const info = rng.pick(keysWithin(5));
    const relative = known(info.relative);
    const other: Mode = info.mode === "major" ? "minor" : "major";
    const near = keysWithin(7, other).filter((candidate) => {
      const distance = Math.abs(candidate.signature - info.signature);
      return distance >= 1 && distance <= 2;
    });
    const parallel: Tonality = { tonic: info.tonic, mode: other };
    const [major, minor] = info.mode === "major" ? [info, relative] : [relative, info];
    return ask(rng, {
      id: `relative:${info.key}`,
      area: "scales",
      topic: "scales.relative",
      prompt: both((language) =>
        language === "es"
          ? `¿Cuál es el relativo ${MODE_WORDS.es[other]} de ${tonalityName(info, "es")}?`
          : `What is the relative ${MODE_WORDS.en[other]} of ${tonalityName(info, "en")}?`,
      ),
      right: keyText(relative),
      wrong: [both((language) => tonalityName(parallel, language)), ...near.map(keyText)],
      explanation: both((language) =>
        language === "es"
          ? `Comparten armadura (${signatureText(info.signature, "es")}). El relativo menor está una 3ª menor por debajo: ${noteName(major.tonic, "es")} → ${noteName(minor.tonic, "es")}.`
          : `They share a key signature (${signatureText(info.signature, "en")}). The relative minor is a minor 3rd below: ${noteName(major.tonic, "en")} → ${noteName(minor.tonic, "en")}.`,
      ),
    });
  },
};

/** A note of a key as its music writes it: with its ♮ where the signature alters the letter. */
function inKey(info: KeyInfo, pitch: Pitch): Text {
  return both((language) =>
    noteName(pitch, language, pitch.alter === 0 && alteredBySignature(info, pitch.letter)),
  );
}

const degreeNote: Generator = {
  area: "scales",
  make: (rng) => {
    const info = rng.pick(keysWithin(5));
    const degree = rng.int(7);
    const leading = degree === 6 && info.mode === "minor" && info.leadingTone;
    const pitch = leading ? (info.leadingTone as Pitch) : (info.scale[degree] as Pitch);
    const wrong = info.scale.filter((_, index) => index !== degree || leading);
    const name = degreeName(degree);
    return ask(rng, {
      id: `degree-note:${info.key}:${degree}`,
      area: "scales",
      topic: leading ? "scales.minor" : "scales.degrees",
      prompt: both((language) =>
        language === "es"
          ? `¿Cuál es la ${name.es.toLowerCase()} de ${tonalityName(info, "es")}?`
          : `What is the ${name.en.toLowerCase()} of ${tonalityName(info, "en")}?`,
      ),
      right: inKey(info, pitch),
      wrong: wrong.map((other) => inKey(info, other)),
      explanation: both((language) => {
        const scale = names(info.scale, language);
        if (language === "es") {
          return `${tonalityName(info, "es")}: ${scale}. La ${name.es.toLowerCase()} es el ${ordinal(degree + 1, "es")} grado${leading ? ", que en menor se eleva para quedar a un semitono de la tónica" : ""}.`;
        }
        return `${tonalityName(info, "en")}: ${scale}. The ${name.en.toLowerCase()} is the ${ordinal(degree + 1, "en")} degree${leading ? ", raised in minor to lie a half step below the tonic" : ""}.`;
      }),
    });
  },
};

const degreeOfNote: Generator = {
  area: "scales",
  make: (rng) => {
    const info = rng.pick(keysWithin(5, "major"));
    const degree = rng.int(7);
    const pitch = info.scale[degree] as Pitch;
    const option = (index: number) =>
      both((language) => `${(DEGREES[index] ?? tx("", ""))[language]} (${ROMAN[index]})`);
    return ask(rng, {
      id: `degree-of:${info.key}:${degree}`,
      area: "scales",
      topic: "scales.degrees",
      prompt: both((language) =>
        language === "es"
          ? `En ${tonalityName(info, "es")}, ¿qué grado es ${noteName(pitch, "es")}?`
          : `In ${tonalityName(info, "en")}, which degree is ${noteName(pitch, "en")}?`,
      ),
      right: option(degree),
      wrong: [0, 1, 2, 3, 4, 5, 6].filter((index) => index !== degree).map(option),
      explanation: both(
        (language) =>
          `${tonalityName(info, language)}: ${info.scale
            .map((note, index) => `${noteName(note, language)} (${ROMAN[index]})`)
            .join(" ")}.`,
      ),
    });
  },
};

const FINGERS: readonly Text[] = [
  tx("1 (pulgar)", "1 (thumb)"),
  tx("2", "2"),
  tx("3", "3"),
  tx("4", "4"),
  tx("5 (meñique)", "5 (little finger)"),
];

const hanonFinger: Generator = {
  area: "scales",
  make: (rng) => {
    const key = rng.pick(HANON_KEYS.filter((candidate) => known(candidate).mode === "major"));
    const scale = scaleOf(key, "major");
    const hand = rng.pick(["right", "left"] as const);
    const index = 1 + rng.int(6);
    const marked = scale.notes[index];
    if (!marked) return null;
    const finger = marked[hand];
    const up = scale.notes.slice(0, 8);
    const shift = hand === "left" ? 1 : 0;
    const info = known(key);
    return ask(rng, {
      id: `hanon:${key}:${hand}:${index}`,
      area: "scales",
      topic: "scales.fingering",
      prompt: both((language) => {
        const note = noteName(marked.pitch, language);
        return language === "es"
          ? `En la escala de ${tonalityName(info, "es")} de Hanon, subiendo con la mano ${hand === "right" ? "derecha" : "izquierda"}, ¿qué dedo toca la nota marcada (${note})?`
          : `In Hanon's ${tonalityName(info, "en")} scale, going up with the ${hand} hand, which finger plays the marked note (${note})?`;
      }),
      right: FINGERS[finger - 1] ?? tx("", ""),
      wrong: FINGERS.filter((_, other) => other !== finger - 1),
      explanation: both((language) => {
        const fingers = up.map((note) => note[hand]).join(" ");
        const spelled = scale.hanonKey ? known(scale.hanonKey) : null;
        if (language === "es") {
          return `Mano ${hand === "right" ? "derecha" : "izquierda"}, subiendo: ${fingers}.${spelled ? ` Hanon la escribe en ${tonalityName(spelled, "es")}.` : ""}`;
        }
        return `${hand === "right" ? "Right" : "Left"} hand, going up: ${fingers}.${spelled ? ` Hanon writes it in ${tonalityName(spelled, "en")}.` : ""}`;
      }),
      example: {
        notes: up
          .map(
            (note, at) =>
              `${noteText({ pitch: note.pitch, octave: note.octave - shift })}${at === 7 ? "" : ":0.5"}${at === index ? "!" : ""}`,
          )
          .join(", "),
        key,
        staves: hand === "left" ? "bass" : "treble",
      },
    });
  },
};

const SCALE_FORMS = ["major", "natural", "harmonic", "melodic"] as const;
type ScaleKind = (typeof SCALE_FORMS)[number];
const SCALE_NAMES: Readonly<Record<ScaleKind, Text>> = {
  major: tx("Mayor", "Major"),
  natural: tx("Menor natural", "Natural minor"),
  harmonic: tx("Menor armónica", "Harmonic minor"),
  melodic: tx("Menor melódica", "Melodic minor"),
};
const SCALE_HINTS: Readonly<Record<ScaleKind, Text>> = {
  major: tx(
    "tono, tono, semitono, tono, tono, tono, semitono",
    "whole, whole, half, whole, whole, whole, half",
  ),
  natural: tx("la 3ª, la 6ª y la 7ª menores", "a minor 3rd, 6th and 7th"),
  harmonic: tx(
    "la 7ª elevada deja una 2ª aumentada entre la 6ª y la 7ª",
    "the raised 7th leaves an augmented 2nd between the 6th and the 7th",
  ),
  melodic: tx("sube con la 6ª y la 7ª elevadas", "it rises with the 6th and 7th raised"),
};

function scalePitches(tonic: Pitch, kind: ScaleKind): Pitch[] {
  const pitches = scaleFrom(tonic, kind === "major" ? "major" : "minor");
  const raise = (index: number) => {
    const pitch = pitches[index] as Pitch;
    pitches[index] = { letter: pitch.letter, alter: pitch.alter + 1 };
  };
  if (kind === "harmonic" || kind === "melodic") raise(6);
  if (kind === "melodic") raise(5);
  return pitches;
}

const hearScale: Generator = {
  area: "scales",
  ear: true,
  make: (rng) => {
    const tonic = rng.pick(WHITE.slice(0, 6));
    const kind = rng.pick(SCALE_FORMS);
    const pitches = scalePitches(tonic, kind);
    const notes = stacked([...pitches, tonic], tonic.letter === "A" ? 57 : 60);
    return ask(rng, {
      id: `ear-scale:${kind}`,
      area: "scales",
      topic: kind === "major" ? "scales.major" : "scales.minor",
      prompt: tx("Escucha: ¿qué escala es?", "Listen: which scale is it?"),
      right: SCALE_NAMES[kind],
      wrong: SCALE_FORMS.filter((other) => other !== kind).map((other) => SCALE_NAMES[other]),
      explanation: both(
        (language) =>
          `${SCALE_NAMES[kind][language]}: ${SCALE_HINTS[kind][language]} (${names(pitches, language)}).`,
      ),
      example: {
        notes: notes.map((note, at) => `${noteText(note)}${at === 7 ? ":2" : ":0.5"}`).join(", "),
        tempo: 80,
      },
      ear: true,
    });
  },
};

// Chords ---------------------------------------------------------------------------------------

const TRIADS = ["", "m", "o", "+"] as const satisfies readonly ChordQuality[];
const TRIAD_NAMES: Readonly<Record<(typeof TRIADS)[number], Text>> = {
  "": tx("Mayor", "Major"),
  m: tx("Menor", "Minor"),
  o: tx("Disminuida", "Diminished"),
  "+": tx("Aumentada", "Augmented"),
};
const SEVENTHS = ["7", "maj7", "m7", "ø7", "o7"] as const satisfies readonly ChordQuality[];
const SEVENTH_NAMES: Readonly<Record<(typeof SEVENTHS)[number], Text>> = {
  "7": tx("Séptima de dominante", "Dominant seventh"),
  maj7: tx("Séptima mayor", "Major seventh"),
  m7: tx("Séptima menor", "Minor seventh"),
  ø7: tx("Semidisminuido", "Half-diminished"),
  o7: tx("Séptima disminuida", "Diminished seventh"),
};
const SEVENTH_HINTS: Readonly<Record<(typeof SEVENTHS)[number], Text>> = {
  "7": tx("tríada mayor y 7ª menor", "a major triad and a minor 7th"),
  maj7: tx("tríada mayor y 7ª mayor", "a major triad and a major 7th"),
  m7: tx("tríada menor y 7ª menor", "a minor triad and a minor 7th"),
  ø7: tx("tríada disminuida y 7ª menor", "a diminished triad and a minor 7th"),
  o7: tx("tríada disminuida y 7ª disminuida", "a diminished triad and a diminished 7th"),
};

/** How a chord is built from its root: "Re–Fa♯: 3ª mayor; Re–La: 5ª justa". */
function built(notes: readonly Note[], language: Language): string {
  const [root, ...rest] = notes;
  if (!root) return "";
  return rest
    .map((note) => {
      const interval = intervalBetween(root, note);
      const name = interval ? intervalName(interval)[language] : "?";
      return `${noteName(root.pitch, language)}–${noteName(note.pitch, language)}: ${language === "es" ? name : name.toLowerCase()}`;
    })
    .join("; ");
}

const triadQuality: Generator = {
  area: "chords",
  make: (rng) => {
    const root = rng.pick(ROOTS);
    const quality = rng.pick(TRIADS);
    const pitches = chordPitches(root, quality);
    if (!plain(pitches)) return null;
    const notes = stacked(pitches, 60);
    return ask(rng, {
      id: `triad:${pitchText(root)}${quality}`,
      area: "chords",
      topic: "chords.triads",
      prompt: tx("¿Qué tríada es?", "Which triad is this?"),
      right: TRIAD_NAMES[quality],
      wrong: TRIADS.filter((other) => other !== quality).map((other) => TRIAD_NAMES[other]),
      explanation: both(
        (language) => `${built(notes, language)}. ${code(symbolOf(root, quality))}.`,
      ),
      example: { notes: together(notes, 2) },
    });
  },
};

const seventhQuality: Generator = {
  area: "chords",
  make: (rng) => {
    const root = rng.pick(ROOTS);
    const quality = rng.pick(SEVENTHS);
    const pitches = chordPitches(root, quality);
    if (!plain(pitches)) return null;
    const notes = stacked(pitches, 57);
    return ask(rng, {
      id: `seventh:${pitchText(root)}${quality}`,
      area: "chords",
      topic: "chords.sevenths",
      prompt: tx("¿Qué acorde de séptima es?", "Which seventh chord is this?"),
      right: SEVENTH_NAMES[quality],
      wrong: SEVENTHS.filter((other) => other !== quality).map((other) => SEVENTH_NAMES[other]),
      explanation: both(
        (language) =>
          `${SEVENTH_NAMES[quality][language]}: ${SEVENTH_HINTS[quality][language]}. ${code(symbolOf(root, quality))}.`,
      ),
      example: { notes: together(notes, 2) },
    });
  },
};

const SYMBOL_QUALITIES = ["", "m", "o", "+", "7", "maj7", "m7", "ø7", "o7"] as const;
const SYMBOL_HINTS: Readonly<Record<(typeof SYMBOL_QUALITIES)[number], Text>> = {
  "": tx("la letra sola es una tríada mayor", "the letter alone is a major triad"),
  m: tx("`m` es una tríada menor", "`m` is a minor triad"),
  o: tx("`o` (o `dim`) es una tríada disminuida", "`o` (or `dim`) is a diminished triad"),
  "+": tx("`+` (o `aug`) es una tríada aumentada", "`+` (or `aug`) is an augmented triad"),
  "7": tx(
    "`7` solo es la séptima de dominante: tríada mayor y 7ª menor",
    "`7` alone is the dominant seventh: a major triad and a minor 7th",
  ),
  maj7: tx("`maj7` es tríada mayor y 7ª mayor", "`maj7` is a major triad and a major 7th"),
  m7: tx("`m7` es tríada menor y 7ª menor", "`m7` is a minor triad and a minor 7th"),
  ø7: tx(
    "`ø7` (o `m7b5`) es tríada disminuida y 7ª menor",
    "`ø7` (or `m7b5`) is a diminished triad and a minor 7th",
  ),
  o7: tx(
    "`o7` es tríada disminuida y 7ª disminuida",
    "`o7` is a diminished triad and a diminished 7th",
  ),
};

const symbolNotes: Generator = {
  area: "chords",
  make: (rng) => {
    const root = rng.pick(ROOTS);
    const quality = rng.pick(SYMBOL_QUALITIES);
    const pitches = chordPitches(root, quality);
    if (!plain(pitches)) return null;
    const wrong = SYMBOL_QUALITIES.filter((other) => other !== quality)
      .map((other) => chordPitches(root, other))
      .filter(plain);
    const symbol = symbolOf(root, quality);
    return ask(rng, {
      id: `symbol:${symbol}`,
      area: "chords",
      topic: "chords.symbols",
      prompt: both((language) =>
        language === "es"
          ? `¿Qué notas forman ${code(symbol)}?`
          : `Which notes make up ${code(symbol)}?`,
      ),
      right: both((language) => names(pitches, language)),
      wrong: wrong.map((other) => both((language) => names(other, language))),
      explanation: both((language) => `${code(symbol)}: ${SYMBOL_HINTS[quality][language]}.`),
    });
  },
};

const TRIAD_POSITIONS: readonly Text[] = [
  tx("Estado fundamental", "Root position"),
  tx("Primera inversión (6)", "First inversion (6)"),
  tx("Segunda inversión (6/4)", "Second inversion (6/4)"),
];
const SEVENTH_POSITIONS: readonly Text[] = [
  tx("Estado fundamental (7)", "Root position (7)"),
  tx("Primera inversión (6/5)", "First inversion (6/5)"),
  tx("Segunda inversión (4/3)", "Second inversion (4/3)"),
  tx("Tercera inversión (4/2)", "Third inversion (4/2)"),
];
const MEMBERS: readonly Text[] = [
  tx("La fundamental", "The root"),
  tx("La 3ª", "The 3rd"),
  tx("La 5ª", "The 5th"),
  tx("La 7ª", "The 7th"),
];

function tonalityOf(info: KeyInfo): Tonality {
  return { tonic: info.tonic, mode: info.mode };
}

const inversion: Generator = {
  area: "chords",
  make: (rng) => {
    const info = rng.pick(keysWithin(4, "major"));
    const seventh = rng.chance(0.5);
    const base = seventh ? rng.pick(["V", "ii"]) : rng.pick(["I", "IV", "V", "ii", "vi"]);
    const figures = seventh ? ["7", "65", "43", "42"] : ["", "6", "64"];
    const position = rng.int(figures.length);
    const numeral = `${base}${figures[position]}`;
    const chord = numeralChord(numeral, tonalityOf(info));
    if (!chord || !plain(chord.pitches)) return null;
    const positions = seventh ? SEVENTH_POSITIONS : TRIAD_POSITIONS;
    const member = MEMBERS[position] ?? tx("", "");
    return ask(rng, {
      id: `inversion:${info.key}:${numeral}`,
      area: "chords",
      topic: "chords.inversions",
      prompt: both((language) =>
        language === "es"
          ? `Este acorde es ${code(seventh ? `${base}7` : base)} en ${tonalityName(info, "es")}. ¿En qué posición está?`
          : `This chord is ${code(seventh ? `${base}7` : base)} in ${tonalityName(info, "en")}. Which position is it in?`,
      ),
      right: positions[position] ?? tx("", ""),
      wrong: positions.filter((_, other) => other !== position),
      explanation: both((language) =>
        language === "es"
          ? `El bajo es ${noteName(chord.bass, "es")}, ${member.es.toLowerCase()} del acorde: ${code(numeral)}.`
          : `The bass is ${noteName(chord.bass, "en")}, ${member.en.toLowerCase()} of the chord: ${code(numeral)}.`,
      ),
      example: { notes: voiced(chord), key: info.key },
    });
  },
};

const hearTriad: Generator = {
  area: "chords",
  ear: true,
  make: (rng) => {
    const root = rng.pick(WHITE.slice(0, 6));
    const quality = rng.pick(TRIADS);
    const pitches = chordPitches(root, quality);
    if (!plain(pitches)) return null;
    const notes = stacked(pitches, 57);
    return ask(rng, {
      id: `ear-triad:${quality}`,
      area: "chords",
      topic: "chords.triads",
      prompt: tx("Escucha: ¿qué tríada suena?", "Listen: which triad is it?"),
      right: TRIAD_NAMES[quality],
      wrong: TRIADS.filter((other) => other !== quality).map((other) => TRIAD_NAMES[other]),
      explanation: both(
        (language) => `${built(notes, language)}. ${code(symbolOf(root, quality))}.`,
      ),
      example: { notes: `${notes.map(noteText).join(", ")}, ${together(notes, 2)}` },
      ear: true,
    });
  },
};

// Roman numerals -------------------------------------------------------------------------------

const DIATONIC: Readonly<Record<Mode, readonly string[]>> = {
  major: ["I", "ii", "iii", "IV", "V", "vi", "viio", "V7"],
  minor: ["i", "iio", "III", "iv", "V", "VI", "viio", "V7"],
};

/** The symbol of a numeral's chord in a key ("V7" in C major → "G7"), or null. */
function symbolIn(numeral: string, key: Tonality): string | null {
  const chord = numeralChord(numeral, key);
  if (!chord?.root || chord.quality === null || !plain(chord.pitches)) return null;
  return symbolOf(chord.root, chord.quality, chord.bass);
}

const CASE_HINTS: Partial<Record<ChordQuality, Text>> = {
  "": tx("acorde mayor, en mayúsculas", "a major chord, in capitals"),
  m: tx("acorde menor, en minúsculas", "a minor chord, in small letters"),
  o: tx("acorde disminuido, en minúsculas con °", "a diminished chord, in small letters with °"),
  "+": tx("acorde aumentado, en mayúsculas con +", "an augmented chord, in capitals with +"),
  "7": tx(
    "acorde mayor con 7ª menor, la séptima de dominante",
    "a major chord with a minor 7th, the dominant seventh",
  ),
};

function numeralExplanation(numeral: string, key: Tonality): Text | undefined {
  const chord = numeralChord(numeral, key);
  if (!chord?.root || chord.quality === null) return undefined;
  const degree = scaleFrom(key.tonic, key.mode).findIndex(
    (pitch) => pitch.letter === chord.root?.letter,
  );
  const hint = CASE_HINTS[chord.quality];
  return both((language) => {
    const root = noteName(chord.root as Pitch, language);
    const where =
      language === "es"
        ? `${root} es el ${ordinal(degree + 1, "es")} grado de ${tonalityName(key, "es")}`
        : `${root} is the ${ordinal(degree + 1, "en")} degree of ${tonalityName(key, "en")}`;
    return `${where}${hint ? `; ${hint[language]}` : ""}: ${code(numeral)}.`;
  });
}

const numeralOfChord: Generator = {
  area: "numerals",
  make: (rng) => {
    const mode: Mode = rng.chance(0.65) ? "major" : "minor";
    const info = rng.pick(keysWithin(4, mode));
    const key = tonalityOf(info);
    const numeral = rng.pick(DIATONIC[mode]);
    const symbol = symbolIn(numeral, key);
    if (!symbol) return null;
    return ask(rng, {
      id: `numeral-of:${info.key}:${numeral}`,
      area: "numerals",
      topic: mode === "minor" ? "numerals.minor" : "numerals.roman",
      prompt: both((language) =>
        language === "es"
          ? `En ${tonalityName(key, "es")}, ¿qué número romano tiene el acorde ${code(symbol)}?`
          : `In ${tonalityName(key, "en")}, which Roman numeral is the chord ${code(symbol)}?`,
      ),
      right: both(() => code(numeral)),
      wrong: DIATONIC[mode]
        .filter((other) => other !== numeral)
        .map((other) => both(() => code(other))),
      explanation: numeralExplanation(numeral, key),
    });
  },
};

const chordOfNumeral: Generator = {
  area: "numerals",
  make: (rng) => {
    const mode: Mode = rng.chance(0.65) ? "major" : "minor";
    const info = rng.pick(keysWithin(4, mode));
    const key = tonalityOf(info);
    const numeral = rng.pick(DIATONIC[mode]);
    const symbol = symbolIn(numeral, key);
    if (!symbol) return null;
    const wrong = DIATONIC[mode]
      .filter((other) => other !== numeral)
      .flatMap((other) => symbolIn(other, key) ?? []);
    return ask(rng, {
      id: `chord-of:${info.key}:${numeral}`,
      area: "numerals",
      topic: mode === "minor" ? "numerals.minor" : "numerals.roman",
      prompt: both((language) =>
        language === "es"
          ? `En ${tonalityName(key, "es")}, ¿qué acorde es ${code(numeral)}?`
          : `In ${tonalityName(key, "en")}, which chord is ${code(numeral)}?`,
      ),
      right: both(() => code(symbol)),
      wrong: wrong.map((other) => both(() => code(other))),
      explanation: numeralExplanation(numeral, key),
    });
  },
};

const FUNCTIONS = ["tonic", "subdominant", "dominant"] as const;
const FUNCTION_NAMES: Readonly<Record<(typeof FUNCTIONS)[number], Text>> = {
  tonic: tx("Tónica", "Tonic"),
  subdominant: tx("Subdominante (predominante)", "Subdominant (predominant)"),
  dominant: tx("Dominante", "Dominant"),
};
const FUNCTION_HINTS: Readonly<Record<(typeof FUNCTIONS)[number], Text>> = {
  tonic: tx(
    "Los acordes de tónica (`I`, `vi`) son el reposo.",
    "Tonic chords (`I`, `vi`) are the point of rest.",
  ),
  subdominant: tx(
    "Los de subdominante o predominante (`IV`, `ii` y sus inversiones) llevan a la dominante.",
    "Subdominant or predominant chords (`IV`, `ii` and their inversions) lead to the dominant.",
  ),
  dominant: tx(
    "Los de dominante (`V`, `V7`, `viio`) tienen la sensible y piden resolver en la tónica.",
    "Dominant chords (`V`, `V7`, `viio`) hold the leading tone and ask to resolve to the tonic.",
  ),
};
const FUNCTION_NUMERALS = [
  "I",
  "I6",
  "vi",
  "IV",
  "IV6",
  "ii",
  "ii6",
  "ii65",
  "V",
  "V7",
  "V65",
  "viio6",
  "viio7",
  "i",
  "VI",
  "iv",
  "iv6",
  "iiø65",
];

const functionOf: Generator = {
  area: "numerals",
  make: (rng) => {
    const numeral = rng.pick(FUNCTION_NUMERALS);
    const fn = usualFunction(numeral);
    if (!fn) return null;
    return ask(rng, {
      id: `function:${numeral}`,
      area: "numerals",
      topic: "numerals.functions",
      prompt: both((language) =>
        language === "es"
          ? `¿Qué función armónica tiene ${code(numeral)}?`
          : `Which harmonic function does ${code(numeral)} have?`,
      ),
      right: FUNCTION_NAMES[fn],
      wrong: FUNCTIONS.filter((other) => other !== fn).map((other) => FUNCTION_NAMES[other]),
      explanation: FUNCTION_HINTS[fn],
    });
  },
};

const FIGURE_MEMBER: Readonly<Record<string, number>> = {
  "": 0,
  "6": 1,
  "64": 2,
  "7": 0,
  "65": 1,
  "43": 2,
  "42": 3,
};

const figureBass: Generator = {
  area: "numerals",
  make: (rng) => {
    const figure = rng.pick(Object.keys(FIGURE_MEMBER));
    const seventh = ["7", "65", "43", "42"].includes(figure);
    const base = seventh ? rng.pick(["V", "ii", "viio"]) : rng.pick(["I", "IV", "V", "ii", "vi"]);
    const numeral = `${base}${figure}`;
    const member = FIGURE_MEMBER[figure] ?? 0;
    return ask(rng, {
      id: `figure:${numeral}`,
      area: "numerals",
      topic: "numerals.figures",
      prompt: both((language) =>
        language === "es"
          ? `En ${code(numeral)}, ¿qué nota del acorde está en el bajo?`
          : `In ${code(numeral)}, which note of the chord is in the bass?`,
      ),
      right: MEMBERS[member] ?? tx("", ""),
      wrong: MEMBERS.slice(0, seventh ? 4 : 3).filter((_, other) => other !== member),
      explanation: tx(
        "Sin cifras (o con 7) el acorde está en estado fundamental; 6 (o 6/5) pone la 3ª en el bajo; 6/4 (o 4/3), la 5ª; 4/2, la 7ª.",
        "Without figures (or with 7) the chord is in root position; 6 (or 6/5) puts the 3rd in the bass; 6/4 (or 4/3) the 5th; 4/2 the 7th.",
      ),
    });
  },
};

// Chromatic harmony ----------------------------------------------------------------------------

const secondaryDominant: Generator = {
  area: "chromatic",
  make: (rng) => {
    const info = rng.pick(keysWithin(4, "major"));
    const key = tonalityOf(info);
    const targets = ["ii", "iii", "IV", "V", "vi"];
    const target = rng.pick(targets);
    const form = rng.pick(["V", "V7"]);
    const numeral = `${form}/${target}`;
    const chord = numeralChord(numeral, key);
    const symbol = symbolIn(numeral, key);
    const goal = symbolIn(target, key);
    const aim = numeralChord(target, key)?.root;
    if (!chord || !symbol || !goal || !aim) return null;
    const leading = chord.pitches[1] as Pitch;
    return ask(rng, {
      id: `secondary:${info.key}:${numeral}`,
      area: "chromatic",
      topic: "chromatic.secondary",
      prompt: both((language) =>
        language === "es"
          ? `En ${tonalityName(key, "es")}, ¿qué acorde es ${code(numeral)}?`
          : `In ${tonalityName(key, "en")}, which chord is ${code(numeral)}?`,
      ),
      right: both(() => code(symbol)),
      wrong: targets
        .filter((other) => other !== target)
        .flatMap((other) => symbolIn(`${form}/${other}`, key) ?? [])
        .map((other) => both(() => code(other))),
      explanation: both((language) =>
        language === "es"
          ? `${code(numeral)} es la dominante de ${code(goal)} (${code(target)}): ${code(symbol)}, con ${noteName(leading, "es")}, la sensible de ${noteName(aim, "es")}.`
          : `${code(numeral)} is the dominant of ${code(goal)} (${code(target)}): ${code(symbol)}, with ${noteName(leading, "en")}, the leading tone of ${noteName(aim, "en")}.`,
      ),
    });
  },
};

const neapolitan: Generator = {
  area: "chromatic",
  make: (rng) => {
    const info = rng.pick(keysWithin(4));
    const key = tonalityOf(info);
    const interval = (text: string) => parseInterval(text) as Interval;
    const root = transposePitch(key.tonic, interval("m2"));
    const chord = numeralChord("N6", key);
    if (!chord || !plain(chord.pitches)) return null;
    const wrong = ["M2", "m6", "P4"].map((step) => transposePitch(key.tonic, interval(step)));
    return ask(rng, {
      id: `neapolitan:${info.key}`,
      area: "chromatic",
      topic: "chromatic.neapolitan",
      prompt: both((language) =>
        language === "es"
          ? `¿Sobre qué nota se construye el acorde napolitano de ${tonalityName(key, "es")}?`
          : `Which note is the Neapolitan chord of ${tonalityName(key, "en")} built on?`,
      ),
      right: both((language) => noteName(root, language)),
      wrong: wrong.map((pitch) => both((language) => noteName(pitch, language))),
      explanation: both((language) =>
        language === "es"
          ? `El napolitano es la tríada mayor sobre el 2º grado rebajado: ${names(chord.pitches, "es")}, casi siempre con su 3ª (${noteName(chord.bass, "es")}) en el bajo, ${code("N6")}.`
          : `The Neapolitan is the major triad on the lowered 2nd degree: ${names(chord.pitches, "en")}, nearly always with its 3rd (${noteName(chord.bass, "en")}) in the bass, ${code("N6")}.`,
      ),
    });
  },
};

const SIXTHS = [
  ["It6", tx("italiana", "Italian")],
  ["Fr43", tx("francesa", "French")],
  ["Ger65", tx("alemana", "German")],
] as const;

const augmentedSixth: Generator = {
  area: "chromatic",
  make: (rng) => {
    const info = rng.pick(keysWithin(3, "minor"));
    const key = tonalityOf(info);
    const [numeral, name] = rng.pick(SIXTHS);
    const chord = numeralChord(numeral, key);
    const others = SIXTHS.filter(([other]) => other !== numeral).map(([other]) =>
      numeralChord(other, key),
    );
    const interval = (text: string) => parseInterval(text) as Interval;
    // Its enharmonic twin, a dominant seventh: G♭ instead of F♯ in C minor.
    const twin = ["m6", "P1", "m3", "d5"].map((step) => transposePitch(key.tonic, interval(step)));
    if (!chord || !plain(chord.pitches) || !plain(twin)) return null;
    const flatSixth = chord.pitches[0];
    const raised = chord.pitches.at(-1);
    return ask(rng, {
      id: `sixth:${info.key}:${numeral}`,
      area: "chromatic",
      topic: "chromatic.augmented",
      prompt: both((language) =>
        language === "es"
          ? `¿Qué notas tiene la sexta aumentada ${name.es} (${code(numeral)}) en ${tonalityName(key, "es")}?`
          : `Which notes make up the ${name.en} augmented sixth (${code(numeral)}) in ${tonalityName(key, "en")}?`,
      ),
      right: both((language) => names(chord.pitches, language)),
      wrong: [...others.flatMap((other) => (other ? [other.pitches] : [])), twin]
        .filter(plain)
        .map((pitches) => both((language) => names(pitches, language))),
      explanation: both((language) => {
        const low = flatSixth ? noteName(flatSixth, language) : "";
        const high = raised ? noteName(raised, language) : "";
        return language === "es"
          ? `Las tres tienen ${low} en el bajo y ${high} arriba, a una 6ª aumentada, que se abren a la octava de la dominante. La italiana añade la tónica; la francesa, también el 2º grado; la alemana, el 3º.`
          : `All three have ${low} in the bass and ${high} above, an augmented 6th apart, opening out to the dominant's octave. The Italian adds the tonic; the French also the 2nd degree; the German the 3rd.`;
      }),
    });
  },
};

const mixture: Generator = {
  area: "chromatic",
  make: (rng) => {
    const info = rng.pick(keysWithin(4, "major"));
    const key = tonalityOf(info);
    const numeral = rng.pick(["bVI", "bIII", "bVII", "iv"]);
    const chord = numeralChord(numeral, key);
    const symbol = symbolIn(numeral, key);
    if (!chord?.root || !symbol) return null;
    const root = chord.root;
    const natural: Pitch = { letter: root.letter, alter: root.alter + (numeral === "iv" ? 0 : 1) };
    const wrong = [
      ...(["", "m", "o"] as const).map((quality) => symbolOf(root, quality)),
      ...(plain([natural]) ? [symbolOf(natural, ""), symbolOf(natural, "m")] : []),
    ].filter((other) => other !== symbol);
    const minor: Tonality = { tonic: key.tonic, mode: "minor" };
    return ask(rng, {
      id: `mixture:${info.key}:${numeral}`,
      area: "chromatic",
      topic: "chromatic.mixture",
      prompt: both((language) =>
        language === "es"
          ? `En ${tonalityName(key, "es")}, ¿qué acorde es ${code(numeral)}?`
          : `In ${tonalityName(key, "en")}, which chord is ${code(numeral)}?`,
      ),
      right: both(() => code(symbol)),
      wrong: wrong.map((other) => both(() => code(other))),
      explanation: both((language) =>
        language === "es"
          ? `${code(numeral)} se toma prestado de ${tonalityName(minor, "es")}: ${code(symbol)} (${names(chord.pitches, "es")}).`
          : `${code(numeral)} is borrowed from ${tonalityName(minor, "en")}: ${code(symbol)} (${names(chord.pitches, "en")}).`,
      ),
    });
  },
};

// Cadences -------------------------------------------------------------------------------------

type CadenceGroup = "authentic" | "half" | "plagal" | "deceptive" | "phrygian";
const CADENCE_GROUPS: Readonly<Record<CadenceGroup, { name: Text; topic: string; hint: Text }>> = {
  authentic: {
    name: tx(
      "Cadencia auténtica (perfecta o imperfecta)",
      "Authentic cadence (perfect or imperfect)",
    ),
    topic: "cadences.authentic",
    hint: tx(
      "De dominante a tónica: el cierre más fuerte.",
      "Dominant to tonic: the strongest close.",
    ),
  },
  half: {
    name: tx(es.harmony.cadence.half, en.harmony.cadence.half),
    topic: "cadences.half",
    hint: tx("Termina en la dominante, en suspenso.", "It ends on the dominant, in suspense."),
  },
  plagal: {
    name: tx(es.harmony.cadence.plagal, en.harmony.cadence.plagal),
    topic: "cadences.plagal",
    hint: tx("De subdominante a tónica: el «amén».", "Subdominant to tonic: the “amen”."),
  },
  deceptive: {
    name: tx(es.harmony.cadence.deceptive, en.harmony.cadence.deceptive),
    topic: "cadences.deceptive",
    hint: tx(
      "La dominante va a `vi` en lugar de a la tónica: la frase no cierra.",
      "The dominant moves to `vi` instead of the tonic: the phrase does not close.",
    ),
  },
  phrygian: {
    name: tx(es.harmony.cadence.phrygian, en.harmony.cadence.phrygian),
    topic: "cadences.phrygian",
    hint: tx(
      "`iv6` → `V` en menor: el bajo baja un semitono a la dominante.",
      "`iv6` → `V` in minor: the bass falls a half step to the dominant.",
    ),
  },
};
const PROGRESSIONS: readonly (readonly [string, string, CadenceGroup])[] = [
  ["V7", "I", "authentic"],
  ["V", "i", "authentic"],
  ["V65", "I", "authentic"],
  ["I", "V", "half"],
  ["ii6", "V", "half"],
  ["IV", "V", "half"],
  ["V/V", "V", "half"],
  ["IV", "I", "plagal"],
  ["iv", "i", "plagal"],
  ["V7", "vi", "deceptive"],
  ["V", "VI", "deceptive"],
  ["iv6", "V", "phrygian"],
];

const cadenceName: Generator = {
  area: "cadences",
  make: (rng) => {
    const [from, to, group] = rng.pick(PROGRESSIONS);
    const { name, topic, hint } = CADENCE_GROUPS[group];
    return ask(rng, {
      id: `cadence:${from}-${to}`,
      area: "cadences",
      topic,
      prompt: both((language) =>
        language === "es"
          ? `Una frase termina con ${code(from)} → ${code(to)}. ¿Qué cadencia es?`
          : `A phrase ends with ${code(from)} → ${code(to)}. Which cadence is it?`,
      ),
      right: name,
      wrong: Object.entries(CADENCE_GROUPS)
        .filter(([other]) => other !== group)
        .map(([, other]) => other.name),
      explanation: hint,
    });
  },
};

const HEARD_CADENCES = [
  ["perfect_authentic", "cadences.authentic"],
  ["half", "cadences.half"],
  ["plagal", "cadences.plagal"],
  ["deceptive", "cadences.deceptive"],
  ["phrygian", "cadences.phrygian"],
] as const;
const MOVES = ["P1", "M2", "m3", "P4"].flatMap((text) => parseInterval(text) ?? []);

const hearCadence: Generator = {
  area: "cadences",
  ear: true,
  make: (rng) => {
    const [kind, topic] = rng.pick(HEARD_CADENCES);
    const spec = topicById(topic)?.examples?.[0];
    if (!spec) return null;
    const moved = transposeExample(spec, rng.pick(MOVES), rng.chance(0.5));
    if (!moved) return null;
    const name = (other: (typeof HEARD_CADENCES)[number][0]) =>
      tx(es.harmony.cadence[other], en.harmony.cadence[other]);
    return ask(rng, {
      id: `ear-cadence:${kind}`,
      area: "cadences",
      topic,
      prompt: tx("Escucha: ¿cómo termina la frase?", "Listen: how does the phrase end?"),
      right: name(kind),
      wrong: HEARD_CADENCES.filter(([other]) => other !== kind).map(([other]) => name(other)),
      explanation: CADENCE_GROUPS[kind === "perfect_authentic" ? "authentic" : kind].hint,
      example: { ...moved, caption: undefined },
      ear: true,
    });
  },
};

// Modulation -----------------------------------------------------------------------------------

const neighborKey: Generator = {
  area: "modulation",
  make: (rng) => {
    const info = rng.pick(keysWithin(4));
    const near = keysWithin(7).filter(
      (other) => other.key !== info.key && Math.abs(other.signature - info.signature) <= 1,
    );
    const far = keysWithin(6).filter((other) => Math.abs(other.signature - info.signature) >= 2);
    const right = rng.pick(near);
    return ask(rng, {
      id: `neighbor:${info.key}:${right.key}`,
      area: "modulation",
      topic: "scales.relative",
      prompt: both((language) =>
        language === "es"
          ? `¿Cuál de estas es una tonalidad vecina de ${tonalityName(info, "es")}?`
          : `Which of these is closely related to ${tonalityName(info, "en")}?`,
      ),
      right: keyText(right),
      wrong: far.map(keyText),
      explanation: both((language) => {
        const list = listed(
          near.map((other) => tonalityName(other, language)),
          language,
        );
        return language === "es"
          ? `Las vecinas tienen la misma armadura o una alteración más o menos: ${list}.`
          : `Closely related keys have the same signature or one sharp or flat more or fewer: ${list}.`;
      }),
    });
  },
};

const PIVOT_NUMERALS: Readonly<Record<Mode, readonly string[]>> = {
  major: ["I", "ii", "iii", "IV", "V", "vi"],
  minor: ["i", "III", "iv", "V", "VI"],
};

/** The triads of a key, by symbol, with their numerals. */
function triadsOf(key: Tonality): Map<string, string> {
  const triads = new Map<string, string>();
  for (const numeral of PIVOT_NUMERALS[key.mode]) {
    const symbol = symbolIn(numeral, key);
    if (symbol) triads.set(symbol, numeral);
  }
  return triads;
}

const pivotChord: Generator = {
  area: "modulation",
  make: (rng) => {
    const home = rng.pick(keysWithin(4, "major"));
    const destinations = keysWithin(5).filter(
      (other) => other.key !== home.key && Math.abs(other.signature - home.signature) <= 1,
    );
    const away = rng.pick(destinations);
    const from = triadsOf(tonalityOf(home));
    const to = triadsOf(tonalityOf(away));
    const common = [...from.keys()].filter((symbol) => to.has(symbol));
    const only = [...from.keys(), ...to.keys()].filter(
      (symbol) => !(from.has(symbol) && to.has(symbol)),
    );
    if (common.length === 0 || only.length < 2) return null;
    const pivot = rng.pick(common);
    return ask(rng, {
      id: `pivot:${home.key}:${away.key}:${pivot}`,
      area: "modulation",
      topic: "modulation.pivot",
      prompt: both((language) =>
        language === "es"
          ? `¿Qué acorde puede servir de pivote para modular de ${tonalityName(home, "es")} a ${tonalityName(away, "es")}?`
          : `Which chord can serve as a pivot to modulate from ${tonalityName(home, "en")} to ${tonalityName(away, "en")}?`,
      ),
      right: both(() => code(pivot)),
      wrong: only.map((symbol) => both(() => code(symbol))),
      explanation: both((language) =>
        language === "es"
          ? `${code(pivot)} es ${code(from.get(pivot) ?? "")} en ${tonalityName(home, "es")} y ${code(to.get(pivot) ?? "")} en ${tonalityName(away, "es")}: pertenece a las dos.`
          : `${code(pivot)} is ${code(from.get(pivot) ?? "")} in ${tonalityName(home, "en")} and ${code(to.get(pivot) ?? "")} in ${tonalityName(away, "en")}: it belongs to both.`,
      ),
    });
  },
};

// The user's songs -----------------------------------------------------------------------------

function where(song: AnalysedSong, section: number, bar: number, beat?: number | null): Text {
  const label = song.harmony.sections[section]?.label ?? "";
  return both((language) => {
    const at = language === "es" ? `c. ${bar}` : `b. ${bar}`;
    const time =
      beat && beat !== 1 ? (language === "es" ? `, tiempo ${beat}` : `, beat ${beat}`) : "";
    return language === "es"
      ? `«${song.title}» (sección ${label}, ${at}${time})`
      : `“${song.title}” (section ${label}, ${at}${time})`;
  });
}

/** A key written in an analysis ("Eb major"), as the reader says it. */
function keyLabel(key: string): Text | null {
  const tonality = parseTonality(key);
  return tonality ? both((language) => tonalityName(tonality, language)) : null;
}

/** Keys near `key` to answer wrongly with: same mode a fifth away, the relative, the parallel. */
function nearKeys(key: string): Text[] {
  const tonality = parseTonality(key);
  if (!tonality) return [];
  const interval = (text: string) => parseInterval(text) as Interval;
  const relative: Tonality =
    tonality.mode === "major"
      ? { tonic: transposePitch(tonality.tonic, interval("m3"), true), mode: "minor" }
      : { tonic: transposePitch(tonality.tonic, interval("m3")), mode: "major" };
  const candidates: Tonality[] = [
    { tonic: transposePitch(tonality.tonic, interval("P5")), mode: tonality.mode },
    { tonic: transposePitch(tonality.tonic, interval("P4")), mode: tonality.mode },
    relative,
    { tonic: tonality.tonic, mode: tonality.mode === "major" ? "minor" : "major" },
    { tonic: transposePitch(tonality.tonic, interval("M2")), mode: tonality.mode },
  ];
  return candidates
    .filter((candidate) => plain([candidate.tonic]))
    .map((candidate) => both((language) => tonalityName(candidate, language)));
}

const songKey: Generator = {
  area: SONGS_AREA,
  make: (rng, songs) => {
    const keyed = songs.filter((song) => song.key && parseTonality(song.key));
    if (keyed.length === 0) return null;
    const song = rng.pick(keyed);
    const right = keyLabel(song.key ?? "");
    const first = song.harmony.sections[0];
    if (!right) return null;
    return ask(rng, {
      id: `song-key:${song.id}`,
      area: SONGS_AREA,
      topic: "scales.signatures",
      prompt: both((language) =>
        language === "es"
          ? `¿En qué tonalidad está «${song.title}»?`
          : `What key is “${song.title}” in?`,
      ),
      right,
      wrong: nearKeys(song.key ?? ""),
      ...(first && { place: { videoId: song.id, section: 0, bar: first.first_bar } }),
    });
  },
};

const TIME_SIGNATURES = ["2/4", "3/4", "4/4", "2/2", "3/8", "6/8", "9/8", "12/8"];

const songTime: Generator = {
  area: SONGS_AREA,
  make: (rng, songs) => {
    const timed = songs.filter((song) => song.harmony.time_signature);
    if (timed.length === 0) return null;
    const song = rng.pick(timed);
    const time = song.harmony.time_signature ?? "";
    const first = song.harmony.sections[0];
    return ask(rng, {
      id: `song-time:${song.id}`,
      area: SONGS_AREA,
      topic: "basics.meter",
      prompt: both((language) =>
        language === "es"
          ? `¿En qué compás está escrita «${song.title}»?`
          : `Which time signature is “${song.title}” written in?`,
      ),
      right: both(() => code(time)),
      wrong: TIME_SIGNATURES.filter((other) => other !== time).map((other) =>
        both(() => code(other)),
      ),
      ...(first && { place: { videoId: song.id, section: 0, bar: first.first_bar } }),
    });
  },
};

/** One remark of a kind from the songs: the song, the section's index and the remark. */
function anyOf<T>(
  rng: Random,
  songs: readonly AnalysedSong[],
  remarks: (section: AnalysedSong["harmony"]["sections"][number]) => readonly T[],
): { song: AnalysedSong; section: number; item: T } | null {
  const all = songs.flatMap((song) =>
    song.harmony.sections.flatMap((section, index) =>
      remarks(section).map((item) => ({ song, section: index, item })),
    ),
  );
  return all.length > 0 ? rng.pick(all) : null;
}

const songCadence: Generator = {
  area: SONGS_AREA,
  make: (rng, songs) => {
    const found = anyOf(rng, songs, (section) => section.cadences);
    if (!found) return null;
    const { song, section, item } = found;
    const name = (kind: keyof typeof es.harmony.cadence) =>
      tx(es.harmony.cadence[kind], en.harmony.cadence[kind]);
    const kinds = Object.keys(es.harmony.cadence) as (keyof typeof es.harmony.cadence)[];
    const at = where(song, section, item.bar, item.beat);
    return ask(rng, {
      id: `song-cadence:${song.id}:${section}:${item.bar}`,
      area: SONGS_AREA,
      topic: REMARK_TOPICS.cadence[item.kind],
      prompt: both((language) =>
        language === "es"
          ? `¿Qué cadencia hay en ${at.es}?`
          : `Which cadence is there in ${at.en}?`,
      ),
      right: name(item.kind),
      wrong: kinds.filter((kind) => kind !== item.kind).map(name),
      ...(item.note && { explanation: tx(item.note, item.note) }),
      place: { videoId: song.id, section, bar: item.bar },
    });
  },
};

const songModulation: Generator = {
  area: SONGS_AREA,
  make: (rng, songs) => {
    const found = anyOf(rng, songs, (section) =>
      section.modulations.map((modulation) => ({ modulation, from: section.key })),
    );
    if (!found) return null;
    const { song, section, item } = found;
    const { modulation } = item;
    const right = keyLabel(modulation.to);
    if (!right) return null;
    const at = where(song, section, modulation.bar, modulation.beat);
    const kind = tx(es.harmony.modulation[modulation.kind], en.harmony.modulation[modulation.kind]);
    return ask(rng, {
      id: `song-modulation:${song.id}:${section}:${modulation.bar}`,
      area: SONGS_AREA,
      topic: REMARK_TOPICS.modulation[modulation.kind],
      prompt: both((language) =>
        language === "es"
          ? `En ${at.es} la música modula. ¿A qué tonalidad?`
          : `In ${at.en} the music modulates. To which key?`,
      ),
      right,
      wrong: [...nearKeys(item.from), ...nearKeys(modulation.to)],
      explanation: both((language) => {
        const pivot = modulation.pivot ? ` (${code(modulation.pivot)})` : "";
        const note = modulation.note ? ` ${modulation.note}` : "";
        return language === "es"
          ? `Modulación ${kind.es}${pivot}.${note}`
          : `Modulation ${kind.en}${pivot}.${note}`;
      }),
      place: { videoId: song.id, section, bar: modulation.bar },
    });
  },
};

const songNumeral: Generator = {
  area: SONGS_AREA,
  make: (rng, songs) => {
    // Only the chords whose numeral and symbol sound the same notes in their key.
    const found = anyOf(rng, songs, (section) =>
      section.chords.flatMap((chord) => {
        const key = chordKey(section, chord);
        const tonality = parseTonality(key);
        const numeral = chord.numeral;
        const written = parseSymbol(chord.symbol);
        const named = numeral && tonality ? numeralChord(numeral, tonality) : null;
        if (!numeral || !tonality || !written || !named || !sameSound(written, named)) return [];
        return [{ chord, numeral, key, tonality, named }];
      }),
    );
    if (!found) return null;
    const { song, section, item } = found;
    const { chord, numeral, key, tonality, named } = item;
    const label = keyLabel(key);
    if (!label) return null;
    // Wrong answers: other numerals of the song in the same key, then the key's own chords.
    const others = song.harmony.sections.flatMap((other) =>
      other.chords.flatMap((candidate) =>
        candidate.numeral && chordKey(other, candidate) === key ? [candidate.numeral] : [],
      ),
    );
    const wrong = [...new Set([...rng.shuffle(others), ...DIATONIC[tonality.mode]])].filter(
      (other) => {
        const sound = numeralChord(other, tonality);
        return sound !== null && !sameSound(sound, named);
      },
    );
    const at = where(song, section, chord.bar, chord.beat);
    return ask(rng, {
      id: `song-numeral:${song.id}:${section}:${chord.bar}:${chord.beat ?? 1}`,
      area: SONGS_AREA,
      topic:
        numeralTopic(numeral) ?? (tonality.mode === "minor" ? "numerals.minor" : "numerals.roman"),
      prompt: both((language) =>
        language === "es"
          ? `En ${at.es}, el acorde ${code(chord.symbol)} está en ${label.es}. ¿Qué número romano tiene?`
          : `In ${at.en}, the chord ${code(chord.symbol)} is in ${label.en}. Which Roman numeral is it?`,
      ),
      right: both(() => code(numeral)),
      wrong: wrong.slice(0, 8).map((other) => both(() => code(other))),
      ...(chord.note && { explanation: tx(chord.note, chord.note) }),
      place: { videoId: song.id, section, bar: chord.bar },
    });
  },
};

const songTone: Generator = {
  area: SONGS_AREA,
  make: (rng, songs) => {
    const found = anyOf(rng, songs, (section) => section.non_chord_tones);
    if (!found) return null;
    const { song, section, item } = found;
    const name = (kind: keyof typeof es.harmony.tone) =>
      tx(es.harmony.tone[kind], en.harmony.tone[kind]);
    const kinds = Object.keys(es.harmony.tone) as (keyof typeof es.harmony.tone)[];
    const at = where(song, section, item.bar, item.beat);
    const pitch = item.pitch ? parsePitch(item.pitch.replace(/\d+$/, "")) : null;
    return ask(rng, {
      id: `song-tone:${song.id}:${section}:${item.bar}:${item.beat ?? 1}:${item.pitch ?? ""}`,
      area: SONGS_AREA,
      topic: REMARK_TOPICS.tone[item.kind],
      prompt: both((language) => {
        const note = pitch ? noteName(pitch, language) : null;
        const voice = item.voice ? ` (${item.voice})` : "";
        return language === "es"
          ? `En ${at.es}, el análisis señala ${note ? `un ${note}` : "una nota"}${voice}. ¿Qué tipo de nota es?`
          : `In ${at.en}, the analysis points out ${note ? article(note) : "a note"}${voice}. What kind of note is it?`;
      }),
      right: name(item.kind),
      wrong: kinds.filter((kind) => kind !== item.kind).map(name),
      ...(item.note && { explanation: tx(item.note, item.note) }),
      place: { videoId: song.id, section, bar: item.bar },
    });
  },
};

// The glossary ----------------------------------------------------------------------------------

/**
 * Three other terms to answer wrongly with: of the same category first (the hardest to tell
 * apart), then any.
 */
function otherTerms(rng: Random, term: Term, among: readonly Term[] = TERMS): Term[] {
  const others = among.filter((other) => other.id !== term.id);
  const near = rng.shuffle(others.filter((other) => other.category === term.category));
  const far = rng.shuffle(others.filter((other) => other.category !== term.category));
  return [...near, ...far].slice(0, 3);
}

/** "vamp" in italics, or "*vamp*" as Markdown. */
function termTitle(term: Term): Text {
  return both((language) => `*${term.title[language]}*`);
}

const termMeaning: Generator = {
  area: GLOSSARY_AREA,
  attempts: 20,
  make: (rng) => {
    const term = rng.pick(TERMS);
    return ask(rng, {
      id: `term-meaning:${term.id}`,
      area: GLOSSARY_AREA,
      topic: term.topic,
      term: term.id,
      prompt: both((language) =>
        language === "es" ? `¿Qué es ${termTitle(term).es}?` : `What is ${termTitle(term).en}?`,
      ),
      right: term.short,
      wrong: otherTerms(rng, term).map((other) => other.short),
      ...(term.body && { explanation: term.body }),
    });
  },
};

const termName: Generator = {
  area: GLOSSARY_AREA,
  attempts: 20,
  make: (rng) => {
    const term = rng.pick(TERMS);
    return ask(rng, {
      id: `term-name:${term.id}`,
      area: GLOSSARY_AREA,
      topic: term.topic,
      term: term.id,
      prompt: both((language) =>
        language === "es"
          ? `¿Cómo se llama esto? *${term.short.es}*.`
          : `What is this called? *${term.short.en}*.`,
      ),
      right: termTitle(term),
      wrong: otherTerms(rng, term).map(termTitle),
      ...(term.body && { explanation: term.body }),
    });
  },
};

const EAR_TERMS = TERMS.filter((term) => term.ear && term.example);

const termEar: Generator = {
  area: GLOSSARY_AREA,
  ear: true,
  attempts: 10,
  make: (rng) => {
    const term = rng.pick(EAR_TERMS);
    if (!term.example) return null;
    return ask(rng, {
      id: `term-ear:${term.id}`,
      area: GLOSSARY_AREA,
      topic: term.topic,
      term: term.id,
      prompt: both((language) =>
        language === "es" ? "Escucha el ejemplo. ¿Qué es?" : "Listen to the example. What is it?",
      ),
      right: termTitle(term),
      wrong: otherTerms(rng, term, EAR_TERMS).map(termTitle),
      example: term.example,
      ear: true,
      explanation: both((language) => `${term.short[language]}.`),
    });
  },
};

/** A word of the glossary that the user's own analysis uses: what does it mean? */
const songTerm: Generator = {
  area: SONGS_AREA,
  make: (rng, songs) => {
    const used = [...mentionsOf(songs).entries()].flatMap(([id, mentions]) => {
      const term = TERMS.find((candidate) => candidate.id === id);
      return term ? mentions.map((mention) => ({ term, mention })) : [];
    });
    if (used.length === 0) return null;
    const { term, mention } = rng.pick(used);
    const song = songs.find((candidate) => candidate.id === mention.videoId);
    if (!song) return null;
    const at = where(song, mention.section, mention.bar, mention.beat);
    return ask(rng, {
      id: `song-term:${song.id}:${term.id}`,
      area: SONGS_AREA,
      topic: term.topic,
      term: term.id,
      prompt: both((language) =>
        language === "es"
          ? `Tu análisis de ${at.es} habla de ${termTitle(term).es}. ¿Qué es?`
          : `Your analysis of ${at.en} speaks of ${termTitle(term).en}. What is it?`,
      ),
      right: term.short,
      wrong: otherTerms(rng, term).map((other) => other.short),
      place: { videoId: song.id, section: mention.section, bar: mention.bar },
    });
  },
};

// History ---------------------------------------------------------------------------------------

const ALL_STYLES = allStyles();
const STYLES_FOR_PERIOD_QUESTION = ALL_STYLES.filter((style) => {
  const owner = periodById(style.period);
  if (!owner) return false;
  const esTitle = normaliseName(style.title.es);
  const enTitle = normaliseName(style.title.en);
  return (
    !esTitle.includes(normaliseName(owner.title.es)) &&
    !enTitle.includes(normaliseName(owner.title.en))
  );
});

function otherPeriods(rng: Random, exclude: readonly PeriodId[]): Period[] {
  return rng.shuffle(PERIODS.filter((period) => !exclude.includes(period.id)));
}

function otherMusicians(rng: Random, musician: Musician): Musician[] {
  const others = MUSICIANS.filter((other) => other.id !== musician.id);
  const near = rng.shuffle(
    others.filter(
      (other) => other.period === musician.period || Math.abs(other.born - musician.born) <= 60,
    ),
  );
  const far = rng.shuffle(others.filter((other) => !near.includes(other)));
  return [...near, ...far];
}

const historyPeriodDescription: Generator = {
  area: HISTORY_AREA,
  make: (rng) => {
    const period = rng.pick(PERIODS);
    return ask(rng, {
      id: `history-period-desc:${period.id}`,
      area: HISTORY_AREA,
      history: { period: period.id },
      prompt: both((language) =>
        language === "es"
          ? `¿Qué período o movimiento musical se caracteriza por esto? *${period.short.es}*.`
          : `Which musical period or movement fits this description? *${period.short.en}*.`,
      ),
      right: period.title,
      wrong: otherPeriods(rng, [period.id]).map((other) => other.title),
      explanation: period.summary,
    });
  },
};

const historyPeriodDates: Generator = {
  area: HISTORY_AREA,
  make: (rng) => {
    const period = rng.pick(PERIODS);
    return ask(rng, {
      id: `history-period-dates:${period.id}`,
      area: HISTORY_AREA,
      history: { period: period.id },
      prompt: both((language) =>
        language === "es"
          ? `¿En qué época aproximada se sitúa el período «${period.title.es}»?`
          : `Which approximate dates correspond to the “${period.title.en}” period?`,
      ),
      right: period.dates,
      wrong: otherPeriods(rng, [period.id]).map((other) => other.dates),
      explanation: period.summary,
    });
  },
};

const historyStylePeriod: Generator = {
  area: HISTORY_AREA,
  make: (rng) => {
    const style = rng.pick(STYLES_FOR_PERIOD_QUESTION);
    const owner = periodById(style.period);
    if (!owner) return null;
    return ask(rng, {
      id: `history-style-period:${style.id}`,
      area: HISTORY_AREA,
      history: { period: style.period, style: style.id },
      prompt: both((language) =>
        language === "es"
          ? `¿A qué período o movimiento corresponde el estilo «${style.title.es}»?`
          : `Which period or movement does the style “${style.title.en}” belong to?`,
      ),
      right: owner.title,
      wrong: otherPeriods(rng, [owner.id]).map((other) => other.title),
      explanation: both((language) => `${style.short[language]}.`),
    });
  },
};

const historyStyleMeaning: Generator = {
  area: HISTORY_AREA,
  make: (rng) => {
    const style = rng.pick(ALL_STYLES);
    const others = rng.shuffle(ALL_STYLES.filter((other) => other.id !== style.id));
    return ask(rng, {
      id: `history-style-meaning:${style.id}`,
      area: HISTORY_AREA,
      history: { period: style.period, style: style.id },
      prompt: both((language) =>
        language === "es"
          ? `¿Qué caracteriza al estilo «${style.title.es}»?`
          : `What characterizes the style “${style.title.en}”?`,
      ),
      right: style.short,
      wrong: others.map((other) => other.short),
      explanation: style.body,
    });
  },
};

const historyMusicianPeriod: Generator = {
  area: HISTORY_AREA,
  make: (rng) => {
    const musician = rng.pick(MUSICIANS);
    const owner = periodById(musician.period);
    if (!owner) return null;
    const excluded: PeriodId[] = [musician.period, ...(musician.secondaryPeriods ?? [])];
    return ask(rng, {
      id: `history-musician-period:${musician.id}`,
      area: HISTORY_AREA,
      history: { period: musician.period, musician: musician.id },
      prompt: both((language) =>
        language === "es"
          ? `¿Con qué período o movimiento se asocia principalmente a ${musician.name.es}?`
          : `Which period or movement is ${musician.name.en} mainly associated with?`,
      ),
      right: owner.title,
      wrong: otherPeriods(rng, excluded).map((other) => other.title),
      explanation: both(
        (language) =>
          `${musician.name[language]} (${musician.born}–${musician.died}): ${musician.short[language]}.`,
      ),
    });
  },
};

const historyMusicianPortrait: Generator = {
  area: HISTORY_AREA,
  make: (rng) => {
    const musician = rng.pick(MUSICIANS);
    return ask(rng, {
      id: `history-musician-portrait:${musician.id}`,
      area: HISTORY_AREA,
      history: { period: musician.period, musician: musician.id },
      prompt: both((language) =>
        language === "es"
          ? `¿A qué músico describe esta semblanza? *${musician.short.es}*.`
          : `Which musician does this portrait describe? *${musician.short.en}*.`,
      ),
      right: musician.name,
      wrong: otherMusicians(rng, musician).map((other) => other.name),
      explanation: both(
        (language) =>
          `${musician.name[language]} (${musician.born}–${musician.died}, ${musician.origin[language]}).`,
      ),
    });
  },
};

/** Musicians with at least three others born at least 15 years later, for fair chronology questions. */
const EARLIEST_CANDIDATES = MUSICIANS.filter(
  (musician) => MUSICIANS.filter((other) => other.born >= musician.born + 15).length >= 3,
);

const historyMusicianEarlier: Generator = {
  area: HISTORY_AREA,
  make: (rng) => {
    const earliest = rng.pick(EARLIEST_CANDIDATES);
    const later = rng
      .shuffle(MUSICIANS.filter((other) => other.born >= earliest.born + 15))
      .slice(0, 3);
    if (later.length < 3) return null;
    const ordered = [earliest, ...later].sort((a, b) => a.born - b.born);
    return ask(rng, {
      id: `history-musician-earlier:${earliest.id}`,
      area: HISTORY_AREA,
      history: { period: earliest.period, musician: earliest.id },
      prompt: tx(
        "¿Cuál de estos músicos nació primero?",
        "Which of these musicians was born first?",
      ),
      right: earliest.name,
      wrong: later.map((other) => other.name),
      explanation: both((language) =>
        ordered.map((m) => `${m.name[language]} (${m.born}–${m.died})`).join(" · "),
      ),
    });
  },
};

// Personalised history questions on the user's songs -------------------------------------------

const STOP_WORDS = new Set(["para", "estilo", "style", "cancion", "song", "piano", "from", "with"]);

/** Whether `title` already names or plainly gives away `answer` (in either language). */
function givesAway(title: string, answerEs: string, answerEn: string): boolean {
  const normTitle = normaliseName(title);
  if (!normTitle) return false;
  const titleWords = new Set(normTitle.split(" "));
  for (const raw of [answerEs, answerEn]) {
    const norm = normaliseName(raw);
    if (!norm) continue;
    if (normTitle.includes(norm)) return true;
    const words = norm.split(" ").filter((word) => word.length >= 4 && !STOP_WORDS.has(word));
    if (words.some((word) => titleWords.has(word))) return true;
  }
  return false;
}

interface SongEntry extends SongMeta {
  readonly place?: Place;
}

/** Merges analysed songs and all library videos by id, preserving the analysis place when present. */
function libraryEntries(
  songs: readonly AnalysedSong[],
  library: readonly SongMeta[] = [],
): SongEntry[] {
  const byId = new Map<string, SongEntry>();
  for (const video of library) byId.set(video.id, { ...video });
  for (const song of songs) {
    const first = song.harmony.sections[0];
    const place = first ? { videoId: song.id, section: 0, bar: first.first_bar } : undefined;
    const prev = byId.get(song.id);
    byId.set(song.id, {
      id: song.id,
      title: song.title,
      artist: song.artist ?? prev?.artist,
      year: song.year ?? prev?.year,
      movement: song.movement ?? prev?.movement,
      style: song.style ?? prev?.style,
      has_harmony: true,
      ...(place && { place }),
    });
  }
  return [...byId.values()];
}

const songMovement: Generator = {
  area: SONGS_AREA,
  make: (rng, songs, library) => {
    const entries = libraryEntries(songs, library).filter((song) => Boolean(song.movement));
    if (entries.length === 0) return null;
    const song = rng.pick(entries);
    const raw = song.movement ?? "";
    const matched = matchPeriod(raw);
    const right = matched ? matched.title : tx(raw, raw);
    const libraryMovements = entries
      .map((other) => other.movement)
      .filter((value): value is string => Boolean(value))
      .map((value) => {
        const period = matchPeriod(value);
        return period ? period.title : tx(value, value);
      });
    const wrong = [
      ...otherPeriods(rng, matched ? [matched.id] : []).map((period) => period.title),
      ...libraryMovements,
    ];
    return ask(rng, {
      id: `song-movement:${song.id}`,
      area: SONGS_AREA,
      ...(matched && { history: { period: matched.id } }),
      ...(song.place && { place: song.place }),
      prompt: both((language) =>
        language === "es"
          ? `¿A qué período o movimiento musical pertenece «${song.title}»?`
          : `Which musical period or movement does “${song.title}” belong to?`,
      ),
      right,
      wrong,
      ...(matched && { explanation: matched.summary }),
    });
  },
};

const songStyle: Generator = {
  area: SONGS_AREA,
  make: (rng, songs, library) => {
    const entries = libraryEntries(songs, library).filter((song) => {
      if (!song.style) return false;
      const period = matchPeriod(song.movement);
      const matched = matchStyle(song.style, period?.id);
      const label = matched ? matched.title : tx(song.style, song.style);
      return !givesAway(song.title, label.es, label.en);
    });
    if (entries.length === 0) return null;
    const song = rng.pick(entries);
    const raw = song.style ?? "";
    const period = matchPeriod(song.movement);
    const matched = matchStyle(raw, period?.id);
    const right = matched ? matched.title : tx(raw, raw);
    const samePeriod = matched
      ? ALL_STYLES.filter((other) => other.id !== matched.id && other.period === matched.period)
      : [];
    const otherCatalog = ALL_STYLES.filter(
      (other) => other.id !== matched?.id && other.period !== matched?.period,
    );
    const wrong = [
      ...rng.shuffle(samePeriod).map((other) => other.title),
      ...rng.shuffle(otherCatalog).map((other) => other.title),
    ];
    return ask(rng, {
      id: `song-style:${song.id}`,
      area: SONGS_AREA,
      ...(matched && { history: { period: matched.period, style: matched.id } }),
      ...(song.place && { place: song.place }),
      prompt: both((language) =>
        language === "es"
          ? `¿Qué estilo o forma musical corresponde a «${song.title}»?`
          : `Which musical style or form does “${song.title}” belong to?`,
      ),
      right,
      wrong,
      ...(matched && { explanation: both((language) => `${matched.short[language]}.`) }),
    });
  },
};

const songArtist: Generator = {
  area: SONGS_AREA,
  make: (rng, songs, library) => {
    const entries = libraryEntries(songs, library).filter((song) => {
      if (!song.artist) return false;
      const matched = matchMusician(song.artist);
      const label = matched ? matched.name : tx(song.artist, song.artist);
      return !givesAway(song.title, label.es, label.en);
    });
    if (entries.length === 0) return null;
    const song = rng.pick(entries);
    const raw = song.artist ?? "";
    const matched = matchMusician(raw);
    const right = matched ? matched.name : tx(raw, raw);
    const wrongFromCatalog = matched
      ? otherMusicians(rng, matched).map((other) => other.name)
      : rng.shuffle(MUSICIANS).map((other) => other.name);
    const wrongFromLibrary = entries
      .map((other) => other.artist)
      .filter((value): value is string => Boolean(value))
      .map((value) => {
        const musician = matchMusician(value);
        return musician ? musician.name : tx(value, value);
      });
    return ask(rng, {
      id: `song-artist:${song.id}`,
      area: SONGS_AREA,
      ...(matched && { history: { period: matched.period, musician: matched.id } }),
      ...(song.place && { place: song.place }),
      prompt: both((language) =>
        language === "es"
          ? `¿Qué músico compuso o interpreta «${song.title}» en tu biblioteca?`
          : `Which musician composed or performs “${song.title}” in your library?`,
      ),
      right,
      wrong: [...wrongFromCatalog, ...wrongFromLibrary],
      ...(matched && {
        explanation: both(
          (language) =>
            `${matched.name[language]} (${matched.born}–${matched.died}): ${matched.short[language]}.`,
        ),
      }),
    });
  },
};

/** Every generator, exported for the tests. */
export const GENERATORS: readonly Generator[] = [
  readNote,
  nameInterval,
  intervalSize,
  hearInterval,
  signatureKey,
  keySignature,
  relativeKey,
  degreeNote,
  degreeOfNote,
  hanonFinger,
  hearScale,
  triadQuality,
  seventhQuality,
  symbolNotes,
  inversion,
  hearTriad,
  numeralOfChord,
  chordOfNumeral,
  functionOf,
  figureBass,
  secondaryDominant,
  neapolitan,
  augmentedSixth,
  mixture,
  cadenceName,
  hearCadence,
  neighborKey,
  pivotChord,
  termMeaning,
  termName,
  termEar,
  historyPeriodDescription,
  historyPeriodDates,
  historyStylePeriod,
  historyStyleMeaning,
  historyMusicianPeriod,
  historyMusicianPortrait,
  historyMusicianEarlier,
  songKey,
  songTime,
  songCadence,
  songModulation,
  songNumeral,
  songTone,
  songTerm,
  songMovement,
  songStyle,
  songArtist,
];

/** Tries at each generator per exam: enough variety without asking the same thing twice. */
const ATTEMPTS = 6;

export interface ExamSettings {
  readonly areas: readonly string[];
  readonly count: number;
  /** Include questions answered by ear. */
  readonly ear: boolean;
}

/** Whether an area has questions to ask (songs and custom areas need their own data). */
export function hasQuestions(
  area: string,
  songs: readonly AnalysedSong[],
  library: readonly SongMeta[] = [],
  custom: readonly Question[] = [],
): boolean {
  if (area === CUSTOM_AREA) return custom.length > 0;
  if (area !== SONGS_AREA) return true;
  return (
    songs.length > 0 || library.some((song) => Boolean(song.artist || song.movement || song.style))
  );
}

/**
 * An exam: `count` questions (fewer if the areas run out) taken in turns from each area, so
 * every area chosen is asked about, then put in random order.
 */
export function buildExam(
  settings: ExamSettings,
  songs: readonly AnalysedSong[],
  seed: number,
  library: readonly SongMeta[] = [],
  custom: readonly Question[] = [],
): Question[] {
  const rng = randomFrom(seed);
  const pools = new Map<string, Question[]>();
  for (const area of settings.areas) {
    const found = new Map<string, Question>();
    const add = (question: Question | null) => {
      if (question && !found.has(question.id)) found.set(question.id, question);
    };
    const section = SECTIONS.find((candidate) => candidate.id === area);
    if (section) {
      for (const [index, question] of section.questions.entries()) {
        add(fromBank(rng, section, question, index));
      }
    }
    if (area === HISTORY_AREA) {
      for (const [index, question] of allHistoryQuestions().entries()) {
        add(fromHistoryBank(rng, question, index));
      }
    }
    if (area === CUSTOM_AREA) {
      for (const question of custom) {
        add(reshuffled(question, rng));
      }
    }
    for (const generator of GENERATORS) {
      if (generator.area !== area || (generator.ear && !settings.ear)) continue;
      const attempts = generator.attempts ?? ATTEMPTS;
      for (let attempt = 0; attempt < attempts; attempt++) {
        add(generator.make(rng, songs, library));
      }
    }
    if (found.size > 0) pools.set(area, rng.shuffle([...found.values()]));
  }
  const chosen: Question[] = [];
  let turns = rng.shuffle([...pools.keys()]);
  while (chosen.length < settings.count && turns.length > 0) {
    for (const area of turns) {
      const question = pools.get(area)?.shift();
      if (question) chosen.push(question);
      if (chosen.length >= settings.count) break;
    }
    turns = turns.filter((area) => (pools.get(area)?.length ?? 0) > 0);
  }
  return rng.shuffle(chosen);
}
