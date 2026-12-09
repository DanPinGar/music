import {
  ArrowRightToLineIcon,
  MoveHorizontalIcon,
  PauseIcon,
  PinIcon,
  PlayIcon,
  RabbitIcon,
  TurtleIcon,
  Undo2Icon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";
import { type MouseEvent, type RefObject, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { useCommandRegistry } from "@/commands/commands-context";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { MidiPlayer } from "./audio/midi-player";
import { MixerControl } from "./audio/mixer-control";
import { LocatorControls } from "./locator-controls";
import { DEFAULT_MARKER_COLOR, type MarkerItem, sectionAt } from "./markers";
import { formatTimecode } from "./navigation";
import type { PlayerRuntime } from "./player-runtime";
import { GridControl, LoopControl, StepControl, TrimControl } from "./practice-controls";
import type { TimelineController } from "./timeline/timeline-controller";
import type { FollowMode } from "./timeline/view";
import { playable } from "./trim";
import { usePlayback } from "./use-playback";

const FOLLOW_ICONS: Record<FollowMode, typeof PinIcon> = {
  page: ArrowRightToLineIcon,
  continuous: MoveHorizontalIcon,
  off: PinIcon,
};

/**
 * Transport bar under the timeline. Buttons give the focus back after a click, so Space and
 * the arrows keep driving the player instead of pressing the last clicked button.
 */
export function PlayerControls({
  videoRef,
  timeline,
  runtime,
  markers,
  midi,
  hasNotes,
  className,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  timeline: TimelineController;
  runtime: PlayerRuntime;
  markers: readonly MarkerItem[];
  /** Plays the notes and the metronome; its mixer sits here. */
  midi: MidiPlayer;
  hasNotes: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const registry = useCommandRegistry();
  const playback = usePlayback(videoRef);
  const { follow } = useSyncExternalStore(timeline.subscribe, timeline.getState);
  const returnOnPause = useStore(runtime.session, (state) => state.returnOnPause);
  const hasGrid = useStore(runtime.session, (state) => state.grid !== null);
  const FollowIcon = FOLLOW_ICONS[follow];
  const run = (command: string) => (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.blur();
    registry.execute(command);
  };
  // The clock reads 0:00 at the trim's start, and its length is the trim's.
  const trim = useStore(runtime.session, (state) => state.trim);
  const bounds = playable(trim, playback.duration);
  const frame = Math.floor((playback.time - bounds.start) * runtime.fps + 1e-6);
  const section = sectionAt(markers, playback.time);
  const speed = Math.round(playback.rate * 100);
  const changedSpeed = speed !== 100;

  return (
    <div
      className={cn("flex h-12 shrink-0 items-center gap-2 border-t px-4", className)}
      data-testid="transport"
    >
      <Button
        variant="ghost"
        size="icon"
        aria-label={playback.paused ? t("player.play") : t("player.pause")}
        onClick={run("player.togglePlay")}
      >
        {playback.paused ? <PlayIcon /> : <PauseIcon />}
      </Button>
      <span className="shrink-0 font-mono text-sm tabular-nums" data-testid="player-time">
        {formatTimecode(playback.time - bounds.start, true)}
        <span className="text-muted-foreground">
          {" "}
          / {formatTimecode(Number.isFinite(bounds.end) ? bounds.end - bounds.start : 0)}
        </span>
      </span>
      {playback.paused && (
        <span
          className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
          title={t("player.frame")}
          data-testid="player-frame"
        >
          f{frame}
        </span>
      )}
      <LocatorControls runtime={runtime} />
      {/* Past its room it is cut off rather than run over the buttons on the right. */}
      <div className="ml-2 flex min-w-0 items-center gap-1 overflow-hidden">
        <GridControl runtime={runtime} time={playback.time} />
        <StepControl runtime={runtime} />
        <LoopControl runtime={runtime} />
        <TrimControl runtime={runtime} duration={playback.duration} />
        {section && (
          <span
            className="flex min-w-0 items-center gap-1.5 truncate px-2 text-xs"
            data-testid="current-section"
          >
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ background: section.color ?? DEFAULT_MARKER_COLOR }}
            />
            <span className="truncate">{section.label || `§${section.number}`}</span>
          </span>
        )}
      </div>
      <div className="flex-1" />
      <div className="flex shrink-0 items-center gap-1">
        <MixerControl player={midi} hasNotes={hasNotes} hasGrid={hasGrid} />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("commands.toggleReturnOnPause")}
          aria-pressed={returnOnPause}
          title={t("commands.toggleReturnOnPause")}
          className={cn(returnOnPause && "bg-muted text-foreground")}
          onClick={run("player.toggleReturnOnPause")}
          data-testid="return-on-pause"
        >
          <Undo2Icon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t(`timeline.follow.${follow}`)}
          title={t(`timeline.follow.${follow}`)}
          onClick={run("timeline.cycleFollow")}
          data-testid="timeline-follow"
        >
          <FollowIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("commands.zoomOut")}
          title={t("commands.zoomOut")}
          onClick={run("timeline.zoomOut")}
        >
          <ZoomOutIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("commands.zoomIn")}
          title={t("commands.zoomIn")}
          onClick={run("timeline.zoomIn")}
        >
          <ZoomInIcon />
        </Button>
      </div>
      {/* The speed is kept with each video, so one changed stands out; a click brings 100 %. */}
      <div className="flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("commands.slower")}
          title={`${t("commands.slower")} (-)`}
          onClick={run("player.slower")}
          data-testid="speed-slower"
        >
          <TurtleIcon />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            "w-14 px-1 font-mono text-sm tabular-nums",
            changedSpeed &&
              "bg-amber-500/15 text-amber-600 hover:bg-amber-500/25 hover:text-amber-600 dark:text-amber-400",
          )}
          aria-label={`${t("player.speed")}: ${speed} %`}
          title={changedSpeed ? `${t("player.speedChanged")} (=)` : t("player.speed")}
          onClick={run("player.normalSpeed")}
          data-testid="player-rate"
          data-changed={changedSpeed}
        >
          {speed}%
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("commands.faster")}
          title={`${t("commands.faster")} (+)`}
          onClick={run("player.faster")}
          data-testid="speed-faster"
        >
          <RabbitIcon />
        </Button>
      </div>
    </div>
  );
}
