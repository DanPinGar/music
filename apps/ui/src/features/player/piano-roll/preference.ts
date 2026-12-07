const KEY = "segno.player.pianoRoll";

/** Whether the piano roll shows under the video when there are notes: yes, unless hidden. */
export function loadPianoRoll(): boolean {
  try {
    return localStorage.getItem(KEY) !== "hidden";
  } catch {
    return true;
  }
}

export function savePianoRoll(open: boolean): void {
  try {
    localStorage.setItem(KEY, open ? "shown" : "hidden");
  } catch {
    // Storage unavailable: it shows again next time.
  }
}

const HEIGHT_KEY = "segno.player.pianoRollHeight";
export const MIN_HEIGHT = 96;
export const DEFAULT_HEIGHT = 240;

/** The piano roll's height in CSS pixels, as the user last left it. */
export function loadPianoRollHeight(): number {
  try {
    const stored = Number(localStorage.getItem(HEIGHT_KEY));
    return Number.isFinite(stored) && stored >= MIN_HEIGHT ? stored : DEFAULT_HEIGHT;
  } catch {
    return DEFAULT_HEIGHT;
  }
}

export function savePianoRollHeight(height: number): void {
  try {
    localStorage.setItem(HEIGHT_KEY, String(Math.round(height)));
  } catch {
    // Storage unavailable: it opens at the default height next time.
  }
}
