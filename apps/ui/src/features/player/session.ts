import { createStore, type StoreApi } from "zustand/vanilla";
import type { BeatGrid } from "./beat-grid";
import { DEFAULT_QUANTIZE, isQuantize, type PendingLaunch, type Quantize } from "./launch";
import type { Loop, SpeedTrainer } from "./loop";
import { STEP_SECONDS, validStepSeconds } from "./navigation";
import type { Trim } from "./trim";

/** What the arrow keys step by. */
export type StepUnit = "seconds" | "beat" | "bar";
export const STEP_UNITS: readonly StepUnit[] = ["seconds", "beat", "bar"];

/** How loops are practised. */
export interface Practice {
  /** Beats played before the loop start on every repetition (0: none). */
  readonly preRollBeats: number;
  /** A bar of metronome clicks before playback starts. */
  readonly countIn: boolean;
  readonly trainer: SpeedTrainer | null;
}

/** The study state of the video open in the player, shared by commands, timeline and UI. */
export interface Session {
  readonly stepUnit: StepUnit;
  /** Seconds the arrows step by in seconds. Kept with the video; new videos take the last one
   * chosen. */
  readonly stepSeconds: number;
  readonly grid: BeatGrid | null;
  readonly loop: Loop | null;
  readonly practice: Practice;
  /** The stretch of the video kept for study; `null`: all of it. */
  readonly trim: Trim | null;
  /** Times the loop has wrapped round since it was set. */
  readonly repetitions: number;
  /** A count-in is playing; playback starts when it ends. */
  readonly countingIn: boolean;
  /** Pausing goes back to where playback started, as in a DAW. Kept for every video. */
  readonly returnOnPause: boolean;
  /** What jumps to markers wait for while playing (Ableton Live's launch quantization). Kept
   * for every video. */
  readonly quantize: Quantize;
  /** A jump to a marker waiting for its beat or bar. */
  readonly launch: PendingLaunch | null;
  /** The marker clicked last: `Delete` removes it, `Ctrl+R` renames it. */
  readonly selectedMarker: string | null;
  /** The marker being renamed, and where: on the timeline or in the markers panel. */
  readonly renaming: Renaming | null;
  /** The marker playback starts from when Play is pressed (Ableton Live's song start); kept
   * with the video. */
  readonly songStart: string | null;
  /** The saved state has been applied; from then on changes are saved. */
  readonly restored: boolean;
}

export interface Renaming {
  readonly id: string;
  readonly where: "timeline" | "panel";
}

export type SessionStore = StoreApi<Session>;

const PREFERENCES_KEY = "segno.player";

export const NO_PRACTICE: Practice = { preRollBeats: 0, countIn: false, trainer: null };

export function createSession(): SessionStore {
  const preferences = loadPreferences();
  return createStore<Session>(() => ({
    stepUnit: "seconds",
    stepSeconds: preferredStepSeconds(),
    grid: null,
    loop: null,
    practice: NO_PRACTICE,
    trim: null,
    repetitions: 0,
    countingIn: false,
    returnOnPause: preferences.returnOnPause === true,
    quantize: isQuantize(preferences.quantize) ? preferences.quantize : DEFAULT_QUANTIZE,
    launch: null,
    selectedMarker: null,
    renaming: null,
    songStart: null,
    restored: false,
  }));
}

export function setReturnOnPause(session: SessionStore, value: boolean): void {
  session.setState({ returnOnPause: value });
  savePreferences({ returnOnPause: value });
}

export function setQuantize(session: SessionStore, quantize: Quantize): void {
  session.setState({ quantize });
  savePreferences({ quantize });
}

/** Sets the arrows' step in seconds (stepping by seconds from then on), for this video and as
 * the step new videos start with. */
export function setStepSeconds(session: SessionStore, seconds: number): void {
  const stepSeconds = validStepSeconds(seconds) ?? STEP_SECONDS;
  session.setState({ stepSeconds, stepUnit: "seconds" });
  savePreferences({ stepSeconds });
}

/** The step a video without its own starts with: the last one chosen. */
export function preferredStepSeconds(): number {
  return validStepSeconds(loadPreferences().stepSeconds) ?? STEP_SECONDS;
}

/** Player preferences kept for every video, in this browser. */
interface Preferences {
  readonly returnOnPause?: unknown;
  readonly stepSeconds?: unknown;
  readonly quantize?: unknown;
}

function loadPreferences(): Preferences {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? "null");
    return typeof stored === "object" && stored !== null ? stored : {};
  } catch {
    return {};
  }
}

function savePreferences(changes: Preferences): void {
  try {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ ...loadPreferences(), ...changes }));
  } catch {
    // Storage unavailable: the preference lasts for this session only.
  }
}
