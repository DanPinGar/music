import type {
  CadenceKind,
  ModulationKind,
  NonChordToneKind,
  VoiceLeadingKind,
} from "@segno/api-client";
import { parseNumeral } from "@/features/harmony/notation";
import { type Text, tx } from "../text";
import type { Section, Topic } from "../topics";
import { basics } from "./basics";
import { cadences } from "./cadences";
import { chords } from "./chords";
import { chromatic } from "./chromatic";
import { form } from "./form";
import { modulation } from "./modulation";
import { numerals } from "./numerals";
import { reading } from "./reading";
import { scales } from "./scales";
import { tones } from "./tones";
import { voices } from "./voices";

/** The Theory tab's sections, in the order to read them. */
export const SECTIONS: readonly Section[] = [
  reading,
  basics,
  scales,
  chords,
  numerals,
  chromatic,
  cadences,
  modulation,
  tones,
  voices,
  form,
];

const TOPICS = new Map<string, { topic: Topic; section: Section }>(
  SECTIONS.flatMap((section) => section.topics.map((topic) => [topic.id, { topic, section }])),
);

export function topicById(id: string): Topic | undefined {
  return TOPICS.get(id)?.topic;
}

export function sectionById(id: string): Section | undefined {
  return SECTIONS.find((section) => section.id === id);
}

/** The section a topic belongs to. */
export function sectionOfTopic(id: string): Section | undefined {
  return TOPICS.get(id)?.section;
}

/** Every topic, in reading order. */
export function allTopics(): Topic[] {
  return SECTIONS.flatMap((section) => section.topics);
}

/**
 * The labels the examples put over the notes they point out, in each language: non-chord
 * tones by kind. Other labels ("4–3") are shown as written.
 */
export const MARKS: Readonly<Record<string, Text>> = {
  p: tx("NP", "P"),
  n: tx("B", "N"),
  c: tx("DB", "CT"),
  s: tx("R", "S"),
  r: tx("RA", "R"),
  a: tx("Ap", "App"),
  e: tx("Esc", "E"),
  ant: tx("Ant", "Ant"),
  ped: tx("Ped", "Ped"),
};

/** Where each kind of remark of the analyses is explained. */
export const REMARK_TOPICS = {
  cadence: {
    perfect_authentic: "cadences.authentic",
    imperfect_authentic: "cadences.authentic",
    half: "cadences.half",
    plagal: "cadences.plagal",
    deceptive: "cadences.deceptive",
    phrygian: "cadences.phrygian",
  },
  modulation: {
    pivot: "modulation.pivot",
    direct: "modulation.direct",
    chromatic: "modulation.chromatic",
    enharmonic: "modulation.enharmonic",
    sequential: "modulation.sequential",
  },
  tone: {
    passing: "tones.passing",
    neighbor: "tones.neighbor",
    changing: "tones.changing",
    suspension: "tones.suspension",
    retardation: "tones.retardation",
    appoggiatura: "tones.appoggiatura",
    escape: "tones.escape",
    anticipation: "tones.anticipation",
    pedal: "tones.pedal",
  },
  voice: {
    parallel_fifths: "voices.parallels",
    parallel_octaves: "voices.parallels",
    direct_fifths: "voices.direct",
    leading_tone: "voices.leading_tone",
    seventh: "voices.seventh",
    other: "voices.other",
  },
} as const satisfies {
  cadence: Record<CadenceKind, string>;
  modulation: Record<ModulationKind, string>;
  tone: Record<NonChordToneKind, string>;
  voice: Record<VoiceLeadingKind, string>;
};

/** Where a chord's numeral is explained, when it is not a plain diatonic one. */
export function numeralTopic(numeral: string | null | undefined): string | undefined {
  const parsed = numeral ? parseNumeral(numeral) : null;
  if (!parsed) return undefined;
  if (parsed.base === "N") return "chromatic.neapolitan";
  if (parsed.base === "It" || parsed.base === "Fr" || parsed.base === "Ger") {
    return "chromatic.augmented";
  }
  if (parsed.base === "Cad") return "chromatic.cadential64";
  if (parsed.of.length > 0) return "chromatic.secondary";
  if (parsed.accidental) return "chromatic.mixture";
  return undefined;
}
