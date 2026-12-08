import { type MidiInputEvent, midiInputUrl } from "@segno/api-client";
import { useEffect } from "react";
import { useStore } from "zustand";
import { useApiConfig } from "@/api/api-context";
import { dialogOpen, useCommandRegistry } from "./commands-context";
import { MidiDecoder, type MidiStore, type MidiTrigger, midiStore, receiveMidi } from "./midi";

/** How long to wait before reaching the core's MIDI inputs again after losing them. */
const RETRY_MS = 2000;

/** The parts of a WebSocket used here (tests pass a fake). */
export type MidiSocket = Pick<WebSocket, "onmessage" | "onclose" | "close">;

/**
 * Listens to the computer's MIDI inputs while there are MIDI bindings (or one is being learned)
 * and runs the commands bound, except behind dialogs; while learning, binds the first trigger
 * heard. The core opens the inputs (WebKit, the webview on macOS, has no Web MIDI), and only
 * then: on Windows another program cannot use them meanwhile.
 */
export function useMidiInput(store: MidiStore = midiStore): void {
  const registry = useCommandRegistry();
  const config = useApiConfig();
  const wanted = useStore(
    store,
    (state) => state.learning !== null || Object.keys(state.bindings).length > 0,
  );
  useEffect(() => {
    if (!wanted) return;
    return connectMidi(store, midiInputUrl(config), (trigger) => {
      const action = receiveMidi(store, trigger);
      if (!action || "learned" in action) return;
      // Like keys, they do nothing behind a dialog, nor when their command cannot run here.
      if (!dialogOpen()) registry.execute(action.run);
    });
  }, [store, registry, config, wanted]);
}

/**
 * Listens to the core's MIDI socket at `url`, reconnecting when it is lost, and hands each
 * trigger heard to `onTrigger`; returns a function that stops listening.
 */
export function connectMidi(
  store: MidiStore,
  url: string,
  onTrigger: (trigger: MidiTrigger) => void,
  open: (url: string) => MidiSocket = (address) => new WebSocket(address),
): () => void {
  let stopped = false;
  let socket: MidiSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  // One per input: a pedal's position on one says nothing of another's.
  const decoders = new Map<string, MidiDecoder>();
  const connect = () => {
    const opened = open(url);
    socket = opened;
    opened.onmessage = (message: MessageEvent) => {
      const event = parseEvent(message.data);
      if (!event) return;
      if (event.type === "inputs") {
        store.setState({ access: "ready", inputs: event.names });
        return;
      }
      let decoder = decoders.get(event.input);
      if (!decoder) {
        decoder = new MidiDecoder();
        decoders.set(event.input, decoder);
      }
      const trigger = decoder.decode(event.data);
      if (trigger) onTrigger(trigger);
    };
    opened.onclose = () => {
      if (stopped) return;
      store.setState({ access: "lost", inputs: [] });
      decoders.clear();
      retry = setTimeout(connect, RETRY_MS);
    };
  };
  store.setState({ access: "connecting", inputs: [] });
  connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    if (socket) {
      socket.onmessage = null;
      socket.onclose = null;
      socket.close();
    }
    store.setState({ access: "off", inputs: [] });
  };
}

function parseEvent(data: unknown): MidiInputEvent | null {
  if (typeof data !== "string") return null;
  try {
    const event: unknown = JSON.parse(data);
    if (typeof event !== "object" || event === null || !("type" in event)) return null;
    if (event.type === "inputs" && "names" in event && Array.isArray(event.names)) {
      return { type: "inputs", names: event.names.filter((name) => typeof name === "string") };
    }
    if (
      event.type === "message" &&
      "input" in event &&
      typeof event.input === "string" &&
      "data" in event &&
      Array.isArray(event.data)
    ) {
      return {
        type: "message",
        input: event.input,
        data: event.data.filter((byte) => typeof byte === "number"),
      };
    }
    return null;
  } catch {
    return null;
  }
}
