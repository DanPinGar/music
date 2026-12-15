import { EarIcon } from "lucide-react";
import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { parseExample, timedNotes } from "@/features/music/example";
import { GrandStaff } from "@/features/music/grand-staff";
import { notePlayer } from "@/features/music/note-player";
import { PlayButton, usePlaybackOf } from "@/features/music/play-button";
import { cn } from "@/lib/utils";
import { MARKS } from "./content";
import { pick } from "./text";
import { TheoryText } from "./theory-text";
import type { ExampleSpec } from "./topics";

const DEFAULT_TEMPO = 72;

/** Plays an example on the piano, from the start. */
export function playExample(id: string, spec: ExampleSpec): void {
  void notePlayer.play(id, timedNotes(parseExample(spec.notes)), spec.tempo ?? DEFAULT_TEMPO);
}

/** Plays an example, or stops it if it is the one playing. */
export function toggleExample(id: string, spec: ExampleSpec): void {
  const playing = notePlayer.state();
  if (playing?.id === id && playing.status !== "failed") notePlayer.stop();
  else playExample(id, spec);
}

/**
 * A short example on the staff, with its caption and a button to hear it on the piano; the
 * chord sounding lights up. `hidden` keeps the staff out of sight (a question to answer by ear).
 */
export function ExampleView({
  id,
  spec,
  hidden = false,
  className,
}: {
  /** What the note player knows it by. */
  id: string;
  spec: ExampleSpec;
  hidden?: boolean;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const example = useMemo(() => parseExample(spec.notes), [spec.notes]);
  const playback = usePlaybackOf(id);
  const labels = spec.labels?.map((label) =>
    label === null || typeof label === "string" ? label : pick(label, language),
  );
  const caption = spec.caption ? pick(spec.caption, language) : null;
  // Leaving the page stops what it was playing.
  useEffect(
    () => () => {
      if (notePlayer.state()?.id === id) notePlayer.stop();
    },
    [id],
  );

  return (
    <figure
      className={cn(
        "flex flex-col gap-2.5 rounded-xl border border-border/80 bg-background/55 p-3.5 shadow-inner",
        className,
      )}
      data-testid="theory-example"
      data-example={id}
    >
      {hidden ? (
        <div className="flex min-h-24 items-center justify-center gap-2 text-sm text-muted-foreground">
          <EarIcon className="size-4" />
          {t("exams.listen")}
        </div>
      ) : (
        <GrandStaff
          example={example}
          musicalKey={spec.key}
          step={playback?.status === "playing" ? playback.step : null}
          staves={spec.staves}
          labels={labels}
          names={spec.names}
          label={caption ?? t("theory.example")}
          markText={(mark) => {
            const text = MARKS[mark];
            return text ? pick(text, language) : mark;
          }}
          scale={1.8}
          className="self-center"
        />
      )}
      <figcaption className="flex items-start gap-3">
        {caption && !hidden && (
          <TheoryText text={caption} className="min-w-0 flex-1 text-xs text-muted-foreground" />
        )}
        <PlayButton
          state={playback}
          onClick={() => toggleExample(id, spec)}
          className="ml-auto shrink-0"
          testId="example-play"
        />
      </figcaption>
    </figure>
  );
}
