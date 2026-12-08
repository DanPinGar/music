import { afterEach, describe, expect, it, vi } from "vitest";
import { createMidiStore } from "./midi";
import { connectMidi, type MidiSocket } from "./use-midi-input";

class FakeSocket implements MidiSocket {
  onmessage: MidiSocket["onmessage"] = null;
  onclose: MidiSocket["onclose"] = null;
  closed = false;

  close() {
    this.closed = true;
  }

  receive(event: object) {
    this.onmessage?.call(this as never, { data: JSON.stringify(event) } as MessageEvent);
  }

  lose() {
    this.onclose?.call(this as never, {} as CloseEvent);
  }
}

function connect() {
  const store = createMidiStore(null);
  const sockets: FakeSocket[] = [];
  const heard: string[] = [];
  const stop = connectMidi(
    store,
    "ws://core/midi/input",
    (trigger) => heard.push(trigger),
    () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
  );
  return { store, sockets, heard, stop };
}

describe("connectMidi", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("tells the inputs and hands on what they play, each input on its own", () => {
    const { store, sockets, heard } = connect();
    expect(store.getState().access).toBe("connecting");
    const [socket] = sockets;
    socket?.receive({ type: "inputs", names: ["Piano", "Pedals"] });
    expect(store.getState()).toMatchObject({ access: "ready", inputs: ["Piano", "Pedals"] });

    socket?.receive({ type: "message", input: "Piano", data: [0x90, 21, 100] });
    socket?.receive({ type: "message", input: "Piano", data: [0x80, 21, 0] });
    // The sustain pedal of one input is down; the other's goes down after.
    socket?.receive({ type: "message", input: "Pedals", data: [0xb0, 64, 127] });
    socket?.receive({ type: "message", input: "Piano", data: [0xb0, 64, 127] });
    socket?.receive({ type: "message", input: "Pedals", data: [0xb0, 64, 127] });
    socket?.receive({ type: "nonsense" });
    expect(heard).toEqual(["note:21", "cc:64", "cc:64"]);
  });

  it("reaches the core again when the socket is lost, and closes it when stopped", () => {
    vi.useFakeTimers();
    const { store, sockets, stop } = connect();
    sockets[0]?.receive({ type: "inputs", names: ["Piano"] });
    sockets[0]?.lose();
    expect(store.getState()).toMatchObject({ access: "lost", inputs: [] });
    vi.advanceTimersByTime(2000);
    expect(sockets).toHaveLength(2);
    sockets[1]?.receive({ type: "inputs", names: ["Piano"] });
    expect(store.getState().access).toBe("ready");

    stop();
    expect(sockets[1]?.closed).toBe(true);
    expect(store.getState()).toMatchObject({ access: "off", inputs: [] });
    vi.advanceTimersByTime(10_000);
    expect(sockets).toHaveLength(2);
  });
});
