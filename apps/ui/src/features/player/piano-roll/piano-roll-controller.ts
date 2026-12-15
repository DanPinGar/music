import type { Hand, Note, Pedal } from "@segno/api-client";
import { themeStore } from "@/lib/theme";
import { snapTo } from "../loop";
import { isBlack, NoteIndex, noteName, type PitchRange, pitchRange } from "../notes";
import type { TimelineController } from "../timeline/timeline-controller";
import { timeAt, type View, xAt } from "../timeline/view";
import { addNote, type Edge, isDoubtful, moveNotes, resizeNotes, SHORTEST } from "./edits";
import type { EditorState, NoteEditor } from "./note-editor";

/** What the pointer is over: a note (perhaps one of its ends), or a pitch at a time. */
export interface PianoRollHover {
  readonly note: Note | null;
  /** The end of `note` that dragging would move, in the editor. */
  readonly edge: Edge | null;
  readonly pitch: number;
  readonly time: number;
  /** Pointer position in CSS pixels, from the canvas's top left. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

interface Surface {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  width: number;
  height: number;
  ratio: number;
}

interface Palette {
  readonly text: string;
  readonly playhead: string;
  readonly font: string;
}

/** A gesture of the editor in progress, from the press to the release. */
type Drag =
  | {
      readonly mode: "move" | "resize";
      readonly pointer: number;
      readonly startX: number;
      readonly startY: number;
      /** The note grabbed: its end (or start) is what snaps. */
      readonly anchor: Note;
      readonly edge: Edge | null;
      readonly ids: ReadonlySet<string>;
      readonly minPitch: number;
      readonly maxPitch: number;
      readonly candidates: readonly number[];
      /** A plain click on a note already selected among others selects it alone. */
      readonly alone: boolean;
      moved: boolean;
    }
  | {
      readonly mode: "band";
      readonly pointer: number;
      readonly startX: number;
      readonly startY: number;
      readonly additive: boolean;
      moved: boolean;
    };

/** A change shown while it is dragged, before it is made. */
type Preview =
  | { readonly kind: "move"; readonly seconds: number; readonly semitones: number }
  | { readonly kind: "resize"; readonly edge: Edge; readonly seconds: number }
  | {
      readonly kind: "band";
      readonly left: number;
      readonly top: number;
      readonly right: number;
      readonly bottom: number;
      readonly hits: ReadonlySet<string>;
    };

/** The keys drawn on the left, over the notes (the time axis stays the timeline's). */
const KEYS_WIDTH = 30;
/** How far from a note's ends the pointer still picks it, in pixels. */
const PICK_PIXELS = 3;
/** A note's ends are grabbed this close, in pixels, on notes at least `RESIZABLE` wide. */
const EDGE_PIXELS = 5;
const RESIZABLE = 14;
/** A press that moves further than this, in pixels, drags. */
const DRAG_THRESHOLD = 3;
const SNAP_PIXELS = 8;
/** A note added by a double click lasts this long until one is lengthened. */
const NEW_NOTE_SECONDS = 0.25;
const HAND_COLORS = {
  L: "oklch(0.72 0.14 235)",
  R: "oklch(0.78 0.17 150)",
  none: "oklch(0.74 0.12 300)",
} as const;
const SELECTED = "oklch(0.97 0.02 90)";
/** The pedals' lane along the bottom: the sustain pedal under the soft one, in pixels. */
const PEDAL_COLORS = { sustain: "oklch(0.8 0.15 75)", soft: "oklch(0.7 0.08 250)" } as const;
const PEDAL_HEIGHT = { sustain: 4, soft: 2 } as const;
const BAND = "oklch(0.78 0.12 235)";

function colorOf(note: Note): string {
  return note.hand === "L" ? HAND_COLORS.L : note.hand === "R" ? HAND_COLORS.R : HAND_COLORS.none;
}

/**
 * The piano roll under the video: the notes over time and pitch, on the same stretch of the
 * song as the detail timeline (which it scrolls and zooms like the timeline does), with the
 * playhead and the notes sounding lit. Clicking a note plays from its start.
 *
 * In the editor, a click selects a note (Shift or Ctrl adds to the selection) and dragging
 * moves the selection in time and pitch; its ends lengthen or shorten it; dragging over
 * nothing selects the notes in a rectangle, and a double click adds a note. Times snap to
 * beats, attacks, markers, other notes and the playhead, unless Alt is held.
 */
export class PianoRollController {
  readonly #video: () => HTMLVideoElement | null;
  readonly #timeline: TimelineController;
  readonly #seek: (time: number) => void;
  readonly #editor: NoteEditor;
  #keys: { readonly lowest: number; readonly highest: number } | null = null;
  #pedals: readonly Pedal[] = [];
  #index = new NoteIndex([]);
  #indexed = -1;
  #indexedEditing = false;
  #range: PitchRange = { low: 21, high: 108 };
  #surface: Surface | null = null;
  #palette: Palette | null = null;
  #hover: PianoRollHover | null = null;
  #drag: Drag | null = null;
  #preview: Preview | null = null;
  #newLength = NEW_NOTE_SECONDS;
  #version = 0;
  #drawn = "";
  #drawnState: EditorState | null = null;
  #attrSounding: string | null = null;
  #attrEditing: string | null = null;
  #attrSelected: string | null = null;
  readonly #listeners = new Set<() => void>();
  readonly #drawListeners = new Set<() => void>();

  constructor(
    video: () => HTMLVideoElement | null,
    timeline: TimelineController,
    seek: (time: number) => void,
    editor: NoteEditor,
  ) {
    this.#video = video;
    this.#timeline = timeline;
    this.#seek = seek;
    this.#editor = editor;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getHover = (): PianoRollHover | null => this.#hover;

  /** Calls `listener` whenever visual data, hover, preview, or canvas size changes. */
  subscribeDraw(listener: () => void): () => void {
    this.#drawListeners.add(listener);
    return () => this.#drawListeners.delete(listener);
  }

  #notifyDraw(): void {
    for (const listener of this.#drawListeners) listener();
  }

  /** The keyboard the notes were read from, which bounds the pitches shown. */
  setKeys(keys: { readonly lowest: number; readonly highest: number } | null): void {
    this.#keys = keys;
    this.#indexed = -1;
    this.#notifyDraw();
  }

  /** The pedals heard, drawn in a lane along the bottom. */
  setPedals(pedals: readonly Pedal[]): void {
    this.#pedals = pedals;
    this.#version++;
    this.#surface?.canvas.setAttribute("data-pedals", String(pedals.length));
    this.#notifyDraw();
  }

  /** Starts drawing on `canvas` and listening to it; returns a function that stops. */
  attach(canvas: HTMLCanvasElement): () => void {
    const context = canvas.getContext("2d");
    if (!context) return () => {};
    const surface: Surface = { canvas, context, width: 0, height: 0, ratio: 1 };
    this.#surface = surface;
    this.#attrSounding = null;
    this.#attrEditing = null;
    this.#attrSelected = null;
    canvas.setAttribute("data-pedals", String(this.#pedals.length));
    const cleanups: (() => void)[] = [];
    const listen = <K extends keyof HTMLElementEventMap>(
      type: K,
      handler: (event: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      canvas.addEventListener(type, handler, options);
      cleanups.push(() => canvas.removeEventListener(type, handler, options));
    };
    listen("pointerdown", (event) => this.#pointerDown(event));
    listen("pointermove", (event) => this.#pointerMove(event));
    listen("pointerup", (event) => this.#pointerUp(event));
    listen("pointercancel", () => this.#cancelDrag());
    listen("pointerleave", () => this.#setHover(null));
    listen("dblclick", (event) => this.#doubleClick(event));
    // Not passive: the wheel must not scroll the page.
    listen(
      "wheel",
      (event) => this.#timeline.wheelOver(event, surface.width, this.#pick(event).time),
      { passive: false },
    );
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
    return () => {
      for (const cleanup of cleanups) cleanup();
      this.#surface = null;
      this.#drag = null;
      this.#preview = null;
    };
  }

  /** Redraws when anything changed. Call on every animation frame. */
  frame(): void {
    const surface = this.#surface;
    if (!surface || surface.width <= 0) return;
    const state = this.#editor.getState();
    if (state.version !== this.#indexed || state.editing !== this.#indexedEditing) {
      this.#reindex(state);
    }
    if (!state.editing && this.#drag) this.#cancelDrag();
    const time = this.#video()?.currentTime ?? 0;
    const view = this.#timeline.view;
    const hover = this.#hover;
    const key = `${time}|${view.start}|${view.span}|${hover?.time}|${hover?.pitch}|${this.#version}`;
    if (key === this.#drawn && state === this.#drawnState) return;
    this.#drawn = key;
    this.#drawnState = state;
    this.#palette ??= readPalette(surface.canvas);
    this.#draw(surface, this.#palette, view, time, state);
  }

  #reindex(state: EditorState): void {
    this.#index = new NoteIndex(state.notes);
    const range = pitchRange(state.notes, this.#keys);
    // While editing the rows stay put: notes moved or deleted do not rescale the roll.
    this.#range =
      state.editing && this.#indexedEditing && this.#indexed >= 0
        ? {
            low: Math.min(range.low, this.#range.low),
            high: Math.max(range.high, this.#range.high),
          }
        : range;
    this.#indexed = state.version;
    this.#indexedEditing = state.editing;
    const canvas = this.#surface?.canvas;
    canvas?.setAttribute("data-notes", String(state.notes.length));
    canvas?.setAttribute("data-range", `${this.#range.low}-${this.#range.high}`);
  }

  #pointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    const hover = this.#pick(event);
    const state = this.#editor.getState();
    if (!state.editing) {
      this.#seek(hover.note ? hover.note.onset : hover.time);
      return;
    }
    const surface = this.#surface;
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;
    const note = hover.note;
    if (!note) {
      surface?.canvas.setPointerCapture(event.pointerId);
      this.#drag = {
        mode: "band",
        pointer: event.pointerId,
        startX: hover.x,
        startY: hover.y,
        additive,
        moved: false,
      };
      return;
    }
    const wasSelected = state.selection.has(note.id);
    if (additive) this.#editor.select([note.id], "toggle");
    else if (!wasSelected) this.#editor.select([note.id]);
    const selection = this.#editor.getState().selection;
    if (!selection.has(note.id)) return;
    // An end grabbed on a note alone resizes just that note.
    const ids = hover.edge && !wasSelected ? new Set([note.id]) : selection;
    let minPitch = note.pitch;
    let maxPitch = note.pitch;
    for (const item of this.#index.notes) {
      if (!ids.has(item.id)) continue;
      if (item.pitch < minPitch) minPitch = item.pitch;
      if (item.pitch > maxPitch) maxPitch = item.pitch;
    }
    surface?.canvas.setPointerCapture(event.pointerId);
    this.#drag = {
      mode: hover.edge ? "resize" : "move",
      pointer: event.pointerId,
      startX: hover.x,
      startY: hover.y,
      anchor: note,
      edge: hover.edge,
      ids,
      minPitch,
      maxPitch,
      candidates: this.#snapCandidates(ids),
      alone: wasSelected && !additive && selection.size > 1,
      moved: false,
    };
    this.#setHover(null);
  }

  #pointerMove(event: PointerEvent): void {
    const drag = this.#drag;
    if (!drag || drag.pointer !== event.pointerId) {
      this.#setHover(this.#pick(event));
      return;
    }
    const { x, y } = this.#position(event);
    if (!drag.moved && Math.hypot(x - drag.startX, y - drag.startY) < DRAG_THRESHOLD) return;
    drag.moved = true;
    this.#setPreview(this.#dragged(drag, x, y, event.altKey));
  }

  #pointerUp(event: PointerEvent): void {
    const drag = this.#drag;
    if (!drag || drag.pointer !== event.pointerId) return;
    if (this.#surface?.canvas.hasPointerCapture(event.pointerId)) {
      this.#surface.canvas.releasePointerCapture(event.pointerId);
    }
    const preview = this.#preview;
    this.#drag = null;
    this.#setPreview(null);
    const state = this.#editor.getState();
    if (drag.mode === "band") {
      if (preview?.kind === "band") {
        this.#editor.select(preview.hits, drag.additive ? "add" : "replace");
      } else {
        // A click on nothing: nothing selected, and the playhead there.
        if (!drag.additive) this.#editor.select([]);
        this.#seek(this.#pick(event).time);
      }
      return;
    }
    if (!drag.moved || !preview) {
      if (drag.alone) this.#editor.select([drag.anchor.id]);
      return;
    }
    if (preview.kind === "move") {
      this.#editor.apply(moveNotes(state.notes, drag.ids, preview.seconds, preview.semitones));
    } else if (preview.kind === "resize") {
      const edited = resizeNotes(state.notes, drag.ids, preview.edge, preview.seconds);
      this.#editor.apply(edited);
      const resized = edited.find((note) => note.id === drag.anchor.id);
      if (resized) this.#newLength = resized.offset - resized.onset;
    }
  }

  #cancelDrag(): void {
    const pointer = this.#drag?.pointer;
    if (pointer !== undefined && this.#surface?.canvas.hasPointerCapture(pointer)) {
      this.#surface.canvas.releasePointerCapture(pointer);
    }
    this.#drag = null;
    this.#setPreview(null);
  }

  #doubleClick(event: MouseEvent): void {
    const state = this.#editor.getState();
    if (!state.editing) return;
    if (state.version !== this.#indexed || state.editing !== this.#indexedEditing) {
      this.#reindex(state);
    }
    const hover = this.#pick(event);
    if (hover.note) {
      this.#seek(hover.note.onset);
      return;
    }
    const onset = this.#snap(hover.time, this.#snapCandidates(new Set()), event.altKey);
    const { notes, id } = addNote(state.notes, {
      pitch: hover.pitch,
      onset,
      offset: onset + this.#newLength,
      hand: this.#handNear(hover.pitch, onset),
      velocity: null,
    });
    this.#editor.apply(notes, [id]);
  }

  /** The hand of the nearest note in pitch, among those around `time`. */
  #handNear(pitch: number, time: number): Hand | null {
    let best: Note | null = null;
    for (const note of this.#index.between(time - 2, time + 2)) {
      if (!best || Math.abs(note.pitch - pitch) < Math.abs(best.pitch - pitch)) best = note;
    }
    return best?.hand ?? null;
  }

  /** What a drag to (`x`, `y`) would do. */
  #dragged(drag: Drag, x: number, y: number, free: boolean): Preview {
    const surface = this.#surface;
    const width = surface?.width || 1;
    const view = this.#timeline.view;
    if (drag.mode === "band") {
      const left = Math.min(drag.startX, x);
      const right = Math.max(drag.startX, x);
      const top = Math.min(drag.startY, y);
      const bottom = Math.max(drag.startY, y);
      const high = this.#pitchAt(top);
      const low = this.#pitchAt(bottom);
      const hits = new Set(
        this.#index
          .between(timeAt(view, left, width), timeAt(view, right, width))
          .filter((note) => note.pitch >= low && note.pitch <= high)
          .map((note) => note.id),
      );
      return { kind: "band", left, top, right, bottom, hits };
    }
    const seconds = timeAt(view, x, width) - timeAt(view, drag.startX, width);
    const { anchor } = drag;
    if (drag.mode === "resize" && drag.edge) {
      const end = drag.edge === "onset" ? anchor.onset : anchor.offset;
      const target = this.#snap(end + seconds, drag.candidates, free);
      const limited =
        drag.edge === "onset"
          ? Math.min(target, anchor.offset - SHORTEST)
          : Math.max(target, anchor.onset + SHORTEST);
      return { kind: "resize", edge: drag.edge, seconds: limited - end };
    }
    const onset = this.#snap(anchor.onset + seconds, drag.candidates, free);
    const rows = (this.#surface?.height || 1) / (this.#range.high - this.#range.low + 1);
    let semitones = Math.round((drag.startY - y) / rows);
    // Inside the rows shown.
    semitones = Math.min(
      Math.max(semitones, this.#range.low - drag.minPitch),
      this.#range.high - drag.maxPitch,
    );
    return { kind: "move", seconds: Math.max(onset, 0) - anchor.onset, semitones };
  }

  /** Beats, attacks, markers, the loop, the playhead and the notes not in `moving`. */
  #snapCandidates(moving: ReadonlySet<string>): number[] {
    const view = this.#timeline.view;
    const times = this.#timeline.snapTimes();
    times.push(this.#video()?.currentTime ?? 0);
    for (const note of this.#index.between(view.start, view.start + view.span)) {
      if (!moving.has(note.id)) times.push(note.onset, note.offset);
    }
    return times.sort((a, b) => a - b);
  }

  #snap(time: number, candidates: readonly number[], free: boolean): number {
    if (free) return time;
    const radius = (SNAP_PIXELS / (this.#surface?.width || 1)) * this.#timeline.view.span;
    return snapTo(time, candidates, radius);
  }

  #position(event: MouseEvent): { x: number; y: number } {
    const surface = this.#surface;
    const rect = surface?.canvas.getBoundingClientRect();
    const width = surface?.width || 1;
    const height = surface?.height || 1;
    return {
      x: Math.min(Math.max(event.clientX - (rect?.left ?? 0), 0), width),
      y: Math.min(Math.max(event.clientY - (rect?.top ?? 0), 0), height - 1),
    };
  }

  #pitchAt(y: number): number {
    const { low, high } = this.#range;
    const height = this.#surface?.height || 1;
    return high - Math.floor((y / height) * (high - low + 1));
  }

  /** The note, pitch and time under the pointer. */
  #pick(event: MouseEvent): PianoRollHover {
    const { x, y } = this.#position(event);
    const width = this.#surface?.width || 1;
    const view = this.#timeline.view;
    const time = timeAt(view, x, width);
    const pitch = this.#pitchAt(y);
    const slack = (PICK_PIXELS / width) * view.span;
    const note = this.#index.find(pitch, time, slack);
    let edge: Edge | null = null;
    if (note && this.#editor.getState().editing) {
      const left = xAt(view, note.onset, width);
      const right = xAt(view, note.offset, width);
      if (right - left >= RESIZABLE) {
        if (x - left <= EDGE_PIXELS) edge = "onset";
        else if (right - x <= EDGE_PIXELS) edge = "offset";
      }
    }
    return { note, edge, pitch, time, x, y, width };
  }

  #setHover(hover: PianoRollHover | null): void {
    const canvas = this.#surface?.canvas;
    if (canvas) {
      const editing = this.#editor.getState().editing;
      canvas.style.cursor = !editing
        ? "pointer"
        : hover?.edge
          ? "ew-resize"
          : hover?.note
            ? "grab"
            : "crosshair";
    }
    const same = hover?.note === this.#hover?.note && hover?.pitch === this.#hover?.pitch;
    if (same && hover?.edge === this.#hover?.edge) {
      if (!hover || hover.time === this.#hover?.time) return;
    }
    this.#hover = hover;
    for (const listener of this.#listeners) listener();
    this.#notifyDraw();
  }

  #setPreview(preview: Preview | null): void {
    this.#preview = preview;
    this.#version++;
    this.#notifyDraw();
  }

  #resize(): void {
    const surface = this.#surface;
    if (!surface) return;
    const ratio = window.devicePixelRatio || 1;
    const rect = surface.canvas.getBoundingClientRect();
    surface.width = rect.width;
    surface.height = rect.height;
    surface.ratio = ratio;
    surface.canvas.width = Math.round(rect.width * ratio);
    surface.canvas.height = Math.round(rect.height * ratio);
    this.#palette = null;
    this.#drawn = "";
    this.#notifyDraw();
  }

  #draw(surface: Surface, palette: Palette, view: View, time: number, state: EditorState): void {
    const { context, width, height, ratio } = surface;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const { low, high } = this.#range;
    const rows = high - low + 1;
    const row = height / rows;
    const yOf = (pitch: number) => (high - pitch) * row;

    // Lanes: darker for black keys, a line under each C.
    for (let pitch = low; pitch <= high; pitch++) {
      if (isBlack(pitch)) {
        context.fillStyle = "rgb(0 0 0 / 0.22)";
        context.fillRect(0, yOf(pitch), width, row);
      }
      if (pitch % 12 === 0) {
        context.fillStyle = palette.text;
        context.globalAlpha = 0.25;
        context.fillRect(0, Math.round(yOf(pitch) + row) - 0.5, width, 1);
        context.globalAlpha = 1;
      }
    }

    // Notes, with those sounding lit; the selection (where it is being dragged to) on top.
    const preview = this.#preview;
    const selection = preview?.kind === "band" ? new Set(preview.hits) : new Set(state.selection);
    if (preview?.kind === "band" && this.#drag?.mode === "band" && this.#drag.additive) {
      for (const id of state.selection) selection.add(id);
    }
    const sounding = new Map(this.#index.at(time).map((note) => [note.pitch, note] as const));
    const hovered = this.#hover?.note ?? null;
    // A pixel between rows when they are wide enough to spare it.
    const tall = row >= 5 ? row - 1 : Math.max(1, row);
    const drawNote = (note: Note, selected: boolean) => {
      const left = xAt(view, note.onset, width);
      const right = Math.max(left + 2, xAt(view, note.offset, width));
      if (right < 0 || left > width) return;
      const top = yOf(note.pitch) + 0.5;
      const playing = sounding.get(note.pitch) === note;
      const doubtful = isDoubtful(note);
      context.globalAlpha = doubtful && !selected ? 0.45 : playing || selected ? 1 : 0.8;
      context.fillStyle = colorOf(note);
      roundedRect(context, left, top, right - left, tall, Math.min(3, tall / 2));
      context.fill();
      if (selected || playing || doubtful || note === hovered) {
        context.globalAlpha = 1;
        context.lineWidth = selected ? 2 : playing || note === hovered ? 1.5 : 1;
        context.strokeStyle = selected
          ? SELECTED
          : playing || note === hovered
            ? "white"
            : colorOf(note);
        context.setLineDash(doubtful && !playing && !selected ? [3, 2] : []);
        context.stroke();
        context.setLineDash([]);
      }
    };
    const dragging = preview?.kind === "move" || preview?.kind === "resize";
    const moving = dragging && this.#drag && this.#drag.mode !== "band" ? this.#drag.ids : null;
    const visible = this.#index.between(view.start, view.start + view.span);
    for (const note of visible) {
      if (moving?.has(note.id) || (!dragging && selection.has(note.id))) continue;
      drawNote(note, selection.has(note.id));
    }
    if (moving && preview && (preview.kind === "move" || preview.kind === "resize")) {
      const from =
        preview.kind === "move"
          ? view.start - preview.seconds
          : view.start - Math.max(0, preview.seconds);
      const to =
        preview.kind === "move"
          ? view.start + view.span - preview.seconds
          : view.start + view.span - Math.min(0, preview.seconds);
      for (const note of this.#index.between(from, to)) {
        if (!moving.has(note.id)) continue;
        drawNote(this.#previewed(note, preview), true);
      }
    } else if (selection.size > 0) {
      for (const note of visible) {
        if (!selection.has(note.id)) continue;
        drawNote(note, true);
      }
    }
    context.globalAlpha = 1;

    if (preview?.kind === "band") {
      context.fillStyle = BAND;
      context.globalAlpha = 0.15;
      context.fillRect(
        preview.left,
        preview.top,
        preview.right - preview.left,
        preview.bottom - preview.top,
      );
      context.globalAlpha = 0.8;
      context.strokeStyle = BAND;
      context.lineWidth = 1;
      context.strokeRect(
        preview.left + 0.5,
        preview.top + 0.5,
        preview.right - preview.left,
        preview.bottom - preview.top,
      );
      context.globalAlpha = 1;
    }

    this.#drawPedals(surface, view, time);

    const canvas = surface.canvas;
    const nextSounding =
      sounding.size === 0 ? "" : [...sounding.keys()].sort((a, b) => a - b).join(",");
    if (nextSounding !== this.#attrSounding) {
      this.#attrSounding = nextSounding;
      canvas.setAttribute("data-sounding", nextSounding);
    }
    const nextEditing = String(state.editing);
    if (nextEditing !== this.#attrEditing) {
      this.#attrEditing = nextEditing;
      canvas.setAttribute("data-editing", nextEditing);
    }
    const nextSelected = String(state.selection.size);
    if (nextSelected !== this.#attrSelected) {
      this.#attrSelected = nextSelected;
      canvas.setAttribute("data-selected", nextSelected);
    }

    this.#drawKeys(surface, palette, row, yOf, sounding);

    // The playhead.
    const x = xAt(view, time, width);
    if (x >= -2 && x <= width + 2) {
      context.fillStyle = palette.playhead;
      context.fillRect(Math.round(x) - 1, 0, 2, height);
    }
  }

  /** The pedals held down, as bars along the bottom, lit while held at the playhead. */
  #drawPedals(surface: Surface, view: View, time: number): void {
    const { context, width, height } = surface;
    const end = view.start + view.span;
    for (const pedal of this.#pedals) {
      if (pedal.offset < view.start || pedal.onset > end) continue;
      const left = xAt(view, pedal.onset, width);
      const right = Math.max(left + 1, xAt(view, pedal.offset, width));
      const tall = PEDAL_HEIGHT[pedal.pedal];
      const bottom = pedal.pedal === "sustain" ? height : height - PEDAL_HEIGHT.sustain - 1;
      context.globalAlpha = pedal.onset <= time && time < pedal.offset ? 0.95 : 0.6;
      context.fillStyle = PEDAL_COLORS[pedal.pedal];
      context.fillRect(left, bottom - tall, right - left, tall);
    }
    context.globalAlpha = 1;
  }

  /** Where a selected note is while it is dragged. */
  #previewed(note: Note, preview: Preview | null): Note {
    if (preview?.kind === "move") {
      return {
        ...note,
        pitch: note.pitch + preview.semitones,
        onset: note.onset + preview.seconds,
        offset: note.offset + preview.seconds,
      };
    }
    if (preview?.kind === "resize") {
      return preview.edge === "onset"
        ? { ...note, onset: Math.min(note.onset + preview.seconds, note.offset - SHORTEST) }
        : { ...note, offset: Math.max(note.offset + preview.seconds, note.onset + SHORTEST) };
    }
    return note;
  }

  /** A keyboard on the left, its keys lit while they sound, with the Cs named. */
  #drawKeys(
    surface: Surface,
    palette: Palette,
    row: number,
    yOf: (pitch: number) => number,
    sounding: ReadonlyMap<number, Note>,
  ): void {
    const { context } = surface;
    const { low, high } = this.#range;
    context.fillStyle = "rgb(0 0 0 / 0.55)";
    context.fillRect(0, 0, KEYS_WIDTH, surface.height);
    for (let pitch = low; pitch <= high; pitch++) {
      const black = isBlack(pitch);
      const y = yOf(pitch);
      const note = sounding.get(pitch);
      context.fillStyle = note ? colorOf(note) : black ? "rgb(20 20 24)" : "rgb(225 225 220)";
      context.fillRect(0, y + 0.5, black ? KEYS_WIDTH * 0.6 : KEYS_WIDTH, Math.max(1, row - 1));
    }
    if (row >= 7) {
      context.font = palette.font;
      context.textBaseline = "middle";
      context.fillStyle = "rgb(40 40 40)";
      for (let pitch = low; pitch <= high; pitch++) {
        if (pitch % 12 === 0) context.fillText(noteName(pitch), 2, yOf(pitch) + row / 2);
      }
    }
    context.fillStyle = palette.text;
    context.globalAlpha = 0.4;
    context.fillRect(KEYS_WIDTH, 0, 1, surface.height);
    context.globalAlpha = 1;
  }
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  context.beginPath();
  if (typeof context.roundRect === "function") {
    context.roundRect(x, y, width, height, radius);
    return;
  }
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

/** Theme colours, read from the CSS variables so the piano roll follows light and dark modes. */
function readPalette(element: Element): Palette {
  const style = getComputedStyle(element);
  const color = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    text: color("--muted-foreground", "#999"),
    playhead: color("--primary", "#fff"),
    font: `9px ${style.fontFamily || "sans-serif"}`,
  };
}
