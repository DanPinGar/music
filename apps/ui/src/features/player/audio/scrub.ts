import { createStore } from "zustand/vanilla";

const STORAGE_KEY = "segno.player.scrubAudio";
/** Shortest movement in seconds of media before triggering another audio scrub grain. */
export const MIN_SCRUB_DELTA = 0.04;
/** Minimum wall-clock gap between two scrub grains (ms). */
export const GRAIN_INTERVAL_MS = 85;
/** Length of each audible scrub burst (ms). */
export const GRAIN_DURATION_MS = 65;

function loadEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

export const scrubAudioStore = createStore<{ readonly enabled: boolean }>(() => ({
  enabled: loadEnabled(),
}));

export function setScrubAudio(enabled: boolean): void {
  scrubAudioStore.setState({ enabled });
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function toggleScrubAudio(): boolean {
  const next = !scrubAudioStore.getState().enabled;
  setScrubAudio(next);
  return next;
}

export interface ScrubVideo {
  muted: boolean;
  volume: number;
  readyState: number;
  paused: boolean;
  play(): Promise<void>;
  pause(): void;
}

/**
 * Plays brief audio grains (~65 ms) from the `<video>` element while the user drags the
 * playhead on the timeline, then pauses cleanly so scrubbing sounds like a DAW / video editor
 * with zero extra audio decoding or memory overhead.
 */
export class ScrubAudio {
  readonly #video: () => ScrubVideo | null;
  readonly #now: () => number;
  readonly #schedule: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  readonly #cancel: (handle: ReturnType<typeof setTimeout>) => void;
  #lastMediaTime: number | null = null;
  #lastGrainAt = -Infinity;
  #stopTimer: ReturnType<typeof setTimeout> | null = null;
  #playingGrain = false;

  constructor(
    video: () => ScrubVideo | null,
    clock: {
      now?: () => number;
      schedule?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
      cancel?: (handle: ReturnType<typeof setTimeout>) => void;
    } = {},
  ) {
    this.#video = video;
    this.#now = clock.now ?? (() => performance.now());
    this.#schedule = clock.schedule ?? ((fn, ms) => setTimeout(fn, ms));
    this.#cancel = clock.cancel ?? ((handle) => clearTimeout(handle));
  }

  /** Whether a brief scrub audio grain is currently playing on the video element. */
  get active(): boolean {
    return this.#playingGrain;
  }

  /** Called as the timeline playhead is dragged to `time`. */
  scrub(time: number, enabled = scrubAudioStore.getState().enabled): void {
    if (!enabled) {
      this.stop();
      return;
    }
    const video = this.#video();
    if (!video || video.muted || video.volume <= 0 || video.readyState < 2) return;

    const now = this.#now();
    const moved =
      this.#lastMediaTime === null || Math.abs(time - this.#lastMediaTime) >= MIN_SCRUB_DELTA;
    if (!moved || now - this.#lastGrainAt < GRAIN_INTERVAL_MS) return;

    this.#lastMediaTime = time;
    this.#lastGrainAt = now;
    if (this.#stopTimer !== null) {
      this.#cancel(this.#stopTimer);
      this.#stopTimer = null;
    }
    this.#playingGrain = true;
    video.play().catch(() => {});
    this.#stopTimer = this.#schedule(() => {
      this.#stopTimer = null;
      if (this.#playingGrain) {
        this.#playingGrain = false;
        this.#video()?.pause();
      }
    }, GRAIN_DURATION_MS);
  }

  /** Cancels any active grain and resets scrub tracking (call on pointer release / unmount). */
  stop(): void {
    if (this.#stopTimer !== null) {
      this.#cancel(this.#stopTimer);
      this.#stopTimer = null;
    }
    if (this.#playingGrain) {
      this.#playingGrain = false;
      this.#video()?.pause();
    }
    this.#lastMediaTime = null;
  }
}
