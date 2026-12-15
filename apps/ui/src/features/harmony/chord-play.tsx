/**
 * The buttons that make an analysis heard: a chord, the chords leading to a cadence, a whole
 * section, or a chord or progression named in the prose.
 */

import type { Cadence, HarmonyChord, HarmonySection } from "@segno/api-client";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { PlayButton, PlayIconButton, usePlaybackOf } from "@/features/music/play-button";
import { cn } from "@/lib/utils";
import {
  aloneStep,
  cadenceSteps,
  proseSteps,
  sectionSteps,
  soundOf,
  toggleSteps,
} from "./chord-sound";
import { chordSymbol } from "./notation";
import { chordsOfProse } from "./prose-chords";

/** One chord of the analysis, alone. `id` names it for the note player (song, section, place). */
export function ChordPlay({
  id,
  section,
  chord,
  onHoverOnly = false,
  className,
}: {
  id: string;
  section: HarmonySection;
  chord: HarmonyChord;
  /** Hidden until the pointer is over its bar (`group/bar`), unless it is playing. */
  onHoverOnly?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const state = usePlaybackOf(id);
  const sound = useMemo(() => soundOf(section, chord), [section, chord]);
  if (!sound) return null;
  return (
    <PlayIconButton
      state={state}
      onClick={() => toggleSteps(id, [aloneStep(sound, chord)])}
      label={t("harmony.listenTo", { what: chordSymbol(chord.symbol) })}
      className={cn(
        className,
        onHoverOnly &&
          !state &&
          "opacity-0 group-hover/bar:opacity-100 group-focus-within/bar:opacity-100 focus-visible:opacity-100",
      )}
      testId="harmony-chord-play"
    />
  );
}

/** The chords that lead to a cadence and the one it lands on. */
export function CadencePlay({
  id,
  section,
  cadence,
  beatsPerBar,
}: {
  id: string;
  section: HarmonySection;
  cadence: Cadence;
  beatsPerBar: number;
}) {
  const { t } = useTranslation();
  const state = usePlaybackOf(id);
  const steps = useMemo(
    () => cadenceSteps(section, cadence, beatsPerBar),
    [section, cadence, beatsPerBar],
  );
  if (steps.length === 0) return null;
  return (
    <PlayIconButton
      state={state}
      onClick={() => toggleSteps(id, steps)}
      label={t("harmony.listenToCadence")}
      className="mt-0.5"
      testId="harmony-cadence-play"
    />
  );
}

/** Every chord of a section in turn, each for as long as it lasts (at most a bar). */
export function SectionPlay({
  id,
  section,
  beatsPerBar,
}: {
  id: string;
  section: HarmonySection;
  beatsPerBar: number;
}) {
  const { t } = useTranslation();
  const state = usePlaybackOf(id);
  const steps = useMemo(() => sectionSteps(section, beatsPerBar), [section, beatsPerBar]);
  if (steps.length === 0) return null;
  return (
    <PlayButton
      state={state}
      onClick={() => toggleSteps(id, steps)}
      label={t("harmony.listenToSection")}
      className="ml-auto h-7"
      testId="harmony-section-play"
    />
  );
}

/** A chord or a progression written in the prose ("La7–Rem6", "ii–V–I" read in `musicKey`). */
export function ProsePlay({ text, musicKey }: { text: string; musicKey?: string | null }) {
  const { t } = useTranslation();
  const id = `prose:${musicKey ?? ""}:${text}`;
  const state = usePlaybackOf(id);
  const sounds = useMemo(() => chordsOfProse(text, musicKey), [text, musicKey]);
  if (!sounds) return null;
  return (
    <PlayIconButton
      state={state}
      onClick={() => toggleSteps(id, proseSteps(sounds))}
      label={t("harmony.listenTo", { what: text })}
      className="ml-0.5"
      testId="prose-play"
    />
  );
}
