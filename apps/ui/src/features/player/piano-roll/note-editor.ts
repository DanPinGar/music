import type { Note, Notes } from "@segno/api-client";
import { byOnset, isDoubtful } from "./edits";

/** Unsaved edits, kept so that closing the app or leaving the video loses none. */
export interface Draft {
  /** The revision the edits were made on. */
  readonly parent: number | null;
  readonly notes: readonly Note[];
}

/** Where a video's draft waits. */
export interface DraftStore {
  load(): Draft | null;
  /** `null` forgets it. */
  save(draft: Draft | null): void;
}

export type SelectMode = "replace" | "add" | "toggle";

export interface EditorState {
  /** The notes as edited, by onset then pitch. */
  readonly notes: readonly Note[];
  readonly selection: ReadonlySet<string>;
  /** Whether the piano roll edits the notes (otherwise clicks play from them). */
  readonly editing: boolean;
  /** The revision the edits were made on; null before any notes come. */
  readonly parent: number | null;
  /** A revision newer than `parent` that came while there were edits (a transcription). */
  readonly newer: number | null;
  /** Whether the notes differ from those of `parent`. */
  readonly dirty: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** How many notes are still doubtful. */
  readonly doubtful: number;
  /** Goes up with each change of the notes (not of the selection). */
  readonly version: number;
}

interface Step {
  readonly notes: readonly Note[];
  readonly selection: ReadonlySet<string>;
}

/** Undo goes this many changes back. */
const HISTORY = 200;
/** The draft is written this long after the last change, in milliseconds. */
const DRAFT_DELAY = 400;
const NOTHING: ReadonlySet<string> = new Set();

/**
 * The notes being edited: the newest revision from the API, the changes made to it with undo
 * and redo, and what is selected. The piano roll and the commands read and change it; saving
 * makes a new revision, after which `saved` makes that the base.
 */
export class NoteEditor {
  readonly #drafts: DraftStore | null;
  /** The notes of `parent`, as saved. */
  #base: readonly Note[] = [];
  /** Revision number that `#base` corresponds to. */
  #baseRevision: number | null = null;
  #undo: Step[] = [];
  #redo: Step[] = [];
  #loaded = false;
  #state: EditorState = {
    notes: [],
    selection: NOTHING,
    editing: false,
    parent: null,
    newer: null,
    dirty: false,
    canUndo: false,
    canRedo: false,
    doubtful: 0,
    version: 0,
  };
  #timer: ReturnType<typeof setTimeout> | null = null;
  readonly #listeners = new Set<() => void>();

  constructor(drafts: DraftStore | null = null) {
    this.#drafts = drafts;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getState = (): EditorState => this.#state;

  /**
   * The newest revision, from the API. Without edits, its notes are shown; edits are kept,
   * noting that a newer revision came. The first time, a draft left unsaved comes back (and
   * `true` says so).
   */
  load(notes: Notes): boolean {
    const number = notes.revision.number;
    const sorted = [...notes.notes].sort(byOnset);
    if (!this.#loaded) {
      this.#loaded = true;
      const draft = this.#drafts?.load() ?? null;
      if (draft) {
        this.#base = sorted;
        this.#baseRevision = number;
        this.#undo = [{ notes: sorted, selection: NOTHING }];
        this.#set({
          notes: [...draft.notes].sort(byOnset),
          selection: NOTHING,
          editing: true,
          parent: draft.parent,
          newer: draft.parent === number ? null : number,
        });
        return true;
      }
    } else if (number === this.#state.parent) {
      return false;
    } else if (this.#state.dirty) {
      this.#set({ newer: number });
      return false;
    }
    this.#base = sorted;
    this.#baseRevision = number;
    this.#undo = [];
    this.#redo = [];
    this.#set({ notes: sorted, selection: NOTHING, parent: number, newer: null });
    return false;
  }

  /** The edits were saved as revision `number`: they are the base now. */
  saved(number: number, notes: readonly Note[]): void {
    this.#base = notes;
    this.#baseRevision = number;
    this.#set({ parent: number, newer: null });
  }

  setEditing(editing: boolean): void {
    if (editing === this.#state.editing) return;
    this.#set({ editing, selection: NOTHING });
  }

  select(ids: Iterable<string>, mode: SelectMode = "replace"): void {
    const selection = new Set(mode === "replace" ? [] : this.#state.selection);
    for (const id of ids) {
      if (mode === "toggle" && selection.has(id)) selection.delete(id);
      else selection.add(id);
    }
    this.#set({ selection });
  }

  /** The notes after an edit, and what to select then (what was, by default). */
  apply(notes: readonly Note[], selection?: Iterable<string>): void {
    const current = this.#state;
    this.#undo.push({ notes: current.notes, selection: current.selection });
    if (this.#undo.length > HISTORY) this.#undo.shift();
    this.#redo = [];
    this.#set({ notes, selection: selection ? new Set(selection) : current.selection });
  }

  undo(): void {
    const step = this.#undo.pop();
    if (!step) return;
    this.#redo.push({ notes: this.#state.notes, selection: this.#state.selection });
    this.#set(step);
  }

  redo(): void {
    const step = this.#redo.pop();
    if (!step) return;
    this.#undo.push({ notes: this.#state.notes, selection: this.#state.selection });
    this.#set(step);
  }

  /** Back to the notes as saved (an edit too: undo brings the changes back). */
  discard(): void {
    if (this.#state.dirty) this.apply(this.#base, []);
  }

  /** Writes the draft now rather than in a moment (when leaving). */
  flush(): void {
    if (this.#timer === null) return;
    clearTimeout(this.#timer);
    this.#timer = null;
    this.#writeDraft();
  }

  #set(changes: Partial<Omit<EditorState, "dirty" | "canUndo" | "canRedo" | "version">>): void {
    const before = this.#state;
    const notes = changes.notes ?? before.notes;
    const notesChanged = notes !== before.notes;
    const dirty = notes !== this.#base;
    let parent = changes.parent === undefined ? before.parent : changes.parent;
    let newer = changes.newer === undefined ? before.newer : changes.newer;
    // Undoing or discarding back to `#base` after restoring an older draft realigns `parent`
    // with `#baseRevision` so a subsequent save doesn't hit a spurious 409 conflict.
    if (!dirty && this.#baseRevision !== null && parent !== this.#baseRevision) {
      parent = this.#baseRevision;
      if (newer === this.#baseRevision) newer = null;
    }
    let selection = changes.selection ?? before.selection;
    if (notesChanged && selection.size > 0) {
      const ids = new Set(notes.map((note) => note.id));
      const kept = [...selection].filter((id) => ids.has(id));
      if (kept.length !== selection.size) selection = new Set(kept);
    }
    this.#state = {
      ...before,
      ...changes,
      notes,
      selection,
      parent,
      newer,
      dirty,
      canUndo: this.#undo.length > 0,
      canRedo: this.#redo.length > 0,
      doubtful: notesChanged ? notes.filter(isDoubtful).length : before.doubtful,
      version: notesChanged ? before.version + 1 : before.version,
    };
    if (notesChanged || dirty !== before.dirty || parent !== before.parent) this.#scheduleDraft();
    for (const listener of this.#listeners) listener();
  }

  #scheduleDraft(): void {
    if (!this.#drafts) return;
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#writeDraft();
    }, DRAFT_DELAY);
  }

  #writeDraft(): void {
    const { dirty, parent, notes } = this.#state;
    this.#drafts?.save(dirty ? { parent, notes } : null);
  }
}

/** A video's draft in the browser's storage. */
export function localDraftStore(videoId: string): DraftStore {
  const key = `segno.notes.draft.${videoId}`;
  return {
    load() {
      try {
        const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
        if (typeof stored !== "object" || stored === null) return null;
        const { parent, notes } = stored as { parent?: unknown; notes?: unknown };
        const parentOk = parent === null || (typeof parent === "number" && parent >= 1);
        if (!parentOk || !Array.isArray(notes) || !notes.every(isNote)) return null;
        return { parent: parent as number | null, notes };
      } catch {
        return null;
      }
    },
    save(draft) {
      try {
        if (draft) localStorage.setItem(key, JSON.stringify(draft));
        else localStorage.removeItem(key);
      } catch {
        // Storage full or unavailable: the edits live until the page closes.
      }
    },
  };
}

const VALID_HANDS = new Set<unknown>(["L", "R", null]);
const VALID_SOURCES = new Set<unknown>(["vision", "audio", "user"]);

function isNote(value: unknown): value is Note {
  if (typeof value !== "object" || value === null) return false;
  const note = value as Record<string, unknown>;
  return (
    typeof note.id === "string" &&
    typeof note.pitch === "number" &&
    Number.isInteger(note.pitch) &&
    note.pitch >= 0 &&
    note.pitch <= 127 &&
    typeof note.onset === "number" &&
    Number.isFinite(note.onset) &&
    note.onset >= 0 &&
    typeof note.offset === "number" &&
    Number.isFinite(note.offset) &&
    note.offset >= note.onset &&
    typeof note.confidence === "number" &&
    Number.isFinite(note.confidence) &&
    (note.hand === undefined || VALID_HANDS.has(note.hand)) &&
    (note.velocity === null ||
      note.velocity === undefined ||
      (typeof note.velocity === "number" &&
        Number.isFinite(note.velocity) &&
        note.velocity >= 0 &&
        note.velocity <= 127)) &&
    (note.track === null ||
      note.track === undefined ||
      (typeof note.track === "number" && Number.isInteger(note.track))) &&
    Array.isArray(note.sources) &&
    note.sources.every((source) => typeof source === "string" && VALID_SOURCES.has(source))
  );
}
