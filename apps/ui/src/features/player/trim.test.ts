import { describe, expect, it } from "vitest";
import { playable, trimEnd, trimStart } from "./trim";

describe("the trim", () => {
  it("keeps the whole video until set, and keeps to the video", () => {
    expect(playable(null, 60)).toEqual({ start: 0, end: 60 });
    expect(playable(null, Number.NaN)).toEqual({ start: 0, end: Number.POSITIVE_INFINITY });
    expect(playable({ start: 4, end: 50 }, 60)).toEqual({ start: 4, end: 50 });
    // A trim saved before the video was known to be shorter.
    expect(playable({ start: 4, end: 90 }, 60)).toEqual({ start: 4, end: 60 });
  });

  it("cuts off the start and the end where asked, a second apart at least", () => {
    const start = trimStart(null, 3.84, 60);
    expect(start).toEqual({ start: 3.84, end: 60 });
    const both = trimEnd(start, 55, 60);
    expect(both).toEqual({ start: 3.84, end: 55 });
    expect(trimStart(both, 54.8, 60)).toEqual({ start: 54, end: 55 });
    expect(trimEnd(both, 3, 60)).toEqual({ start: 3.84, end: 4.84 });
  });

  it("is no trim once it keeps the whole video", () => {
    expect(trimStart({ start: 3, end: 60 }, 0, 60)).toBeNull();
    expect(trimEnd({ start: 0, end: 30 }, 60, 60)).toBeNull();
  });
});
