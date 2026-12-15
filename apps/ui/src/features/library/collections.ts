import { createStore } from "zustand/vanilla";

export interface Collection {
  readonly id: string;
  readonly name: string;
  readonly videoIds: readonly string[];
}

const STORAGE_KEY = "segno.library.collections";

function readCollections(): Collection[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (item): item is Collection =>
        typeof item === "object" &&
        item !== null &&
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        Array.isArray(item.videoIds) &&
        item.videoIds.every((id: unknown) => typeof id === "string"),
    );
  } catch {
    return [];
  }
}

function writeCollections(items: readonly Collection[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Storage unavailable: collections persist for this session only.
  }
}

export const collectionsStore = createStore<readonly Collection[]>(() => readCollections());

function commit(items: readonly Collection[]): void {
  collectionsStore.setState(items, true);
  writeCollections(items);
}

/** Creates a new named collection and returns it (returns `null` for blank names). */
export function createCollection(name: string, id?: string): Collection | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const item: Collection = {
    id:
      id ??
      (typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `col_${Date.now()}`),
    name: trimmed,
    videoIds: [],
  };
  commit([...collectionsStore.getState(), item]);
  return item;
}

export function renameCollection(id: string, name: string): void {
  const trimmed = name.trim();
  if (!trimmed) return;
  commit(
    collectionsStore.getState().map((item) => (item.id === id ? { ...item, name: trimmed } : item)),
  );
}

export function deleteCollection(id: string): void {
  commit(collectionsStore.getState().filter((item) => item.id !== id));
}

export function toggleVideoInCollection(collectionId: string, videoId: string): void {
  commit(
    collectionsStore.getState().map((item) => {
      if (item.id !== collectionId) return item;
      const has = item.videoIds.includes(videoId);
      const videoIds = has
        ? item.videoIds.filter((id) => id !== videoId)
        : [...item.videoIds, videoId];
      return { ...item, videoIds };
    }),
  );
}

/** Removes a deleted video from every collection that references it. */
export function removeVideoFromCollections(videoId: string): void {
  const current = collectionsStore.getState();
  let changed = false;
  const next = current.map((item) => {
    if (!item.videoIds.includes(videoId)) return item;
    changed = true;
    return { ...item, videoIds: item.videoIds.filter((id) => id !== videoId) };
  });
  if (changed) commit(next);
}

export function collectionContains(collection: Collection | undefined, videoId: string): boolean {
  return collection ? collection.videoIds.includes(videoId) : false;
}
