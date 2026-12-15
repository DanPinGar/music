import type { Analysis, SuggestedSection } from "@segno/api-client";
import { describe, expect, it } from "vitest";
import {
  detectedGrid,
  labelColor,
  pendingSections,
  sectionMarker,
  suggestionKey,
} from "./analysis";
import { DEFAULT_MARKER_COLOR, MARKER_COLORS, type MarkerItem } from "./markers";

const suggested: SuggestedSection[] = [
  { start_ms: 500, end_ms: 20_500, label: "A" },
  { start_ms: 20_500, end_ms: 41_000, label: "B" },
  { start_ms: 41_000, end_ms: 60_000, label: "A" },
];

const section = (start: number, end: number): MarkerItem => ({
  id: `m${start}`,
  kind: "section",
  start,
  end,
  label: "",
  color: null,
  number: 1,
});

describe("detectedGrid", () => {
  it("turns the analysis' grid into seconds", () => {
    const analysis: Analysis = {
      job_id: null,
      grid: { beats_ms: [500, 1000, 1500], beats_per_bar: 3, downbeat: 1 },
      downbeats_ms: [1000],
      sections: [],
    };
    expect(detectedGrid(analysis)).toEqual({ beats: [0.5, 1, 1.5], beatsPerBar: 3, downbeat: 1 });
  });
});

describe("pendingSections", () => {
  it("leaves out the suggestions already marked or dismissed", () => {
    const markers = [section(20.4, 41.2), { ...section(0.5, 20.5), kind: "loop" as const }];
    const dismissed = new Set([suggestionKey(suggested[2] as SuggestedSection)]);
    expect(pendingSections(suggested, markers, dismissed)).toEqual([suggested[0]]);
  });

  it("keeps a suggestion whose section was marked with other ends", () => {
    expect(pendingSections(suggested, [section(0.5, 10)], new Set())).toHaveLength(3);
  });
});

describe("sectionMarker", () => {
  it("marks a suggestion as a section named by its letter, alike sections in one colour", () => {
    const [first, second, third] = suggested.map(sectionMarker);
    expect(first).toEqual({
      kind: "section",
      start_ms: 500,
      end_ms: 20_500,
      label: "A",
      color: labelColor("A"),
    });
    expect(third?.color).toBe(first?.color);
    expect(second?.color).not.toBe(first?.color);
    // Labels with digits or spaces produce a valid non-negative palette index (not fallback).
    expect(MARKER_COLORS).toContain(labelColor("A2"));
    expect(labelColor("A2")).not.toBe(DEFAULT_MARKER_COLOR);
  });
});
