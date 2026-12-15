import { describe, expect, it } from "vitest";
import {
  bindMidi,
  createMidiStore,
  learnMidi,
  MidiDecoder,
  midiController,
  midiLabel,
  receiveMidi,
  triggersOf,
  unbindMidi,
} from "./midi";

class MemoryStorage {
  readonly items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  clear() {
    this.items.clear();
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  key() {
    return null;
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
}

describe("MidiDecoder", () => {
  it("triggers on keys struck, on any channel, not on keys let go", () => {
    const decoder = new MidiDecoder();
    expect(decoder.decode([0x90, 21, 100])).toBe("note:21");
    expect(decoder.decode([0x93, 60, 1])).toBe("note:60");
    expect(decoder.decode([0x90, 21, 0])).toBeNull();
    expect(decoder.decode([0x80, 21, 64])).toBeNull();
  });

  it("triggers once when a pedal goes down, not while it is held or let go", () => {
    const decoder = new MidiDecoder();
    const pedal = (value: number) => decoder.decode([0xb0, 67, value]);
    expect([pedal(0), pedal(40), pedal(127), pedal(120), pedal(0), pedal(127)]).toEqual([
      null,
      null,
      "cc:67",
      null,
      null,
      "cc:67",
    ]);
    expect(decoder.decode([0xb0, 123, 127])).toBeNull();
  });

  it("triggers on program changes and ignores the rest", () => {
    const decoder = new MidiDecoder();
    expect(decoder.decode([0xc0, 3])).toBe("program:3");
    expect(decoder.decode([0xf8])).toBeNull();
    expect(decoder.decode([0xe0, 0, 64])).toBeNull();
    expect(decoder.decode(null)).toBeNull();
  });
});

describe("midiLabel", () => {
  it("names keys, controllers and programs", () => {
    expect(midiLabel("note:21")).toBe("A0");
    expect(midiLabel("note:60")).toBe("C4");
    expect(midiLabel("cc:64")).toBe("CC 64");
    expect(midiLabel("program:0")).toBe("PC 1");
    expect(midiController("cc:67")).toBe(67);
    expect(midiController("note:67")).toBeNull();
  });
});

describe("the MIDI bindings", () => {
  it("learn the next trigger, run what is bound and are kept", () => {
    const storage = new MemoryStorage();
    const store = createMidiStore(storage);
    expect(receiveMidi(store, "note:21")).toBeNull();

    learnMidi(store, "player.togglePlay");
    expect(receiveMidi(store, "note:21")).toEqual({ learned: "player.togglePlay" });
    expect(store.getState().learning).toBeNull();
    expect(receiveMidi(store, "note:21")).toEqual({ run: "player.togglePlay" });

    bindMidi(store, "cc:67", "player.togglePlay");
    bindMidi(store, "note:21", "loop.toggle");
    expect(triggersOf(store.getState().bindings, "player.togglePlay")).toEqual(["cc:67"]);

    const reopened = createMidiStore(storage);
    expect(reopened.getState().bindings).toEqual({
      "cc:67": "player.togglePlay",
      "note:21": "loop.toggle",
    });
    unbindMidi(reopened, "cc:67");
    expect(createMidiStore(storage).getState().bindings).toEqual({ "note:21": "loop.toggle" });
  });

  it("ignore what was stored wrong", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      "segno.midi",
      JSON.stringify({
        bindings: {
          "note:21": 3,
          x: "a",
          "cc:1": "b",
          "note:128": "c",
          "cc:999": "d",
          "program:127": "e",
        },
      }),
    );
    expect(createMidiStore(storage).getState().bindings).toEqual({
      "cc:1": "b",
      "program:127": "e",
    });
    storage.setItem("segno.midi", "{");
    expect(createMidiStore(storage).getState().bindings).toEqual({});
  });
});
