import { describe, expect, it } from "vitest";
import { termById } from "@/features/glossary/terms";
import { musicianById } from "@/features/history/musicians";
import { periodById, styleById } from "@/features/history/periods";
import { isKey } from "@/features/library/musical-keys";
import { parseExample } from "@/features/music/example";
import { parseInterval } from "@/features/music/theory";
import { SECTIONS, topicById } from "@/features/theory/content";
import type { AnalysedSong } from "@/features/theory/occurrences";
import {
  answered,
  answerQuestion,
  awaitingAnswer,
  examStore,
  historyStore,
  leaveExam,
  nextQuestion,
  resultOf,
  startExam,
  statsOf,
} from "./exam-store";
import {
  AREAS,
  buildExam,
  GENERATORS,
  GLOSSARY_AREA,
  HISTORY_AREA,
  hasQuestions,
  intervalName,
  type Question,
  reshuffled,
  SONGS_AREA,
  transposeExample,
} from "./questions";
import { randomFrom } from "./random";

/**
 * A small analysed song in D minor; its chord in bar 3 is written two ways that disagree, and
 * its summary uses a word of the glossary.
 */
const SONG: AnalysedSong = {
  id: "song",
  title: "Prueba",
  key: "D minor",
  artist: "Frédéric Chopin",
  year: 1832,
  movement: "Romanticismo",
  style: "Nocturno",
  harmony: {
    summary: "Empieza con un *vamp* sobre i–V7.",
    time_signature: "3/4",
    sources: [],
    sections: [
      {
        label: "A",
        first_bar: 1,
        last_bar: 8,
        key: "D minor",
        chords: [
          { bar: 1, beat: 1, symbol: "Dm", numeral: "i" },
          { bar: 2, beat: 1, symbol: "A7", numeral: "V7" },
          { bar: 3, beat: 1, symbol: "F#m", numeral: "VI" },
          { bar: 4, beat: 1, symbol: "Gm/Bb", numeral: "iv6" },
          { bar: 5, beat: 1, symbol: "E7", numeral: "V7/V" },
        ],
        cadences: [{ bar: 8, kind: "perfect_authentic", note: "Cierra." }],
        modulations: [{ bar: 6, kind: "pivot", to: "F major", pivot: "Dm" }],
        non_chord_tones: [{ bar: 2, beat: 2, kind: "passing", pitch: "E", voice: "soprano" }],
        voice_leading: [],
      },
    ],
  },
};

function checkQuestion(question: Question): void {
  const where = `${question.id}: ${question.prompt.en}`;
  expect(AREAS, where).toContain(question.area);
  expect(question.prompt.es.trim(), where).not.toBe("");
  expect(question.prompt.en.trim(), where).not.toBe("");
  expect(question.options.length, where).toBeGreaterThanOrEqual(2);
  expect(question.options.length, where).toBeLessThanOrEqual(4);
  expect(question.answer, where).toBeGreaterThanOrEqual(0);
  expect(question.answer, where).toBeLessThan(question.options.length);
  for (const language of ["es", "en"] as const) {
    const texts = question.options.map((option) => option[language].trim());
    expect(texts.every(Boolean), where).toBe(true);
    expect(new Set(texts).size, `${where} (${language} options repeat)`).toBe(texts.length);
  }
  if (question.topic) expect(topicById(question.topic), where).toBeDefined();
  if (question.term) expect(termById(question.term), where).toBeDefined();
  if (question.area === GLOSSARY_AREA) expect(question.term, where).toBeDefined();
  if (question.history) {
    expect(periodById(question.history.period), where).toBeDefined();
    if (question.history.style) expect(styleById(question.history.style), where).toBeDefined();
    if (question.history.musician) {
      expect(musicianById(question.history.musician), where).toBeDefined();
    }
  }
  if (question.area === HISTORY_AREA) expect(question.history, where).toBeDefined();
  if (question.example) {
    const example = parseExample(question.example.notes);
    for (const column of example.columns) {
      for (const note of column.notes) {
        expect(note.midi, where).toBeGreaterThanOrEqual(28);
        expect(note.midi, where).toBeLessThanOrEqual(96);
      }
    }
    if (question.example.key) expect(isKey(question.example.key), where).toBe(true);
  }
  if (question.ear) expect(question.example, where).toBeDefined();
}

describe("question generators", () => {
  it.each(GENERATORS.map((generator, index) => [index, generator] as const))(
    "generator %i asks sound questions",
    (_, generator) => {
      const rng = randomFrom(7);
      const made = Array.from({ length: 60 }, () => generator.make(rng, [SONG])).filter(
        (question): question is Question => question !== null,
      );
      expect(made.length).toBeGreaterThan(0);
      for (const question of made) {
        expect(question.area).toBe(generator.area);
        expect(question.ear === true).toBe(generator.ear === true);
        checkQuestion(question);
      }
    },
  );

  it("never asks the numeral of a chord whose symbol and numeral disagree", () => {
    const rng = randomFrom(3);
    const asked = GENERATORS.flatMap((generator) =>
      Array.from({ length: 200 }, () => generator.make(rng, [SONG])),
    ).filter((question) => question?.id.startsWith("song-numeral:"));
    expect(asked.length).toBeGreaterThan(0);
    // Bar 3 writes F♯m as VI of D minor, which is B♭.
    expect(asked.some((question) => question?.id.startsWith("song-numeral:song:0:3:"))).toBe(false);
  });

  it("names intervals in both languages", () => {
    const name = (text: string) => {
      const interval = parseInterval(text);
      if (!interval) throw new Error(text);
      return intervalName(interval);
    };
    expect(name("M3")).toEqual({ es: "3ª mayor", en: "Major 3rd" });
    expect(name("P8")).toEqual({ es: "8ª justa", en: "Perfect octave" });
    expect(name("A4")).toEqual({ es: "4ª aumentada", en: "Augmented 4th" });
  });

  it("moves an example to another key, symbols included", () => {
    const up = parseInterval("M2");
    if (!up) throw new Error("M2");
    expect(
      transposeExample(
        { notes: "G3 F4 G4 B4 =V7 ^G7, C3:2 E4:2 G4:2 C5:2 =I ^C", key: "C major" },
        up,
      ),
    ).toEqual({ notes: "A3 G4 A4 C#5 =V7 ^A7, D3:2 F#4:2 A4:2 D5:2 =I ^D", key: "D major" });
    // B major up a half step would be C major's enharmonic twin, B♯: no signature shows it.
    const half = parseInterval("A1");
    if (!half) throw new Error("A1");
    expect(transposeExample({ notes: "B3", key: "B major" }, half)).toBeNull();
  });
});

describe("exams", () => {
  it("asks as many questions as wanted, each once, from every area chosen", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const exam = buildExam({ areas: AREAS, count: 40, ear: true }, [SONG], seed);
      expect(exam).toHaveLength(40);
      expect(new Set(exam.map((question) => question.id)).size).toBe(40);
      expect(new Set(exam.map((question) => question.area))).toEqual(new Set(AREAS));
      exam.forEach(checkQuestion);
    }
  });

  it("keeps to the areas chosen, and leaves ear questions out unless asked", () => {
    const exam = buildExam({ areas: ["basics", "chords"], count: 20, ear: false }, [], 5);
    expect(exam).toHaveLength(20);
    expect(exam.every((question) => ["basics", "chords"].includes(question.area))).toBe(true);
    expect(exam.some((question) => question.ear)).toBe(false);
    expect(exam.filter((question) => question.area === "basics")).toHaveLength(10);
  });

  it("uses the questions written in each section", () => {
    const reading = SECTIONS.find((section) => section.id === "reading");
    const exam = buildExam({ areas: ["reading"], count: 40, ear: false }, [], 9);
    expect(exam).toHaveLength(reading?.questions.length ?? -1);
  });

  it("asks about songs only when there are analysed songs", () => {
    expect(hasQuestions(SONGS_AREA, [])).toBe(false);
    expect(hasQuestions(SONGS_AREA, [SONG])).toBe(true);
    expect(buildExam({ areas: [SONGS_AREA], count: 10, ear: false }, [], 1)).toEqual([]);
    const exam = buildExam({ areas: [SONGS_AREA], count: 10, ear: false }, [SONG], 1);
    expect(exam.length).toBeGreaterThan(3);
    expect(exam.every((question) => question.place?.videoId === "song")).toBe(true);
  });

  it("asks about the glossary's words, and about those the user's analyses use", () => {
    const exam = buildExam({ areas: [GLOSSARY_AREA], count: 30, ear: true }, [], 6);
    expect(exam).toHaveLength(30);
    expect(exam.some((question) => question.ear)).toBe(true);
    const songs = buildExam({ areas: [SONGS_AREA], count: 40, ear: false }, [SONG], 6);
    expect(songs.find((question) => question.id === "song-term:song:vamp")?.place).toEqual({
      videoId: "song",
      section: 0,
      bar: 1,
    });
  });

  it("asks about history: periods, dates, styles, musicians and historical context", () => {
    const exam = buildExam({ areas: [HISTORY_AREA], count: 40, ear: false }, [], 12);
    expect(exam).toHaveLength(40);
    expect(exam.every((question) => question.area === HISTORY_AREA)).toBe(true);
    expect(exam.some((question) => question.id.startsWith("history-bank:"))).toBe(true);
    expect(exam.some((question) => question.id.startsWith("history-musician-"))).toBe(true);
    expect(exam.some((question) => question.id.startsWith("history-period-"))).toBe(true);
    expect(exam.some((question) => question.id.startsWith("history-style-"))).toBe(true);
    exam.forEach(checkQuestion);
  });

  it("asks about song movement, style and artist from library metadata without giving the style away", () => {
    const library = [
      {
        id: "unanalysed-giveaway",
        title: "Nocturne Op. 9 No. 2",
        artist: "Frédéric Chopin",
        year: 1832,
        movement: "Romanticismo",
        style: "Nocturno",
      },
      {
        id: "unanalysed-passwonky",
        title: "Passwonky",
        artist: 'Thomas "Fats" Waller',
        year: 1936,
        movement: "Jazz",
        style: "Stride",
      },
    ];
    expect(hasQuestions(SONGS_AREA, [], library)).toBe(true);
    const exam = buildExam({ areas: [SONGS_AREA], count: 40, ear: false }, [], 7, library);
    expect(exam.some((question) => question.id === "song-artist:unanalysed-passwonky")).toBe(true);
    expect(exam.some((question) => question.id === "song-movement:unanalysed-passwonky")).toBe(
      true,
    );
    expect(exam.some((question) => question.id === "song-style:unanalysed-passwonky")).toBe(true);
    // "Nocturne Op. 9 No. 2" already contains "Nocturne", so songStyle skips it.
    expect(exam.some((question) => question.id === "song-style:unanalysed-giveaway")).toBe(false);
    exam.forEach(checkQuestion);
  });

  it("is the same exam for the same seed", () => {
    const settings = { areas: AREAS, count: 10, ear: true };
    expect(buildExam(settings, [SONG], 42)).toEqual(buildExam(settings, [SONG], 42));
  });

  it("reshuffles a question without changing its answer", () => {
    const [question] = buildExam({ areas: ["numerals"], count: 1, ear: false }, [], 2);
    if (!question) throw new Error("no question");
    const again = reshuffled(question, randomFrom(11));
    expect(again.options[again.answer]).toEqual(question.options[question.answer]);
    expect(new Set(again.options)).toEqual(new Set(question.options));
  });
});

describe("the exam under way", () => {
  it("takes one answer per question, goes on, and keeps the result", () => {
    const questions = buildExam({ areas: ["cadences"], count: 3, ear: false }, [], 4);
    const before = historyStore.getState().length;
    startExam(questions);
    expect(awaitingAnswer()).toBe(true);
    nextQuestion();
    expect(examStore.getState().index).toBe(0);
    for (const question of questions) {
      answerQuestion(question.answer);
      answerQuestion((question.answer + 1) % question.options.length);
      expect(answered()).toBe(true);
      nextQuestion();
    }
    expect(examStore.getState().finished).toBe(true);
    expect(examStore.getState().answers).toEqual(questions.map((question) => question.answer));
    const [latest] = historyStore.getState();
    expect(historyStore.getState()).toHaveLength(before + 1);
    expect(latest).toMatchObject({ correct: 3, total: 3, areas: { cadences: [3, 3] } });
    leaveExam();
    expect(examStore.getState().questions).toEqual([]);
  });

  it("adds up results per area", () => {
    const questions = buildExam({ areas: ["basics", "scales"], count: 4, ear: false }, [], 8);
    const answers = questions.map((question, index) =>
      index === 0 ? (question.answer + 1) % question.options.length : question.answer,
    );
    const result = resultOf(questions, answers);
    expect(result.correct).toBe(3);
    const stats = statsOf([result, result]);
    const total = [...stats.values()].reduce((sum, [, count]) => sum + count, 0);
    expect(total).toBe(8);
  });
});
