import type { Attacks } from "@segno/api-client";
import { themeStore } from "@/lib/theme";
import { firstAtOrAfter } from "../attacks";
import { ScrubAudio } from "../audio/scrub";
import { type BeatGrid, type GridLine, gridLines } from "../beat-grid";
import { COMMENT_COLOR, type CommentItem } from "../comments";
import type { PendingLaunch } from "../launch";
import { type Loop, MIN_LOOP_SECONDS, snapTo } from "../loop";
import { DEFAULT_MARKER_COLOR, type MarkerItem, markerTimes } from "../markers";
import { formatTimecode } from "../navigation";
import { type Bounds, clockOrigin, playable, type Trim } from "../trim";
import {
  clampView,
  DEFAULT_SPAN,
  FOLLOW_MODES,
  type FollowMode,
  fitView,
  followView,
  panView,
  revealView,
  ruler,
  rulerLabel,
  timeAt,
  type View,
  xAt,
  zoomView,
} from "./view";
import { envelope, type Waveform } from "./waveform";

export interface Hover {
  /** Seconds under the pointer. */
  readonly time: number;
  /** Pointer position from the timeline's left edge, in CSS pixels. */
  readonly x: number;
  /** Width of the timeline, in CSS pixels. */
  readonly width: number;
}

/** What React shows around the canvases (the view itself changes every frame while playing). */
export interface TimelineState {
  readonly follow: FollowMode;
  readonly hover: Hover | null;
}

interface Surface {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  width: number;
  height: number;
  ratio: number;
}

/** Something on the timeline that can be dragged: a loop edge, a marker's edge, or (`both`) a
 * whole marker, by its flag or its name. */
type Handle =
  | { readonly kind: "loop"; readonly edge: "start" | "end" }
  | { readonly kind: "marker"; readonly id: string; readonly edge: "start" | "end" | "both" };

type Drag =
  /**
   * A press that jumps, and scrubs once it moves. In the ruler (`launch`), as in Ableton Live's
   * scrub area, a click plays from there instead, in time with the music while playing.
   */
  | {
      readonly mode: "seek";
      readonly pointer: number;
      readonly startX: number;
      readonly time: number;
      readonly launch: boolean;
      readonly wasPlaying: boolean;
      scrubbing: boolean;
    }
  /** Shift + drag: a new loop between the press and the pointer. */
  | {
      readonly mode: "range";
      readonly pointer: number;
      readonly anchor: number;
      readonly candidates: readonly number[];
    }
  /** Moving a loop edge or a marker, snapping to `candidates`; a marker not moved was clicked. */
  | {
      readonly mode: "handle";
      readonly pointer: number;
      readonly handle: Handle;
      readonly candidates: readonly number[];
      readonly startX: number;
      /** Seconds from the handle to where it was grabbed. */
      readonly offset: number;
      moved: boolean;
    };

/** What the timeline asks the player to do with gestures that change its data. */
export interface TimelineHandlers {
  onLoopChange(loop: Loop): void;
  onMarkerMove(id: string, start: number, end: number | null): void;
  onAddMarker(time: number): void;
  /** A click on a marker: selects it and jumps there (on the beat or bar while playing). */
  onMarkerClick(id: string): void;
  /** A double click on a marker: plays from it. */
  onMarkerDoubleClick(id: string): void;
  /** A click in the ruler: plays from there (on the beat or bar while playing). */
  onLaunch(time: number): void;
  /** A click or scrub seek: routed through the runtime so pending launches are cancelled. */
  onSeek?(time: number): void;
  /** A click away from the markers. */
  onDeselect(): void;
}

/** What a right click is on. */
export interface TimelineTarget {
  readonly time: number;
  readonly marker: string | null;
}

/** A change shown while it is being dragged, before it is committed. */
interface Preview {
  readonly loop?: Loop;
  readonly marker?: { readonly id: string; readonly start: number; readonly end: number | null };
}

interface Palette {
  readonly wave: string;
  readonly played: string;
  readonly playhead: string;
  readonly text: string;
  readonly font: string;
}

/** The ruler: Ableton Live's scrub area, where markers have their flags. */
const RULER_HEIGHT = 18;
/** Ruler labels stay at least this far apart, in pixels. */
const LABEL_SPACING = 72;
/** Frame boundaries are marked on the ruler once frames are this wide, in pixels. */
const FRAME_TICK_SPACING = 6;
const ZOOM_STEP = 1.5;
/** A press that moves further than this, in pixels, scrubs instead of just jumping. */
const DRAG_THRESHOLD = 3;
/** One wheel notch (100 px in Chromium) pans the detail view by a fifth of its span… */
const WHEEL_PAN = 0.002;
/** …and Ctrl + one notch zooms by about 20 %. */
const WHEEL_ZOOM = 0.002;
const ATTACK_COLOR = "oklch(0.8 0.15 75)";
const LOOP_COLOR = "oklch(0.72 0.14 235)";
const PREFERENCES_KEY = "segno.timeline";
/** Handles and snapping reach this far, in pixels. */
const GRAB_PIXELS = 6;
const SNAP_PIXELS = 8;
/** Height of the band where sections are named, under the ruler. */
const SECTION_BAND = 13;
/** Beat lines are drawn once beats are this far apart, in pixels. */
const BEAT_LINE_SPACING = 5;
/** A jump waiting for its beat or bar blinks this often. */
const BLINK_MS = 150;
const FALLBACK_FONT = "10px sans-serif";

interface Preferences {
  readonly follow: FollowMode;
  readonly span: number;
}

/**
 * Draws the timeline on its canvas and turns pointer gestures into jumps, scrubs, zooms and
 * pans. It shows the video's trim at most (`setTrim`). It reads the playhead from the video
 * element on every animation frame (`frame`), so playback never goes through React.
 */
export class TimelineController {
  readonly #video: () => HTMLVideoElement | null;
  readonly #scrub: ScrubAudio;
  #duration = 0;
  #trim: Trim | null = null;
  #fps = 30;
  #view: View;
  #follow: FollowMode;
  /** A manual pan pauses following until the next jump or play. */
  #suspended = false;
  #jumped = false;
  #waveform: Waveform | null = null;
  #attacks: Attacks | null = null;
  #grid: BeatGrid | null = null;
  #markers: readonly MarkerItem[] = [];
  #comments: readonly CommentItem[] = [];
  #loop: Loop | null = null;
  #selected: string | null = null;
  #songStart: string | null = null;
  #launch: PendingLaunch | null = null;
  #handlers: TimelineHandlers | null = null;
  #preview: Preview | null = null;
  /** Bumped whenever drawn data changes, so the next frame redraws. */
  #version = 0;
  readonly #viewListeners = new Set<() => void>();
  readonly #drawListeners = new Set<() => void>();
  #surface: Surface | null = null;
  #hover: Hover | null = null;
  #drag: Drag | null = null;
  #palette: Palette | null = null;
  #textWidths = new Map<string, number>();
  #textWidthsFont = "";
  #path: { key: string; path: Path2D } | null = null;
  #columns = new Float32Array(0);
  #drawn = "";
  #announced = -1;
  #state: TimelineState;
  readonly #listeners = new Set<() => void>();

  constructor(video: () => HTMLVideoElement | null) {
    this.#video = video;
    this.#scrub = new ScrubAudio(video);
    const preferences = loadPreferences();
    this.#follow = preferences.follow;
    this.#view = { start: 0, span: preferences.span };
    this.#state = { follow: this.#follow, hover: null };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getState = (): TimelineState => this.#state;

  /** True while the user is scrubbing the timeline (or a brief scrub audio grain is playing). */
  isScrubbing(): boolean {
    return this.#scrub.active || (this.#drag?.mode === "seek" && this.#drag.scrubbing);
  }

  /** True when the timeline needs continuous animation frames (playing or blinking launch). */
  isAnimated(): boolean {
    const video = this.#video();
    return Boolean(
      this.#launch ||
        this.#jumped ||
        (video && !video.paused && !video.ended && !this.isScrubbing()),
    );
  }

  /** Calls `listener` whenever drawn data, view, hover, or canvas size changes. */
  subscribeDraw(listener: () => void): () => void {
    this.#drawListeners.add(listener);
    return () => this.#drawListeners.delete(listener);
  }

  #bump(): void {
    this.#version++;
    this.#notifyDraw();
  }

  #notifyDraw(): void {
    for (const listener of this.#drawListeners) listener();
  }

  setMedia(duration: number, fps: number): void {
    this.#duration = duration;
    this.#fps = fps > 0 ? fps : 30;
    this.#setView(clampView(this.#view, this.#bounds()));
    this.#invalidate();
  }

  /** Keeps the timeline to the stretch of the video kept (`null`: all of it). */
  setTrim(trim: Trim | null): void {
    this.#trim = trim;
    this.#setView(clampView(this.#view, this.#bounds()));
    this.#bump();
  }

  setWaveform(waveform: Waveform | null): void {
    this.#waveform = waveform;
    this.#surface?.canvas.setAttribute("data-waveform", waveform ? "ready" : "none");
    this.#invalidate();
  }

  setAttacks(attacks: Attacks | null): void {
    this.#attacks = attacks;
    this.#surface?.canvas.setAttribute("data-attacks", String(attacks?.times.length ?? 0));
    this.#invalidate();
  }

  setGrid(grid: BeatGrid | null): void {
    this.#grid = grid;
    this.#bump();
    this.#surface?.canvas.setAttribute(
      "data-grid",
      grid ? grid.beats.map((time) => time.toFixed(3)).join(",") : "",
    );
  }

  setMarkers(markers: readonly MarkerItem[]): void {
    this.#markers = markers;
    this.#bump();
  }

  setComments(comments: readonly CommentItem[]): void {
    this.#comments = comments;
    this.#bump();
  }

  setLoop(loop: Loop | null): void {
    this.#loop = loop;
    this.#bump();
    const canvas = this.#surface?.canvas;
    if (!canvas) return;
    canvas.setAttribute("data-loop", loop ? `${loop.start.toFixed(3)}-${loop.end.toFixed(3)}` : "");
  }

  /** Highlights the marker selected. */
  setSelected(id: string | null): void {
    this.#selected = id;
    this.#bump();
    this.#surface?.canvas.setAttribute("data-selected", id ?? "");
  }

  /** Marks the marker playback starts from (Ableton Live's song start). */
  setSongStart(id: string | null): void {
    this.#songStart = id;
    this.#bump();
    this.#surface?.canvas.setAttribute("data-song-start", id ?? "");
  }

  /** Shows where a jump waiting for its beat or bar will land, blinking. */
  setLaunch(launch: PendingLaunch | null): void {
    this.#launch = launch;
    this.#bump();
    this.#surface?.canvas.setAttribute(
      "data-pending",
      launch ? `${launch.at.toFixed(3)}>${launch.to.toFixed(3)}` : "",
    );
  }

  /** What is at a point of the screen: a marker (its flag, name or line), and the time there. */
  targetAt(clientX: number, clientY: number): TimelineTarget | null {
    const surface = this.#surface;
    if (!surface) return null;
    const rect = surface.canvas.getBoundingClientRect();
    const x = Math.min(Math.max(clientX - rect.left, 0), rect.width);
    const handle = this.#handleAt(surface, x, clientY - rect.top);
    return {
      time: this.#timeAt(surface, x),
      marker: handle?.kind === "marker" ? handle.id : null,
    };
  }

  /** Where `time` is on the timeline, in CSS pixels from its left edge (`null` while hidden). */
  xOf(time: number): number | null {
    const surface = this.#surface;
    if (!surface || surface.width === 0) return null;
    return xAt(this.#view, time, surface.width);
  }

  setHandlers(handlers: TimelineHandlers | null): void {
    this.#handlers = handlers;
  }

  /** Where the clock reads 0:00 (the trim's start): the ruler and the times shown count from it. */
  get origin(): number {
    return clockOrigin(this.#trim);
  }

  /** The stretch the timeline shows. */
  get view(): View {
    return this.#view;
  }

  /** Shows `view` (a restored zoom, say); following resumes at the next jump. */
  setView(view: View): void {
    this.#setView(clampView(view, this.#bounds()));
    this.#suspended = true;
  }

  /** Calls `listener` whenever the view moves or zooms. */
  subscribeView(listener: () => void): () => void {
    this.#viewListeners.add(listener);
    return () => this.#viewListeners.delete(listener);
  }

  /** The video started a seek: the next frame brings the playhead into view. */
  noteJump(): void {
    this.#jumped = true;
    this.#suspended = false;
    this.#notifyDraw();
  }

  notePlay(): void {
    this.#suspended = false;
    this.#notifyDraw();
  }

  /** Starts drawing on the canvas and listening to it; returns a function that stops. */
  attach(canvas: HTMLCanvasElement): () => void {
    const context = canvas.getContext("2d");
    if (!context) return () => {};
    const surface: Surface = { canvas, context, width: 0, height: 0, ratio: 1 };
    this.#surface = surface;
    const cleanups: (() => void)[] = [];
    const listen = <K extends keyof HTMLElementEventMap>(
      type: K,
      handler: (event: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      canvas.addEventListener(type, handler, options);
      cleanups.push(() => canvas.removeEventListener(type, handler, options));
    };
    listen("pointerdown", (event) => this.#pointerDown(surface, event));
    listen("pointermove", (event) => this.#pointerMove(surface, event));
    listen("pointerup", (event) => this.#pointerUp(surface, event));
    listen("pointercancel", (event) => this.#pointerCancel(surface, event));
    listen("pointerleave", () => {
      if (!this.#drag) this.#setHover(null);
    });
    listen("dblclick", (event) => {
      const { x, y } = this.#pointOf(surface, event);
      const handle = this.#handleAt(surface, x, y);
      if (handle?.kind === "marker") this.#handlers?.onMarkerDoubleClick(handle.id);
      // In the ruler a click already plays: double clicks add markers below it.
      else if (!handle && y >= RULER_HEIGHT) this.#handlers?.onAddMarker(this.#timeAt(surface, x));
    });
    // Not passive: the wheel must not scroll or zoom the page.
    listen("wheel", (event) => this.#wheel(surface, event), { passive: false });
    const observer = new ResizeObserver(() => this.#resize());
    observer.observe(canvas);
    cleanups.push(() => observer.disconnect());
    cleanups.push(
      themeStore.subscribe(() => {
        this.#palette = null;
        this.#version++;
        this.#notifyDraw();
      }),
    );
    this.#resize();
    this.setWaveform(this.#waveform);
    this.setAttacks(this.#attacks);
    this.setGrid(this.#grid);
    this.setLoop(this.#loop);
    this.setSelected(this.#selected);
    this.setSongStart(this.#songStart);
    this.setLaunch(this.#launch);
    this.#publishView();
    return () => {
      this.#scrub.stop();
      for (const cleanup of cleanups) cleanup();
      this.#surface = null;
    };
  }

  /** Follows playback and redraws when anything changed. Call on every animation frame. */
  frame(): void {
    const video = this.#video();
    const time = video?.currentTime ?? 0;
    let view = this.#view;
    if (this.#jumped) {
      this.#jumped = false;
      // Scrubbing keeps the view still under the pointer.
      if (!this.#drag) view = revealView(view, time, this.#follow, this.#bounds());
    } else if (video && !video.paused && !this.#suspended && !this.#drag) {
      view = followView(view, time, this.#follow, this.#bounds());
    }
    this.#setView(view);
    this.#announce(time);

    const hover = this.#hover;
    // A waiting jump blinks.
    const blink = this.#launch ? Math.floor(performance.now() / BLINK_MS) % 2 : 0;
    const key = `${time}|${view.start}|${view.span}|${hover?.time}|${this.#version}|${blink}`;
    if (key === this.#drawn) return;
    this.#drawn = key;
    this.#palette ??= readPalette(this.#surface?.canvas ?? document.documentElement);
    const surface = this.#surface;
    // Hidden (width 0): nothing to draw until it is shown again.
    if (surface && surface.width > 0) this.#draw(surface, this.#palette, time);
  }

  readonly zoomIn = (): void => this.#zoomBy(1 / ZOOM_STEP);
  readonly zoomOut = (): void => this.#zoomBy(ZOOM_STEP);

  readonly zoomFit = (): void => {
    this.#setView(fitView(this.#bounds()));
  };

  readonly cycleFollow = (): void => {
    this.#follow =
      FOLLOW_MODES[(FOLLOW_MODES.indexOf(this.#follow) + 1) % FOLLOW_MODES.length] ?? "page";
    this.#suspended = false;
    this.#surface?.canvas.setAttribute("data-follow", this.#follow);
    this.#savePreferences();
    this.#publish();
  };

  #zoomBy(factor: number): void {
    const view = this.#view;
    const time = this.#video()?.currentTime ?? 0;
    const visible = time >= view.start && time <= view.start + view.span;
    const anchor = visible ? time : view.start + view.span / 2;
    this.#setView(zoomView(view, factor, anchor, this.#bounds()));
    this.#savePreferences();
  }

  #pointerDown(surface: Surface, event: PointerEvent): void {
    const video = this.#video();
    if (event.button !== 0 || !video) return;
    event.preventDefault();
    surface.canvas.setPointerCapture(event.pointerId);
    const { x, y } = this.#pointOf(surface, event);
    const time = this.#timeAt(surface, x);
    const common = { pointer: event.pointerId, startX: event.clientX };
    if (event.shiftKey) {
      const candidates = this.#snapCandidates(null);
      const anchor = this.#snap(surface, time, candidates, event.altKey);
      this.#drag = { pointer: event.pointerId, mode: "range", anchor, candidates };
      return;
    }
    const handle = this.#handleAt(surface, x, y);
    if (handle) {
      this.#drag = {
        ...common,
        mode: "handle",
        handle,
        candidates: this.#snapCandidates(handle),
        offset: time - this.#handleTime(handle),
        moved: false,
      };
      return;
    }
    this.#handlers?.onDeselect();
    const launch = y < RULER_HEIGHT;
    this.#drag = {
      ...common,
      mode: "seek",
      time,
      launch,
      wasPlaying: !video.paused,
      scrubbing: false,
    };
    if (!launch) this.#seek(time);
  }

  #pointerMove(surface: Surface, event: PointerEvent): void {
    const { x, y } = this.#pointOf(surface, event);
    const time = this.#timeAt(surface, x);
    const drag = this.#drag;
    if (drag && drag.pointer === event.pointerId) {
      if (drag.mode === "seek") {
        if (!drag.scrubbing && Math.abs(event.clientX - drag.startX) >= DRAG_THRESHOLD) {
          drag.scrubbing = true;
          // Scrubbing pauses; the video plays on from the new place on release.
          if (drag.wasPlaying) this.#video()?.pause();
        }
        if (drag.scrubbing) {
          this.#seek(time);
          this.#scrub.scrub(time);
        }
      } else if (drag.mode === "range") {
        const other = this.#snap(surface, time, drag.candidates, event.altKey);
        const start = Math.min(drag.anchor, other);
        const end = Math.max(drag.anchor, other);
        this.#setPreview({ loop: { start, end, enabled: true } });
      } else {
        // A marker barely moved was clicked (it selects and jumps); a loop edge follows at once,
        // for fine adjustments.
        const still = Math.abs(event.clientX - drag.startX) < DRAG_THRESHOLD;
        if (!drag.moved && drag.handle.kind === "marker" && still) return;
        drag.moved = true;
        const moved = this.#snap(surface, time - drag.offset, drag.candidates, event.altKey);
        this.#setPreview(this.#moved(drag.handle, moved));
      }
    } else {
      surface.canvas.style.cursor = this.#handleAt(surface, x, y) ? "ew-resize" : "";
    }
    this.#setHover({ time, x, width: surface.width });
  }

  #pointerUp(surface: Surface, event: PointerEvent): void {
    const drag = this.#drag;
    if (!drag || drag.pointer !== event.pointerId) return;
    this.#drag = null;
    if (surface.canvas.hasPointerCapture(event.pointerId)) {
      surface.canvas.releasePointerCapture(event.pointerId);
    }
    const preview = this.#preview;
    this.#setPreview(null);
    if (drag.mode === "seek") {
      this.#scrub.stop();
      if (drag.scrubbing && drag.wasPlaying)
        this.#video()
          ?.play()
          .catch(() => {});
      else if (drag.launch && !drag.scrubbing) this.#handlers?.onLaunch(drag.time);
      return;
    }
    if (drag.mode === "handle" && !drag.moved) {
      if (drag.handle.kind === "marker") this.#handlers?.onMarkerClick(drag.handle.id);
      return;
    }
    if (preview?.loop && preview.loop.end - preview.loop.start >= MIN_LOOP_SECONDS) {
      this.#handlers?.onLoopChange(preview.loop);
    }
    if (preview?.marker) {
      const { id, start, end } = preview.marker;
      this.#handlers?.onMarkerMove(id, start, end);
    }
  }

  /** Discards an active drag on pointercancel without committing pending loop/marker edits. */
  #pointerCancel(surface: Surface, event: PointerEvent): void {
    const drag = this.#drag;
    if (!drag || drag.pointer !== event.pointerId) return;
    this.#drag = null;
    if (surface.canvas.hasPointerCapture(event.pointerId)) {
      surface.canvas.releasePointerCapture(event.pointerId);
    }
    this.#setPreview(null);
    if (drag.mode === "seek") {
      this.#scrub.stop();
      if (drag.scrubbing && drag.wasPlaying) {
        this.#video()
          ?.play()
          .catch(() => {});
      }
    }
  }

  /**
   * What is under (`x`, `y`): a point's flag in the ruler or a section's name under it (the
   * whole marker), else a loop edge or a marker's edge.
   */
  #handleAt(surface: Surface, x: number, y: number): Handle | null {
    const view = this.#view;
    const { context, width } = surface;
    const band = RULER_HEIGHT + 1;
    for (let i = this.#markers.length - 1; i >= 0; i--) {
      const marker = this.#markers[i];
      if (!marker) continue;
      const left = xAt(view, marker.start, width);
      if (marker.kind === "point" && y < RULER_HEIGHT) {
        const right = left + this.#measureText(context, flagLabel(marker)) + 8;
        if (x >= left - 2 && x <= right) return { kind: "marker", id: marker.id, edge: "both" };
      }
      if (
        marker.kind === "section" &&
        marker.end !== null &&
        y >= band &&
        y < band + SECTION_BAND
      ) {
        const end = xAt(view, marker.end, width);
        const right = Math.min(end, left + this.#measureText(context, sectionLabel(marker)) + 8);
        if (x >= left + GRAB_PIXELS && x <= right) {
          return { kind: "marker", id: marker.id, edge: "both" };
        }
      }
    }
    const near = (time: number) => Math.abs(xAt(view, time, width) - x) <= GRAB_PIXELS;
    const loop = this.#loop;
    if (loop && near(loop.start)) return { kind: "loop", edge: "start" };
    if (loop && near(loop.end)) return { kind: "loop", edge: "end" };
    for (const marker of this.#markers) {
      if (marker.kind === "loop") continue;
      if (near(marker.start)) return { kind: "marker", id: marker.id, edge: "start" };
      if (marker.end !== null && near(marker.end))
        return { kind: "marker", id: marker.id, edge: "end" };
    }
    return null;
  }

  /** Where `handle` is, in seconds. */
  #handleTime(handle: Handle): number {
    if (handle.kind === "loop") {
      const loop = this.#loop;
      return loop ? loop[handle.edge] : 0;
    }
    const marker = this.#markers.find((item) => item.id === handle.id);
    if (!marker) return 0;
    return handle.edge === "end" ? (marker.end ?? marker.start) : marker.start;
  }

  /** What dragging `handle` to `time` changes. */
  #moved(handle: Handle, time: number): Preview | null {
    if (handle.kind === "loop") {
      const loop = this.#loop;
      if (!loop) return null;
      return handle.edge === "start"
        ? { loop: { ...loop, start: Math.min(time, loop.end - MIN_LOOP_SECONDS), enabled: true } }
        : { loop: { ...loop, end: Math.max(time, loop.start + MIN_LOOP_SECONDS), enabled: true } };
    }
    const marker = this.#markers.find((item) => item.id === handle.id);
    if (!marker) return null;
    if (marker.end === null) return { marker: { id: marker.id, start: time, end: null } };
    if (handle.edge === "both") {
      // The whole section moves, kept inside the video.
      const length = marker.end - marker.start;
      const { start, end } = this.#bounds();
      const moved = Math.min(Math.max(time, start), Math.max(start, end - length));
      return { marker: { id: marker.id, start: moved, end: moved + length } };
    }
    return handle.edge === "start"
      ? {
          marker: {
            id: marker.id,
            start: Math.min(time, marker.end - MIN_LOOP_SECONDS),
            end: marker.end,
          },
        }
      : {
          marker: {
            id: marker.id,
            start: marker.start,
            end: Math.max(time, marker.start + MIN_LOOP_SECONDS),
          },
        };
  }

  /** Beats, attacks, markers and loop edges in view (except what is being dragged), in order. */
  #snapCandidates(dragged: Handle | null): number[] {
    const view = this.#view;
    const end = view.start + view.span;
    const times: number[] = [];
    if (this.#grid) {
      for (const line of gridLines(this.#grid, view.start, end)) times.push(line.time);
    }
    const attacks = this.#attacks?.times ?? [];
    for (let index = firstAtOrAfter(attacks, view.start); index < attacks.length; index++) {
      const time = attacks[index] ?? 0;
      if (time > end) break;
      times.push(time);
    }
    const others = this.#markers.filter(
      (marker) => dragged?.kind !== "marker" || marker.id !== dragged.id,
    );
    times.push(...markerTimes(others));
    if (this.#loop && dragged?.kind !== "loop") times.push(this.#loop.start, this.#loop.end);
    return times.sort((a, b) => a - b);
  }

  /** `time` snapped to the nearest candidate within reach, unless Alt is held. */
  #snap(surface: Surface, time: number, candidates: readonly number[], free: boolean): number {
    if (free) return time;
    const radius = (SNAP_PIXELS / (surface.width || 1)) * this.#view.span;
    return snapTo(time, candidates, radius);
  }

  #setPreview(preview: Preview | null): void {
    this.#preview = preview;
    this.#bump();
  }

  #wheel(surface: Surface, event: WheelEvent): void {
    this.wheelOver(event, surface.width, this.#timeAt(surface, this.#pointOf(surface, event).x));
  }

  /**
   * A wheel over a view of the timeline's stretch `width` pixels wide (this one, or the piano roll
   * under the video): pans it, or with Ctrl (a pinch on a touchpad) zooms around `anchor`.
   */
  wheelOver(event: WheelEvent, width: number, anchor: number): void {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width : 1;
    if (event.ctrlKey || event.metaKey) {
      this.#setView(
        zoomView(this.#view, Math.exp(event.deltaY * unit * WHEEL_ZOOM), anchor, this.#bounds()),
      );
      this.#savePreferences();
      return;
    }
    const delta =
      (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * unit;
    this.#suspended = true;
    this.#setView(panView(this.#view, delta * WHEEL_PAN * this.#view.span, this.#bounds()));
  }

  /** Beats, attacks, markers and loop edges in view, in order: where dragged things snap. */
  snapTimes(): number[] {
    return this.#snapCandidates(null);
  }

  #seek(time: number): void {
    if (this.#handlers?.onSeek) {
      this.#handlers.onSeek(time);
      return;
    }
    const video = this.#video();
    if (!video) return;
    const { start, end } = this.#bounds();
    video.currentTime = Math.min(Math.max(time, start), end);
  }

  /** The stretch the timeline may show: the trim, or the whole video. */
  #bounds(): Bounds {
    const video = this.#video();
    const duration =
      video && Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : this.#duration;
    return playable(this.#trim, duration);
  }

  #pointOf(surface: Surface, event: MouseEvent): { x: number; y: number } {
    const rect = surface.canvas.getBoundingClientRect();
    return {
      x: Math.min(Math.max(event.clientX - rect.left, 0), rect.width),
      y: event.clientY - rect.top,
    };
  }

  #timeAt(surface: Surface, x: number): number {
    return timeAt(this.#view, x, surface.width || 1);
  }

  #measureText(context: CanvasRenderingContext2D, text: string): number {
    const font = this.#palette?.font ?? FALLBACK_FONT;
    if (this.#textWidthsFont !== font) {
      this.#textWidths.clear();
      this.#textWidthsFont = font;
    }
    const cached = this.#textWidths.get(text);
    if (cached !== undefined) return cached;
    context.font = font;
    const width = context.measureText(text).width;
    if (this.#textWidths.size > 500) this.#textWidths.clear();
    this.#textWidths.set(text, width);
    return width;
  }

  #setView(view: View): void {
    if (view.start === this.#view.start && view.span === this.#view.span) return;
    this.#view = view;
    this.#publishView();
    for (const listener of this.#viewListeners) listener();
    this.#notifyDraw();
  }

  #publishView(): void {
    const canvas = this.#surface?.canvas;
    if (!canvas) return;
    canvas.setAttribute("data-start", this.#view.start.toFixed(3));
    canvas.setAttribute("data-span", this.#view.span.toFixed(3));
    canvas.setAttribute("data-follow", this.#follow);
  }

  /** Keeps the slider's accessible value current, once a second. */
  #announce(time: number): void {
    const second = Math.floor(time);
    const canvas = this.#surface?.canvas;
    if (!canvas || second === this.#announced) return;
    this.#announced = second;
    const { start, end } = this.#bounds();
    canvas.setAttribute("aria-valuenow", String(second));
    canvas.setAttribute("aria-valuemin", String(Math.floor(start)));
    if (Number.isFinite(end)) canvas.setAttribute("aria-valuemax", String(Math.round(end)));
    canvas.setAttribute("aria-valuetext", formatTimecode(time - this.origin));
  }

  #setHover(hover: Hover | null): void {
    if (hover?.time === this.#hover?.time) return;
    this.#hover = hover;
    this.#publish();
    this.#notifyDraw();
  }

  #publish(): void {
    this.#state = { follow: this.#follow, hover: this.#hover };
    for (const listener of this.#listeners) listener();
  }

  #invalidate(): void {
    this.#path = null;
    this.#drawn = "";
    this.#notifyDraw();
  }

  #resize(): void {
    const ratio = window.devicePixelRatio || 1;
    const surface = this.#surface;
    if (surface) {
      const rect = surface.canvas.getBoundingClientRect();
      surface.width = rect.width;
      surface.height = rect.height;
      surface.ratio = ratio;
      surface.canvas.width = Math.round(rect.width * ratio);
      surface.canvas.height = Math.round(rect.height * ratio);
    }
    this.#palette = null;
    this.#textWidths.clear();
    this.#textWidthsFont = "";
    this.#invalidate();
  }

  #savePreferences(): void {
    try {
      const preferences: Preferences = { follow: this.#follow, span: this.#view.span };
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
    } catch {
      // Storage unavailable: the preferences last for this session only.
    }
  }

  #draw(surface: Surface, palette: Palette, time: number): void {
    const context = this.#begin(surface);
    const view = this.#view;
    const { width } = surface;

    // Ruler, counting from the clock's 0:00: minor ticks, frame boundaries when frames are
    // wide enough, labelled ticks.
    const origin = this.origin;
    const { step, minor, labels } = ruler(view, width, LABEL_SPACING, origin);
    context.fillStyle = palette.text;
    context.globalAlpha = 0.6;
    for (
      let index = Math.ceil((view.start - origin) / minor - 1e-9);
      origin + index * minor <= view.start + view.span;
      index++
    ) {
      context.fillRect(
        Math.round(xAt(view, origin + index * minor, width)),
        RULER_HEIGHT - 4,
        1,
        4,
      );
    }
    if (width / (view.span * this.#fps) >= FRAME_TICK_SPACING) {
      context.globalAlpha = 0.35;
      for (
        let frame = Math.ceil(view.start * this.#fps);
        frame / this.#fps <= view.start + view.span;
        frame++
      ) {
        context.fillRect(Math.round(xAt(view, frame / this.#fps, width)), RULER_HEIGHT - 2, 1, 2);
      }
    }
    context.globalAlpha = 1;
    context.font = palette.font;
    context.textBaseline = "top";
    for (const label of labels) {
      const x = Math.round(xAt(view, origin + label, width));
      context.fillRect(x, RULER_HEIGHT - 9, 1, 9);
      context.fillText(rulerLabel(label, step), x + 3, 3);
    }
    context.globalAlpha = 0.3;
    context.fillRect(0, RULER_HEIGHT, width, 1);
    context.globalAlpha = 1;

    const top = RULER_HEIGHT + 4;
    const bottom = surface.height - 4;
    const playX = xAt(view, time, width);
    const lines = this.#grid ? gridLines(this.#grid, view.start, view.start + view.span) : null;
    this.#drawSections(surface, view, RULER_HEIGHT + 1, surface.height);
    if (lines) this.#drawGrid(surface, palette, view, lines, false);
    this.#drawWave(surface, palette, view, top, bottom, playX);
    if (lines) this.#drawGrid(surface, palette, view, lines, true);
    this.#drawAttacks(surface, view, bottom);
    this.#drawLoop(surface, view);
    this.#drawPoints(surface, view);
    this.#drawComments(surface, view, RULER_HEIGHT + SECTION_BAND + 2);
    this.#drawHover(surface, palette, view);
    this.#drawLaunch(surface, palette, view);
    this.#drawPlayhead(surface, palette, playX);
  }

  /** Comments: a speech-bubble dot at their moment, a line along their stretch. */
  #drawComments(surface: Surface, view: View, top: number): void {
    const { context, width } = surface;
    context.fillStyle = COMMENT_COLOR;
    const y = top + 4;
    for (const comment of this.#comments) {
      const left = xAt(view, comment.start, width);
      const right = comment.end === null ? left : xAt(view, comment.end, width);
      if (right < -6 || left > width + 6) continue;
      context.globalAlpha = 0.9;
      if (comment.end !== null) context.fillRect(left, y - 1, Math.max(1, right - left), 2);
      context.beginPath();
      context.arc(left, y, 3.5, 0, Math.PI * 2);
      context.fill();
      // The bubble's tail.
      context.beginPath();
      context.moveTo(left - 1, y + 2);
      context.lineTo(left - 3, y + 6);
      context.lineTo(left + 2, y + 3);
      context.fill();
    }
    context.globalAlpha = 1;
  }

  #currentLoop(): Loop | null {
    return this.#preview?.loop ?? this.#loop;
  }

  /** Markers with the one being dragged at its new place. */
  #currentMarkers(): readonly MarkerItem[] {
    const moved = this.#preview?.marker;
    if (!moved) return this.#markers;
    return this.#markers.map((marker) =>
      marker.id === moved.id ? { ...marker, start: moved.start, end: moved.end } : marker,
    );
  }

  /**
   * Beat lines and brighter bar lines under the waveform, or (`labels`) the bar numbers over
   * it, so the waveform never hides them.
   */
  #drawGrid(
    surface: Surface,
    palette: Palette,
    view: View,
    lines: readonly GridLine[],
    labels: boolean,
  ): void {
    const { context, width } = surface;
    const spacing = lines.length > 1 ? width / (lines.length - 1) : width;
    context.fillStyle = palette.played;
    context.font = palette.font;
    context.textBaseline = "top";
    let lastLabel = Number.NEGATIVE_INFINITY;
    for (const line of lines) {
      const x = Math.round(xAt(view, line.time, width));
      if (labels) {
        if (line.bar !== null && x - lastLabel >= 24) {
          context.globalAlpha = 0.85;
          context.fillText(String(line.bar), x + 3, surface.height - 13);
          lastLabel = x;
        }
        continue;
      }
      if (line.bar === null && spacing < BEAT_LINE_SPACING) continue;
      context.globalAlpha = line.bar === null ? 0.1 : 0.28;
      context.fillRect(x, RULER_HEIGHT + 1, 1, surface.height - RULER_HEIGHT - 1);
    }
    context.globalAlpha = 1;
  }

  /** Sections as coloured stretches, named in a band under the ruler. */
  #drawSections(surface: Surface, view: View, top: number, bottom: number): void {
    const { context, width } = surface;
    for (const marker of this.#currentMarkers()) {
      if (marker.kind !== "section" || marker.end === null) continue;
      const left = xAt(view, marker.start, width);
      const right = xAt(view, marker.end, width);
      if (right < 0 || left > width) continue;
      const color = marker.color ?? DEFAULT_MARKER_COLOR;
      context.fillStyle = color;
      context.globalAlpha = 0.08;
      context.fillRect(left, top, right - left, bottom - top);
      context.globalAlpha = 0.55;
      context.fillRect(left, top, right - left, SECTION_BAND);
      context.globalAlpha = 1;
      if (marker.id === this.#selected) {
        context.strokeStyle = "#fff";
        context.lineWidth = 1.5;
        context.strokeRect(left + 0.75, top + 0.75, right - left - 1.5, SECTION_BAND - 1.5);
      }
      context.fillStyle = "#fff";
      context.font = this.#palette?.font ?? FALLBACK_FONT;
      context.textBaseline = "top";
      context.save();
      context.beginPath();
      context.rect(left, top, right - left, SECTION_BAND);
      context.clip();
      const label = (marker.id === this.#songStart ? "▶ " : "") + sectionLabel(marker);
      context.fillText(label, Math.max(left, 0) + 4, top + 1.5);
      context.restore();
    }
    context.globalAlpha = 1;
  }

  /** The loop: shaded when on, outlined when off, with grabbable edges. */
  #drawLoop(surface: Surface, view: View): void {
    const loop = this.#currentLoop();
    if (!loop) return;
    const { context, width, height } = surface;
    const left = xAt(view, loop.start, width);
    const right = xAt(view, loop.end, width);
    if (right < 0 || left > width) return;
    context.fillStyle = LOOP_COLOR;
    context.strokeStyle = LOOP_COLOR;
    context.globalAlpha = loop.enabled ? 0.16 : 0.06;
    context.fillRect(left, 0, right - left, height);
    context.globalAlpha = loop.enabled ? 0.9 : 0.45;
    context.fillRect(Math.round(left) - 1, 0, 2, height);
    context.fillRect(Math.round(right) - 1, 0, 2, height);
    // Brackets in the ruler, to grab the edges.
    context.fillRect(left - 1, 0, 8, 3);
    context.fillRect(right - 7, 0, 8, 3);
    context.globalAlpha = 1;
  }

  /**
   * Locators (point markers): a line, and a numbered flag in the ruler, outlined when selected
   * and with a play sign when playback starts there.
   */
  #drawPoints(surface: Surface, view: View): void {
    const { context, width, height } = surface;
    for (const marker of this.#currentMarkers()) {
      if (marker.kind !== "point") continue;
      const x = Math.round(xAt(view, marker.start, width));
      if (x < -60 || x > width) continue;
      const selected = marker.id === this.#selected;
      const color = marker.color ?? DEFAULT_MARKER_COLOR;
      context.fillStyle = color;
      context.globalAlpha = selected ? 1 : 0.9;
      context.fillRect(x, RULER_HEIGHT, selected ? 2 : 1.5, height);
      const label = (marker.id === this.#songStart ? "▶ " : "") + flagLabel(marker);
      const textWidth = this.#measureText(context, label);
      context.font = this.#palette?.font ?? FALLBACK_FONT;
      context.globalAlpha = 1;
      context.fillRect(x, 1, textWidth + 8, RULER_HEIGHT - 3);
      if (selected) {
        context.strokeStyle = "#fff";
        context.lineWidth = 1.5;
        context.strokeRect(x - 0.25, 0.75, textWidth + 8.5, RULER_HEIGHT - 1.5);
      }
      context.fillStyle = "#111";
      context.textBaseline = "top";
      context.fillText(label, x + 4, 3);
    }
    context.globalAlpha = 1;
  }

  /** Where a jump waiting for its beat or bar lands: a blinking dashed line. */
  #drawLaunch(surface: Surface, palette: Palette, view: View): void {
    const launch = this.#launch;
    if (!launch || Math.floor(performance.now() / BLINK_MS) % 2 === 1) return;
    const x = Math.round(xAt(view, launch.to, surface.width));
    if (x < -2 || x > surface.width + 2) return;
    const { context } = surface;
    context.fillStyle = palette.playhead;
    for (let y = 0; y < surface.height; y += 6) context.fillRect(x - 1, y, 2, 3);
    context.beginPath();
    context.moveTo(x - 5, 0);
    context.lineTo(x + 5, 0);
    context.lineTo(x, 7);
    context.closePath();
    context.fill();
  }

  #begin(surface: Surface): CanvasRenderingContext2D {
    const { context, ratio } = surface;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, surface.width, surface.height);
    return context;
  }

  /** The waveform: dimmed ahead of the playhead, bright where the song has been played. */
  #drawWave(
    surface: Surface,
    palette: Palette,
    view: View,
    top: number,
    bottom: number,
    playX: number,
  ): void {
    const { context } = surface;
    const middle = (top + bottom) / 2;
    context.fillStyle = palette.wave;
    context.globalAlpha = 0.35;
    context.fillRect(0, Math.round(middle), surface.width, 1);
    const path = this.#wavePath(surface, view, top, bottom);
    if (path) {
      context.globalAlpha = 0.45;
      context.fill(path);
      if (playX > 0) {
        context.save();
        context.beginPath();
        context.rect(0, 0, playX, surface.height);
        context.clip();
        context.fillStyle = palette.played;
        context.globalAlpha = 0.85;
        context.fill(path);
        context.restore();
      }
    }
    context.globalAlpha = 1;
  }

  /** The envelope's outline, rebuilt only when the view, the size or the data change. */
  #wavePath(surface: Surface, view: View, top: number, bottom: number): Path2D | null {
    const waveform = this.#waveform;
    if (!waveform) return null;
    const key = `${view.start}|${view.span}|${surface.width}|${surface.ratio}|${top}|${bottom}`;
    const cached = this.#path;
    if (cached?.key === key) return cached.path;

    const columns = Math.max(1, Math.round(surface.width * surface.ratio));
    if (this.#columns.length < 2 * columns) this.#columns = new Float32Array(2 * columns);
    const values = this.#columns;
    envelope(waveform, view.start, view.start + view.span, columns, values);
    const middle = (top + bottom) / 2;
    const half = (bottom - top) / 2;
    const step = surface.width / columns;
    // y of the column's minimum (0) or maximum (1).
    const y = (column: number, extreme: 0 | 1) =>
      middle - (values[2 * column + extreme] ?? 0) * half;
    const path = new Path2D();
    path.moveTo(0, y(0, 1));
    for (let column = 0; column < columns; column++)
      path.lineTo((column + 0.5) * step, y(column, 1));
    path.lineTo(surface.width, y(columns - 1, 1));
    path.lineTo(surface.width, y(columns - 1, 0));
    for (let column = columns - 1; column >= 0; column--) {
      path.lineTo((column + 0.5) * step, y(column, 0));
    }
    path.lineTo(0, y(0, 0));
    path.closePath();
    this.#path = { key, path };
    return path;
  }

  /** Attacks as ticks rising from the bottom, taller and brighter the stronger they are. */
  #drawAttacks(surface: Surface, view: View, bottom: number): void {
    const attacks = this.#attacks;
    if (!attacks) return;
    const { times, strengths } = attacks;
    const { context, width } = surface;
    const first = firstAtOrAfter(times, view.start);
    const end = firstAtOrAfter(times, view.start + view.span + 1e-9);
    context.fillStyle = ATTACK_COLOR;
    for (let index = first; index < end; index++) {
      const strength = strengths[index] ?? 1;
      const height = 5 + 10 * strength;
      context.globalAlpha = 0.45 + 0.55 * strength;
      context.fillRect(xAt(view, times[index] ?? 0, width) - 0.75, bottom - height, 1.5, height);
    }
    context.globalAlpha = 1;
  }

  #drawHover(surface: Surface, palette: Palette, view: View): void {
    const hover = this.#hover;
    if (!hover) return;
    const x = xAt(view, hover.time, surface.width);
    if (x < 0 || x > surface.width) return;
    surface.context.fillStyle = palette.text;
    surface.context.globalAlpha = 0.8;
    surface.context.fillRect(Math.round(x), 0, 1, surface.height);
    surface.context.globalAlpha = 1;
  }

  #drawPlayhead(surface: Surface, palette: Palette, x: number): void {
    if (x < -2 || x > surface.width + 2) return;
    const { context } = surface;
    context.fillStyle = palette.playhead;
    context.fillRect(Math.round(x) - 1, 0, 2, surface.height);
    context.beginPath();
    context.moveTo(x - 6, 0);
    context.lineTo(x + 6, 0);
    context.lineTo(x, 8);
    context.closePath();
    context.fill();
  }
}

/** A locator's flag: its number and name. */
function flagLabel(marker: MarkerItem): string {
  return marker.label ? `${marker.number} ${marker.label}` : String(marker.number ?? "");
}

/** A section's name in its band. */
function sectionLabel(marker: MarkerItem): string {
  return marker.label || `§${marker.number ?? ""}`;
}

function loadPreferences(): Preferences {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? "null");
    if (
      typeof stored === "object" &&
      stored !== null &&
      "follow" in stored &&
      "span" in stored &&
      FOLLOW_MODES.includes(stored.follow as FollowMode) &&
      typeof stored.span === "number" &&
      stored.span > 0
    ) {
      return { follow: stored.follow as FollowMode, span: stored.span };
    }
  } catch {
    // Unreadable or unavailable storage: start from the defaults.
  }
  return { follow: "page", span: DEFAULT_SPAN };
}

/** Theme colours, read from the CSS variables so the timeline follows light and dark modes. */
function readPalette(element: Element): Palette {
  const style = getComputedStyle(element);
  const color = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    wave: color("--muted-foreground", "#999"),
    played: color("--foreground", "#eee"),
    playhead: color("--primary", "#fff"),
    text: color("--muted-foreground", "#999"),
    font: `10px ${style.fontFamily || "sans-serif"}`,
  };
}
