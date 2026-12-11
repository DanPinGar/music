import { describe, expect, it } from "vitest";
import { isKey } from "@/features/library/musical-keys";
import { parseExample, soundingAt } from "@/features/music/example";
import {
  numeralChord,
  parseSymbol,
  parseTonality,
  pitchClass,
  pitchClasses,
  sameSound,
} from "@/features/music/theory";
import { allTopics, MARKS, REMARK_TOPICS, SECTIONS, topicById } from "./content";
import type { Text } from "./text";
import type { ExampleSpec } from "./topics";

const examples = allTopics().flatMap((topic) =>
  (topic.examples ?? []).map((example, index) => ({ id: `${topic.id}#${index}`, example })),
);
const texts: { where: string; text: Text }[] = SECTIONS.flatMap((section) => [
  { where: section.id, text: section.title },
  { where: section.id, text: section.summary },
  ...section.topics.flatMap((topic) => [
    { where: topic.id, text: topic.title },
    { where: topic.id, text: topic.body },
    ...(topic.examples ?? []).flatMap((example) =>
      example.caption ? [{ where: topic.id, text: example.caption }] : [],
    ),
  ]),
  ...section.questions.flatMap((question) => [
    { where: question.topic, text: question.prompt },
    { where: question.topic, text: question.explanation },
    ...question.options.map((option) => ({ where: question.topic, text: option })),
  ]),
]);

describe("theory content", () => {
  it("names each topic after its section, once", () => {
    const ids = allTopics().map((topic) => topic.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const section of SECTIONS) {
      for (const topic of section.topics) expect(topic.id.startsWith(`${section.id}.`)).toBe(true);
    }
  });

  it("is written in both languages", () => {
    for (const { where, text } of texts) {
      expect(text.es.trim(), where).not.toBe("");
      expect(text.en.trim(), where).not.toBe("");
    }
  });

  it("links only to topics that exist", () => {
    for (const { where, text } of texts) {
      for (const body of [text.es, text.en]) {
        for (const [, target] of body.matchAll(/\]\(#([\w.]+)\)/g)) {
          expect(topicById(target ?? ""), `${where} → ${target}`).toBeDefined();
        }
      }
    }
  });

  it("explains every kind of remark the analyses make", () => {
    for (const group of Object.values(REMARK_TOPICS)) {
      for (const id of Object.values(group)) expect(topicById(id), id).toBeDefined();
    }
  });

  it("writes questions with four different options about known topics", () => {
    for (const section of SECTIONS) {
      for (const question of section.questions) {
        expect(topicById(question.topic), question.topic).toBeDefined();
        expect(question.options).toHaveLength(4);
        for (const language of ["es", "en"] as const) {
          const options = question.options.map((option) => option[language]);
          expect(new Set(options).size, `${question.prompt.es}`).toBe(4);
        }
      }
    }
  });
});

describe("theory examples", () => {
  it.each(examples)("$id can be read", ({ example }) => {
    const parsed = parseExample(example.notes);
    expect(parsed.columns.length).toBeGreaterThan(0);
    if (example.key) expect(isKey(example.key)).toBe(true);
    if (example.labels) expect(example.labels).toHaveLength(parsed.columns.length);
    for (const column of parsed.columns) {
      for (const note of column.notes) {
        expect(note.midi).toBeGreaterThanOrEqual(24);
        expect(note.midi).toBeLessThanOrEqual(96);
        if (note.mark) expect(note.mark in MARKS || /\d|♯|♭/.test(note.mark), note.mark).toBe(true);
      }
    }
  });

  it.each(
    examples.filter(({ example }) => example.notes.includes("^") || example.notes.includes("=")),
  )("$id sounds the chords it names", ({ example }) => checkChords(example));
});

/** Each labelled column sounds its symbol's notes (bar the notes pointed out), and its numeral is that chord. */
function checkChords(example: ExampleSpec) {
  const parsed = parseExample(example.notes);
  const key = example.key ? parseTonality(example.key) : null;
  parsed.columns.forEach((column, index) => {
    const sounding = soundingAt(parsed, index).filter((note) => note.mark === null);
    const where = `${example.notes} @${index}`;
    const fromSymbol = column.symbol ? parseSymbol(column.symbol) : null;
    if (column.symbol) expect(fromSymbol, `${where}: ${column.symbol}`).not.toBeNull();
    const fromNumeral = column.numeral && key ? numeralChord(column.numeral, key) : null;
    if (column.numeral) {
      expect(key, `${where}: a numeral needs a key`).not.toBeNull();
      expect(fromNumeral, `${where}: ${column.numeral}`).not.toBeNull();
    }
    if (fromSymbol && fromNumeral) {
      expect(
        sameSound(fromSymbol, fromNumeral),
        `${where}: ${column.numeral} ≠ ${column.symbol}`,
      ).toBe(true);
    }
    const chord = fromSymbol ?? fromNumeral;
    if (!chord) return;
    const allowed = pitchClasses(chord.pitches);
    const heard = sounding.map((note) => pitchClass(note.note.pitch));
    for (const pc of heard)
      expect(allowed.has(pc), `${where}: ${pc} not in ${column.symbol ?? column.numeral}`).toBe(
        true,
      );
    // The bass is the chord's, unless a pedal (pointed out) holds under it.
    const lowest = soundingAt(parsed, index).reduce((low, note) =>
      note.midi < low.midi ? note : low,
    );
    if (lowest.mark === null) {
      expect(pitchClass(lowest.note.pitch), `${where}: bass`).toBe(pitchClass(chord.bass));
    }
  });
}
