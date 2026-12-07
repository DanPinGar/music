import type { Note } from "@segno/api-client";
import { dialogOpen } from "@/commands/commands-context";
import type { Command } from "@/commands/registry";
import {
  confirmNotes,
  deleteNotes,
  mergeNotes,
  moveNotes,
  nextDoubtful,
  nextHand,
  setHand,
  sharedValue,
  splitNotes,
} from "./edits";
import type { NoteEditor } from "./note-editor";

/** What the note editor's commands act on, read when they run. */
export interface NoteEditorUi {
  readonly editor: NoteEditor;
  hasNotes(): boolean;
  /** Starts or stops editing, showing the piano roll to edit in. */
  toggleEditing(): void;
  save(): void;
  /** The playhead, in seconds. */
  time(): number;
  /** Shows a note: the playhead at its start. */
  goTo(note: Note): void;
}

/** Correcting the notes on the piano roll. */
export function noteEditorCommands(ui: NoteEditorUi): Command[] {
  const { editor } = ui;
  const state = () => editor.getState();
  const editing = () => state().editing;
  const selected = () => editing() && state().selection.size > 0;
  const doubtfulStep = (forward: boolean) => {
    const { notes, selection } = state();
    const [only] = selection.size === 1 ? selection : [];
    const from = notes.find((note) => note.id === only) ?? ui.time() - 0.001;
    const note = nextDoubtful(notes, from, forward);
    if (!note) return;
    editor.select([note.id]);
    ui.goTo(note);
  };
  const transpose = (semitones: number) => {
    const { notes, selection } = state();
    editor.apply(moveNotes(notes, selection, 0, semitones));
  };
  return [
    {
      id: "notes.edit",
      title: "commands.editNotes",
      group: "notes",
      keys: ["E"],
      enabled: () => ui.hasNotes(),
      run: () => ui.toggleEditing(),
    },
    {
      id: "notes.save",
      title: "commands.saveNotes",
      group: "notes",
      keys: ["Ctrl+S"],
      // While editing it also keeps Ctrl+S from the webview (which would save the page).
      enabled: () => state().dirty || editing(),
      run: () => {
        if (state().dirty) ui.save();
      },
    },
    {
      id: "notes.undo",
      title: "commands.undoNotes",
      group: "notes",
      keys: ["Ctrl+Z"],
      enabled: () => editing() && state().canUndo,
      run: () => editor.undo(),
    },
    {
      id: "notes.redo",
      title: "commands.redoNotes",
      group: "notes",
      keys: ["Ctrl+Shift+Z", "Ctrl+Y"],
      enabled: () => editing() && state().canRedo,
      run: () => editor.redo(),
    },
    {
      id: "notes.selectAll",
      title: "commands.selectAllNotes",
      group: "notes",
      keys: ["Ctrl+A"],
      enabled: editing,
      run: () => editor.select(state().notes.map((note) => note.id)),
    },
    {
      id: "notes.deselect",
      title: "commands.deselectNotes",
      group: "notes",
      keys: ["Escape"],
      // Escape closes dialogs first.
      enabled: () => selected() && !dialogOpen(),
      run: () => editor.select([]),
    },
    {
      id: "notes.delete",
      title: "commands.deleteNotes",
      group: "notes",
      keys: ["Delete"],
      enabled: selected,
      run: () => {
        const { notes, selection } = state();
        editor.apply(deleteNotes(notes, selection), []);
      },
    },
    {
      id: "notes.cycleHand",
      title: "commands.cycleHand",
      group: "notes",
      keys: ["H"],
      enabled: selected,
      run: () => {
        const { notes, selection } = state();
        const hand = sharedValue(notes, selection, "hand");
        editor.apply(setHand(notes, selection, hand === undefined ? "L" : nextHand(hand)));
      },
    },
    {
      id: "notes.transposeUp",
      title: "commands.transposeUp",
      group: "notes",
      keys: ["Shift+ArrowUp"],
      enabled: selected,
      run: () => transpose(1),
    },
    {
      id: "notes.transposeDown",
      title: "commands.transposeDown",
      group: "notes",
      keys: ["Shift+ArrowDown"],
      enabled: selected,
      run: () => transpose(-1),
    },
    {
      id: "notes.split",
      title: "commands.splitNotes",
      group: "notes",
      keys: ["X"],
      enabled: editing,
      run: () => {
        const { notes, selection } = state();
        const time = ui.time();
        // The notes selected, or else those sounding at the playhead.
        const ids =
          selection.size > 0
            ? selection
            : new Set(
                notes
                  .filter((note) => note.onset <= time && time < note.offset)
                  .map((note) => note.id),
              );
        const { notes: split, created } = splitNotes(notes, ids, time);
        if (created.length > 0) editor.apply(split, [...ids, ...created]);
      },
    },
    {
      id: "notes.merge",
      title: "commands.mergeNotes",
      group: "notes",
      keys: ["Ctrl+J"],
      enabled: () => selected() && state().selection.size > 1,
      run: () => {
        const { notes, selection } = state();
        const { notes: merged, kept } = mergeNotes(notes, selection);
        if (kept.length > 0) editor.apply(merged, kept);
      },
    },
    {
      id: "notes.confirm",
      title: "commands.confirmNotes",
      group: "notes",
      keys: ["V"],
      enabled: selected,
      run: () => {
        const { notes, selection } = state();
        editor.apply(confirmNotes(notes, selection));
      },
    },
    {
      id: "notes.nextDoubtful",
      title: "commands.nextDoubtful",
      group: "notes",
      keys: ["N"],
      enabled: () => editing() && state().doubtful > 0,
      run: () => doubtfulStep(true),
    },
    {
      id: "notes.previousDoubtful",
      title: "commands.previousDoubtful",
      group: "notes",
      keys: ["Shift+N"],
      enabled: () => editing() && state().doubtful > 0,
      run: () => doubtfulStep(false),
    },
    {
      id: "notes.discard",
      title: "commands.discardNotes",
      group: "notes",
      enabled: () => state().dirty,
      run: () => editor.discard(),
    },
  ];
}
