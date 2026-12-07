import {
  MetronomeIcon,
  PianoIcon,
  SlidersHorizontalIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useCommandRegistry } from "@/commands/commands-context";
import { Shortcut } from "@/commands/shortcut";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { MidiPlayer } from "./midi-player";
import { HAND_PARTS, type MixerState, solo } from "./mixer";

/**
 * The mixer, under the timeline: the video's own audio, the notes on a piano (each hand on or
 * off, Alt + click to hear one alone) and a metronome on the beat grid, each with its volume.
 */
export function MixerControl({
  player,
  hasNotes,
  hasGrid,
}: {
  player: MidiPlayer;
  hasNotes: boolean;
  hasGrid: boolean;
}) {
  const { t } = useTranslation();
  const { mixer } = player;
  const state = useSyncExternalStore(mixer.subscribe, mixer.getState);
  const status = useSyncExternalStore(player.subscribe, player.getStatus);
  const update = (change: (state: MixerState) => MixerState) => mixer.update(change);
  const pianoOn = hasNotes && state.piano.on;

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("mixer.title")}
            title={t("mixer.title")}
            className={cn((pianoOn || state.metronome.on) && "bg-muted text-foreground")}
            data-testid="mixer"
            data-piano={pianoOn ? status : "off"}
          />
        }
      >
        {state.original.muted && pianoOn ? <PianoIcon /> : <SlidersHorizontalIcon />}
      </PopoverTrigger>
      <PopoverContent className="w-80" align="end" side="top" finalFocus={false}>
        <PopoverTitle>{t("mixer.title")}</PopoverTitle>
        <p className="text-xs text-muted-foreground">{t("mixer.help")}</p>
        <Channel
          label={t("mixer.original")}
          command="audio.toggleOriginal"
          on={!state.original.muted}
          onToggle={() =>
            update((s) => ({ ...s, original: { ...s.original, muted: !s.original.muted } }))
          }
          volume={state.original.volume}
          onVolume={(volume) => update((s) => ({ ...s, original: { ...s.original, volume } }))}
          icon={state.original.muted ? <VolumeXIcon /> : <Volume2Icon />}
          testId="mixer-original"
        />
        <Channel
          label={t("mixer.piano")}
          command="audio.togglePiano"
          on={pianoOn}
          disabled={!hasNotes}
          onToggle={() => update((s) => ({ ...s, piano: { ...s.piano, on: !s.piano.on } }))}
          volume={state.piano.volume}
          onVolume={(volume) => update((s) => ({ ...s, piano: { ...s.piano, volume } }))}
          icon={<PianoIcon />}
          note={
            !hasNotes
              ? t("mixer.noNotes")
              : pianoOn && status === "loading"
                ? t("mixer.loading")
                : pianoOn && status === "failed"
                  ? t("mixer.failed")
                  : null
          }
          testId="mixer-piano"
        />
        {hasNotes && (
          <fieldset className="flex items-center justify-between gap-2 pl-8">
            <legend className="sr-only">{t("mixer.hands")}</legend>
            <span className="text-xs text-muted-foreground">{t("mixer.hands")}</span>
            <div className="flex gap-0.5">
              {HAND_PARTS.map((part) => (
                <Button
                  key={part}
                  size="xs"
                  variant={state.hands[part] ? "secondary" : "ghost"}
                  aria-pressed={state.hands[part]}
                  title={t("mixer.handHelp")}
                  onClick={(event) =>
                    update((s) =>
                      event.altKey
                        ? solo(s, part)
                        : { ...s, hands: { ...s.hands, [part]: !s.hands[part] } },
                    )
                  }
                  data-testid={`mixer-hand-${part}`}
                >
                  {t(`mixer.part.${part}`)}
                </Button>
              ))}
            </div>
          </fieldset>
        )}
        <Channel
          label={t("mixer.metronome")}
          command="audio.toggleMetronome"
          on={state.metronome.on}
          onToggle={() =>
            update((s) => ({ ...s, metronome: { ...s.metronome, on: !s.metronome.on } }))
          }
          volume={state.metronome.volume}
          onVolume={(volume) => update((s) => ({ ...s, metronome: { ...s.metronome, volume } }))}
          icon={<MetronomeIcon />}
          note={state.metronome.on && !hasGrid ? t("mixer.noGrid") : null}
          testId="mixer-metronome"
        />
      </PopoverContent>
    </Popover>
  );
}

/** One source: on or off, and its volume. */
function Channel({
  label,
  command,
  on,
  disabled = false,
  onToggle,
  volume,
  onVolume,
  icon,
  note = null,
  testId,
}: {
  label: string;
  /** The command that turns it on and off, whose shortcut is shown. */
  command: string;
  on: boolean;
  disabled?: boolean;
  onToggle: () => void;
  volume: number;
  onVolume: (volume: number) => void;
  icon: ReactNode;
  note?: string | null;
  testId: string;
}) {
  const binding = useCommandRegistry().bindingsOf(command)[0];
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Button
          size="icon-sm"
          variant={on ? "secondary" : "ghost"}
          aria-pressed={on}
          aria-label={label}
          disabled={disabled}
          onClick={(event) => {
            event.currentTarget.blur();
            onToggle();
          }}
          data-testid={testId}
        >
          {icon}
        </Button>
        <span className={cn("w-24 text-xs", !on && "text-muted-foreground")}>{label}</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          disabled={disabled}
          aria-label={label}
          onChange={(event) => onVolume(Number(event.target.value))}
          onPointerUp={(event) => event.currentTarget.blur()}
          className="h-1 min-w-0 flex-1 accent-primary disabled:opacity-50"
          data-testid={`${testId}-volume`}
        />
        <span className="flex w-16 shrink-0 justify-end">
          {binding && <Shortcut binding={binding} />}
        </span>
      </div>
      {note && <p className="pl-9 text-[11px] text-muted-foreground">{note}</p>}
    </div>
  );
}
