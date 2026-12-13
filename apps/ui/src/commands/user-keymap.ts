import { normalizeBinding } from "./keymap";

export type KeymapOverrides = Readonly<Record<string, readonly string[]>>;

const STORAGE_KEY = "segno.keymap.overrides";

/** Loads saved user keyboard overrides from `localStorage`, ignoring malformed entries. */
export function loadKeymapOverrides(): Record<string, readonly string[]> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const valid: Record<string, readonly string[]> = {};
    for (const [id, value] of Object.entries(raw)) {
      if (!Array.isArray(value)) continue;
      const normalized: string[] = [];
      for (const item of value) {
        if (typeof item !== "string") continue;
        try {
          normalized.push(normalizeBinding(item));
        } catch {
          // Drop invalid bindings instead of breaking startup.
        }
      }
      valid[id] = normalized;
    }
    return valid;
  } catch {
    return {};
  }
}

export function saveKeymapOverrides(overrides: KeymapOverrides): void {
  try {
    if (Object.keys(overrides).length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // Storage unavailable: overrides last until the app closes.
  }
}
