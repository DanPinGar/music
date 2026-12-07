import type { Hand } from "@segno/api-client";

/** A hand's notes, or those not given to either hand. */
export type HandPart = Hand | "none";
export const HAND_PARTS: readonly HandPart[] = ["L", "R", "none"];

/** What the player sounds like: the video's own audio, the notes on a piano, a metronome. */
export interface MixerState {
  readonly original: { readonly volume: number; readonly muted: boolean };
  /** The notes played on a sampled piano, in time with the video. */
  readonly piano: { readonly volume: number; readonly on: boolean };
  /** Which hands the piano plays. */
  readonly hands: Readonly<Record<HandPart, boolean>>;
  /** Clicks on the beat grid while playing. */
  readonly metronome: { readonly volume: number; readonly on: boolean };
}

export const DEFAULT_MIXER: MixerState = {
  original: { volume: 1, muted: false },
  piano: { volume: 0.8, on: false },
  hands: { L: true, R: true, none: true },
  metronome: { volume: 0.6, on: false },
};

const KEY = "segno.player.mixer";

function volume(value: unknown, fallback: number): number {
  return typeof value === "number" && value >= 0 && value <= 1 ? value : fallback;
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** A stored mixer, with defaults for whatever is missing or wrong. */
export function parseMixer(stored: unknown): MixerState {
  const record = (value: unknown): Record<string, unknown> =>
    typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const all = record(stored);
  const original = record(all.original);
  const piano = record(all.piano);
  const hands = record(all.hands);
  const metronome = record(all.metronome);
  const defaults = DEFAULT_MIXER;
  return {
    original: {
      volume: volume(original.volume, defaults.original.volume),
      muted: flag(original.muted, defaults.original.muted),
    },
    piano: {
      volume: volume(piano.volume, defaults.piano.volume),
      on: flag(piano.on, defaults.piano.on),
    },
    hands: {
      L: flag(hands.L, true),
      R: flag(hands.R, true),
      none: flag(hands.none, true),
    },
    metronome: {
      volume: volume(metronome.volume, defaults.metronome.volume),
      on: flag(metronome.on, defaults.metronome.on),
    },
  };
}

/** Only `part` heard; when it already is the only one, every part again. */
export function solo(state: MixerState, part: HandPart): MixerState {
  const alone = HAND_PARTS.every((other) => state.hands[other] === (other === part));
  const hands = { L: alone, R: alone, none: alone, [part]: true };
  return { ...state, hands };
}

/** The mixer, remembered across videos and sessions. */
export class Mixer {
  #state: MixerState;
  readonly #listeners = new Set<() => void>();

  constructor(state: MixerState = loadMixer()) {
    this.#state = state;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getState = (): MixerState => this.#state;

  update(change: (state: MixerState) => MixerState): void {
    this.#state = change(this.#state);
    saveMixer(this.#state);
    for (const listener of this.#listeners) listener();
  }
}

function loadMixer(): MixerState {
  try {
    return parseMixer(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return DEFAULT_MIXER;
  }
}

function saveMixer(state: MixerState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage unavailable: the mixer starts as it is by default next time.
  }
}
