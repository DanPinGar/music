import type { ParseKeys } from "i18next";
import type { Command } from "@/commands/registry";
import { type HandPart, type Mixer, type MixerState, solo } from "./mixer";

/** What the mixer's commands need besides the mixer. */
export interface AudioUi {
  readonly mixer: Mixer;
  /** Whether there are notes for the piano to play. */
  hasNotes(): boolean;
  /** Says what a toggle did, since a key press changes nothing on screen. */
  announce(message: ParseKeys): void;
}

/** The mixer from the keyboard and the palette: the video's audio, the piano and the metronome. */
export function audioCommands(ui: AudioUi): Command[] {
  const { mixer } = ui;
  const toggle = (
    change: (state: MixerState) => MixerState,
    message: (state: MixerState) => ParseKeys,
  ) => {
    mixer.update(change);
    ui.announce(message(mixer.getState()));
  };
  const toggleHand = (part: HandPart) =>
    toggle(
      (state) => ({ ...state, hands: { ...state.hands, [part]: !state.hands[part] } }),
      (state) => (state.hands[part] ? `mixer.handOn.${part}` : `mixer.handOff.${part}`),
    );
  const soloHand = (part: HandPart) =>
    toggle(
      (state) => solo(state, part),
      (state) => (state.hands[part === "L" ? "R" : "L"] ? "mixer.bothHands" : `mixer.solo.${part}`),
    );
  return [
    {
      id: "audio.togglePiano",
      title: "commands.togglePiano",
      group: "playback",
      keys: ["I"],
      enabled: () => ui.hasNotes(),
      run: () =>
        toggle(
          (state) => ({ ...state, piano: { ...state.piano, on: !state.piano.on } }),
          (state) => (state.piano.on ? "mixer.pianoOn" : "mixer.pianoOff"),
        ),
    },
    {
      id: "audio.toggleOriginal",
      title: "commands.toggleOriginal",
      group: "playback",
      keys: ["O"],
      run: () =>
        toggle(
          (state) => ({ ...state, original: { ...state.original, muted: !state.original.muted } }),
          (state) => (state.original.muted ? "mixer.originalOff" : "mixer.originalOn"),
        ),
    },
    {
      id: "audio.toggleMetronome",
      title: "commands.toggleMetronome",
      group: "playback",
      keys: ["Shift+T"],
      run: () =>
        toggle(
          (state) => ({ ...state, metronome: { ...state.metronome, on: !state.metronome.on } }),
          (state) => (state.metronome.on ? "mixer.metronomeOn" : "mixer.metronomeOff"),
        ),
    },
    {
      id: "audio.toggleLeftHand",
      title: "commands.toggleLeftHand",
      group: "playback",
      enabled: () => ui.hasNotes(),
      run: () => toggleHand("L"),
    },
    {
      id: "audio.toggleRightHand",
      title: "commands.toggleRightHand",
      group: "playback",
      enabled: () => ui.hasNotes(),
      run: () => toggleHand("R"),
    },
    {
      id: "audio.soloLeftHand",
      title: "commands.soloLeftHand",
      group: "playback",
      enabled: () => ui.hasNotes(),
      run: () => soloHand("L"),
    },
    {
      id: "audio.soloRightHand",
      title: "commands.soloRightHand",
      group: "playback",
      enabled: () => ui.hasNotes(),
      run: () => soloHand("R"),
    },
  ];
}
