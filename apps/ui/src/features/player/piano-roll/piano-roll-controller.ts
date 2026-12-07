import type { Note } from "@segno/api-client";
import { isBlack, NoteIndex, noteName, type PitchRange, pitchRange } from "../notes";
import type { TimelineController } from "../timeline/timeline-controller";
import { timeAt, type View, xAt } from "../timeline/view";

/** What the pointer is over: a note, or a pitch at a time. */
export interface PianoRollHover {
  readonly note: Note | null;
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

/** The keys drawn on the left, over the notes (the time axis stays the timeline's). */
const KEYS_WIDTH = 30;
/** Notes this much less certain are drawn faded and dashed, to review them first. */
export const DOUBTFUL = 0.7;
/** How far from a note's ends the pointer still picks it, in pixels. */
const PICK_PIXELS = 3;
const HAND_COLORS = {
  L: "oklch(0.72 0.14 235)",
  R: "oklch(0.78 0.17 150)",
  none: "oklch(0.74 0.12 300)",
} as const;

function colorOf(note: Note): string {
  return note.hand === "L" ? HAND_COLORS.L : note.hand === "R" ? HAND_COLORS.R : HAND_COLORS.none;
}

/**
 * The piano roll under the video: the notes over time and pitch, on the same stretch of the
 * song as the detail timeline (which it scrolls and zooms like the timeline does), with the
 * playhead and the notes sounding lit. Clicking a note plays from its start.
 */
export class PianoRollController {
  readonly #video: () => HTMLVideoElement | null;
  readonly #timeline: TimelineController;
  readonly #seek: (time: number) => void;
  #index = new NoteIndex([]);
  #range: PitchRange = { low: 21, high: 108 };
  #surface: Surface | null = null;
  #palette: Palette | null = null;
  #hover: PianoRollHover | null = null;
  #version = 0;
  #drawn = "";
  readonly #listeners = new Set<() => void>();

  constructor(
    video: () => HTMLVideoElement | null,
    timeline: TimelineController,
    seek: (time: number) => void,
  ) {
    this.#video = video;
    this.#timeline = timeline;
    this.#seek = seek;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getHover = (): PianoRollHover | null => this.#hover;

  setNotes(
    notes: readonly Note[],
    keys: { readonly lowest: number; readonly highest: number } | null,
  ): void {
    this.#index = new NoteIndex(notes);
    this.#range = pitchRange(notes, keys);
    this.#version++;
    const canvas = this.#surface?.canvas;
    if (canvas) {
      canvas.setAttribute("data-notes", String(notes.length));
      canvas.setAttribute("data-range", `${this.#range.low}-${this.#range.high}`);
    }
  }

  /** Starts drawing on `canvas` and listening to it; returns a function that stops. */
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
    listen("pointerdown", (event) => this.#pointerDown(event));
    listen("pointermove", (event) => this.#setHover(this.#pick(event)));
    listen("pointerleave", () => this.#setHover(null));
    // Not passive: the wheel must not scroll the page.
    listen(
      "wheel",
      (event) => this.#timeline.wheelOver(event, surface.width, this.#pick(event).time),
      { passive: false },
    );
    const observer = new ResizeObserver(() => this.#resize());
    observer.observe(canvas);
    cleanups.push(() => observer.disconnect());
    this.#resize();
    canvas.setAttribute("data-notes", String(this.#index.notes.length));
    canvas.setAttribute("data-range", `${this.#range.low}-${this.#range.high}`);
    return () => {
      for (const cleanup of cleanups) cleanup();
      this.#surface = null;
    };
  }

  /** Redraws when anything changed. Call on every animation frame. */
  frame(): void {
    const surface = this.#surface;
    if (!surface || surface.width <= 0) return;
    const time = this.#video()?.currentTime ?? 0;
    const view = this.#timeline.view;
    const hover = this.#hover;
    const key = `${time}|${view.start}|${view.span}|${hover?.time}|${hover?.pitch}|${this.#version}`;
    if (key === this.#drawn) return;
    this.#drawn = key;
    this.#palette ??= readPalette(surface.canvas);
    this.#draw(surface, this.#palette, view, time);
  }

  #pointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    const { note, time } = this.#pick(event);
    this.#seek(note ? note.onset : time);
  }

  /** The note, pitch and time under the pointer. */
  #pick(event: MouseEvent): PianoRollHover {
    const surface = this.#surface;
    const rect = surface?.canvas.getBoundingClientRect();
    const width = surface?.width || 1;
    const height = surface?.height || 1;
    const x = Math.min(Math.max(event.clientX - (rect?.left ?? 0), 0), width);
    const y = Math.min(Math.max(event.clientY - (rect?.top ?? 0), 0), height - 1);
    const view = this.#timeline.view;
    const time = timeAt(view, x, width);
    const { low, high } = this.#range;
    const pitch = high - Math.floor((y / height) * (high - low + 1));
    const slack = (PICK_PIXELS / width) * view.span;
    return { note: this.#index.find(pitch, time, slack), pitch, time, x, y, width };
  }

  #setHover(hover: PianoRollHover | null): void {
    if (hover?.note === this.#hover?.note && hover?.pitch === this.#hover?.pitch) {
      if (!hover || hover.time === this.#hover?.time) return;
    }
    this.#hover = hover;
    for (const listener of this.#listeners) listener();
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
  }

  #draw(surface: Surface, palette: Palette, view: View, time: number): void {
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

    // Notes, with those sounding lit.
    const sounding = new Map(this.#index.at(time).map((note) => [note.pitch, note] as const));
    const visible = this.#index.between(view.start, view.start + view.span);
    const hovered = this.#hover?.note ?? null;
    for (const note of visible) {
      const left = xAt(view, note.onset, width);
      const right = Math.max(left + 2, xAt(view, note.offset, width));
      const top = yOf(note.pitch) + 0.5;
      // A pixel between rows when they are wide enough to spare it.
      const tall = row >= 5 ? row - 1 : Math.max(1, row);
      const playing = sounding.get(note.pitch) === note;
      const doubtful = note.confidence < DOUBTFUL;
      context.globalAlpha = doubtful ? 0.45 : playing ? 1 : 0.8;
      context.fillStyle = colorOf(note);
      roundedRect(context, left, top, right - left, tall, Math.min(3, tall / 2));
      context.fill();
      if (playing || doubtful || note === hovered) {
        context.globalAlpha = 1;
        context.lineWidth = playing || note === hovered ? 1.5 : 1;
        context.strokeStyle = playing || note === hovered ? "white" : colorOf(note);
        context.setLineDash(doubtful && !playing ? [3, 2] : []);
        context.stroke();
        context.setLineDash([]);
      }
    }
    context.globalAlpha = 1;
    surface.canvas.setAttribute(
      "data-sounding",
      [...sounding.keys()].sort((a, b) => a - b).join(","),
    );

    this.#drawKeys(surface, palette, row, yOf, sounding);

    // The playhead.
    const x = xAt(view, time, width);
    if (x >= -2 && x <= width + 2) {
      context.fillStyle = palette.playhead;
      context.fillRect(Math.round(x) - 1, 0, 2, height);
    }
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
  context.roundRect(x, y, width, height, radius);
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
