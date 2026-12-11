import { describe, expect, it } from "vitest";
import { KEYS, keyInfo, noteName } from "@/features/library/musical-keys";
import { scaleNotes } from "./scale-player";
import {
  accidentalsOf,
  HANON_KEYS,
  isBlackKey,
  midiOf,
  type Scale,
  scaleOf,
  scalesOfKey,
  songKeys,
} from "./scales";

const names = (scale: Scale) => scale.notes.map((note) => noteName(note.pitch, "en")).join(" ");
const right = (scale: Scale) => scale.notes.map((note) => note.right).join("");
const left = (scale: Scale) => scale.notes.map((note) => note.left).join("");
const every = KEYS.flatMap(scalesOfKey);

describe("Hanon's scales", () => {
  it("spell the major and both minor forms, up the octave and back down", () => {
    expect(names(scaleOf("D major", "major"))).toBe("D E F♯ G A B C♯ D C♯ B A G F♯ E D");
    expect(names(scaleOf("D minor", "harmonic"))).toBe("D E F G A B♭ C♯ D C♯ B♭ A G F E D");
    expect(names(scaleOf("D minor", "melodic"))).toBe("D E F G A B C♯ D C B♭ A G F E D");
    expect(names(scaleOf("G# minor", "melodic"))).toBe("G♯ A♯ B C♯ D♯ E♯ F𝄪 G♯ F♯ E D♯ C♯ B A♯ G♯");
  });

  it("give each hand the fingers Hanon prints", () => {
    const c = scaleOf("C major", "major");
    expect([right(c), left(c)]).toEqual(["123123454321321", "543213212312345"]);
    const bb = scaleOf("Bb major", "major");
    expect([right(bb), left(bb)]).toEqual(["212312343213212", "321432121234123"]);
    // The melodic minors whose descent trades black keys for white change fingers coming down.
    const gs = scaleOf("G# minor", "melodic");
    expect([right(gs), left(gs)]).toEqual(["231231232132143", "321432123123123"]);
    expect(right(scaleOf("F# minor", "melodic"))).toBe("231234132132143");
  });

  it("play every key from middle C up, the hands an octave apart", () => {
    const c = scaleOf("C major", "major");
    expect(c.notes.map((note) => note.midi)).toEqual([
      60, 62, 64, 65, 67, 69, 71, 72, 71, 69, 67, 65, 64, 62, 60,
    ]);
    // C♭ is written on C's line but sounds as B, just under middle C.
    expect(scaleOf("Cb major", "major").notes[0]?.midi).toBe(59);
    expect(midiOf({ letter: "B", alter: 1 }, 4)).toBe(72);
  });

  it("cover the 30 keys, the six Hanon spells the other way with his fingers for them", () => {
    expect(every).toHaveLength(15 + 30);
    expect(new Set(HANON_KEYS).size).toBe(24);
    const fs = scaleOf("F# major", "major");
    expect(fs.hanonKey).toBe("Gb major");
    expect(right(fs)).toBe(right(scaleOf("Gb major", "major")));
    expect(scaleOf("D minor", "melodic").hanonForm).toBe(2);
  });

  it("go up and down by step, turning on one top note", () => {
    for (const scale of every) {
      const pitches = scale.notes.map((note) => note.midi);
      expect(pitches, `${scale.key} ${scale.form}`).toHaveLength(15);
      for (let i = 1; i < 15; i++) {
        const step = Math.abs((pitches[i] ?? 0) - (pitches[i - 1] ?? 0));
        expect(step, `${scale.key} ${scale.form} note ${i}`).toBeGreaterThanOrEqual(1);
        expect(step, `${scale.key} ${scale.form} note ${i}`).toBeLessThanOrEqual(3);
      }
      expect((pitches[7] ?? 0) - (pitches[0] ?? 0)).toBe(12);
      expect(pitches[14]).toBe(pitches[0]);
    }
  });

  it("never put a thumb on a black key", () => {
    for (const scale of every) {
      for (const [index, note] of scale.notes.entries()) {
        if (note.right === 1 || note.left === 1) {
          expect(isBlackKey(note.midi), `${scale.key} ${scale.form} note ${index}`).toBe(false);
        }
      }
    }
  });

  it("only cross a finger over the thumb, or the thumb under the hand", () => {
    // Moving away from the thumb's side the fingers count up; back, the thumb passes under.
    for (const scale of every) {
      const where = `${scale.key} ${scale.form}`;
      const fingers = (hand: "right" | "left") => scale.notes.map((note) => note[hand]);
      for (const hand of ["right", "left"] as const) {
        const played = fingers(hand);
        for (let i = 1; i < 15; i++) {
          const from = played[i - 1] ?? 0;
          const to = played[i] ?? 0;
          // Right hand up and left hand down move away from the thumb.
          const outward = (hand === "right") === i <= 7;
          const natural = outward ? to > from || to === 1 : to < from || from === 1;
          expect(natural, `${where}, ${hand} hand, ${from} to ${to} at note ${i}`).toBe(true);
        }
      }
    }
  });
});

describe("accidentals in a scale", () => {
  it("show what the signature does not, a sign holding for the rest of the scale", () => {
    const info = keyInfo("D minor");
    if (!info) throw new Error("no key");
    const signs = accidentalsOf(scaleOf("D minor", "melodic").notes, info);
    // D E F G A B♮ C♯ D, then C♮ B♭ coming down; the rest follow the signature.
    expect(signs).toEqual([
      null,
      null,
      null,
      null,
      null,
      0,
      1,
      null,
      0,
      -1,
      null,
      null,
      null,
      null,
      null,
    ]);
    const a = keyInfo("A minor");
    if (!a) throw new Error("no key");
    expect(
      accidentalsOf(scaleOf("A minor", "harmonic").notes, a).filter((s) => s !== null),
    ).toEqual([1]);
  });
});

describe("a song's keys", () => {
  it("come once each: the main key, the others, then the sections'", () => {
    const keys = songKeys(
      "D minor",
      ["F major", "nonsense"],
      [
        { label: "A", key: "D minor" },
        { label: "B", key: "D major" },
        { label: "A'", key: "D minor" },
      ],
    );
    expect(keys).toEqual([
      { key: "D minor", main: true, sections: ["A", "A'"] },
      { key: "F major", main: false, sections: [] },
      { key: "D major", main: false, sections: ["B"] },
    ]);
    expect(songKeys(null, [], [])).toEqual([]);
  });
});

describe("playback", () => {
  it("plays sixteenths, four to the beat, the left hand an octave lower", () => {
    const scale = scaleOf("C major", "major");
    const both = scaleNotes(scale.notes, "both");
    expect(both).toHaveLength(30);
    expect(both.slice(0, 4).map((note) => [note.midi, note.start, note.step])).toEqual([
      [60, 0, 0],
      [48, 0, 0],
      [62, 0.25, 1],
      [50, 0.25, 1],
    ]);
    // The last note is held a beat; the first of each four is a little louder.
    expect(both.at(-1)?.beats).toBe(1);
    expect(both[0]?.velocity).toBeGreaterThan(both[2]?.velocity ?? 0);
    expect(scaleNotes(scale.notes, "right").map((note) => note.midi)).toEqual(
      scale.notes.map((note) => note.midi),
    );
    expect(scaleNotes(scale.notes, "left").every((note, index) => note.step === index)).toBe(true);
  });
});
