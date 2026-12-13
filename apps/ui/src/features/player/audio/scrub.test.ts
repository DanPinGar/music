import { describe, expect, it } from "vitest";
import { GRAIN_DURATION_MS, GRAIN_INTERVAL_MS, ScrubAudio, type ScrubVideo } from "./scrub";

function fakeVideo(overrides: Partial<ScrubVideo> = {}) {
  let plays = 0;
  let pauses = 0;
  const video: ScrubVideo = {
    muted: false,
    volume: 1,
    readyState: 4,
    paused: true,
    play() {
      plays += 1;
      video.paused = false;
      return Promise.resolve();
    },
    pause() {
      pauses += 1;
      video.paused = true;
    },
    ...overrides,
  };
  return { video, counts: () => ({ plays, pauses }) };
}

describe("ScrubAudio", () => {
  it("plays brief grains when scrubbing moves far enough, and pauses them after the grain", () => {
    let now = 1000;
    const timers: Array<() => void> = [];
    const { video, counts } = fakeVideo();
    const scrub = new ScrubAudio(() => video, {
      now: () => now,
      schedule: (fn, ms) => {
        expect(ms).toBe(GRAIN_DURATION_MS);
        timers.push(fn);
        return timers.length as unknown as ReturnType<typeof setTimeout>;
      },
      cancel: () => {},
    });

    scrub.scrub(1.0, true);
    expect(counts()).toEqual({ plays: 1, pauses: 0 });

    // Too soon / too close: skipped.
    now += 20;
    scrub.scrub(1.01, true);
    expect(counts()).toEqual({ plays: 1, pauses: 0 });

    // Timer ends the grain.
    timers.pop()?.();
    expect(counts()).toEqual({ plays: 1, pauses: 1 });

    // After interval + sufficient movement: plays another grain.
    now += GRAIN_INTERVAL_MS;
    scrub.scrub(1.2, true);
    expect(counts()).toEqual({ plays: 2, pauses: 1 });

    // Stopping cancels immediately.
    scrub.stop();
    expect(counts()).toEqual({ plays: 2, pauses: 2 });
  });

  it("stays silent when disabled or muted", () => {
    const { video, counts } = fakeVideo({ muted: true });
    const scrub = new ScrubAudio(() => video);
    scrub.scrub(1.0, true);
    expect(counts()).toEqual({ plays: 0, pauses: 0 });

    video.muted = false;
    scrub.scrub(2.0, false);
    expect(counts()).toEqual({ plays: 0, pauses: 0 });
  });
});
