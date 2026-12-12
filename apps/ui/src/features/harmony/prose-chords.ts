/**
 * Chords and progressions written in the analyses' prose, to play them: chord names in Spanish
 * ("La7", "Rem6", "Mi♭7", "La⁷", "Do7/Sol", "La7–Rem6") and Roman numerals joined by dashes
 * ("ii–V–I", "iiø⁶₅ – V – i"), read in the key the prose names right after them ("de Mi
 * menor") or else in the key of the place they describe.
 */

import type { Letter } from "@/features/library/musical-keys";
import { type Chord, numeralChord, parseSymbol, parseTonality } from "@/features/music/theory";
import type { Mark, Marker } from "@/lib/remark-marks";

const SOLFEGE: Readonly<Record<string, Letter>> = {
  Do: "C",
  Re: "D",
  Mi: "E",
  Fa: "F",
  Sol: "G",
  La: "A",
  Si: "B",
};
const SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const SUBSCRIPTS = "₀₁₂₃₄₅₆₇₈₉";

/** A digit as a regular expression that also takes it raised or lowered: 7 → [7⁷₇]. */
function digit(text: string): string {
  return text.replace(
    /\d/g,
    (number) => `[${number}${SUPERSCRIPTS[Number(number)]}${SUBSCRIPTS[Number(number)]}]`,
  );
}

/** Raised and lowered digits as plain ones: "V⁶₅" → "V65". */
function plainDigits(text: string): string {
  return text.replace(/[⁰¹²³⁴-⁹₀-₉]/g, (sign) =>
    String(Math.max(SUPERSCRIPTS.indexOf(sign), SUBSCRIPTS.indexOf(sign))),
  );
}

const NOTE = "(?:Do|Re|Mi|Fa|Sol|La|Si)";
/**
 * The qualities a chord name in the prose can take. A name always has one, so "La" (the article)
 * and "Mi♭" (a note) are left alone.
 */
const QUALITY = `(?:${[
  "m7♭5",
  "m7b5",
  "m\\(maj7\\)",
  "maj7",
  "7sus4",
  "7♭9",
  "7b9",
  "7♯9",
  "7#9",
  "7♭5",
  "7b5",
  "7♯5",
  "7#5",
  "m6",
  "m7",
  "ø7",
  "°7",
  "o7",
  "\\+7",
  "m",
  "7",
  "6",
  "9",
  "°",
  "\\+",
]
  .map(digit)
  .join("|")})`;
const NAME = `${NOTE}[♭♯b#]?${QUALITY}(?:/${NOTE}[♭♯b#]?)?`;
const ROMAN = "(?:VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)";
const FIGURE = "[0-9⁰¹²³⁴-⁹₀-₉]";
const NUMERAL = `[b#♭♯]?(?:${ROMAN}|N|It|Fr|Ger|Cad)(?:o|°|ø|\\+)?(?:${FIGURE}{1,2})?(?:/[b#♭♯]?${ROMAN})*`;
const DASH = "\\s*[–-]\\s*";
const BEFORE = "(?<![\\p{L}\\p{N}/])";
const AFTER = "(?![\\p{L}\\p{N}])";
/** The key named right after a progression: "de Mi menor", "en Si♭ mayor", "in E minor". */
const KEY_AFTER =
  "(?:\\s+(?:de|en)\\s+(Do|Re|Mi|Fa|Sol|La|Si)([♭♯b#]?)\\s+(mayor|menor)|\\s+in\\s+([A-G])([♭♯b#]?)\\s+(major|minor))";

const NAMES = new RegExp(`${BEFORE}${NAME}(?:${DASH}${NAME})*${AFTER}`, "gu");
const NUMERALS = new RegExp(
  `${BEFORE}(${NUMERAL}(?:${DASH}${NUMERAL})+)${AFTER}(?:${KEY_AFTER}${AFTER})?`,
  "gu",
);
const SPLIT = new RegExp(DASH, "u");

/** A sharp or flat as the theory writes it. */
function sign(text: string): string {
  return text === "♭" || text === "b" ? "b" : text ? "#" : "";
}

/** "Mi♭7/Sol" → "Eb7/G", the chord symbol the theory reads. */
function symbolOfName(name: string): string {
  return name
    .split("/")
    .map((part) => {
      const match = /^(Do|Re|Mi|Fa|Sol|La|Si)([♭♯b#]?)(.*)$/u.exec(part);
      if (!match) return part;
      const [, note = "", accidental = "", quality = ""] = match;
      const plain = plainDigits(quality).replace(/♭/g, "b").replace(/♯/g, "#").replace(/°/g, "o");
      return `${SOLFEGE[note] ?? note}${sign(accidental)}${plain}`;
    })
    .join("/");
}

/**
 * The chords of a piece of prose found by {@link proseMarker}: names as they are, numerals in
 * `key`. Null when one of them is not a chord the theory knows.
 */
export function chordsOfProse(text: string, key: string | null | undefined): Chord[] | null {
  const parts = text.split(SPLIT).map((part) => part.trim());
  const named = parts.every((part) => /^(Do|Re|Mi|Fa|Sol|La|Si)/u.test(part));
  const home = key ? parseTonality(key) : null;
  const chords = parts.map((part) =>
    named ? parseSymbol(symbolOfName(part)) : home ? numeralChord(plainDigits(part), home) : null,
  );
  return chords.every((chord): chord is Chord => chord !== null) ? chords : null;
}

/** A piece of prose that plays, and the key its numerals are read in if the prose names one. */
export interface ProseChords {
  readonly text: string;
  readonly key?: string;
}

/** Where a piece of prose that plays links. */
export function playHref(text: string, key?: string): string {
  return `#play/${encodeURIComponent(text)}${key ? `@${encodeURIComponent(key)}` : ""}`;
}

/** What a link made by {@link playHref} plays, or null. */
export function proseOfHref(href: string | undefined): ProseChords | null {
  if (!href?.startsWith("#play/")) return null;
  const [text = "", key] = href.slice("#play/".length).split("@");
  return {
    text: decodeURIComponent(text),
    ...(key !== undefined && { key: decodeURIComponent(key) }),
  };
}

/** The key a match of {@link NUMERALS} names after the progression ("E minor"), if any. */
function keyAfter(match: RegExpMatchArray): string | undefined {
  const [, , note, noteSign, spanishMode, letter, letterSign, englishMode] = match;
  if (note && spanishMode) {
    return `${SOLFEGE[note]}${sign(noteSign ?? "")} ${spanishMode === "mayor" ? "major" : "minor"}`;
  }
  if (letter && englishMode) return `${letter}${sign(letterSign ?? "")} ${englishMode}`;
  return undefined;
}

/**
 * Marks the chords and progressions of a text that can be played: chord names, alone or joined
 * by dashes, and numerals joined by dashes when the key is known (named after them, or `key`).
 */
export function proseMarker(key: string | null | undefined): Marker {
  return (text) => {
    const marks: Mark[] = [];
    for (const match of text.matchAll(NAMES)) {
      if (chordsOfProse(match[0], null)) {
        marks.push({ index: match.index, length: match[0].length, href: playHref(match[0]) });
      }
    }
    for (const match of text.matchAll(NUMERALS)) {
      const progression = match[1] ?? "";
      const named = keyAfter(match);
      if (chordsOfProse(progression, named ?? key)) {
        marks.push({
          index: match.index,
          length: progression.length,
          href: playHref(progression, named),
        });
      }
    }
    return marks;
  };
}
