import { audioContext, outputDelay } from "@/features/player/audio/audio-context";
import { type Piano, sharedPiano, type Voice } from "@/features/player/audio/piano";
import { noteLength, type ScaleNote } from "./scales";

export type Hands = "both" | "right" | "left";

/** What the scale player is doing: which scale, and the note sounding (-1 before the first). */
export interface ScalePlayback {
  readonly id: string;
  readonly status: "loading" | "playing" | "failed";
  readonly step: number;
}

/** How loud notes are: a little more on each beat, as Hanon's sixteenths are grouped. */
const BEAT_VELOCITY = 78;
const VELOCITY = 64;
/** Beats the last note is held. */
const LAST_HOLD = 1;

/**
 * Plays one scale at a time on the sampled piano, the left hand an octave under the right,
 * and tells which note is sounding, for the staff to light it.
 */
export class ScalePlayer {
  #state: ScalePlayback | null = null;
  readonly #listeners = new Set<() => void>();
  #run = 0;
  #voices: Voice[] = [];
  #frame = 0;
  #bus: AudioNode | null = null;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly state = (): ScalePlayback | null => this.#state;

  /** Plays `notes` at `tempo` quarter notes a minute with `hands`, stopping whatever played. */
  async play(id: string, notes: readonly ScaleNote[], tempo: number, hands: Hands): Promise<void> {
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
    const length = noteLength(tempo);
    const start = context.currentTime + 0.08;
    for (const [index, note] of notes.entries()) {
      const when = start + index * length;
      const last = index === notes.length - 1;
      const end = when + (last ? length * 4 * LAST_HOLD : length * 0.95);
      const velocity = index % 4 === 0 ? BEAT_VELOCITY : VELOCITY;
      if (hands !== "left") this.#voices.push(piano.play(bus, note.midi, velocity, when, end));
      if (hands !== "right") {
        this.#voices.push(piano.play(bus, note.midi - 12, velocity - 4, when, end));
      }
    }
    const delay = outputDelay(context);
    const finish = start + (notes.length - 1 + 4 * LAST_HOLD) * length;
    const tick = () => {
      if (run !== this.#run) return;
      const heard = context.currentTime - delay;
      if (heard >= finish) {
        this.#voices = [];
        this.#set(null);
        return;
      }
      const step =
        heard < start ? -1 : Math.min(notes.length - 1, Math.floor((heard - start) / length));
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
    // Both hands at once peak higher than one: a compressor keeps them from clipping.
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.connect(context.destination);
    this.#bus = compressor;
    return compressor;
  }

  #set(state: ScalePlayback | null): void {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }
}

/** The one scale player: starting a scale anywhere stops the one before. */
export const scalePlayer = new ScalePlayer();
