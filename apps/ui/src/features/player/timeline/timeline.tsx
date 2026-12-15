import { type Attacks, assetUrl, type Video } from "@segno/api-client";
import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { useApiConfig } from "@/api/api-context";
import { useCommandRegistry, useCommands } from "@/commands/commands-context";
import { Shortcut } from "@/commands/shortcut";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { tilePosition } from "@/features/library/video-thumbnail";
import { cn } from "@/lib/utils";
import { type CommentItem, commentsAt, excerpt } from "../comments";
import type { MarkerItem } from "../markers";
import { formatTimecode } from "../navigation";
import type { PlayerRuntime } from "../player-runtime";
import { timelineCommands } from "./timeline-commands";
import type { TimelineController, TimelineTarget } from "./timeline-controller";
import type { Waveform } from "./waveform";

const PREVIEW_WIDTH = 192;

/**
 * The timeline under the video: a zoomable view with the ruler, the waveform, the attacks, the
 * beat grid, the locators and the loop. `Ctrl+0` shows the whole song (or its trim). Hovering
 * shows the frame at that time. As in Ableton Live, a right click adds a locator, or on one
 * makes it the song start or deletes it; a locator is renamed in place.
 */
export function Timeline({
  video,
  videoRef,
  mediaSrc,
  timeline,
  runtime,
  waveform,
  attacks,
  comments,
  markers,
  onAddLocator,
  onRenameMarker,
  visible = true,
  className,
}: {
  video: Video;
  videoRef: RefObject<HTMLVideoElement | null>;
  /** The player's source, for the exact-frame preview. */
  mediaSrc: string;
  timeline: TimelineController;
  runtime: PlayerRuntime;
  waveform: Waveform | null;
  attacks: Attacks | null;
  /** Shown in the hover preview at their moment. */
  comments: readonly CommentItem[];
  markers: readonly MarkerItem[];
  onAddLocator: (time: number) => void;
  onRenameMarker: (id: string, label: string) => void;
  /** When false (timeline bar hidden), suspend RAF redraws. */
  visible?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const registry = useCommandRegistry();
  const detailRef = useRef<HTMLCanvasElement>(null);
  const { session } = runtime;
  const songStart = useStore(session, (state) => state.songStart);
  const renaming = useStore(session, (state) => state.renaming);
  const [target, setTarget] = useState<TimelineTarget | null>(null);
  const marker = target?.marker ? markers.find((item) => item.id === target.marker) : undefined;
  const renamed =
    renaming?.where === "timeline" ? markers.find((item) => item.id === renaming.id) : undefined;
  const run = (command: string) => () => registry.execute(command);
  useCommands(useMemo(() => timelineCommands(timeline), [timeline]));

  const duration = (video.duration_ms ?? 0) / 1000;
  const fps = video.fps ?? 30;
  useEffect(() => timeline.setMedia(duration, fps), [timeline, duration, fps]);
  useEffect(() => timeline.setWaveform(waveform), [timeline, waveform]);
  useEffect(() => timeline.setAttacks(attacks), [timeline, attacks]);

  useEffect(() => {
    const detail = detailRef.current;
    const element = videoRef.current;
    if (!detail || !element) return;
    const detach = timeline.attach(detail);
    const onSeeking = () => timeline.noteJump();
    const onPlay = () => timeline.notePlay();
    element.addEventListener("seeking", onSeeking);
    element.addEventListener("play", onPlay);
    return () => {
      element.removeEventListener("seeking", onSeeking);
      element.removeEventListener("play", onPlay);
      detach();
    };
  }, [timeline, videoRef]);

  useEffect(() => {
    const element = videoRef.current;
    if (!visible || !element) return;
    let frame = 0;
    const tick = () => {
      frame = 0;
      timeline.frame();
      if (timeline.isAnimated()) frame = requestAnimationFrame(tick);
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(tick);
    };
    const unsubscribeDraw = timeline.subscribeDraw(schedule);
    const events = [
      "play",
      "playing",
      "pause",
      "seeking",
      "seeked",
      "loadedmetadata",
      "durationchange",
      "ended",
    ];
    for (const type of events) element.addEventListener(type, schedule);
    schedule();
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      unsubscribeDraw();
      for (const type of events) element.removeEventListener(type, schedule);
    };
  }, [timeline, videoRef, visible]);

  return (
    <div className={cn("relative shrink-0 select-none border-t", className)}>
      <ContextMenu>
        <ContextMenuTrigger render={<div />}>
          <canvas
            ref={detailRef}
            role="slider"
            tabIndex={0}
            aria-label={t("timeline.detail")}
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={0}
            className="block h-16 w-full cursor-pointer touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            data-testid="timeline-detail"
            onContextMenu={(event) => {
              // What the menu is about: the locator under the pointer (selected, as in
              // Ableton Live), or the moment.
              const found = timeline.targetAt(event.clientX, event.clientY);
              setTarget(found);
              if (found?.marker) session.setState({ selectedMarker: found.marker });
            }}
          />
        </ContextMenuTrigger>
        <ContextMenuContent data-testid="timeline-menu">
          {marker ? (
            <>
              <DropdownMenuItem
                onClick={() => runtime.launch(marker.start, { play: true })}
                data-testid="menu-play-from"
              >
                {t("markers.playFrom")}
              </DropdownMenuItem>
              <DropdownMenuCheckboxItem
                checked={songStart === marker.id}
                onCheckedChange={run("markers.toggleSongStart")}
                closeOnClick
                data-testid="menu-song-start"
              >
                {t("markers.songStart")}
              </DropdownMenuCheckboxItem>
              <DropdownMenuItem onClick={run("markers.loopToNext")} data-testid="menu-loop-to-next">
                {t("commands.loopToNextMarker")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="justify-between"
                onClick={run("markers.rename")}
                data-testid="menu-rename"
              >
                {t("markers.rename")}
                <Shortcut binding="Ctrl+R" />
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                className="justify-between"
                onClick={run("markers.delete")}
                data-testid="menu-delete"
              >
                {t("markers.delete")}
                <Shortcut binding="Delete" />
              </DropdownMenuItem>
            </>
          ) : (
            target && (
              <>
                <DropdownMenuItem
                  onClick={() => onAddLocator(target.time)}
                  data-testid="menu-add-locator"
                >
                  {t("markers.create")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => runtime.launch(target.time, { play: true })}
                  data-testid="menu-play-from"
                >
                  {t("markers.playFrom")}
                </DropdownMenuItem>
              </>
            )
          )}
        </ContextMenuContent>
      </ContextMenu>
      {renamed && (
        <RenameField
          key={renamed.id}
          marker={renamed}
          left={timeline.xOf(renamed.start) ?? 0}
          onDone={(label) => {
            session.setState({ renaming: null });
            if (label !== null && label !== renamed.label) onRenameMarker(renamed.id, label);
          }}
        />
      )}
      <FramePreview video={video} mediaSrc={mediaSrc} timeline={timeline} comments={comments} />
    </div>
  );
}

/** A locator's name typed in place, over its flag: `Enter` keeps it, `Esc` leaves it. */
function RenameField({
  marker,
  left,
  onDone,
}: {
  marker: MarkerItem;
  /** Where its flag is, in pixels from the timeline's left edge. */
  left: number;
  /** The new name, or `null` to keep the old one. */
  onDone: (label: string | null) => void;
}) {
  const { t } = useTranslation();
  const done = useRef(false);
  const finish = (label: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(label);
  };
  return (
    <input
      // biome-ignore lint/a11y/noAutofocus: renaming starts typing at once.
      autoFocus
      className="absolute top-0 z-10 h-[18px] w-44 rounded-sm bg-popover px-1.5 font-mono text-xs text-foreground shadow ring-1 ring-ring outline-none"
      style={{ left: `clamp(0px, ${Math.round(left)}px, calc(100% - 11rem))` }}
      defaultValue={marker.label}
      aria-label={t("markers.rename")}
      data-testid="timeline-rename"
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === "Enter") {
          event.stopPropagation();
          finish(event.currentTarget.value.trim());
        }
        if (event.key === "Escape") {
          event.stopPropagation();
          finish(null);
        }
      }}
      onBlur={(event) => finish(event.currentTarget.value.trim())}
    />
  );
}

/**
 * The frame under the pointer, above the timeline: the exact frame from a second, hidden video
 * that only ever runs the latest seek, with the thumbnail of that second until it is ready.
 */
function FramePreview({
  video,
  mediaSrc,
  timeline,
  comments,
}: {
  video: Video;
  mediaSrc: string;
  timeline: TimelineController;
  comments: readonly CommentItem[];
}) {
  const hover = useSyncExternalStore(timeline.subscribe, () => timeline.getState().hover);
  const origin = timeline.origin;
  const said = hover ? commentsAt(comments, hover.time)[0] : undefined;
  const config = useApiConfig();
  const frameRef = useRef<HTMLVideoElement>(null);
  const seeking = useRef<{ busy: boolean; current: number; next: number | null }>({
    busy: false,
    current: 0,
    next: null,
  });
  const [shown, setShown] = useState<number | null>(null);
  const wanted = hover ? hover.time : null;

  useEffect(() => {
    const element = frameRef.current;
    if (!element || wanted === null) return;
    const state = seeking.current;
    if (state.busy) {
      state.next = wanted;
      return;
    }
    if (Math.abs(element.currentTime - wanted) < 1e-4) {
      state.current = wanted;
      if (element.readyState >= 2) setShown(wanted);
      return;
    }
    state.busy = true;
    state.current = wanted;
    element.currentTime = wanted;
  }, [wanted]);

  const onSeeked = () => {
    const element = frameRef.current;
    const state = seeking.current;
    setShown(state.current);
    if (element && state.next !== null) {
      const next = state.next;
      state.next = null;
      if (Math.abs(element.currentTime - next) < 1e-4) {
        state.current = next;
        state.busy = false;
        setShown(next);
        return;
      }
      state.current = next;
      element.currentTime = next;
    } else {
      state.busy = false;
    }
  };
  const onEmptied = () => {
    seeking.current = { busy: false, current: 0, next: null };
    setShown(null);
  };
  const onError = () => {
    seeking.current = { busy: false, current: 0, next: null };
    setShown(null);
  };

  const sprite = video.thumbnails;
  const height = sprite
    ? Math.round((PREVIEW_WIDTH * sprite.tile_height) / sprite.tile_width)
    : Math.round((PREVIEW_WIDTH * 9) / 16);
  const left = hover
    ? Math.min(Math.max(hover.x - PREVIEW_WIDTH / 2, 4), hover.width - PREVIEW_WIDTH - 4)
    : 0;
  const tile =
    sprite && hover
      ? Math.min(sprite.count - 1, Math.floor((hover.time * 1000) / sprite.interval_ms))
      : 0;
  const showFrame = hover !== null && shown !== null && Math.abs(shown - hover.time) < 0.25;

  return (
    <div
      className={cn(
        "pointer-events-none absolute bottom-full z-10 mb-2 overflow-hidden rounded-md border bg-black shadow-lg",
        !hover && "hidden",
      )}
      style={{ left, width: PREVIEW_WIDTH }}
      data-testid="timeline-preview"
      data-exact={showFrame ? "true" : "false"}
    >
      <div className="relative" style={{ height }}>
        {sprite && (
          <div
            className="absolute inset-0 bg-no-repeat"
            style={{
              backgroundImage: `url("${assetUrl(config, video.id, "thumbnails")}")`,
              backgroundSize: `${sprite.columns * 100}% ${sprite.rows * 100}%`,
              backgroundPosition: tilePosition(tile, sprite.columns, sprite.rows),
            }}
          />
        )}
        <video
          ref={frameRef}
          src={mediaSrc}
          muted
          preload="metadata"
          playsInline
          onSeeked={onSeeked}
          onEmptied={onEmptied}
          onError={onError}
          className={cn("absolute inset-0 size-full object-contain", !showFrame && "invisible")}
        />
      </div>
      <div className="bg-black/80 px-2 py-0.5 text-center font-mono text-xs text-white/90 tabular-nums">
        {hover ? formatTimecode(hover.time - origin, true) : ""}
      </div>
      {said && (
        <div
          className="border-t border-violet-400/30 bg-black/85 px-2 py-1 text-xs text-violet-200"
          data-testid="timeline-preview-comment"
        >
          {excerpt(said.body)}
        </div>
      )}
    </div>
  );
}
