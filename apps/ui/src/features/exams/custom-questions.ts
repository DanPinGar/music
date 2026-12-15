import { createStore } from "zustand/vanilla";
import { tx } from "@/features/theory/text";
import { CUSTOM_AREA, type Question } from "./questions";
import { removeSrsCard, syncSrsQuestion } from "./spaced-repetition";

const STORAGE_KEY = "segno.exams.custom";

/** A user-authored multiple-choice question stored locally. */
export interface CustomQuestion {
  readonly id: string;
  readonly prompt: string;
  readonly options: readonly string[];
  /** Zero-based index into `options`. */
  readonly answer: number;
  readonly explanation: string;
}

export type CustomQuestionInput = Omit<CustomQuestion, "id">;

export type CustomQuestionValidation =
  | { readonly ok: true; readonly value: CustomQuestionInput }
  | { readonly ok: false; readonly reason: "prompt" | "options" | "duplicate" | "answer" };

function isCustomQuestion(value: unknown): value is CustomQuestion {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<CustomQuestion>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.trim().length > 0 &&
    typeof candidate.prompt === "string" &&
    candidate.prompt.trim().length > 0 &&
    Array.isArray(candidate.options) &&
    candidate.options.length >= 2 &&
    candidate.options.length <= 4 &&
    candidate.options.every((option) => typeof option === "string" && option.trim().length > 0) &&
    typeof candidate.answer === "number" &&
    Number.isInteger(candidate.answer) &&
    candidate.answer >= 0 &&
    candidate.answer < candidate.options.length &&
    typeof candidate.explanation === "string"
  );
}

function readCustomQuestions(): CustomQuestion[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter(isCustomQuestion) : [];
  } catch {
    return [];
  }
}

function writeCustomQuestions(items: readonly CustomQuestion[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Storage unavailable: keep custom questions in memory for this session.
  }
}

/**
 * Validates and cleans a form draft into a `CustomQuestionInput`.
 *
 * Empty trailing/middle option slots are dropped while preserving which filled option is marked
 * as the right answer. At least 2 distinct options are required (up to 4).
 */
export function validateCustomQuestion(
  prompt: string,
  rawOptions: readonly string[],
  rawAnswer: number,
  explanation: string,
): CustomQuestionValidation {
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt) return { ok: false, reason: "prompt" };

  const filled: { text: string; wasAnswer: boolean }[] = [];
  for (const [index, raw] of rawOptions.slice(0, 4).entries()) {
    const text = raw.trim();
    if (!text) continue;
    filled.push({ text, wasAnswer: index === rawAnswer });
  }
  if (filled.length < 2) return { ok: false, reason: "options" };

  const lowered = new Set(filled.map((item) => item.text.toLowerCase()));
  if (lowered.size !== filled.length) return { ok: false, reason: "duplicate" };

  const answer = filled.findIndex((item) => item.wasAnswer);
  if (answer < 0) return { ok: false, reason: "answer" };

  return {
    ok: true,
    value: {
      prompt: cleanPrompt,
      options: filled.map((item) => item.text),
      answer,
      explanation: explanation.trim(),
    },
  };
}

/** Converts a user-authored question into the Exams tab's standard `Question` shape. */
export function toExamQuestion(item: CustomQuestion): Question {
  return {
    id: `custom:${item.id}`,
    area: CUSTOM_AREA,
    prompt: tx(item.prompt, item.prompt),
    options: item.options.map((option) => tx(option, option)),
    answer: item.answer,
    ...(item.explanation && { explanation: tx(item.explanation, item.explanation) }),
  };
}

export const customQuestionsStore = createStore<readonly CustomQuestion[]>(() =>
  readCustomQuestions(),
);

function setItems(items: readonly CustomQuestion[]): void {
  customQuestionsStore.setState(items, true);
  writeCustomQuestions(items);
}

function nextId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function addCustomQuestion(input: CustomQuestionInput): CustomQuestion {
  const item: CustomQuestion = { id: nextId(), ...input };
  setItems([...customQuestionsStore.getState(), item]);
  return item;
}

export function updateCustomQuestion(
  id: string,
  input: CustomQuestionInput,
): CustomQuestion | null {
  const current = customQuestionsStore.getState();
  if (!current.some((item) => item.id === id)) return null;
  const updated: CustomQuestion = { id, ...input };
  setItems(current.map((item) => (item.id === id ? updated : item)));
  syncSrsQuestion(toExamQuestion(updated));
  return updated;
}

export function deleteCustomQuestion(id: string): void {
  const current = customQuestionsStore.getState();
  const next = current.filter((item) => item.id !== id);
  if (next.length !== current.length) {
    setItems(next);
    removeSrsCard(`custom:${id}`);
  }
}

export function clearCustomQuestions(): void {
  for (const item of customQuestionsStore.getState()) {
    removeSrsCard(`custom:${item.id}`);
  }
  setItems([]);
}
