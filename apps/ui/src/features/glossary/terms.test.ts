import { describe, expect, it } from "vitest";
import { allTopics, topicById } from "@/features/theory/content";
import { exampleProblems } from "@/features/theory/example-check";
import { folded } from "@/features/theory/text";
import { findTerms, glossaryOfHref, mentionsOf, termMarker, termOfHref } from "./find-terms";
import { CATEGORIES, TERMS, termById } from "./terms";

const LANGUAGES = ["es", "en"] as const;

/** The targets of the Markdown links of a text: `[text](target)`. */
function links(text: string): string[] {
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1] ?? "");
}

describe("the glossary's terms", () => {
  it("have unique ids of lowercase words and hyphens", () => {
    const ids = TERMS.map((term) => term.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    for (const term of TERMS) expect(termById(term.id)).toBe(term);
  });

  it("are written in both languages", () => {
    for (const term of TERMS) {
      for (const language of LANGUAGES) {
        expect(term.title[language].trim(), term.id).not.toBe("");
        expect(term.short[language].trim(), term.id).not.toBe("");
        expect(term.short[language], `${term.id} ends its short with a stop`).not.toMatch(/[.:;]$/);
        if (term.body) expect(term.body[language].trim(), term.id).not.toBe("");
      }
    }
  });

  it("each have their own forms, lowercase", () => {
    const owner = new Map<string, string>();
    for (const term of TERMS) {
      for (const form of term.forms) {
        expect(form, term.id).toBe(form.toLowerCase());
        expect(form.trim(), term.id).toBe(form);
        expect(owner.get(form), `${form} is ${term.id}'s and ${owner.get(form)}'s`).toBeUndefined();
        owner.set(form, term.id);
      }
    }
  });

  it("are found by their own forms", () => {
    for (const term of TERMS) {
      for (const form of term.forms) {
        expect(
          findTerms(`Aquí: ${form}.`).map((match) => match.id),
          form,
        ).toEqual([term.id]);
      }
    }
  });

  it("never give themselves away in what they mean", () => {
    const giving = TERMS.flatMap((term) =>
      LANGUAGES.flatMap((language) => {
        const short = term.short[language];
        const named =
          findTerms(short).some((match) => match.id === term.id) ||
          folded(short).includes(folded(term.title[language]));
        return named ? [`${term.id}: ${short}`] : [];
      }),
    );
    expect(giving).toEqual([]);
  });

  it("link to topics and terms that exist", () => {
    for (const term of TERMS) {
      if (term.topic) expect(topicById(term.topic), term.id).toBeDefined();
      for (const id of term.see ?? []) {
        expect(id, term.id).not.toBe(term.id);
        expect(termById(id), `${term.id} → ${id}`).toBeDefined();
      }
      for (const language of LANGUAGES) {
        for (const target of links(term.body?.[language] ?? "")) {
          const word = glossaryOfHref(target);
          if (word !== null) expect(termById(word), `${term.id} → ${target}`).toBeDefined();
          else expect(topicById(target.replace(/^#/, "")), `${term.id} → ${target}`).toBeDefined();
        }
      }
    }
  });

  it.each(TERMS.filter((term) => term.example).map((term) => [term.id, term] as const))(
    "%s's example can be read and sounds the chords it names",
    (_, term) => {
      expect(term.example && exampleProblems(term.example)).toEqual([]);
    },
  );

  it("fill every category, and give enough examples to tell apart by ear", () => {
    for (const category of CATEGORIES) {
      expect(
        TERMS.filter((term) => term.category === category.id).length,
        category.id,
      ).toBeGreaterThanOrEqual(4);
    }
    const ear = TERMS.filter((term) => term.ear);
    expect(ear.length).toBeGreaterThanOrEqual(4);
    for (const term of ear) expect(term.example, term.id).toBeDefined();
  });

  it("are linked from the theory where it uses them, but not too often", () => {
    // A word found everywhere would be a false friend (an English "turn", a Spanish "puente"
    // meaning something else); no term should be in most of the theory's topics.
    const topics = allTopics();
    const counts = new Map<string, number>();
    for (const topic of topics) {
      const found = new Set(findTerms(`${topic.body.es}\n${topic.body.en}`).map((m) => m.id));
      for (const id of found) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    for (const [id, count] of counts) {
      expect(count, `${id} is in ${count} of ${topics.length} topics`).toBeLessThan(
        topics.length / 4,
      );
    }
  });
});

describe("finding the glossary's words", () => {
  it("finds whole words in any case, the longest first", () => {
    expect(findTerms("Un Vamp de dos acordes")).toEqual([{ index: 3, length: 4, id: "vamp" }]);
    expect(findTerms("vampiro")).toEqual([]);
    expect(findTerms("una sexta añadida").map((match) => match.id)).toEqual(["added-sixth"]);
    expect(findTerms("el acorde de sexta añadida").map((match) => match.length)).toEqual([
      "acorde de sexta añadida".length,
    ]);
  });

  it("marks each word the first time only, and never the one skipped", () => {
    const marker = termMarker("swing");
    expect(marker("vamp y swing").map((mark) => mark.href)).toEqual(["#term/vamp"]);
    expect(marker("otro vamp")).toEqual([]);
    expect(termOfHref("#term/vamp")).toBe("vamp");
    expect(termOfHref("#glossary/vamp")).toBeNull();
    expect(glossaryOfHref("#glossary/vamp")).toBe("vamp");
  });

  it("lists where the analyses use each word", () => {
    const mentions = mentionsOf([
      {
        id: "v",
        title: "Song",
        key: "C major",
        harmony: {
          summary: "Un vamp.",
          time_signature: "4/4",
          sources: [],
          sections: [
            {
              label: "A",
              first_bar: 1,
              last_bar: 8,
              key: "C major",
              summary: "Otro vamp en la misma sección.",
              chords: [{ bar: 5, beat: 3, symbol: "G7", numeral: "V7", note: "Un vamp." }],
              cadences: [],
              modulations: [],
              non_chord_tones: [],
              voice_leading: [],
            },
          ],
        },
      },
    ]);
    expect(mentions.get("vamp")).toEqual([
      { videoId: "v", song: "Song", section: 0, label: "A", bar: 1, beat: 1 },
      { videoId: "v", song: "Song", section: 0, label: "A", bar: 5, beat: 3 },
    ]);
  });
});
