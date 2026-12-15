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
import { type MouseEvent, type RefObject, useEffect, useState, useSyncExternalStore } from "react";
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
import {
  usePlayback,
  usePlaybackDuration,
  usePlaybackPaused,
  usePlaybackRate,
} from "./use-playback";

const FOLLOW_ICONS: Record<FollowMode, typeof PinIcon> = {
  page: ArrowRightToLineIcon,
  continuous: MoveHorizontalIcon,
  off: PinIcon,
};

/**
 * Transport bar under the timeline. Buttons give the focus back after a click, so Space and
 * the arrows keep driving the player instead of pressing the last clicked button.
 *
 * Playback time/rate/paused subscriptions are isolated in leaf components so 60 fps updates
 * and timeline pointer hovers never re-render the popovers or controls around them.
 */
export function PlayerControls({
  videoRef,
  timeline,
  runtime,
  markers,
  midi,
  hasNotes,
  visible = true,
  className,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  timeline: TimelineController;
  runtime: PlayerRuntime;
  markers: readonly MarkerItem[];
  /** Plays the notes and the metronome; its mixer sits here. */
  midi: MidiPlayer;
  hasNotes: boolean;
  /** When false (transport bar hidden), suspend high-frequency playback reads. */
  visible?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const registry = useCommandRegistry();
  const follow = useSyncExternalStore(timeline.subscribe, () => timeline.getState().follow);
  const returnOnPause = useStore(runtime.session, (state) => state.returnOnPause);
  const hasGrid = useStore(runtime.session, (state) => state.grid !== null);
  const duration = usePlaybackDuration(videoRef);
  const FollowIcon = FOLLOW_ICONS[follow];
  const run = (command: string) => (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.blur();
    registry.execute(command);
  };

  return (
    <div
      className={cn(
        "flex h-12 shrink-0 items-center gap-1.5 border-t border-sidebar-border bg-sidebar/90 px-3 backdrop-blur-sm",
        className,
      )}
      data-testid="transport"
    >
      <PlayPauseButton videoRef={videoRef} onToggle={run("player.togglePlay")} />
      <TimecodeDisplay videoRef={videoRef} runtime={runtime} visible={visible} />
      <div className="mx-0.5 h-4 w-px shrink-0 bg-border/80" aria-hidden="true" />
      <LocatorControls runtime={runtime} />
      {/* Past its room it is cut off rather than run over the buttons on the right. */}
      <div className="ml-1 flex min-w-0 items-center gap-0.5 overflow-hidden">
        <GridControl runtime={runtime} videoRef={videoRef} visible={visible} />
        <StepControl runtime={runtime} />
        <LoopControl runtime={runtime} />
        <TrimControl runtime={runtime} duration={duration} />
        <CurrentSection videoRef={videoRef} markers={markers} visible={visible} />
      </div>
      <div className="flex-1" />
      <div className="flex shrink-0 items-center gap-0.5">
        <MixerControl player={midi} hasNotes={hasNotes} hasGrid={hasGrid} />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("commands.toggleReturnOnPause")}
          aria-pressed={returnOnPause}
          title={t("commands.toggleReturnOnPause")}
          className={cn(returnOnPause && "bg-primary/14 text-primary")}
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
      <SpeedControl videoRef={videoRef} run={run} />
    </div>
  );
}

function PlayPauseButton({
  videoRef,
  onToggle,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  onToggle: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { t } = useTranslation();
  const paused = usePlaybackPaused(videoRef);
  return (
    <Button
      variant="ghost"
      size="icon"
      className="rounded-full bg-primary/15 text-primary ring-1 ring-primary/30 hover:bg-primary/25 hover:text-primary"
      aria-label={paused ? t("player.play") : t("player.pause")}
      onClick={onToggle}
    >
      {paused ? (
        <PlayIcon className="ml-0.5 fill-current" />
      ) : (
        <PauseIcon className="fill-current" />
      )}
    </Button>
  );
}

function TimecodeDisplay({
  videoRef,
  runtime,
  visible,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  runtime: PlayerRuntime;
  visible: boolean;
}) {
  const { t } = useTranslation();
  const playback = usePlayback(videoRef, visible);
  const trim = useStore(runtime.session, (state) => state.trim);
  // The clock reads 0:00 at the trim's start, and its length is the trim's.
  const bounds = playable(trim, playback.duration);
  const frame = Math.floor((playback.time - bounds.start) * runtime.fps + 1e-6);

  return (
    <div className="flex shrink-0 items-center gap-1.5 rounded-md border border-border/75 bg-background/60 px-2 py-0.5">
      <span
        className="shrink-0 font-mono text-xs font-medium tabular-nums"
        data-testid="player-time"
      >
        {formatTimecode(playback.time - bounds.start, true)}
        <span className="text-muted-foreground">
          {" "}
          / {formatTimecode(Number.isFinite(bounds.end) ? bounds.end - bounds.start : 0)}
        </span>
      </span>
      {playback.paused && (
        <span
          className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums"
          title={t("player.frame")}
          data-testid="player-frame"
        >
          f{frame}
        </span>
      )}
    </div>
  );
}

function CurrentSection({
  videoRef,
  markers,
  visible,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  markers: readonly MarkerItem[];
  visible: boolean;
}) {
  const [section, setSection] = useState<MarkerItem | undefined>(() =>
    sectionAt(markers, videoRef.current?.currentTime ?? 0),
  );

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !visible) return;
    let frame = 0;
    const sync = () => {
      const next = sectionAt(markers, video.currentTime);
      setSection((prev) =>
        prev?.id === next?.id &&
        prev?.label === next?.label &&
        prev?.color === next?.color &&
        prev?.number === next?.number
          ? prev
          : next,
      );
    };
    const tick = () => {
      frame = 0;
      sync();
      if (!video.paused && !video.ended) frame = requestAnimationFrame(tick);
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(tick);
    };
    const events = ["play", "playing", "pause", "seeking", "seeked", "loadedmetadata", "ended"];
    for (const type of events) video.addEventListener(type, schedule);
    sync();
    if (!video.paused && !video.ended) schedule();
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      for (const type of events) video.removeEventListener(type, schedule);
    };
  }, [videoRef, markers, visible]);

  if (!section) return null;
  return (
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
  );
}

function SpeedControl({
  videoRef,
  run,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  run: (command: string) => (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { t } = useTranslation();
  const rate = usePlaybackRate(videoRef);
  const speed = Math.round(rate * 100);
  const changedSpeed = speed !== 100;

  return (
    /* The speed is kept with each video, so one changed stands out; a click brings 100 %. */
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
  );
}
