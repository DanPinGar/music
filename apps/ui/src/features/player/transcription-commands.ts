import type { Command } from "@/commands/registry";

/** What the transcription commands act on, read when they run. */
export interface TranscriptionUi {
  /** Whether a transcription can start: the engine is there, the video ready and idle. */
  canTranscribe(): boolean;
  transcribe(): void;
  /** The transcription queued or running, if any. */
  runningJob(): string | null;
  cancel(job: string): void;
  hasNotes(): boolean;
  togglePianoRoll(): void;
  exportMidi(): void;
  importNotesFile(): void;
}

/** Transcribing the video into notes, and what to do with them. */
export function transcriptionCommands(ui: TranscriptionUi): Command[] {
  return [
    {
      id: "notes.transcribe",
      title: "commands.transcribe",
      group: "notes",
      enabled: () => ui.canTranscribe(),
      run: () => ui.transcribe(),
    },
    {
      id: "notes.cancelTranscription",
      title: "commands.cancelTranscription",
      group: "notes",
      enabled: () => ui.runningJob() !== null,
      run: () => {
        const job = ui.runningJob();
        if (job) ui.cancel(job);
      },
    },
    {
      id: "notes.togglePianoRoll",
      title: "commands.togglePianoRoll",
      group: "notes",
      keys: ["P"],
      enabled: () => ui.hasNotes(),
      run: () => ui.togglePianoRoll(),
    },
    {
      id: "notes.exportMidi",
      title: "commands.exportMidi",
      group: "notes",
      enabled: () => ui.hasNotes(),
      run: () => ui.exportMidi(),
    },
    {
      id: "notes.importFile",
      title: "commands.importNotesFile",
      group: "notes",
      run: () => ui.importNotesFile(),
    },
  ];
}
