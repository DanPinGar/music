import { describe, expect, it } from "vitest";
import { allTopics, REMARK_TOPICS, SECTIONS, topicById } from "./content";
import { exampleProblems } from "./example-check";
import type { Text } from "./text";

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
  it.each(examples)("$id can be read and sounds the chords it names", ({ example }) => {
    expect(exampleProblems(example)).toEqual([]);
  });
});
