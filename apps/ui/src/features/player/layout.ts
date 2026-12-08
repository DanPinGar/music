import { createStore, type StoreApi } from "zustand/vanilla";

/**
 * The bars around the video in the player, each shown or hidden to give the video more room:
 * the app's bar, the video's header, the timeline, the transport bar and the status bar. Kept
 * in this browser for every video.
 */
export const BARS = ["appBar", "header", "timeline", "transport", "statusBar"] as const;
export type Bar = (typeof BARS)[number];

export type Bars = Readonly<Record<Bar, boolean>>;

export interface LayoutState {
  readonly shown: Bars;
  /** The bars shown before all were hidden, to bring them back. */
  readonly before: Bars | null;
}

export type LayoutStore = StoreApi<LayoutState>;

const STORAGE_KEY = "segno.player.layout";
const ALL: Bars = { appBar: true, header: true, timeline: true, transport: true, statusBar: true };
const NONE: Bars = {
  appBar: false,
  header: false,
  timeline: false,
  transport: false,
  statusBar: false,
};

export function createLayoutStore(storage: Storage | null = safeStorage()): LayoutStore {
  const store = createStore<LayoutState>(() => load(storage));
  store.subscribe((state) => save(storage, state));
  return store;
}

export function toggleBar(store: LayoutStore, bar: Bar): void {
  store.setState((state) => ({
    shown: { ...state.shown, [bar]: !state.shown[bar] },
    before: null,
  }));
}

/** Whether any bar is shown. */
export function anyShown(bars: Bars): boolean {
  return BARS.some((bar) => bars[bar]);
}

/** Hides every bar, leaving only the video, or brings back those hidden that way. */
export function toggleAllBars(store: LayoutStore): void {
  store.setState((state) =>
    anyShown(state.shown)
      ? { shown: NONE, before: state.shown }
      : { shown: state.before && anyShown(state.before) ? state.before : ALL, before: null },
  );
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function load(storage: Storage | null): LayoutState {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null");
    if (typeof stored !== "object" || stored === null) return { shown: ALL, before: null };
    return {
      shown: bars("shown" in stored ? stored.shown : null) ?? ALL,
      before: bars("before" in stored ? stored.before : null),
    };
  } catch {
    return { shown: ALL, before: null };
  }
}

function bars(value: unknown): Bars | null {
  if (typeof value !== "object" || value === null) return null;
  const read = value as Record<string, unknown>;
  return Object.fromEntries(BARS.map((bar) => [bar, read[bar] !== false])) as Record<Bar, boolean>;
}

function save(storage: Storage | null, state: LayoutState): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage unavailable: the layout lasts for this session only.
  }
}

/** The player's layout, kept in this browser. */
export const layoutStore: LayoutStore = createLayoutStore();
