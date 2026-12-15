import { audioContext } from "./audio-context";

/**
 * A sampled grand piano: the Salamander Grand Piano (a Yamaha C5 recorded by Alexander Holm,
 * CC BY 3.0), one sample every minor third from A0 to C8, in `public/piano/`. Other pitches
 * play the nearest sample faster or slower, at most a semitone and a half away.
 */

/** The pitches sampled: every third semitone from A0 (21) to C8 (108). */
export const SAMPLED_PITCHES: readonly number[] = Array.from({ length: 30 }, (_, i) => 21 + 3 * i);
/** How hard notes of unknown velocity (from the picture alone) are played. */
export const DEFAULT_VELOCITY = 80;
/** How long a note takes to die away once its key is released (the damper), in seconds. */
const RELEASE = 0.12;
/** How fast a voice cut short falls silent (a jump, a pause), in seconds. */
const CUT = 0.012;
/** Overall level: the samples peak well under full scale. */
const LEVEL = 1.6;
const NAMES = ["C", "Cs", "D", "Ds", "E", "F", "Fs", "G", "Gs", "A", "As", "B"] as const;

/** `A0.mp3` for 21, `Ds4.mp3` for 63: how the sample files are named. */
export function sampleFile(pitch: number): string {
  return `${NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}.mp3`;
}

/** The sampled pitch nearest to `pitch`. */
export function nearestSample(pitch: number): number {
  const clamped = Math.min(Math.max(pitch, 21), 108);
  return 21 + 3 * Math.round((clamped - 21) / 3);
}

/** Gain for a velocity from 1 to 127: louder than linear towards the top, as a piano is. */
export function velocityGain(velocity: number | null | undefined): number {
  return ((velocity ?? DEFAULT_VELOCITY) / 127) ** 1.5;
}

/** Enough of an AudioBuffer to find where a sound starts. */
interface Samples {
  readonly sampleRate: number;
  getChannelData(channel: number): Float32Array;
}

/**
 * Seconds into a sample where its attack starts: compressed files begin with a few
 * milliseconds of silence, which would make every note late.
 */
export function attackStart(buffer: Samples): number {
  const data = buffer.getChannelData(0);
  const limit = Math.min(data.length, Math.round(buffer.sampleRate * 0.3));
  let peak = 0;
  for (let i = 0; i < limit; i++) peak = Math.max(peak, Math.abs(data[i] ?? 0));
  for (let i = 0; i < limit; i++) {
    if (Math.abs(data[i] ?? 0) >= peak * 0.05) return Math.max(0, i / buffer.sampleRate - 0.002);
  }
  return 0;
}

interface Sample {
  readonly pitch: number;
  readonly buffer: AudioBuffer;
  /** Where its attack starts, in seconds. */
  readonly start: number;
}

/** A note scheduled on the piano. */
export interface Voice {
  /** Silences it quickly from `at` (audio-context time) on, even if it has not started. */
  stop(at: number): void;
  /** Called once it has finished sounding. */
  onended: (() => void) | null;
}

export class Piano {
  readonly #context: BaseAudioContext;
  readonly #samples: ReadonlyMap<number, Sample>;

  private constructor(context: BaseAudioContext, samples: readonly Sample[]) {
    this.#context = context;
    this.#samples = new Map(samples.map((sample) => [sample.pitch, sample]));
  }

  /** Downloads and decodes every sample from `base` (a folder URL ending in a slash). */
  static async load(context: BaseAudioContext, base: string): Promise<Piano> {
    const samples = await Promise.all(
      SAMPLED_PITCHES.map(async (pitch) => {
        const file = sampleFile(pitch);
        const response = await fetch(`${base}${file}`);
        if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        return { pitch, buffer, start: attackStart(buffer) };
      }),
    );
    return new Piano(context, samples);
  }

  /**
   * Plays `pitch` into `destination` from `when` until its key is released at `end` (both
   * audio-context times).
   */
  play(
    destination: AudioNode,
    pitch: number,
    velocity: number | null | undefined,
    when: number,
    end: number,
  ): Voice {
    const context = this.#context;
    const sample = this.#samples.get(nearestSample(pitch));
    if (!sample) throw new Error(`no sample for pitch ${pitch}`);
    const source = context.createBufferSource();
    source.buffer = sample.buffer;
    source.playbackRate.value = 2 ** ((pitch - sample.pitch) / 12);
    const gain = context.createGain();
    const level = velocityGain(velocity) * LEVEL;
    // Start at zero so stopping a future voice before `when` doesn't briefly pop at default gain 1.0.
    gain.gain.setValueAtTime(0, 0);
    gain.gain.setValueAtTime(level, when);
    gain.gain.setValueAtTime(level, end);
    gain.gain.setTargetAtTime(0, end, RELEASE / 4);
    source.connect(gain).connect(destination);
    source.start(when, sample.start);
    source.stop(end + RELEASE * 3);
    const voice: Voice = {
      onended: null,
      stop: (at) => {
        gain.gain.cancelScheduledValues(at);
        if (at < when) {
          gain.gain.setValueAtTime(0, at);
          try {
            source.stop(at);
          } catch {
            // Already stopped.
          }
          return;
        }
        gain.gain.setTargetAtTime(0, at, CUT / 4);
        try {
          source.stop(at + CUT * 2);
        } catch {
          // Already stopped.
        }
      },
    };
    source.onended = () => {
      gain.disconnect();
      voice.onended?.();
    };
    return voice;
  }
}

let shared: Promise<Piano> | null = null;

/**
 * The app's piano on the shared audio context, its samples downloaded and decoded once for
 * every page that plays them (the player, the scales); a load that failed is tried again.
 */
export function sharedPiano(): Promise<Piano> {
  shared ??= Piano.load(audioContext(), `${import.meta.env.BASE_URL}piano/`).catch(
    (error: unknown) => {
      shared = null;
      throw error;
    },
  );
  return shared;
}
