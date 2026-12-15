import type { Analysis, NewMarker, SuggestedSection } from "@segno/api-client";
import type { BeatGrid } from "./beat-grid";
import { DEFAULT_MARKER_COLOR, MARKER_COLORS, type MarkerItem } from "./markers";

/** A section marked within this of a suggestion's start and end counts as that suggestion. */
const SAME_SECTION = 0.5;

/** The beats the analysis heard, as a grid for the player (in seconds). */
export function detectedGrid(analysis: Analysis): BeatGrid {
  return {
    beats: analysis.grid.beats_ms.map((time) => time / 1000),
    beatsPerBar: analysis.grid.beats_per_bar,
    downbeat: analysis.grid.downbeat,
  };
}

/** A suggested section's key: dismissing it hides it until the next analysis. */
export function suggestionKey(section: SuggestedSection): string {
  return `${section.start_ms}-${section.end_ms}-${section.label}`;
}

/** The suggested sections not yet marked (as a section starting and ending there) nor dismissed. */
export function pendingSections(
  suggested: readonly SuggestedSection[],
  markers: readonly MarkerItem[],
  dismissed: ReadonlySet<string>,
): SuggestedSection[] {
  const sections = markers.filter((marker) => marker.kind === "section");
  return suggested.filter((section) => {
    if (dismissed.has(suggestionKey(section))) return false;
    const start = section.start_ms / 1000;
    const end = section.end_ms / 1000;
    return !sections.some(
      (marker) =>
        Math.abs(marker.start - start) <= SAME_SECTION &&
        marker.end !== null &&
        Math.abs(marker.end - end) <= SAME_SECTION,
    );
  });
}

/** The colour of a section labelled `label`: sections that sound alike share it. */
export function labelColor(label: string): string {
  const index = [...label].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 65, 0);
  const count = MARKER_COLORS.length;
  return MARKER_COLORS[((index % count) + count) % count] ?? DEFAULT_MARKER_COLOR;
}

/** The section marker that accepts a suggestion. */
export function sectionMarker(section: SuggestedSection): NewMarker {
  return {
    kind: "section",
    start_ms: section.start_ms,
    end_ms: section.end_ms,
    label: section.label,
    color: labelColor(section.label),
  };
}
