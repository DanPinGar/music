import type { Note } from "@segno/api-client";
import { describe, expect, it, vi } from "vitest";
import { CommandRegistry } from "@/commands/registry";
import { NoteEditor } from "./note-editor";
import { noteEditorCommands } from "./note-editor-commands";

function note(id: string, pitch: number, onset: number, offset: number, confidence = 0.95): Note {
  return {
    id,
    pitch,
    onset,
    offset,
    velocity: null,
    hand: "R",
    track: 0,
    confidence,
    sources: ["vision"],
  };
}

function setUp(time = 0) {
  const editor = new NoteEditor();
  editor.load({
    revision: {
      id: "r1",
      number: 1,
      author: "auto",
      producer: "segno-engine 0.1.0",
      created_at: "2026-12-07T10:00:00Z",
    },
    keys: null,
    notes: [
      note("n_0001", 60, 0, 1),
      note("n_0002", 64, 0.5, 1.5, 0.3),
      note("n_0003", 60, 1, 2),
      note("n_0004", 67, 2, 3, 0.6),
    ],
  });
  const goTo = vi.fn();
  const save = vi.fn();
  const registry = new CommandRegistry();
  registry.registerAll(
    noteEditorCommands({
      editor,
      hasNotes: () => true,
      toggleEditing: () => editor.setEditing(!editor.getState().editing),
      save,
      time: () => time,
      goTo,
    }),
  );
  const ids = () => editor.getState().notes.map((n) => n.id);
  return { editor, registry, goTo, save, ids };
}

describe("note editor commands", () => {
  it("only edit in the editor", () => {
    const { editor, registry } = setUp();
    expect(registry.execute("notes.selectAll")).toBe(false);
    expect(registry.findByBinding("E")?.id).toBe("notes.edit");
    registry.execute("notes.edit");
    expect(editor.getState().editing).toBe(true);
    registry.execute("notes.selectAll");
    expect(editor.getState().selection.size).toBe(4);
  });

  it("walk the doubtful notes, and confirm them", () => {
    const { editor, registry, goTo } = setUp(0.2);
    registry.execute("notes.edit");
    registry.execute("notes.nextDoubtful");
    expect([...editor.getState().selection]).toEqual(["n_0002"]);
    expect(goTo).toHaveBeenLastCalledWith(expect.objectContaining({ id: "n_0002" }));
    registry.execute("notes.nextDoubtful");
    expect([...editor.getState().selection]).toEqual(["n_0004"]);
    registry.execute("notes.confirm");
    registry.execute("notes.previousDoubtful");
    expect([...editor.getState().selection]).toEqual(["n_0002"]);
    expect(editor.getState().doubtful).toBe(1);
  });

  it("split what sounds at the playhead, and merge it back", () => {
    const { editor, registry, ids } = setUp(0.75);
    registry.execute("notes.edit");
    registry.execute("notes.split");
    expect(ids()).toEqual(["n_0001", "n_0002", "n_0005", "n_0006", "n_0003", "n_0004"]);
    editor.select(["n_0001", "n_0005"]);
    registry.execute("notes.merge");
    expect(ids()).toEqual(["n_0001", "n_0002", "n_0006", "n_0003", "n_0004"]);
    registry.execute("notes.undo");
    registry.execute("notes.undo");
    expect(ids()).toEqual(["n_0001", "n_0002", "n_0003", "n_0004"]);
    expect(editor.getState().dirty).toBe(false);
  });

  it("change hands, move and delete the selection, then save", () => {
    const { editor, registry, save, ids } = setUp();
    registry.execute("notes.edit");
    editor.select(["n_0001", "n_0003"]);
    registry.execute("notes.cycleHand");
    expect(
      editor
        .getState()
        .notes.filter((n) => n.hand === null)
        .map((n) => n.id),
    ).toEqual(["n_0001", "n_0003"]);
    registry.execute("notes.transposeUp");
    expect(editor.getState().notes.find((n) => n.id === "n_0003")?.pitch).toBe(61);
    registry.execute("notes.delete");
    expect(ids()).toEqual(["n_0002", "n_0004"]);
    expect(registry.findByBinding("Ctrl+S")?.id).toBe("notes.save");
    registry.execute("notes.save");
    expect(save).toHaveBeenCalledOnce();
  });
});
