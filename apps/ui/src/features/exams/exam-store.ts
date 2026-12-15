import { createStore } from "zustand/vanilla";
import type { Question } from "./questions";
import { recordSrsAnswer } from "./spaced-repetition";

/** An exam finished, as the history keeps it. */
export interface ExamRecord {
  /** When it was finished, as an ISO date. */
  readonly at: string;
  readonly correct: number;
  readonly total: number;
  /** Right answers and questions, per area. */
  readonly areas: Readonly<Record<string, readonly [correct: number, total: number]>>;
}

/** The exam under way, kept while the user goes to the theory or an analysis and back. */
export interface ExamState {
  readonly questions: readonly Question[];
  /** The option chosen for each question, or null before it is answered. */
  readonly answers: readonly (number | null)[];
  /** The question shown. */
  readonly index: number;
  readonly finished: boolean;
}

const IDLE: ExamState = { questions: [], answers: [], index: 0, finished: false };
const HISTORY_KEY = "segno.exams";
/** Exams the history keeps, the latest first. */
const HISTORY_SIZE = 50;

export const examStore = createStore<ExamState>(() => IDLE);

function isAreaTuple(value: unknown): value is readonly [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "number" &&
    Number.isFinite(value[0]) &&
    typeof value[1] === "number" &&
    Number.isFinite(value[1])
  );
}

function isExamRecord(record: unknown): record is ExamRecord {
  if (typeof record !== "object" || record === null) return false;
  const candidate = record as Partial<ExamRecord>;
  if (
    typeof candidate.at !== "string" ||
    !Number.isFinite(Date.parse(candidate.at)) ||
    typeof candidate.correct !== "number" ||
    !Number.isFinite(candidate.correct) ||
    typeof candidate.total !== "number" ||
    !Number.isFinite(candidate.total) ||
    typeof candidate.areas !== "object" ||
    candidate.areas === null ||
    Array.isArray(candidate.areas)
  ) {
    return false;
  }
  return Object.values(candidate.areas).every(isAreaTuple);
}

/** Parses stored exam history JSON, dropping malformed entries that could crash the UI. */
export function parseHistory(raw: string | null): ExamRecord[] {
  try {
    const stored: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(stored) ? stored.filter(isExamRecord) : [];
  } catch {
    return [];
  }
}

function readHistory(): ExamRecord[] {
  try {
    return parseHistory(localStorage.getItem(HISTORY_KEY));
  } catch {
    return [];
  }
}

function writeHistory(records: readonly ExamRecord[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(records));
  } catch {
    // Storage unavailable: the history lasts until the app closes.
  }
}

/** The exams finished, the latest first. */
export const historyStore = createStore<readonly ExamRecord[]>(() => readHistory());

export function clearHistory(): void {
  historyStore.setState([], true);
  writeHistory([]);
}

/** How an exam went, in all and area by area. */
export function resultOf(
  questions: readonly Question[],
  answers: readonly (number | null)[],
  at = new Date(),
): ExamRecord {
  const areas: Record<string, [number, number]> = {};
  let correct = 0;
  questions.forEach((question, index) => {
    const right = answers[index] === question.answer;
    if (right) correct++;
    const area = areas[question.area] ?? [0, 0];
    areas[question.area] = area;
    if (right) area[0]++;
    area[1]++;
  });
  return { at: at.toISOString(), correct, total: questions.length, areas };
}

/** Right answers and questions per area, over every exam of the history. */
export function statsOf(records: readonly ExamRecord[]): Map<string, [number, number]> {
  const stats = new Map<string, [number, number]>();
  for (const record of records) {
    for (const [area, [correct, total]] of Object.entries(record.areas)) {
      const sum = stats.get(area) ?? [0, 0];
      stats.set(area, [sum[0] + correct, sum[1] + total]);
    }
  }
  return stats;
}

export function startExam(questions: readonly Question[]): void {
  examStore.setState({ questions, answers: questions.map(() => null), index: 0, finished: false });
}

/** Answers the question shown with option `choice`, once. */
export function answerQuestion(choice: number): void {
  const { questions, answers, index, finished } = examStore.getState();
  const question = questions[index];
  if (finished || !question || answers[index] !== null) return;
  if (choice < 0 || choice >= question.options.length) return;
  const next = [...answers];
  next[index] = choice;
  examStore.setState({ answers: next });
  recordSrsAnswer(question, choice === question.answer);
}

/** Goes on to the next question once this one is answered; after the last, to the results. */
export function nextQuestion(): void {
  const { questions, answers, index, finished } = examStore.getState();
  if (finished || answers[index] === null || answers[index] === undefined) return;
  if (index + 1 < questions.length) {
    examStore.setState({ index: index + 1 });
    return;
  }
  examStore.setState({ finished: true });
  const records = [resultOf(questions, answers), ...historyStore.getState()].slice(0, HISTORY_SIZE);
  historyStore.setState(records, true);
  writeHistory(records);
}

/** Leaves the exam (answered or not) for the setup. */
export function leaveExam(): void {
  examStore.setState(IDLE, true);
}

/** Whether a question is shown and waits for its answer. */
export function awaitingAnswer(): boolean {
  const { questions, answers, index, finished } = examStore.getState();
  return !finished && questions[index] !== undefined && answers[index] === null;
}

/** Whether the question shown has been answered and the next can come. */
export function answered(): boolean {
  const { questions, answers, index, finished } = examStore.getState();
  return !finished && questions[index] !== undefined && answers[index] !== null;
}
