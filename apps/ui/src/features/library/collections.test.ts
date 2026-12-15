import { beforeEach, describe, expect, it } from "vitest";
import {
  collectionContains,
  collectionsStore,
  createCollection,
  deleteCollection,
  removeVideoFromCollections,
  renameCollection,
  toggleVideoInCollection,
} from "./collections";

describe("library collections", () => {
  beforeEach(() => {
    collectionsStore.setState([], true);
  });

  it("creates, renames, toggles videos, and deletes collections", () => {
    expect(createCollection("   ")).toBeNull();
    const jazz = createCollection("Jazz repertoire", "c1");
    expect(jazz).toEqual({ id: "c1", name: "Jazz repertoire", videoIds: [] });

    toggleVideoInCollection("c1", "v1");
    toggleVideoInCollection("c1", "v2");
    expect(collectionContains(collectionsStore.getState()[0], "v1")).toBe(true);
    expect(collectionsStore.getState()[0]?.videoIds).toEqual(["v1", "v2"]);

    toggleVideoInCollection("c1", "v1");
    expect(collectionContains(collectionsStore.getState()[0], "v1")).toBe(false);

    renameCollection("c1", "Concert set");
    expect(collectionsStore.getState()[0]?.name).toBe("Concert set");

    deleteCollection("c1");
    expect(collectionsStore.getState()).toEqual([]);
  });

  it("removes a deleted video from every collection that includes it", () => {
    createCollection("Set A", "a");
    createCollection("Set B", "b");
    toggleVideoInCollection("a", "v1");
    toggleVideoInCollection("a", "v2");
    toggleVideoInCollection("b", "v1");

    removeVideoFromCollections("v1");
    expect(collectionsStore.getState().map((item) => item.videoIds)).toEqual([["v2"], []]);
  });
});
