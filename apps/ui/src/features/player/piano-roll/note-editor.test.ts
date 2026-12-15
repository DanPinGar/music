import type { Note, Notes } from "@segno/api-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteNotes, moveNotes } from "./edits";
import { type Draft, type DraftStore, localDraftStore, NoteEditor } from "./note-editor";

function note(id: string, pitch: number, onset: number, confidence = 0.95): Note {
  return {
    id,
    pitch,
    onset,
    offset: onset + 0.5,
    velocity: null,
    hand: "R",
    track: 0,
    confidence,
    sources: ["vision"],
  };
}

function revision(number: number, notes: Note[]): Notes {
  return {
    revision: {
      id: `r${number}`,
      number,
      author: "auto",
      producer: "segno-engine 0.1.0",
      created_at: "2026-12-07T10:00:00Z",
    },
    keys: null,
    notes,
  };
}

/** A draft store in memory. */
function memory(initial: Draft | null = null): DraftStore & { draft: Draft | null } {
  const store = {
    draft: initial,
    load: () => store.draft,
    save: (draft: Draft | null) => {
      store.draft = draft;
    },
  };
  return store;
}

const first = revision(1, [note("n_0001", 60, 0), note("n_0002", 64, 1, 0.4)]);
const all = (editor: NoteEditor) => editor.getState().selection;

describe("the note editor", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows the newest notes and counts the doubtful ones", () => {
    const editor = new NoteEditor();
    expect(editor.load(first)).toBe(false);
    const state = editor.getState();
    expect(state.notes.map((n) => n.id)).toEqual(["n_0001", "n_0002"]);
    expect(state).toMatchObject({ parent: 1, dirty: false, doubtful: 1, canUndo: false });
  });

  it("undoes and redoes edits, with what was selected", () => {
    const editor = new NoteEditor();
    editor.load(first);
    editor.select(["n_0002"]);
    const { notes, selection } = editor.getState();
    editor.apply(deleteNotes(notes, selection), []);
    expect(editor.getState()).toMatchObject({ dirty: true, canUndo: true, canRedo: false });
    expect(editor.getState().notes).toHaveLength(1);

    editor.undo();
    expect(editor.getState().notes).toHaveLength(2);
    expect([...all(editor)]).toEqual(["n_0002"]);
    expect(editor.getState()).toMatchObject({ dirty: false, canRedo: true });
    editor.redo();
    expect(editor.getState()).toMatchObject({ dirty: true, canRedo: false });
    expect(all(editor).size).toBe(0);
  });

  it("selects, adds to and toggles the selection, dropping notes that go", () => {
    const editor = new NoteEditor();
    editor.load(first);
    editor.select(["n_0001"]);
    editor.select(["n_0002"], "add");
    expect(all(editor).size).toBe(2);
    editor.select(["n_0001"], "toggle");
    expect([...all(editor)]).toEqual(["n_0002"]);
    editor.apply(deleteNotes(editor.getState().notes, new Set(["n_0002"])));
    expect(all(editor).size).toBe(0);
  });

  it("keeps edits when a newer revision comes, and takes it when there are none", () => {
    const editor = new NoteEditor();
    editor.load(first);
    const { notes } = editor.getState();
    editor.apply(moveNotes(notes, new Set(["n_0001"]), 0, 1));
    editor.load(revision(2, [note("n_0001", 50, 0)]));
    expect(editor.getState()).toMatchObject({ parent: 1, newer: 2, dirty: true });

    editor.discard();
    expect(editor.getState().dirty).toBe(false);
    editor.load(revision(3, [note("n_0001", 50, 0)]));
    expect(editor.getState()).toMatchObject({ parent: 3, newer: null, canUndo: false });
    expect(editor.getState().notes[0]?.pitch).toBe(50);
  });

  it("makes the saved edits the base", () => {
    const editor = new NoteEditor();
    editor.load(first);
    const edited = deleteNotes(editor.getState().notes, new Set(["n_0001"]));
    editor.apply(edited);
    editor.saved(2, edited);
    expect(editor.getState()).toMatchObject({ parent: 2, dirty: false, canUndo: true });
    // The saved revision coming back from the API changes nothing.
    editor.load(revision(2, edited));
    expect(editor.getState().notes).toBe(edited);
    editor.undo();
    expect(editor.getState().dirty).toBe(true);
  });

  it("keeps a draft of unsaved edits and brings it back", () => {
    const drafts = memory();
    const editor = new NoteEditor(drafts);
    editor.load(first);
    editor.apply(deleteNotes(editor.getState().notes, new Set(["n_0001"])));
    expect(drafts.draft).toBeNull();
    vi.runAllTimers();
    expect(drafts.draft?.parent).toBe(1);
    expect(drafts.draft?.notes.map((n) => n.id)).toEqual(["n_0002"]);

    const again = new NoteEditor(drafts);
    expect(again.load(first)).toBe(true);
    expect(again.getState()).toMatchObject({ editing: true, dirty: true, canUndo: true });
    again.undo();
    expect(again.getState().notes).toHaveLength(2);
    again.flush();
    vi.runAllTimers();
    expect(drafts.draft).toBeNull();
  });

  it("stores drafts in the browser, ignoring what it cannot read", () => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    });
    const store = localDraftStore("video-1");
    store.save({ parent: 3, notes: [note("n_0001", 60, 0)] });
    expect(localDraftStore("video-1").load()?.parent).toBe(3);
    expect(localDraftStore("video-2").load()).toBeNull();
    localStorage.setItem("segno.notes.draft.video-1", '{"parent": 3, "notes": [{"id": 1}]}');
    expect(store.load()).toBeNull();
    // Rejects malformed hand, velocity, sources, or non-finite numbers.
    localStorage.setItem(
      "segno.notes.draft.video-1",
      JSON.stringify({
        parent: 3,
        notes: [{ ...note("n_0001", 60, 0), hand: "X" }],
      }),
    );
    expect(store.load()).toBeNull();
    localStorage.setItem(
      "segno.notes.draft.video-1",
      JSON.stringify({
        parent: 3,
        notes: [{ ...note("n_0001", 60, 0), sources: ["unknown"] }],
      }),
    );
    expect(store.load()).toBeNull();
    store.save(null);
    expect(localStorage.getItem("segno.notes.draft.video-1")).toBeNull();
  });

  it("syncs parent to the latest revision when undoing an older draft back to base", () => {
    const drafts = memory({ parent: 1, notes: [note("n_0001", 60, 0)] });
    const editor = new NoteEditor(drafts);
    const rev2 = revision(2, [note("n_0001", 62, 0), note("n_0002", 65, 1)]);
    expect(editor.load(rev2)).toBe(true);
    expect(editor.getState()).toMatchObject({ parent: 1, newer: 2, dirty: true });

    editor.undo();
    expect(editor.getState()).toMatchObject({ parent: 2, newer: null, dirty: false });
  });
});
