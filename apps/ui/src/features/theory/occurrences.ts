import type { Harmony } from "@segno/api-client";
import { chordKey } from "@/features/harmony/notation";
import type { Finder } from "./topics";

/** A place in a song's analysis where a topic shows up. */
export interface Occurrence {
  readonly videoId: string;
  readonly song: string;
  /** The section's index in the analysis, and its label. */
  readonly section: number;
  readonly label: string;
  readonly bar: number;
  readonly beat: number;
  /** What is there: a chord's numeral and symbol, a modulation's new key, a tone's pitch. */
  readonly numeral?: string;
  readonly symbol?: string;
  readonly key?: string;
  readonly pitch?: string;
}

/** A song of the library with its analysis. */
export interface AnalysedSong {
  readonly id: string;
  readonly title: string;
  /** Its main key, as the library knows it ("Eb major"), or null. */
  readonly key: string | null;
  readonly artist?: string | null;
  readonly year?: number | null;
  readonly movement?: string | null;
  readonly style?: string | null;
  readonly harmony: Harmony;
}

/** Every place in the songs' analyses that `finder` picks, song by song, in the music's order. */
export function occurrencesOf(finder: Finder, songs: readonly AnalysedSong[]): Occurrence[] {
  const found: Occurrence[] = [];
  for (const song of songs) {
    song.harmony.sections.forEach((section, index) => {
      const at = (bar: number, beat: number | null | undefined) => ({
        videoId: song.id,
        song: song.title,
        section: index,
        label: section.label,
        bar,
        beat: beat ?? 1,
      });
      if ("cadence" in finder) {
        for (const cadence of section.cadences) {
          if (finder.cadence.includes(cadence.kind)) found.push(at(cadence.bar, cadence.beat));
        }
      } else if ("modulation" in finder) {
        for (const modulation of section.modulations) {
          if (finder.modulation.includes(modulation.kind)) {
            found.push({ ...at(modulation.bar, modulation.beat), key: modulation.to });
          }
        }
      } else if ("tone" in finder) {
        for (const tone of section.non_chord_tones) {
          if (finder.tone.includes(tone.kind)) {
            found.push({ ...at(tone.bar, tone.beat), pitch: tone.pitch ?? undefined });
          }
        }
      } else if ("voice" in finder) {
        for (const remark of section.voice_leading) {
          if (finder.voice.includes(remark.kind)) found.push(at(remark.bar, remark.beat));
        }
      } else {
        for (const chord of section.chords) {
          if (finder.chord(chord.numeral ?? null, chord.symbol, chordKey(section, chord))) {
            found.push({
              ...at(chord.bar, chord.beat),
              numeral: chord.numeral ?? undefined,
              symbol: chord.symbol,
              key: chordKey(section, chord),
            });
          }
        }
      }
    });
  }
  return found;
}
