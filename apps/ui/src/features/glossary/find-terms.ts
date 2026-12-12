import type { AnalysedSong } from "@/features/theory/occurrences";
import type { Mark, Marker } from "@/lib/remark-marks";
import { TERMS } from "./terms";

/** A word of the glossary found in a text. */
export interface TermMatch {
  readonly index: number;
  readonly length: number;
  readonly id: string;
}

const FORMS = TERMS.flatMap((term) => term.forms.map((form) => ({ form, id: term.id }))).sort(
  (a, b) => b.form.length - a.form.length,
);
const BY_FORM = new Map(FORMS.map(({ form, id }) => [form.toLowerCase(), id]));

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Every form, longest first so "nota pedal" wins over "pedal", as a whole word in any case. */
const PATTERN = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${FORMS.map(({ form }) => escaped(form)).join("|")})(?![\\p{L}\\p{N}])`,
  "giu",
);

/** The glossary's words in a text, in order. */
export function findTerms(text: string): TermMatch[] {
  const found: TermMatch[] = [];
  for (const match of text.matchAll(PATTERN)) {
    const id = BY_FORM.get(match[0].toLowerCase());
    if (id !== undefined) found.push({ index: match.index, length: match[0].length, id });
  }
  return found;
}

/** Where a word found by itself in a text links: the word stays, with an icon after it. */
export function termHref(id: string): string {
  return `#term/${id}`;
}

/** The term a link made by {@link termHref} points to, or null. */
export function termOfHref(href: string | undefined): string | null {
  return href?.startsWith("#term/") ? href.slice("#term/".length) : null;
}

/** A link written by hand to a term: `[text](#glossary/id)`. */
export function glossaryOfHref(href: string | undefined): string | null {
  return href?.startsWith("#glossary/") ? href.slice("#glossary/".length) : null;
}

/** Marks each word of the glossary the first time it appears in a text, except `skip`. */
export function termMarker(skip?: string): Marker {
  const seen = new Set<string>(skip ? [skip] : []);
  return (text) =>
    findTerms(text).flatMap((match): Mark[] => {
      if (seen.has(match.id)) return [];
      seen.add(match.id);
      return [{ index: match.index, length: match.length, href: termHref(match.id) }];
    });
}

/** A place in a song's analysis whose text uses a word. */
export interface Mention {
  readonly videoId: string;
  readonly song: string;
  /** The section's index in the analysis, and its label. */
  readonly section: number;
  readonly label: string;
  readonly bar: number;
  readonly beat: number;
}

/** Where the songs' analyses use each word of the glossary, in the music's order. */
export function mentionsOf(songs: readonly AnalysedSong[]): Map<string, Mention[]> {
  const found = new Map<string, Mention[]>();
  for (const song of songs) {
    const { sections } = song.harmony;
    const seen = new Set<string>();
    const look = (
      text: string | null | undefined,
      section: number,
      bar: number,
      beat: number | null | undefined,
    ) => {
      const owner = sections[section];
      if (!text || !owner) return;
      for (const { id } of findTerms(text)) {
        const key = `${id}:${section}:${bar}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const mention: Mention = {
          videoId: song.id,
          song: song.title,
          section,
          label: owner.label,
          bar,
          beat: beat ?? 1,
        };
        found.set(id, [...(found.get(id) ?? []), mention]);
      }
    };
    const first = sections[0];
    if (first) look(song.harmony.summary, 0, first.first_bar, 1);
    sections.forEach((section, index) => {
      look(section.summary, index, section.first_bar, 1);
      const notes = [
        ...section.chords,
        ...section.cadences,
        ...section.modulations,
        ...section.non_chord_tones,
        ...section.voice_leading,
      ].sort((a, b) => a.bar - b.bar || (a.beat ?? 1) - (b.beat ?? 1));
      for (const item of notes) look(item.note, index, item.bar, item.beat);
    });
  }
  return found;
}
