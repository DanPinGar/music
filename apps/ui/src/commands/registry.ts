import type { ParseKeys } from "i18next";
import { normalizeBinding } from "./keymap";
import { loadKeymapOverrides, saveKeymapOverrides } from "./user-keymap";

export const COMMAND_GROUPS = [
  "general",
  "navigation",
  "playback",
  "view",
  "loops",
  "markers",
  "comments",
  "notes",
  "exams",
] as const;
export type CommandGroup = (typeof COMMAND_GROUPS)[number];

export interface Command {
  /** Stable identifier used by keymaps, e.g. "palette.open". */
  readonly id: string;
  /** Translation key of the title shown in the palette and in the shortcuts list. */
  readonly title: ParseKeys;
  readonly group: CommandGroup;
  /** Default key bindings (see keymap.ts), e.g. ["Ctrl+K"]. */
  readonly keys?: readonly string[];
  /** Keep out of the command palette (the command still has its shortcuts). */
  readonly hiddenInPalette?: boolean;
  /** Whether the command can run right now. Shortcuts skip disabled commands. */
  readonly enabled?: () => boolean;
  /** `trigger` says which key ran it (one command may answer several: "1" … "9"). */
  readonly run: (trigger?: CommandTrigger) => void;
}

export interface CommandTrigger {
  /** The normalised binding pressed, e.g. "3". */
  readonly binding: string;
}

type Listener = () => void;

/**
 * The single source of every user action.
 *
 * Keyboard shortcuts, the command palette, menus, page-turner pedals and MIDI-learn
 * bindings all resolve to commands registered here, so each action is reachable in every
 * way and user keymaps are just data.
 */
export class CommandRegistry {
  readonly #commands = new Map<string, Command>();
  readonly #defaults = new Map<string, readonly string[]>();
  readonly #overrides = new Map<string, readonly string[]>();
  readonly #listeners = new Set<Listener>();
  readonly #persist: boolean;
  #snapshot: readonly Command[] = [];

  constructor(options: { readonly persist?: boolean } = {}) {
    this.#persist = options.persist ?? false;
    if (this.#persist) {
      for (const [id, keys] of Object.entries(loadKeymapOverrides())) {
        this.#overrides.set(id, keys);
      }
    }
  }

  /** Adds a command; returns a function that removes it again. */
  register(command: Command): () => void {
    this.#add(command);
    this.#changed();
    return () => {
      if (this.#remove(command)) this.#changed();
    };
  }

  registerAll(commands: readonly Command[]): () => void {
    const added: Command[] = [];
    try {
      for (const command of commands) {
        this.#add(command);
        added.push(command);
      }
    } catch (error) {
      for (const command of added) this.#remove(command);
      throw error;
    }
    if (added.length > 0) this.#changed();
    return () => {
      let removed = false;
      for (const command of added) {
        if (this.#remove(command)) removed = true;
      }
      if (removed) this.#changed();
    };
  }

  #add(command: Command): void {
    if (this.#commands.has(command.id)) {
      throw new Error(`Command "${command.id}" is already registered`);
    }
    this.#commands.set(command.id, command);
    this.#defaults.set(command.id, (command.keys ?? []).map(normalizeBinding));
  }

  #remove(command: Command): boolean {
    if (this.#commands.get(command.id) !== command) return false;
    this.#commands.delete(command.id);
    this.#defaults.delete(command.id);
    return true;
  }

  get(id: string): Command | undefined {
    return this.#commands.get(id);
  }

  /** Registered commands in registration order (a stable snapshot between changes). */
  list(): readonly Command[] {
    return this.#snapshot;
  }

  defaultBindingsOf(id: string): readonly string[] {
    return this.#defaults.get(id) ?? [];
  }

  bindingsOf(id: string): readonly string[] {
    return this.#overrides.get(id) ?? this.#defaults.get(id) ?? [];
  }

  isCustom(id: string): boolean {
    return this.#overrides.has(id);
  }

  hasCustomBindings(): boolean {
    return this.#overrides.size > 0;
  }

  /** Sets a custom key binding for `id`, removing the same binding from any conflicting command. */
  setBinding(id: string, rawBinding: string): { displaced?: string } {
    const binding = normalizeBinding(rawBinding);
    let displaced: string | undefined;
    for (const command of this.#commands.values()) {
      if (command.id === id) continue;
      const current = this.bindingsOf(command.id);
      if (current.includes(binding)) {
        displaced = command.id;
        this.#overrides.set(
          command.id,
          current.filter((key) => key !== binding),
        );
      }
    }
    const defaults = this.defaultBindingsOf(id);
    if (defaults.length === 1 && defaults[0] === binding) {
      this.#overrides.delete(id);
    } else {
      this.#overrides.set(id, [binding]);
    }
    this.#saveOverrides();
    this.#changed();
    return { displaced };
  }

  /** Removes a command's keyboard bindings (keeps it runnable from the palette or MIDI). */
  clearBindings(id: string): void {
    if (this.defaultBindingsOf(id).length === 0) this.#overrides.delete(id);
    else this.#overrides.set(id, []);
    this.#saveOverrides();
    this.#changed();
  }

  /** Restores a single command's default keyboard bindings. */
  resetBinding(id: string): void {
    if (!this.#overrides.delete(id)) return;
    this.#saveOverrides();
    this.#changed();
  }

  /** Restores every command's default keyboard bindings. */
  resetAllBindings(): void {
    if (this.#overrides.size === 0) return;
    this.#overrides.clear();
    this.#saveOverrides();
    this.#changed();
  }

  /** The enabled command bound to a key press, if any. */
  findByBinding(binding: string): Command | undefined {
    const wanted = normalizeBinding(binding);
    for (const command of this.#commands.values()) {
      if (this.bindingsOf(command.id).includes(wanted) && isEnabled(command)) return command;
    }
    return undefined;
  }

  /** Runs a command; returns false when it does not exist or is disabled. */
  execute(id: string): boolean {
    const command = this.#commands.get(id);
    if (!command || !isEnabled(command)) return false;
    command.run();
    return true;
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #saveOverrides(): void {
    if (!this.#persist) return;
    saveKeymapOverrides(Object.fromEntries(this.#overrides));
  }

  #changed(): void {
    this.#snapshot = [...this.#commands.values()];
    for (const listener of this.#listeners) listener();
  }
}

function isEnabled(command: Command): boolean {
  return command.enabled?.() ?? true;
}
