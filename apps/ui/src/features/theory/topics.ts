import type {
  CadenceKind,
  ModulationKind,
  NonChordToneKind,
  VoiceLeadingKind,
} from "@segno/api-client";
import type { MusicalKey } from "@/features/library/musical-keys";
import type { Staves } from "@/features/music/grand-staff";
import type { Text } from "./text";

/** A short example to draw and play, written in the notation of `features/music/example.ts`. */
export interface ExampleSpec {
  readonly notes: string;
  /** The key whose signature it shows. */
  readonly key?: MusicalKey;
  readonly caption?: Text;
  /** Text under each column, in order. */
  readonly labels?: readonly (Text | string | null)[];
  /** Write each note's name under the staff. */
  readonly names?: boolean;
  /** Beats a minute; 72 if not given. */
  readonly tempo?: number;
  readonly staves?: Staves;
}

/** What to look for in the analyses to list where a topic shows up in the user's songs. */
export type Finder =
  | { readonly cadence: readonly CadenceKind[] }
  | { readonly modulation: readonly ModulationKind[] }
  | { readonly tone: readonly NonChordToneKind[] }
  | { readonly voice: readonly VoiceLeadingKind[] }
  | {
      /** Whether a chord of the analysis shows it: its numeral, its symbol and its key. */
      readonly chord: (numeral: string | null, symbol: string, key: string) => boolean;
    };

export interface Topic {
  /** "cadences.plagal": its section's id, a dot, its own. */
  readonly id: string;
  readonly title: Text;
  /** Markdown. `[text](#topic.id)` links to another topic; `code` is a chord or numeral. */
  readonly body: Text;
  readonly examples?: readonly ExampleSpec[];
  readonly find?: Finder;
  /** Opens the song's scales, for the topics they illustrate. */
  readonly scales?: boolean;
}

/** A question written by hand: its first option is the right one (they are shuffled). */
export interface BankQuestion {
  readonly topic: string;
  readonly prompt: Text;
  readonly options: readonly Text[];
  readonly explanation: Text;
  readonly example?: ExampleSpec;
}

export interface Section {
  readonly id: string;
  readonly title: Text;
  readonly summary: Text;
  readonly topics: readonly Topic[];
  readonly questions: readonly BankQuestion[];
}
