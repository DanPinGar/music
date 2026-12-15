import { beforeEach, describe, expect, it } from "vitest";
import {
  addCustomQuestion,
  clearCustomQuestions,
  customQuestionsStore,
  deleteCustomQuestion,
  toExamQuestion,
  updateCustomQuestion,
  validateCustomQuestion,
} from "./custom-questions";
import { buildExam, CUSTOM_AREA, hasQuestions } from "./questions";
import { clearSrs, recordSrsAnswer, srsStore } from "./spaced-repetition";

describe("custom exam questions", () => {
  beforeEach(() => {
    clearCustomQuestions();
    clearSrs();
  });

  it("validates prompt, options, duplicates and answer alignment", () => {
    expect(validateCustomQuestion("  ", ["A", "B"], 0, "")).toEqual({
      ok: false,
      reason: "prompt",
    });
    expect(validateCustomQuestion("Question?", ["Only one", ""], 0, "")).toEqual({
      ok: false,
      reason: "options",
    });
    expect(validateCustomQuestion("Question?", ["Same", "same"], 0, "")).toEqual({
      ok: false,
      reason: "duplicate",
    });
    expect(validateCustomQuestion("Question?", ["A", "", "C", ""], 1, "")).toEqual({
      ok: false,
      reason: "answer",
    });

    // Empty middle slot is removed and the answer index shifts to match the right option.
    expect(validateCustomQuestion("  What key? ", ["C", "", "G", "D"], 2, "  1 sharp ")).toEqual({
      ok: true,
      value: {
        prompt: "What key?",
        options: ["C", "G", "D"],
        answer: 1,
        explanation: "1 sharp",
      },
    });
  });

  it("adds, edits, deletes and integrates custom questions into buildExam", () => {
    expect(hasQuestions(CUSTOM_AREA, [], [], [])).toBe(false);

    const added = addCustomQuestion({
      prompt: "Who wrote Maple Leaf Rag?",
      options: ["Scott Joplin", "Bill Evans", "Chopin"],
      answer: 0,
      explanation: "Published in 1899.",
    });
    expect(customQuestionsStore.getState()).toHaveLength(1);

    const asExam = customQuestionsStore.getState().map(toExamQuestion);
    expect(hasQuestions(CUSTOM_AREA, [], [], asExam)).toBe(true);

    const exam = buildExam({ areas: [CUSTOM_AREA], count: 5, ear: false }, [], 42, [], asExam);
    expect(exam).toHaveLength(1);
    expect(exam[0]?.area).toBe(CUSTOM_AREA);
    expect(exam[0]?.options[exam[0].answer]?.en).toBe("Scott Joplin");

    // Editing updates the stored item and keeps any tracked SRS snapshot in sync.
    const beforeEdit = toExamQuestion(added);
    const tracked = recordSrsAnswer(beforeEdit, false);
    const edited = updateCustomQuestion(added.id, {
      prompt: "Who composed The Entertainer?",
      options: ["Scott Joplin", "Gershwin"],
      answer: 0,
      explanation: "Published in 1902.",
    });
    expect(edited?.prompt).toBe("Who composed The Entertainer?");
    const synced = srsStore.getState().find((card) => card.id === beforeEdit.id);
    expect(synced?.question.prompt.en).toBe("Who composed The Entertainer?");
    expect(synced?.question.options.map((option) => option.en)).toEqual([
      "Scott Joplin",
      "Gershwin",
    ]);
    expect(synced?.question.explanation?.en).toBe("Published in 1902.");
    expect(synced?.dueAt).toBe(tracked.dueAt);

    // Deleting also removes any SRS card referencing the deleted custom question.
    const question = toExamQuestion(edited ?? added);
    expect(srsStore.getState().some((card) => card.id === question.id)).toBe(true);
    deleteCustomQuestion(added.id);
    expect(customQuestionsStore.getState()).toHaveLength(0);
    expect(srsStore.getState().some((card) => card.id === question.id)).toBe(false);
  });
});
