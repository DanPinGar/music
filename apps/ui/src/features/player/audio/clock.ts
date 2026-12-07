import type { Note } from "@segno/api-client";
import type { NoteIndex } from "../notes";

/**
 * Where the media was at one audio-context time, and how fast it plays: maps the video's
 * clock onto the audio context's, to schedule sounds ahead on the video's beat.
 */
export interface ClockAnchor {
  /** Media time, in seconds. */
  readonly media: number;
  /** Audio-context time at the same moment. */
  readonly audio: number;
  /** Media seconds per audio second (the playback rate). */
  readonly rate: number;
}

/** When the media reaches `media`, in audio-context time. */
export function audioTimeOf(anchor: ClockAnchor, media: number): number {
  return anchor.audio + (media - anchor.media) / anchor.rate;
}

/** Where the media is at audio-context time `audio`. */
export function mediaTimeOf(anchor: ClockAnchor, audio: number): number {
  return anchor.media + (audio - anchor.audio) * anchor.rate;
}

/**
 * Whether the anchor still says where the media is: same rate, and its prediction within
 * `tolerance` seconds of where the media says it is. Small differences are the jitter of
 * reading the video's clock; following them would make notes uneven.
 */
export function holds(
  anchor: ClockAnchor,
  media: number,
  audio: number,
  rate: number,
  tolerance: number,
): boolean {
  return anchor.rate === rate && Math.abs(mediaTimeOf(anchor, audio) - media) <= tolerance;
}

/** The notes that start from `from` (included) to `until` (excluded). */
export function notesStarting(index: NoteIndex, from: number, until: number): Note[] {
  return index.between(from, until).filter((note) => note.onset >= from && note.onset < until);
}
