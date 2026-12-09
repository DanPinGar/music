/**
 * Music theory for the keys the library notes: what each key's signature alters and the notes
 * of its scale. The keys themselves are looked up and written down, never guessed from the
 * sound.
 */

/**
 * The 30 keys a key signature can show, as the API writes them, from seven flats to seven
 * sharps: each signature's major key, then its relative minor.
 */
export const KEYS = [
  "Cb major",
  "Ab minor",
  "Gb major",
  "Eb minor",
  "Db major",
  "Bb minor",
  "Ab major",
  "F minor",
  "Eb major",
  "C minor",
  "Bb major",
  "G minor",
  "F major",
  "D minor",
  "C major",
  "A minor",
  "G major",
  "E minor",
  "D major",
  "B minor",
  "A major",
  "F# minor",
  "E major",
  "C# minor",
  "B major",
  "G# minor",
  "F# major",
  "D# minor",
  "C# major",
  "A# minor",
] as const;

export type MusicalKey = (typeof KEYS)[number];

export type Letter = "C" | "D" | "E" | "F" | "G" | "A" | "B";

/** A written note: its letter and how far it is raised (1, a sharp) or lowered (-1, a flat). */
export interface Pitch {
  readonly letter: Letter;
  readonly alter: number;
}

export interface KeyInfo {
  readonly key: MusicalKey;
  readonly tonic: Pitch;
  readonly mode: "major" | "minor";
  /** Sharps (positive) or flats (negative) in the key signature. */
  readonly signature: number;
  /** The notes the key signature alters, in the order they are written. */
  readonly accidentals: readonly Pitch[];
  /** The scale from the tonic: the major scale, or the natural minor one. */
  readonly scale: readonly Pitch[];
  /**
   * Minor keys: the seventh raised to lead to the tonic (harmonic and melodic minor), the
   * accidental their music writes most.
   */
  readonly leadingTone: Pitch | null;
  /** The key with the same signature: the relative minor of a major key, and back. */
  readonly relative: MusicalKey;
}

const LETTERS: readonly Letter[] = ["C", "D", "E", "F", "G", "A", "B"];
/** The order sharps are added to a signature, and flats. */
export const SHARPS: readonly Letter[] = ["F", "C", "G", "D", "A", "E", "B"];
export const FLATS: readonly Letter[] = ["B", "E", "A", "D", "G", "C", "F"];

export function isKey(text: string | null | undefined): text is MusicalKey {
  return KEYS.some((key) => key === text);
}

/** How a signature of `signature` sharps (or flats, negative) alters `letter`. */
function signatureAlter(letter: Letter, signature: number): number {
  if (signature > 0 && SHARPS.slice(0, signature).includes(letter)) return 1;
  if (signature < 0 && FLATS.slice(0, -signature).includes(letter)) return -1;
  return 0;
}

/** What the library knows of a key, or null for text that is not one of the {@link KEYS}. */
export function keyInfo(key: string | null | undefined): KeyInfo | null {
  const index = key ? (KEYS as readonly string[]).indexOf(key) : -1;
  if (index < 0) return null;
  const known = KEYS[index] as MusicalKey;
  const [name = "", mode] = known.split(" ");
  const tonic: Pitch = {
    letter: name[0] as Letter,
    alter: name.endsWith("#") ? 1 : name.endsWith("b") ? -1 : 0,
  };
  const signature = Math.floor(index / 2) - 7;
  const start = LETTERS.indexOf(tonic.letter);
  const scale = LETTERS.map((_, step) => {
    const letter = LETTERS[(start + step) % 7] as Letter;
    return { letter, alter: signatureAlter(letter, signature) };
  });
  const seventh = scale[6] as Pitch;
  return {
    key: known,
    tonic,
    mode: mode === "minor" ? "minor" : "major",
    signature,
    accidentals: (signature > 0 ? SHARPS : FLATS)
      .slice(0, Math.abs(signature))
      .map((letter) => ({ letter, alter: signature > 0 ? 1 : -1 })),
    scale,
    leadingTone: mode === "minor" ? { letter: seventh.letter, alter: seventh.alter + 1 } : null,
    relative: KEYS[index ^ 1] as MusicalKey,
  };
}

const NOTE_NAMES: Record<"es" | "en", Record<Letter, string>> = {
  es: { C: "Do", D: "Re", E: "Mi", F: "Fa", G: "Sol", A: "La", B: "Si" },
  en: { C: "C", D: "D", E: "E", F: "F", G: "G", A: "A", B: "B" },
};

const ALTERATIONS: Record<string, string> = { "-2": "𝄫", "-1": "♭", "0": "", "1": "♯", "2": "𝄪" };

function names(language: string): Record<Letter, string> {
  return language.startsWith("es") ? NOTE_NAMES.es : NOTE_NAMES.en;
}

/**
 * A note as musicians of `language` write it: "Mi♭" in Spanish, "E♭" in English. With
 * `natural`, an unaltered note shows its ♮ (it cancels the signature).
 */
export function noteName(pitch: Pitch, language: string, natural = false): string {
  const sign = pitch.alter === 0 && natural ? "♮" : (ALTERATIONS[String(pitch.alter)] ?? "");
  return `${names(language)[pitch.letter]}${sign}`;
}

/** Whether the key signature of `info` alters `letter`, so that a plain one needs its ♮. */
export function alteredBySignature(info: KeyInfo, letter: Letter): boolean {
  return signatureAlter(letter, info.signature) !== 0;
}

/** "3♭", "2♯" or "0": the key signature in short. */
export function signatureShort(signature: number): string {
  if (signature === 0) return "0";
  return `${Math.abs(signature)}${signature > 0 ? "♯" : "♭"}`;
}

const MODES: Record<"es" | "en", Record<KeyInfo["mode"], string>> = {
  es: { major: "mayor", minor: "menor" },
  en: { major: "major", minor: "minor" },
};

/** The key as musicians of `language` say it: "Mi♭ mayor", "E♭ major". */
export function keyName(info: KeyInfo, language: string): string {
  const modes = language.startsWith("es") ? MODES.es : MODES.en;
  return `${noteName(info.tonic, language)} ${modes[info.mode]}`;
}
