import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayerRuntime } from "./player-runtime";
import { createSession } from "./session";

class FakeVideo {
  currentTime = 0;
  duration = 60;
  playbackRate = 1;
  paused = true;
  seeking = false;
  ended = false;
  readonly dataset: Record<string, string> = {};
  readonly #listeners = new Map<string, Set<() => void>>();

  addEventListener(type: string, listener: () => void) {
    const set = this.#listeners.get(type) ?? new Set();
    set.add(listener);
    this.#listeners.set(type, set);
  }

  removeEventListener(type: string, listener: () => void) {
    this.#listeners.get(type)?.delete(listener);
  }

  fire(type: string) {
    for (const listener of this.#listeners.get(type) ?? []) listener();
  }

  play() {
    this.paused = false;
    this.fire("play");
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
    this.fire("pause");
  }
}

describe("PlayerRuntime", () => {
  const rafQueue: Array<() => void> = [];

  beforeEach(() => {
    rafQueue.length = 0;
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      if (id > 0 && id <= rafQueue.length) rafQueue[id - 1] = () => {};
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function flushFrame() {
    const callbacks = rafQueue.splice(0, rafQueue.length);
    for (const cb of callbacks) cb();
  }

  it("wraps a loop whose end equals trim.end without pausing or crashing without requestVideoFrameCallback", () => {
    const video = new FakeVideo();
    const session = createSession();
    session.setState({
      trim: { start: 5, end: 15 },
      loop: { start: 10, end: 15, enabled: true },
    });
    const runtime = new PlayerRuntime(() => video as unknown as HTMLVideoElement, session);
    runtime.setMedia(60, 30);
    video.currentTime = 14.5;
    const stop = runtime.start();

    void video.play();
    flushFrame(); // #stable = 14.5
    video.currentTime = 15.02;
    flushFrame(); // crosses loop.end === trim.end

    expect(video.paused).toBe(false);
    expect(video.currentTime).toBe(10);
    expect(session.getState().repetitions).toBe(1);
    stop();
  });

  it("ignores playback frames while scrubbing so scrub grains do not trigger loop wraps", () => {
    const video = new FakeVideo();
    let scrubbing = true;
    const session = createSession();
    session.setState({ loop: { start: 10, end: 15, enabled: true } });
    const runtime = new PlayerRuntime(() => video as unknown as HTMLVideoElement, session, {
      isScrubbing: () => scrubbing,
    });
    runtime.setMedia(60, 30);
    video.currentTime = 14.8;
    const stop = runtime.start();

    // Brief scrub grain plays video while dragging across loop.end.
    void video.play();
    video.currentTime = 15.2;
    flushFrame();
    expect(session.getState().repetitions).toBe(0);
    expect(video.currentTime).toBe(15.2);

    scrubbing = false;
    stop();
  });

  it("does not leave #suppress armed after a no-op seek to the current position", () => {
    const video = new FakeVideo();
    const session = createSession();
    const runtime = new PlayerRuntime(() => video as unknown as HTMLVideoElement, session);
    runtime.setMedia(60, 30);
    video.currentTime = 10;
    const stop = runtime.start();

    // No-op seek with record: false must not swallow the next real user seek.
    runtime.seek(10, { record: false });
    video.currentTime = 30;
    video.fire("seeking");
    expect(runtime.history.canGoBack).toBe(true);
    expect(runtime.history.back(30)).toBe(10);
    stop();
  });
});
