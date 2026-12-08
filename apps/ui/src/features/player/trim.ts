/**
 * The trim: the stretch of a video kept for study, cutting off an intro or an ending. The file
 * stays whole; playback, jumps and the timeline keep to the stretch, and it is saved with the
 * video.
 */
export interface Trim {
  readonly start: number;
  readonly end: number;
}

/** The part of the video that plays: its trim, or all of it. */
export interface Bounds {
  readonly start: number;
  readonly end: number;
}

/** The shortest trimmed video, in seconds. */
export const MIN_TRIM = 1;
/** Edges this close to the video's own count as no trim there. */
const NO_CUT = 0.001;

/** What plays of a video `duration` seconds long. */
export function playable(trim: Trim | null, duration: number): Bounds {
  const end = duration > 0 ? duration : Number.POSITIVE_INFINITY;
  if (!trim) return { start: 0, end };
  const start = Math.min(Math.max(trim.start, 0), Math.max(0, end - MIN_TRIM));
  return { start, end: Math.max(start, Math.min(trim.end, end)) };
}

/**
 * The trim with its start at `time` (its end kept, at least `MIN_TRIM` later), or `null` when
 * that keeps the whole video.
 */
export function trimStart(trim: Trim | null, time: number, duration: number): Trim | null {
  const { end } = playable(trim, duration);
  return normalized({ start: Math.max(0, Math.min(time, end - MIN_TRIM)), end }, duration);
}

/** The trim with its end at `time` (its start kept, at least `MIN_TRIM` earlier). */
export function trimEnd(trim: Trim | null, time: number, duration: number): Trim | null {
  const { start } = playable(trim, duration);
  const limit = duration > 0 ? duration : Number.POSITIVE_INFINITY;
  return normalized({ start, end: Math.min(Math.max(time, start + MIN_TRIM), limit) }, duration);
}

/** `null` for a trim that keeps the whole video. */
function normalized(trim: Trim, duration: number): Trim | null {
  const whole = trim.start <= NO_CUT && duration > 0 && trim.end >= duration - NO_CUT;
  return whole ? null : trim;
}

/** Where the clock reads 0:00: the trim's start. Every time shown counts from it. */
export function clockOrigin(trim: Trim | null): number {
  return trim?.start ?? 0;
}
