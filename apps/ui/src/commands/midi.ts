import { createStore, type StoreApi } from "zustand/vanilla";

/**
 * MIDI learn: any key, pedal or button of a MIDI keyboard runs a command, like a shortcut.
 *
 * A MIDI trigger is written as a string: "note:21" (a key struck, here the lowest A),
 * "cc:67" (a pedal or controller pushed past half way, here the soft pedal) or "program:3"
 * (a program change, as foot switches send). The channel does not matter.
 */
export type MidiTrigger = string;

/**
 * Whether the app listens to MIDI: off (nothing bound), connecting to the core, ready (and to
 * which inputs) or lost (the core is reached again shortly).
 */
export type MidiAccess = "off" | "connecting" | "ready" | "lost";

export interface MidiState {
  /** Each trigger and the command it runs. */
  readonly bindings: Readonly<Record<MidiTrigger, string>>;
  /** The command waiting for a MIDI message to be bound to, while learning. */
  readonly learning: string | null;
  readonly access: MidiAccess;
  /** Names of the MIDI inputs connected. */
  readonly inputs: readonly string[];
}

export type MidiStore = StoreApi<MidiState>;

const STORAGE_KEY = "segno.midi";
const NOTE_ON = 0x90;
const CONTROL_CHANGE = 0xb0;
const PROGRAM_CHANGE = 0xc0;
/** Controllers from here up are channel mode messages (all notes off…), not pedals. */
const CHANNEL_MODE = 120;
/** A controller counts as pressed from this value: pedals send 0 up and 127 down. */
const PRESSED = 64;
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const TRIGGER = /^(note|cc|program):(12[0-7]|1[01]\d|[1-9]?\d)$/;

/**
 * Turns MIDI messages into triggers: a key struck (not let go), a controller crossing half way
 * upwards (a pedal pressed, not held or released) and a program change.
 */
export class MidiDecoder {
  readonly #controllers = new Map<number, number>();

  decode(data: ArrayLike<number> | null | undefined): MidiTrigger | null {
    if (!data || data.length < 2) return null;
    const status = (data[0] ?? 0) & 0xf0;
    const number = data[1] ?? 0;
    const value = data[2] ?? 0;
    if (number < 0 || number > 127) return null;
    if (status === NOTE_ON && data.length >= 3 && value > 0) return `note:${number}`;
    if (status === PROGRAM_CHANGE) return `program:${number}`;
    if (status === CONTROL_CHANGE && data.length >= 3 && number < CHANNEL_MODE) {
      const previous = this.#controllers.get(number) ?? 0;
      this.#controllers.set(number, value);
      return value >= PRESSED && previous < PRESSED ? `cc:${number}` : null;
    }
    return null;
  }
}

/** How a trigger is shown: "A0", "CC 67", "PC 4" (programs counted from 1, as devices do). */
export function midiLabel(trigger: MidiTrigger): string {
  const match = TRIGGER.exec(trigger);
  if (!match) return trigger;
  const number = Number(match[2]);
  if (match[1] === "note") return `${NAMES[number % 12]}${Math.floor(number / 12) - 1}`;
  if (match[1] === "cc") return `CC ${number}`;
  return `PC ${number + 1}`;
}

/** The controller a trigger is, if it is one: pedals have names of their own. */
export function midiController(trigger: MidiTrigger): number | null {
  const match = TRIGGER.exec(trigger);
  return match?.[1] === "cc" ? Number(match[2]) : null;
}

/** The triggers bound to `command`. */
export function triggersOf(bindings: MidiState["bindings"], command: string): MidiTrigger[] {
  return Object.entries(bindings)
    .filter(([, bound]) => bound === command)
    .map(([trigger]) => trigger)
    .sort();
}

export function createMidiStore(storage: Storage | null = safeStorage()): MidiStore {
  const store = createStore<MidiState>(() => ({
    bindings: load(storage),
    learning: null,
    access: "off",
    inputs: [],
  }));
  store.subscribe((state, previous) => {
    if (state.bindings !== previous.bindings) save(storage, state.bindings);
  });
  return store;
}

/** Waits for the next trigger to bind it to `command` (or stops waiting, with `null`). */
export function learnMidi(store: MidiStore, command: string | null): void {
  store.setState({ learning: command });
}

/** Binds `trigger` to `command`, taking it from any command it ran before, and stops learning. */
export function bindMidi(store: MidiStore, trigger: MidiTrigger, command: string): void {
  store.setState((state) => ({
    bindings: { ...state.bindings, [trigger]: command },
    learning: null,
  }));
}

export function unbindMidi(store: MidiStore, trigger: MidiTrigger): void {
  store.setState((state) => {
    const { [trigger]: _, ...rest } = state.bindings;
    return { bindings: rest };
  });
}

/**
 * What a trigger does: bind it while learning, otherwise the command it is bound to, if any.
 */
export function receiveMidi(
  store: MidiStore,
  trigger: MidiTrigger,
): { readonly learned: string } | { readonly run: string } | null {
  const { learning, bindings } = store.getState();
  if (learning !== null) {
    bindMidi(store, trigger, learning);
    return { learned: learning };
  }
  const command = bindings[trigger];
  return command ? { run: command } : null;
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function load(storage: Storage | null): Record<MidiTrigger, string> {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null");
    if (typeof stored !== "object" || stored === null || !("bindings" in stored)) return {};
    const bindings: unknown = stored.bindings;
    if (typeof bindings !== "object" || bindings === null) return {};
    return Object.fromEntries(
      Object.entries(bindings).filter(
        (entry): entry is [string, string] =>
          TRIGGER.test(entry[0]) && typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

function save(storage: Storage | null, bindings: MidiState["bindings"]): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify({ bindings }));
  } catch {
    // Storage unavailable: the bindings last for this session only.
  }
}

/** The app's MIDI bindings, kept in this browser. */
export const midiStore: MidiStore = createMidiStore();
