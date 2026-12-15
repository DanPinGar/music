import type { Note, Pedal } from "@segno/api-client";
import { type BeatGrid, gridLines } from "../beat-grid";
import { click } from "../metronome";
import { NoteIndex } from "../notes";
import { audioContext, outputDelay } from "./audio-context";
import { audioTimeOf, type ClockAnchor, holds, mediaTimeOf, notesStarting } from "./clock";
import { HAND_PARTS, type HandPart, type Mixer, type MixerState } from "./mixer";
import { type Piano, sharedPiano, type Voice } from "./piano";
import { sustainedEnds } from "./sustain";

/** Sounds are scheduled this far ahead, in seconds of audio. */
const LOOKAHEAD = 0.15;
/** How often the scheduler looks ahead, in milliseconds. */
const TICK = 25;
/** The video's clock may wander this far from the anchor before the anchor moves, in seconds. */
const DRIFT = 0.04;
/** Sounds that should have been heard this long ago still play (at once); later ones are
 * dropped. */
const LATE = 0.03;
/** How fast volume changes take effect, in seconds (no clicks). */
const SMOOTH = 0.015;

export type PianoStatus = "idle" | "loading" | "ready" | "failed";

interface Buses {
  readonly compressor: DynamicsCompressorNode;
  readonly piano: GainNode;
  readonly hands: Readonly<Record<HandPart, GainNode>>;
  readonly metronome: GainNode;
}

/**
 * Plays the notes on a sampled piano (held on by the sustain pedal heard, if any) and the beat
 * grid as a metronome, in time with the video:
 * a timer looks a little ahead and schedules what falls there on the audio context, mapping the
 * video's clock onto the audio's. Jumps, pauses and speed changes silence what was scheduled and
 * start again from there. It also sets the video's own volume, so the mixer drives all three.
 */
export class MidiPlayer {
  readonly mixer: Mixer;
  readonly #video: () => HTMLVideoElement | null;
  readonly #notes: () => readonly Note[];
  readonly #grid: () => BeatGrid | null;
  readonly #pedals: () => readonly Pedal[];
  readonly #isScrubbing: () => boolean;
  #index = new NoteIndex([]);
  #indexed: readonly Note[] | null = null;
  #pedalled: readonly Pedal[] | null = null;
  /** When notes let go under the sustain pedal stop sounding. */
  #sustained = new Map<Note, number>();
  #piano: Piano | null = null;
  #status: PianoStatus = "idle";
  #buses: Buses | null = null;
  #anchor: ClockAnchor | null = null;
  /** Media time up to which sounds are scheduled; null when nothing is. */
  #from: number | null = null;
  readonly #voices = new Set<Voice>();
  readonly #clicks = new Set<OscillatorNode>();
  #scheduled = 0;
  #started = false;
  #timer: ReturnType<typeof setInterval> | null = null;
  #lastPianoOn: boolean;
  readonly #listeners = new Set<() => void>();

  constructor(
    video: () => HTMLVideoElement | null,
    notes: () => readonly Note[],
    grid: () => BeatGrid | null,
    mixer: Mixer,
    pedals: () => readonly Pedal[] = () => [],
    isScrubbing: () => boolean = () => false,
  ) {
    this.#video = video;
    this.#notes = notes;
    this.#grid = grid;
    this.#pedals = pedals;
    this.#isScrubbing = isScrubbing;
    this.mixer = mixer;
    this.#lastPianoOn = mixer.getState().piano.on;
  }

  /** Whether the piano's samples are loaded. */
  readonly getStatus = (): PianoStatus => this.#status;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Follows the video and the mixer until the returned function is called. */
  start(): () => void {
    this.#started = true;
    this.#lastPianoOn = this.mixer.getState().piano.on;
    const video = this.#video();
    const onReset = () => {
      this.#reset();
      this.#syncTimer();
    };
    const onSync = () => this.#syncTimer();
    const resetEvents = ["play", "pause", "seeking", "ratechange", "waiting", "ended", "emptied"];
    const syncEvents = ["playing", "seeked"];
    for (const type of resetEvents) video?.addEventListener(type, onReset);
    for (const type of syncEvents) video?.addEventListener(type, onSync);
    // Changes come from the user (a key, a click), who lets the page start audio then.
    const unsubscribe = this.mixer.subscribe(() => this.#applyMixer(true));
    this.#applyMixer(false);
    this.#syncTimer();
    return () => {
      this.#started = false;
      for (const type of resetEvents) video?.removeEventListener(type, onReset);
      for (const type of syncEvents) video?.removeEventListener(type, onSync);
      this.#syncTimer();
      unsubscribe();
      this.#reset();
      this.#disconnectBuses();
    };
  }

  #shouldRun(): boolean {
    const video = this.#video();
    const { piano, metronome } = this.mixer.getState();
    const wantsPiano = piano.on && this.#status !== "failed";
    return Boolean(
      video &&
        !video.paused &&
        !video.ended &&
        !this.#isScrubbing() &&
        (wantsPiano || metronome.on),
    );
  }

  #syncTimer(): void {
    const run = this.#started && this.#shouldRun();
    if (run && this.#timer === null) {
      this.#timer = setInterval(() => this.#tick(), TICK);
    } else if (!run && this.#timer !== null) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
  }

  #tick(): void {
    const video = this.#video();
    const { piano, metronome } = this.mixer.getState();
    const playing =
      video && !video.paused && !video.seeking && !video.ended && !this.#isScrubbing();
    if (!video || !playing || (!piano.on && !metronome.on)) {
      if (this.#from !== null) this.#reset();
      this.#syncTimer();
      return;
    }
    if (piano.on && this.#status !== "ready") {
      // The metronome waits for the piano too: they start together.
      this.#load();
      if (this.#status !== "failed") return;
      if (!metronome.on) {
        this.#syncTimer();
        return;
      }
    }
    const context = audioContext();
    const buses = this.#ensureBuses(context);
    const media = video.currentTime;
    const rate = video.playbackRate;
    const now = context.currentTime;
    if (!this.#anchor || !holds(this.#anchor, media, now, rate, DRIFT)) {
      this.#anchor = { media, audio: now, rate };
    }
    const anchor = this.#anchor;
    const delay = outputDelay(context);
    const from = this.#from ?? media;
    const until = mediaTimeOf(anchor, now + LOOKAHEAD + delay);
    if (until <= from) return;
    // A sound is due when the video shows its moment, minus the time it takes to be heard;
    // one whose moment has just passed (playback starting on it) plays at once.
    const due = (time: number) => audioTimeOf(anchor, time) - delay;
    const missed = (time: number) => audioTimeOf(anchor, time) < now - LATE;

    if (piano.on && this.#piano) {
      const index = this.#noteIndex();
      for (const note of notesStarting(index, from, until)) {
        if (missed(note.onset)) continue;
        const when = due(note.onset);
        const end = Math.max(due(this.#sustained.get(note) ?? note.offset), when + 0.05);
        const hand = buses.hands[note.hand ?? "none"];
        const voice = this.#piano.play(hand, note.pitch, note.velocity, Math.max(when, now), end);
        this.#voices.add(voice);
        voice.onended = () => this.#voices.delete(voice);
        this.#scheduled++;
      }
    }
    const grid = this.#grid();
    if (metronome.on && grid) {
      for (const line of gridLines(grid, from, until)) {
        if (line.time < from || line.time >= until) continue;
        if (missed(line.time)) continue;
        const when = due(line.time);
        const oscillator = click(context, buses.metronome, Math.max(when, now), line.bar !== null);
        this.#clicks.add(oscillator);
        oscillator.addEventListener("ended", () => this.#clicks.delete(oscillator));
      }
    }
    this.#from = until;
    video.dataset.pianoNotes = String(this.#scheduled);
  }

  /** Silences everything scheduled and forgets the clock: playback starts again from scratch. */
  #reset(): void {
    this.#anchor = null;
    this.#from = null;
    if (this.#voices.size === 0 && this.#clicks.size === 0) return;
    const now = audioContext().currentTime;
    for (const voice of this.#voices) voice.stop(now);
    for (const oscillator of this.#clicks) {
      try {
        oscillator.stop(now);
      } catch {
        // Already stopped.
      }
    }
    this.#voices.clear();
    this.#clicks.clear();
  }

  #noteIndex(): NoteIndex {
    const notes = this.#notes();
    const pedals = this.#pedals();
    if (notes !== this.#indexed) {
      this.#index = new NoteIndex(notes);
    }
    if (notes !== this.#indexed || pedals !== this.#pedalled) {
      this.#sustained = sustainedEnds(notes, pedals);
      this.#indexed = notes;
      this.#pedalled = pedals;
    }
    return this.#index;
  }

  #load(retry = false): void {
    if (this.#status === "loading" || this.#status === "ready") return;
    if (this.#status === "failed" && !retry) return;
    this.#setStatus("loading");
    sharedPiano().then(
      (piano) => {
        this.#piano = piano;
        this.#setStatus("ready");
        this.#syncTimer();
      },
      (error: unknown) => {
        console.warn("The piano samples could not be loaded:", error);
        this.#setStatus("failed");
        this.#syncTimer();
      },
    );
  }

  #setStatus(status: PianoStatus): void {
    this.#status = status;
    for (const listener of this.#listeners) listener();
  }

  #ensureBuses(context: AudioContext): Buses {
    if (this.#buses) return this.#buses;
    // A compressor keeps dense chords from clipping.
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.connect(context.destination);
    const piano = context.createGain();
    piano.connect(compressor);
    const part = () => {
      const gain = context.createGain();
      gain.connect(piano);
      return gain;
    };
    const metronome = context.createGain();
    metronome.connect(context.destination);
    this.#buses = {
      compressor,
      piano,
      hands: { L: part(), R: part(), none: part() },
      metronome,
    };
    this.#applyMixer(false);
    return this.#buses;
  }

  #disconnectBuses(): void {
    const buses = this.#buses;
    if (!buses) return;
    this.#buses = null;
    buses.compressor.disconnect();
    buses.piano.disconnect();
    for (const part of HAND_PARTS) buses.hands[part].disconnect();
    buses.metronome.disconnect();
  }

  /**
   * The mixer's levels on the video and the buses; `load` loads the piano now if it is on
   * (otherwise it loads when playback starts: browsers only let audio start after a gesture).
   */
  #applyMixer(load: boolean): void {
    const state: MixerState = this.mixer.getState();
    const pianoTurnedOn = state.piano.on && !this.#lastPianoOn;
    this.#lastPianoOn = state.piano.on;
    const video = this.#video();
    if (video) {
      video.volume = state.original.volume;
      video.muted = state.original.muted;
    }
    if (load && state.piano.on) this.#load(pianoTurnedOn);
    this.#syncTimer();
    const buses = this.#buses;
    if (!buses) return;
    const now = buses.piano.context.currentTime;
    const set = (gain: GainNode, value: number) => gain.gain.setTargetAtTime(value, now, SMOOTH);
    set(buses.piano, state.piano.on ? state.piano.volume : 0);
    for (const part of HAND_PARTS) set(buses.hands[part], state.hands[part] ? 1 : 0);
    set(buses.metronome, state.metronome.on ? state.metronome.volume : 0);
  }
}
