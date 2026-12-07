import type { Note } from "@segno/api-client";
import { describe, expect, it } from "vitest";
import {
  addNote,
  confirmNotes,
  deleteNotes,
  mergeNotes,
  moveNotes,
  nextDoubtful,
  nextHand,
  nextNoteId,
  resizeNotes,
  SHORTEST,
  setHand,
  setVelocity,
  sharedValue,
  splitNotes,
} from "./edits";

function note(id: string, pitch: number, onset: number, offset: number, confidence = 0.95): Note {
  return {
    id,
    pitch,
    onset,
    offset,
    velocity: null,
    hand: "R",
    track: 0,
    confidence,
    sources: ["vision"],
  };
}

const notes = [
  note("n_0001", 60, 0, 1),
  note("n_0002", 64, 0.5, 1.5, 0.4),
  note("n_0003", 67, 1, 2),
  note("n_0004", 60, 1, 2, 0.5),
];
const ids = (...list: string[]) => new Set(list);

describe("note edits", () => {
  it("move notes in time and pitch, making them the user's", () => {
    const moved = moveNotes(notes, ids("n_0002", "n_0003"), 0.25, 2);
    const second = moved.find((n) => n.id === "n_0002");
    expect(second).toMatchObject({ pitch: 66, onset: 0.75, offset: 1.75, confidence: 1 });
    expect(second?.sources).toEqual(["vision", "user"]);
    expect(moved.find((n) => n.id === "n_0001")).toBe(notes[0]);
  });

  it("keep moved notes after the start and inside the MIDI range, all alike", () => {
    const moved = moveNotes(notes, ids("n_0001", "n_0003"), -5, 100);
    expect(moved.find((n) => n.id === "n_0001")).toMatchObject({ onset: 0, pitch: 120 });
    expect(moved.find((n) => n.id === "n_0003")).toMatchObject({ onset: 1, pitch: 127 });
  });

  it("stay in onset order", () => {
    const moved = moveNotes(notes, ids("n_0003"), -0.9, 0);
    expect(moved.map((n) => n.id)).toEqual(["n_0001", "n_0003", "n_0002", "n_0004"]);
  });

  it("lengthen and shorten notes without turning them inside out", () => {
    const longer = resizeNotes(notes, ids("n_0001"), "offset", 0.5);
    expect(longer[0]).toMatchObject({ onset: 0, offset: 1.5 });
    const gone = resizeNotes(notes, ids("n_0001"), "onset", 3);
    expect(gone.find((n) => n.id === "n_0001")).toMatchObject({ onset: 1 - SHORTEST, offset: 1 });
    const early = resizeNotes(notes, ids("n_0003"), "onset", -2);
    expect(early.find((n) => n.id === "n_0003")?.onset).toBe(0);
  });

  it("delete and add notes with fresh ids", () => {
    expect(deleteNotes(notes, ids("n_0002")).map((n) => n.id)).toEqual([
      "n_0001",
      "n_0003",
      "n_0004",
    ]);
    expect(nextNoteId([note("x", 60, 0, 1), note("n_0099", 60, 0, 1)])).toBe("n_0100");
    const { notes: added, id } = addNote(notes, {
      pitch: 72,
      onset: 0.25,
      offset: 0.5,
      hand: "L",
      velocity: 70,
    });
    expect(id).toBe("n_0005");
    expect(added[1]).toMatchObject({
      id,
      pitch: 72,
      hand: "L",
      velocity: 70,
      confidence: 1,
      sources: ["user"],
    });
  });

  it("split notes at a time, and only those sounding then", () => {
    const { notes: split, created } = splitNotes(notes, ids("n_0001", "n_0003"), 0.5);
    expect(created).toEqual(["n_0005"]);
    expect(split.find((n) => n.id === "n_0001")).toMatchObject({ onset: 0, offset: 0.5 });
    expect(split.find((n) => n.id === "n_0005")).toMatchObject({
      pitch: 60,
      onset: 0.5,
      offset: 1,
    });
    expect(split.find((n) => n.id === "n_0003")).toBe(notes[2]);
  });

  it("merge the notes of each pitch into the first", () => {
    const { notes: merged, kept } = mergeNotes(notes, ids("n_0001", "n_0004", "n_0002"));
    expect(kept).toEqual(["n_0001"]);
    expect(merged.map((n) => n.id)).toEqual(["n_0001", "n_0002", "n_0003"]);
    expect(merged[0]).toMatchObject({ offset: 2, confidence: 1 });
  });

  it("change hands and velocities", () => {
    expect([nextHand("L"), nextHand("R"), nextHand(null)]).toEqual(["R", null, "L"]);
    const left = setHand(notes, ids("n_0001"), "L");
    expect(sharedValue(left, ids("n_0001", "n_0002"), "hand")).toBeUndefined();
    expect(sharedValue(left, ids("n_0002", "n_0003"), "hand")).toBe("R");
    const loud = setVelocity(notes, ids("n_0001"), 200);
    expect(loud[0]?.velocity).toBe(127);
    expect(sharedValue(loud, ids(), "velocity")).toBeUndefined();
  });

  it("confirm doubtful notes", () => {
    const confirmed = confirmNotes(notes, ids("n_0002"));
    expect(confirmed[1]).toMatchObject({ confidence: 1, sources: ["vision", "user"] });
    expect(nextDoubtful(confirmed, 0, true)?.id).toBe("n_0004");
  });

  it("find the doubtful notes forwards and backwards, wrapping around", () => {
    const [first, second, third, fourth] = notes;
    expect(nextDoubtful(notes, 0, true)).toBe(second);
    expect(second && nextDoubtful(notes, second, true)).toBe(fourth);
    expect(fourth && nextDoubtful(notes, fourth, true)).toBe(second);
    expect(second && nextDoubtful(notes, second, false)).toBe(fourth);
    expect(nextDoubtful(notes, 1.5, false)).toBe(fourth);
    expect(
      nextDoubtful(
        [first, third].filter((n) => n !== undefined),
        0,
        true,
      ),
    ).toBeNull();
  });
});
