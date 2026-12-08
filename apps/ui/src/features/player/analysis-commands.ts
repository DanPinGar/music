import type { Command } from "@/commands/registry";

/** What the analysis commands act on, read when they run. */
export interface AnalysisUi {
  /** Whether an analysis can start: the engine is there, the video ready and not analyzing. */
  canAnalyze(): boolean;
  analyze(): void;
  /** The analysis queued or running, if any. */
  runningJob(): string | null;
  cancel(job: string): void;
  /** Whether there is a detected grid to use. */
  hasDetectedGrid(): boolean;
  applyDetectedGrid(): void;
  /** How many suggested sections are neither marked nor dismissed. */
  pendingSections(): number;
  acceptSuggestedSections(): void;
}

/** Finding the beats, bars and sections in the video's sound, and using them. */
export function analysisCommands(ui: AnalysisUi): Command[] {
  return [
    {
      id: "analysis.detect",
      title: "commands.detectBeats",
      group: "navigation",
      enabled: () => ui.canAnalyze(),
      run: () => ui.analyze(),
    },
    {
      id: "analysis.cancel",
      title: "commands.cancelAnalysis",
      group: "navigation",
      enabled: () => ui.runningJob() !== null,
      run: () => {
        const job = ui.runningJob();
        if (job) ui.cancel(job);
      },
    },
    {
      id: "grid.applyDetected",
      title: "commands.applyDetectedGrid",
      group: "navigation",
      enabled: () => ui.hasDetectedGrid(),
      run: () => ui.applyDetectedGrid(),
    },
    {
      id: "markers.acceptSuggested",
      title: "commands.acceptSuggestedSections",
      group: "markers",
      enabled: () => ui.pendingSections() > 0,
      run: () => ui.acceptSuggestedSections(),
    },
  ];
}
