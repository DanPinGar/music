import type { Note } from "@segno/api-client";
import { describe, expect, it } from "vitest";
import { NoteIndex } from "../notes";
import { audioTimeOf, holds, mediaTimeOf, notesStarting } from "./clock";
import { DEFAULT_MIXER, parseMixer, solo } from "./mixer";
import { attackStart, nearestSample, SAMPLED_PITCHES, sampleFile, velocityGain } from "./piano";

function note(id: string, pitch: number, onset: number, offset: number): Note {
  return {
    id,
    pitch,
    onset,
    offset,
    velocity: null,
    hand: "R",
    track: 0,
    confidence: 1,
    sources: ["vision"],
  };
}

describe("the audio clock", () => {
  const anchor = { media: 10, audio: 100, rate: 0.5 };

  it("maps media time onto audio time at the playback rate", () => {
    expect(audioTimeOf(anchor, 11)).toBe(102);
    expect(mediaTimeOf(anchor, 104)).toBe(12);
    expect(mediaTimeOf(anchor, audioTimeOf(anchor, 13.25))).toBe(13.25);
  });

  it("holds while the video stays near it, at the same rate", () => {
    expect(holds(anchor, 11.02, 102, 0.5, 0.04)).toBe(true);
    expect(holds(anchor, 11.1, 102, 0.5, 0.04)).toBe(false);
    expect(holds(anchor, 11, 102, 1, 0.04)).toBe(false);
  });

  it("finds the notes starting in a stretch, the end left out", () => {
    const index = new NoteIndex([
      note("a", 60, 0.5, 3),
      note("b", 62, 1, 1.5),
      note("c", 64, 1.25, 2),
      note("d", 65, 1.5, 2),
    ]);
    expect(notesStarting(index, 1, 1.5).map((n) => n.id)).toEqual(["b", "c"]);
  });
});

describe("the piano", () => {
  it("has a sample every minor third from A0 to C8, named as the files are", () => {
    expect(SAMPLED_PITCHES).toHaveLength(30);
    expect([21, 24, 27, 30, 60, 108].map(sampleFile)).toEqual([
      "A0.mp3",
      "C1.mp3",
      "Ds1.mp3",
      "Fs1.mp3",
      "C4.mp3",
      "C8.mp3",
    ]);
  });

  it("plays each pitch from the nearest sample", () => {
    expect([60, 61, 62, 64, 20, 127].map(nearestSample)).toEqual([60, 60, 63, 63, 21, 108]);
  });

  it("plays louder with velocity, unknown velocities moderately loud", () => {
    expect(velocityGain(127)).toBe(1);
    expect(velocityGain(64)).toBeLessThan(velocityGain(100));
    expect(velocityGain(null)).toBeCloseTo((80 / 127) ** 1.5);
  });

  it("starts samples where their attack does, skipping the silence before", () => {
    const data = new Float32Array(4410);
    data.fill(0.0001, 0, 441);
    data.fill(0.5, 441);
    const start = attackStart({ sampleRate: 44100, getChannelData: () => data });
    expect(start).toBeCloseTo(0.008, 4);
  });
});

describe("the mixer", () => {
  it("reads what was stored, with defaults for the rest", () => {
    expect(parseMixer(null)).toEqual(DEFAULT_MIXER);
    const stored = parseMixer({ piano: { on: true, volume: 3 }, hands: { L: false } });
    expect(stored.piano).toEqual({ on: true, volume: DEFAULT_MIXER.piano.volume });
    expect(stored.hands).toEqual({ L: false, R: true, none: true });
  });

  it("solos a hand, and soloing it again brings every hand back", () => {
    const left = solo(DEFAULT_MIXER, "L");
    expect(left.hands).toEqual({ L: true, R: false, none: false });
    expect(solo(left, "L").hands).toEqual({ L: true, R: true, none: true });
    expect(solo(left, "R").hands).toEqual({ L: false, R: true, none: false });
  });
});
