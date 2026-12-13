import { beforeEach, describe, expect, it } from "vitest";
import { tx } from "@/features/theory/text";
import type { Question } from "./questions";
import {
  clearSrs,
  dueCards,
  isCardDue,
  recordSrsAnswer,
  removeSrsCard,
  reviewCard,
  srsStore,
} from "./spaced-repetition";

const QUESTION: Question = {
  id: "test:cadence-1",
  area: "cadences",
  prompt: tx("¿Qué cadencia es V–I?", "Which cadence is V–I?"),
  options: [tx("Auténtica", "Authentic"), tx("Plagal", "Plagal")],
  answer: 0,
};

const SECOND: Question = {
  id: "test:interval-1",
  area: "basics",
  prompt: tx("¿Cuántos semitonos tiene una 5ª justa?", "How many semitones in a perfect 5th?"),
  options: [tx("7", "7"), tx("5", "5")],
  answer: 0,
};

describe("SM-2 spaced repetition", () => {
  beforeEach(() => {
    clearSrs();
  });

  it("grows intervals on repeated right answers (1 d -> 6 d -> interval * ease)", () => {
    const day0 = new Date("2026-05-01T10:00:00.000Z");
    const first = reviewCard(undefined, QUESTION, true, day0);
    expect(first.repetitions).toBe(1);
    expect(first.intervalDays).toBe(1);
    expect(first.ease).toBe(2.6);
    expect(isCardDue(first, day0)).toBe(false);
    expect(isCardDue(first, new Date("2026-05-02T10:00:00.000Z"))).toBe(true);

    const day1 = new Date("2026-05-02T10:00:00.000Z");
    const second = reviewCard(first, QUESTION, true, day1);
    expect(second.repetitions).toBe(2);
    expect(second.intervalDays).toBe(6);
    expect(second.ease).toBe(2.7);

    const day7 = new Date("2026-05-08T10:00:00.000Z");
    const third = reviewCard(second, QUESTION, true, day7);
    expect(third.repetitions).toBe(3);
    expect(third.intervalDays).toBe(Math.round(6 * 2.7));
    expect(third.ease).toBe(2.8);
  });

  it("resets repetitions and makes a missed card due immediately", () => {
    const day0 = new Date("2026-05-01T10:00:00.000Z");
    const afterTwo = reviewCard(reviewCard(undefined, QUESTION, true, day0), QUESTION, true, day0);
    const missed = reviewCard(afterTwo, QUESTION, false, day0);
    expect(missed.repetitions).toBe(0);
    expect(missed.intervalDays).toBe(0);
    expect(missed.ease).toBeLessThan(afterTwo.ease);
    expect(isCardDue(missed, day0)).toBe(true);
  });

  it("never drops ease below 1.3 or raises it above 2.8", () => {
    const now = new Date("2026-05-01T10:00:00.000Z");
    let card = reviewCard(undefined, QUESTION, false, now);
    for (let step = 0; step < 20; step++) card = reviewCard(card, QUESTION, false, now);
    expect(card.ease).toBe(1.3);
    for (let step = 0; step < 30; step++) card = reviewCard(card, QUESTION, true, now);
    expect(card.ease).toBe(2.8);
    expect(card.intervalDays).toBe(365);
  });

  it("tracks answers in the store and orders due cards oldest first", () => {
    const t1 = new Date("2026-05-01T10:00:00.000Z");
    const t2 = new Date("2026-05-01T12:00:00.000Z");
    recordSrsAnswer(SECOND, false, t2);
    recordSrsAnswer(QUESTION, false, t1);
    const due = dueCards(srsStore.getState(), t2);
    expect(due.map((card) => card.id)).toEqual([QUESTION.id, SECOND.id]);

    removeSrsCard(QUESTION.id);
    expect(srsStore.getState().map((card) => card.id)).toEqual([SECOND.id]);
  });
});
