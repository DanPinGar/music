import { useEffect } from "react";
import { useStore } from "zustand";
import { dialogOpen, useCommandRegistry } from "./commands-context";
import { MidiDecoder, type MidiStore, type MidiTrigger, midiStore, receiveMidi } from "./midi";

/**
 * Listens to every MIDI input while there are MIDI bindings (or one is being learned) and runs
 * the commands bound, except behind dialogs; while learning, binds the first trigger heard.
 * Access is asked for only then, so a user without a MIDI keyboard is never asked.
 */
export function useMidiInput(store: MidiStore = midiStore): void {
  const registry = useCommandRegistry();
  const wanted = useStore(
    store,
    (state) => state.learning !== null || Object.keys(state.bindings).length > 0,
  );
  useEffect(() => {
    if (!wanted) return;
    return connectMidi(store, (trigger) => {
      const action = receiveMidi(store, trigger);
      if (!action || "learned" in action) return;
      // Like keys, they do nothing behind a dialog, nor when their command cannot run here.
      if (!dialogOpen()) registry.execute(action.run);
    });
  }, [store, registry, wanted]);
}

/** Opens every MIDI input (and those plugged in later); returns a function that closes them. */
function connectMidi(store: MidiStore, onTrigger: (trigger: MidiTrigger) => void): () => void {
  if (typeof navigator.requestMIDIAccess !== "function") {
    store.setState({ access: "unsupported", inputs: [] });
    return () => {};
  }
  let access: MIDIAccess | null = null;
  let stopped = false;
  const decoder = new MidiDecoder();
  const onMessage = (event: MIDIMessageEvent) => {
    const trigger = decoder.decode(event.data);
    if (trigger) onTrigger(trigger);
  };
  const attach = () => {
    if (!access || stopped) return;
    const names: string[] = [];
    for (const input of access.inputs.values()) {
      if (input.state === "connected") names.push(input.name ?? input.id);
      input.onmidimessage = onMessage;
    }
    store.setState({ access: "ready", inputs: names });
  };
  navigator.requestMIDIAccess().then(
    (granted) => {
      if (stopped) return;
      access = granted;
      granted.onstatechange = attach;
      attach();
    },
    () => {
      if (!stopped) store.setState({ access: "denied", inputs: [] });
    },
  );
  return () => {
    stopped = true;
    if (!access) return;
    access.onstatechange = null;
    for (const input of access.inputs.values()) input.onmidimessage = null;
  };
}
