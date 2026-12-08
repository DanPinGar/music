import { describe, expect, it } from "vitest";
import { createLayoutStore, toggleAllBars, toggleBar } from "./layout";

class MemoryStorage {
  readonly items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  clear() {
    this.items.clear();
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  key() {
    return null;
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
}

describe("the player's layout", () => {
  it("shows every bar at first, hides each on its own and is kept", () => {
    const storage = new MemoryStorage();
    const store = createLayoutStore(storage);
    expect(Object.values(store.getState().shown).every(Boolean)).toBe(true);
    toggleBar(store, "timeline");
    toggleBar(store, "statusBar");
    expect(createLayoutStore(storage).getState().shown).toEqual({
      appBar: true,
      header: true,
      timeline: false,
      transport: true,
      statusBar: false,
    });
  });

  it("leaves only the video, then brings back the bars that were shown", () => {
    const store = createLayoutStore(new MemoryStorage());
    toggleBar(store, "appBar");
    const before = store.getState().shown;
    toggleAllBars(store);
    expect(Object.values(store.getState().shown).some(Boolean)).toBe(false);
    toggleAllBars(store);
    expect(store.getState().shown).toEqual(before);
  });

  it("shows them all when every one was hidden by hand", () => {
    const store = createLayoutStore(new MemoryStorage());
    for (const bar of ["appBar", "header", "timeline", "transport", "statusBar"] as const) {
      toggleBar(store, bar);
    }
    toggleAllBars(store);
    expect(Object.values(store.getState().shown).every(Boolean)).toBe(true);
  });
});
