import type { Note, Pedal } from "@segno/api-client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BeatGrid } from "../beat-grid";
import { MidiPlayer } from "./midi-player";
import { DEFAULT_MIXER, Mixer } from "./mixer";

/** What the fake audio context was asked to play. */
interface Played {
  readonly kind: "note" | "click";
  readonly when: number;
  readonly rate: number;
  stoppedAt: number | null;
  /** When it was first told to stop: the end of its release. */
  endsAt: number | null;
}

class Param {
  value = 1;
  setValueAtTime() {
    return this;
  }
  setTargetAtTime(value: number) {
    this.value = value;
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
  exponentialRampToValueAtTime() {
    return this;
  }
}

class Node {
  readonly context: FakeContext;
  constructor(context: FakeContext) {
    this.context = context;
  }
  connect<T>(node: T): T {
    return node;
  }
  disconnect() {}
}

class Gain extends Node {
  readonly gain = new Param();
}

class Source extends Node {
  buffer: unknown = null;
  readonly playbackRate = new Param();
  readonly frequency = new Param();
  onended: (() => void) | null = null;
  played: Played | null = null;
  readonly #kind: Played["kind"];
  constructor(context: FakeContext, kind: Played["kind"]) {
    super(context);
    this.#kind = kind;
  }
  start(when: number) {
    this.played = {
      kind: this.#kind,
      when,
      rate: this.playbackRate.value,
      stoppedAt: null,
      endsAt: null,
    };
    this.context.played.push(this.played);
  }
  stop(at: number) {
    if (this.played) this.played.endsAt ??= at;
    if (this.played && at < this.played.when + 1) this.played.stoppedAt = at;
  }
  addEventListener() {}
}

class FakeContext {
  currentTime = 100;
  readonly baseLatency = 0;
  readonly outputLatency = 0;
  readonly state = "running";
  readonly destination = new Node(this);
  readonly played: Played[] = [];
  createGain() {
    return new Gain(this);
  }
  createDynamicsCompressor() {
    return Object.assign(new Node(this), { threshold: new Param() });
  }
  createBufferSource() {
    return new Source(this, "note");
  }
  createOscillator() {
    return new Source(this, "click");
  }
  async decodeAudioData() {
    return { sampleRate: 44100, length: 10, getChannelData: () => new Float32Array(10) };
  }
  resume() {
    return Promise.resolve();
  }
}

/** A video element as far as the player looks at it. */
class FakeVideo {
  currentTime = 0;
  playbackRate = 1;
  paused = false;
  seeking = false;
  ended = false;
  volume = 1;
  muted = false;
  readonly dataset: Record<string, string> = {};
  readonly #listeners = new Map<string, () => void>();
  addEventListener(type: string, listener: () => void) {
    this.#listeners.set(type, listener);
  }
  removeEventListener(type: string) {
    this.#listeners.delete(type);
  }
  fire(type: string) {
    this.#listeners.get(type)?.();
  }
}

function note(id: string, pitch: number, onset: number, hand: Note["hand"] = "R"): Note {
  return {
    id,
    pitch,
    onset,
    offset: onset + 0.5,
    velocity: null,
    hand,
    track: 0,
    confidence: 1,
    sources: ["vision"],
  };
}

const notes = [note("a", 60, 1), note("b", 64, 1.1, "L"), note("c", 67, 3)];
let context: FakeContext;

beforeAll(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "AudioContext",
    class extends FakeContext {
      constructor() {
        super();
        context = this;
      }
    },
  );
  vi.stubGlobal("fetch", async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));
});

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Moves the video and the audio clock on together, `seconds` of media at its rate. */
async function play(video: FakeVideo, seconds: number) {
  const steps = Math.round(seconds / 0.025);
  for (let step = 0; step < steps; step++) {
    video.currentTime += 0.025;
    context.currentTime += 0.025 / video.playbackRate;
    await vi.advanceTimersByTimeAsync(25);
  }
}

describe("the piano player", () => {
  it("plays the notes in time with the video, through jumps and speed changes", async () => {
    const video = new FakeVideo();
    const grid: BeatGrid | null = null;
    const mixer = new Mixer({ ...DEFAULT_MIXER, piano: { on: true, volume: 1 } });
    const player = new MidiPlayer(
      () => video as unknown as HTMLVideoElement,
      () => notes,
      () => grid,
      mixer,
    );
    video.currentTime = 0.9;
    const stop = player.start();
    await vi.advanceTimersByTimeAsync(25);
    expect(player.getStatus()).toBe("ready");

    const started = context.currentTime;
    await play(video, 0.3);
    // Each note sounds when the video reaches it: a at 1.0, b at 1.1.
    const [a, b] = context.played;
    expect(a?.when).toBeCloseTo(started + 0.1, 2);
    expect(b?.when).toBeCloseTo(started + 0.2, 2);
    expect(a?.rate).toBe(1);
    expect(b?.rate).toBeCloseTo(2 ** (1 / 12));
    expect(video.dataset.pianoNotes).toBe("2");

    // A jump silences what was scheduled and starts again from the new place, at half speed.
    video.currentTime = 2.8;
    video.playbackRate = 0.5;
    video.fire("seeking");
    const jumped = context.currentTime;
    await play(video, 0.3);
    const c = context.played[2];
    expect(c?.when).toBeCloseTo(jumped + 0.4, 2);

    // Muting the original audio reaches the video.
    mixer.update((state) => ({ ...state, original: { volume: 0.5, muted: true } }));
    expect([video.volume, video.muted]).toEqual([0.5, true]);

    // Pausing silences the notes still ringing.
    video.paused = true;
    video.fire("pause");
    const stoppedAt = context.played.at(-1)?.stoppedAt ?? Number.POSITIVE_INFINITY;
    expect(stoppedAt - context.currentTime).toBeLessThan(0.05);
    stop();
  });

  it("holds the notes let go under the sustain pedal until it comes up", async () => {
    const video = new FakeVideo();
    const mixer = new Mixer({ ...DEFAULT_MIXER, piano: { on: true, volume: 1 } });
    let pedals: readonly Pedal[] = [];
    const player = new MidiPlayer(
      () => video as unknown as HTMLVideoElement,
      () => notes,
      () => null,
      mixer,
      () => pedals,
    );
    const lengths = async () => {
      const before = context.played.length;
      video.currentTime = 0.9;
      video.fire("seeking");
      await play(video, 0.3);
      return context.played
        .slice(before)
        .map((played) => (played.endsAt ?? 0) - played.when)
        .slice(0, 2);
    };
    const stop = player.start();
    await vi.advanceTimersByTimeAsync(25);
    const [dry = 0, dryB = 0] = await lengths();
    // a (1.0–1.5) is let go with the pedal down until 1.8; b (1.1–1.6) too.
    pedals = [{ pedal: "sustain", onset: 0.5, offset: 1.8 }];
    const [held = 0, heldB = 0] = await lengths();
    expect(held - dry).toBeCloseTo(0.3, 2);
    expect(heldB - dryB).toBeCloseTo(0.2, 2);
    stop();
  });

  it("clicks on the beat grid when the metronome is on", async () => {
    const video = new FakeVideo();
    const grid: BeatGrid = { beats: [0, 0.5], beatsPerBar: 4, downbeat: 0 };
    const mixer = new Mixer({
      ...DEFAULT_MIXER,
      metronome: { on: true, volume: 1 },
      piano: { on: false, volume: 1 },
    });
    const player = new MidiPlayer(
      () => video as unknown as HTMLVideoElement,
      () => notes,
      () => grid,
      mixer,
    );
    const before = context.played.length;
    video.currentTime = 0.95;
    const stop = player.start();
    await play(video, 0.7);
    // Beats at 1.0 and 1.5 s.
    const [first, second, more] = context.played
      .slice(before)
      .filter((played) => played.kind === "click");
    expect(more).toBeUndefined();
    expect((second?.when ?? 0) - (first?.when ?? 0)).toBeCloseTo(0.5, 2);
    stop();
  });
});
