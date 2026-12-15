const LAST_KEY = "segno.harmony.last";

/** The song opened most recently in the Analysis tab. */
export function lastHarmonySong(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

export function rememberHarmonySong(id: string): void {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    // Storage unavailable: the tab opens on the first song next time.
  }
}

/** Clears the remembered Analysis song if it matches `id` (e.g. when that video is deleted). */
export function forgetHarmonySong(id: string): void {
  try {
    if (localStorage.getItem(LAST_KEY) === id) localStorage.removeItem(LAST_KEY);
  } catch {
    // Storage unavailable.
  }
}
