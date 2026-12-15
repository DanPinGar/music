/**
 * Hearing an analysis: a chord, the progression of a section, the chords that lead to a cadence,
 * or a progression named in the prose, played on the piano with the chord sounding lit.
 */

import type { Cadence, HarmonyChord, HarmonySection } from "@segno/api-client";
import { useCallback, useSyncExternalStore } from "react";
import { notePlayer } from "@/features/music/note-player";
import { type Chord, numeralChord, parseSymbol, parseTonality } from "@/features/music/theory";
import { progressionNotes } from "@/features/music/voicing";
import { chordKey } from "./notation";

/** Beats a minute: a 4/4 bar lasts two seconds. */
const TEMPO = 120;
/** How long a chord played alone lasts, in beats. */
const ALONE = 3;

/** A chord of the analysis, what it sounds, and how many beats it lasts. */
export interface Step {
  readonly chord?: HarmonyChord;
  readonly sound: Chord;
  readonly beats: number;
}

/** What a chord of an analysis sounds: its symbol, or failing that its numeral in its key. */
export function soundOf(section: HarmonySection, chord: HarmonyChord): Chord | null {
  const symbol = parseSymbol(chord.symbol);
  if (symbol) return symbol;
  const key = parseTonality(chordKey(section, chord));
  return chord.numeral && key ? numeralChord(chord.numeral, key) : null;
}

/** Beats in a bar of a time signature ("3/4" → 3), 4 when there is none. */
export function beatsPerBar(timeSignature: string | null | undefined): number {
  const top = Number(timeSignature?.split("/")[0]);
  return Number.isInteger(top) && top > 0 ? top : 4;
}

/** Beats from the start of the section to a place in it. */
function at(section: HarmonySection, place: { bar: number; beat?: number | null }, perBar: number) {
  return (place.bar - section.first_bar) * perBar + ((place.beat ?? 1) - 1);
}

/**
 * The section's chords in order, each lasting until the next one (at most a bar), leaving out
 * any the theory cannot sound.
 */
export function sectionSteps(section: HarmonySection, perBar: number): (Step & { at: number })[] {
  const chords = [...section.chords].sort(
    (a, b) => at(section, a, perBar) - at(section, b, perBar),
  );
  const end = (section.last_bar + 1 - section.first_bar) * perBar;
  return chords.flatMap((chord, index) => {
    const start = at(section, chord, perBar);
    const next = chords[index + 1];
    const beats = Math.min(perBar, (next ? at(section, next, perBar) : end) - start);
    const sound = soundOf(section, chord);
    return sound && beats > 0 ? [{ chord, sound, beats, at: start }] : [];
  });
}

/**
 * The chords that lead to a cadence: from a bar before it to the one it lands on, at least two
 * and at most four.
 */
export function cadenceSteps(section: HarmonySection, cadence: Cadence, perBar: number): Step[] {
  const steps = sectionSteps(section, perBar);
  const target = at(section, cadence, perBar);
  let landing = -1;
  for (const [index, step] of steps.entries()) if (step.at <= target + 1e-6) landing = index;
  if (landing < 0) return [];
  let first = steps.findIndex((step) => step.at >= target - perBar - 1e-6);
  first = Math.max(0, Math.min(first < 0 ? landing : first, landing - 1));
  return steps.slice(Math.max(first, landing - 3), landing + 1);
}

/** The chords of the currently playing item, step by step (cleared when playback stops). */
let activeLit: {
  readonly id: string;
  readonly chords: readonly (HarmonyChord | undefined)[];
} | null = null;
let starting = false;

notePlayer.subscribe(() => {
  if (starting) return;
  const state = notePlayer.state();
  if (!state || state.status === "failed" || (activeLit && state.id !== activeLit.id)) {
    activeLit = null;
  }
});

/** Plays chords one after another, or stops them if they are what is playing. */
export function toggleSteps(id: string, steps: readonly Step[]): void {
  const playing = notePlayer.state();
  if (playing?.id === id && playing.status !== "failed") {
    notePlayer.stop();
    return;
  }
  if (steps.length === 0) return;
  const notes = progressionNotes(steps.map((step) => ({ chord: step.sound, beats: step.beats })));
  const chords = steps.map((step) => step.chord);
  starting = true;
  try {
    activeLit = { id, chords };
    void notePlayer.play(id, notes, TEMPO);
  } finally {
    starting = false;
  }
}

/** One chord on its own. */
export function aloneStep(sound: Chord, chord?: HarmonyChord): Step {
  return { chord, sound, beats: ALONE };
}

/** A progression named in the prose: each chord two beats. */
export function proseSteps(sounds: readonly Chord[]): Step[] {
  return sounds.map((sound) => ({ sound, beats: sounds.length === 1 ? ALONE : 2 }));
}

function currentLitChord(): HarmonyChord | null {
  const playback = notePlayer.state();
  if (playback?.status !== "playing" || activeLit?.id !== playback.id) return null;
  return activeLit.chords[playback.step] ?? null;
}

/** The chord of the analysis sounding now, if the note player is playing one. */
export function useLitChord(): HarmonyChord | null {
  return useSyncExternalStore(notePlayer.subscribe, currentLitChord);
}

/** Whether `chord` is the one currently sounding on the note player. */
export function useIsChordLit(chord: HarmonyChord): boolean {
  const snapshot = useCallback(() => currentLitChord() === chord, [chord]);
  return useSyncExternalStore(notePlayer.subscribe, snapshot);
}
