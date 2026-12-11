import { audioContext, outputDelay } from "@/features/player/audio/audio-context";
import { type Piano, sharedPiano, type Voice } from "@/features/player/audio/piano";

/** A note to play: when it starts and how long it lasts, in beats. */
export interface TimedNote {
  readonly midi: number;
  readonly start: number;
  readonly beats: number;
  /** 1 to 127. */
  readonly velocity: number;
  /** The step it belongs to (a column of a staff, a note of a scale), to light it. */
  readonly step: number;
}

/** What the player is doing: what plays, and the step sounding (-1 before the first). */
export interface Playback {
  readonly id: string;
  readonly status: "loading" | "playing" | "failed";
  readonly step: number;
}

/** How much of its length a note sounds, so repeated notes are heard apart. */
const LEGATO = 0.95;

/**
 * Plays one thing at a time on the sampled piano (a scale, a cadence, an exam's question) and
 * tells which step is sounding, for the staff to light it. Starting anything stops what was
 * playing.
 */
export class NotePlayer {
  #state: Playback | null = null;
  readonly #listeners = new Set<() => void>();
  #run = 0;
  #voices: Voice[] = [];
  #frame = 0;
  #bus: AudioNode | null = null;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly state = (): Playback | null => this.#state;

  /** Plays `notes` at `tempo` beats a minute, stopping whatever played. */
  async play(id: string, notes: readonly TimedNote[], tempo: number): Promise<void> {
    this.stop();
    const run = this.#run;
    this.#set({ id, status: "loading", step: -1 });
    let piano: Piano;
    try {
      piano = await sharedPiano();
    } catch (error) {
      console.warn("The piano samples could not be loaded:", error);
      if (run === this.#run) this.#set({ id, status: "failed", step: -1 });
      return;
    }
    if (run !== this.#run) return;
    const context = audioContext();
    const bus = this.#ensureBus(context);
    const beat = 60 / tempo;
    const start = context.currentTime + 0.08;
    for (const note of notes) {
      const when = start + note.start * beat;
      const end = when + note.beats * beat * LEGATO;
      this.#voices.push(piano.play(bus, note.midi, note.velocity, when, end));
    }
    const steps = new Map<number, number>();
    for (const note of notes) {
      steps.set(note.step, Math.min(steps.get(note.step) ?? note.start, note.start));
    }
    const order = [...steps.entries()].sort((a, b) => a[1] - b[1]);
    const delay = outputDelay(context);
    const finish = start + Math.max(0, ...notes.map((note) => note.start + note.beats)) * beat;
    const tick = () => {
      if (run !== this.#run) return;
      const heard = context.currentTime - delay;
      if (heard >= finish) {
        this.#voices = [];
        this.#set(null);
        return;
      }
      const beats = (heard - start) / beat;
      let step = -1;
      for (const [index, at] of order) if (at <= beats + 1e-6) step = index;
      if (this.#state?.status !== "playing" || this.#state.step !== step) {
        this.#set({ id, status: "playing", step });
      }
      this.#frame = requestAnimationFrame(tick);
    };
    tick();
  }

  /** Silences what is playing, if anything. */
  stop(): void {
    this.#run++;
    cancelAnimationFrame(this.#frame);
    if (this.#voices.length > 0) {
      const now = audioContext().currentTime;
      for (const voice of this.#voices) voice.stop(now);
      this.#voices = [];
    }
    if (this.#state) this.#set(null);
  }

  #ensureBus(context: AudioContext): AudioNode {
    if (this.#bus) return this.#bus;
    // Chords and both hands at once peak higher than one note: a compressor keeps them clean.
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.connect(context.destination);
    this.#bus = compressor;
    return compressor;
  }

  #set(state: Playback | null): void {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }
}

/** The one note player: starting a scale, an example or a question anywhere stops the last. */
export const notePlayer = new NotePlayer();
