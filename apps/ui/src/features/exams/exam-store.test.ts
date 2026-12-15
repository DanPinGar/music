import { describe, expect, it } from "vitest";
import { parseHistory, statsOf } from "./exam-store";

describe("exam history parsing", () => {
  it("drops malformed records such as null areas, array areas, and invalid tuples", () => {
    const valid = {
      at: "2026-05-01T10:00:00.000Z",
      correct: 4,
      total: 5,
      areas: { basics: [2, 2], scales: [2, 3] },
    };
    const malformed = [
      null,
      "not-an-object",
      { at: "2026-05-01T10:00:00.000Z", correct: 1, total: 1, areas: null },
      { at: "2026-05-01T10:00:00.000Z", correct: 1, total: 1, areas: [[1, 1]] },
      { at: "2026-05-01T10:00:00.000Z", correct: 1, total: 1, areas: { basics: null } },
      { at: "2026-05-01T10:00:00.000Z", correct: 1, total: 1, areas: { basics: [1] } },
      { at: "2026-05-01T10:00:00.000Z", correct: 1, total: 1, areas: { basics: ["1", 2] } },
      { at: "not-a-date", correct: 1, total: 1, areas: { basics: [1, 1] } },
      valid,
    ];

    const records = parseHistory(JSON.stringify(malformed));
    expect(records).toEqual([valid]);
    expect(statsOf(records)).toEqual(
      new Map([
        ["basics", [2, 2]],
        ["scales", [2, 3]],
      ]),
    );
  });

  it("returns an empty list for invalid or non-array storage payloads", () => {
    expect(parseHistory(null)).toEqual([]);
    expect(parseHistory("{bad json")).toEqual([]);
    expect(parseHistory(JSON.stringify({ areas: {} }))).toEqual([]);
  });
});
