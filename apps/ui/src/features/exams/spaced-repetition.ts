import { createStore } from "zustand/vanilla";
import type { Question } from "./questions";

const STORAGE_KEY = "segno.exams.srs";
const MAX_CARDS = 500;
const MS_PER_DAY = 86_400_000;
const DEFAULT_EASE = 2.5;
const MIN_EASE = 1.3;
const MAX_EASE = 2.8;
const MAX_INTERVAL_DAYS = 365;

/**
 * An SM-2 spaced-repetition record for a single exam question. Storing the question alongside its
 * scheduling metadata lets review sessions replay the exact due card — even for dynamically
 * generated questions.
 */
export interface SrsCard {
  readonly id: string;
  readonly question: Question;
  readonly ease: number;
  readonly intervalDays: number;
  readonly repetitions: number;
  readonly dueAt: string;
  readonly lastReviewedAt: string;
}

function isBilingualText(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { es?: unknown }).es === "string" &&
    typeof (value as { en?: unknown }).en === "string"
  );
}

function isQuestion(value: unknown): value is Question {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<Question>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.area === "string" &&
    isBilingualText(candidate.prompt) &&
    Array.isArray(candidate.options) &&
    candidate.options.length >= 2 &&
    candidate.options.every(isBilingualText) &&
    typeof candidate.answer === "number" &&
    candidate.answer >= 0 &&
    candidate.answer < candidate.options.length
  );
}

function isSrsCard(value: unknown): value is SrsCard {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<SrsCard>;
  return (
    typeof candidate.id === "string" &&
    isQuestion(candidate.question) &&
    typeof candidate.ease === "number" &&
    Number.isFinite(candidate.ease) &&
    typeof candidate.intervalDays === "number" &&
    Number.isFinite(candidate.intervalDays) &&
    typeof candidate.repetitions === "number" &&
    Number.isInteger(candidate.repetitions) &&
    typeof candidate.dueAt === "string" &&
    Number.isFinite(Date.parse(candidate.dueAt)) &&
    typeof candidate.lastReviewedAt === "string" &&
    Number.isFinite(Date.parse(candidate.lastReviewedAt))
  );
}

function readCards(): SrsCard[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter(isSrsCard) : [];
  } catch {
    return [];
  }
}

function writeCards(cards: readonly SrsCard[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cards));
  } catch {
    // Storage unavailable: keep cards in memory for this session.
  }
}

/**
 * Computes the next SM-2 state for a question after the user answers it.
 *
 * Right answers grow the interval (1 day → 6 days → interval × ease) and nudge ease upward.
 * Wrong answers reset repetitions to 0 and mark the card due immediately so it comes back in the
 * next review session.
 */
export function reviewCard(
  existing: SrsCard | undefined,
  question: Question,
  correct: boolean,
  now = new Date(),
): SrsCard {
  const ease = existing?.ease ?? DEFAULT_EASE;
  const repetitions = existing?.repetitions ?? 0;
  const intervalDays = existing?.intervalDays ?? 0;

  if (correct) {
    const nextReps = repetitions + 1;
    const nextInterval = Math.min(
      MAX_INTERVAL_DAYS,
      nextReps === 1 ? 1 : nextReps === 2 ? 6 : Math.max(1, Math.round(intervalDays * ease)),
    );
    const nextEase = Math.min(MAX_EASE, Math.round((ease + 0.1) * 100) / 100);
    return {
      id: question.id,
      question,
      ease: nextEase,
      intervalDays: nextInterval,
      repetitions: nextReps,
      dueAt: new Date(now.getTime() + nextInterval * MS_PER_DAY).toISOString(),
      lastReviewedAt: now.toISOString(),
    };
  }

  const nextEase = Math.max(MIN_EASE, Math.round((ease - 0.2) * 100) / 100);
  return {
    id: question.id,
    question,
    ease: nextEase,
    intervalDays: 0,
    repetitions: 0,
    dueAt: now.toISOString(),
    lastReviewedAt: now.toISOString(),
  };
}

/** Whether a card is due for review at `now`. */
export function isCardDue(card: SrsCard, now = new Date()): boolean {
  return Date.parse(card.dueAt) <= now.getTime();
}

/** Cards due for review at `now`, most overdue first. */
export function dueCards(cards: readonly SrsCard[], now = new Date()): SrsCard[] {
  return cards
    .filter((card) => isCardDue(card, now))
    .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
}

/** All spaced-repetition cards tracked locally. */
export const srsStore = createStore<readonly SrsCard[]>(() => readCards());

function setCards(cards: readonly SrsCard[]): void {
  srsStore.setState(cards, true);
  writeCards(cards);
}

/** Records an answered exam question into the SM-2 deck. */
export function recordSrsAnswer(question: Question, correct: boolean, now = new Date()): SrsCard {
  const current = srsStore.getState();
  const existing = current.find((card) => card.id === question.id);
  const updated = reviewCard(existing, question, correct, now);
  const next = [updated, ...current.filter((card) => card.id !== question.id)].slice(0, MAX_CARDS);
  setCards(next);
  return updated;
}

/** Removes a card from the deck (e.g., when a user deletes a custom question). */
export function removeSrsCard(id: string): void {
  const current = srsStore.getState();
  const next = current.filter((card) => card.id !== id);
  if (next.length !== current.length) setCards(next);
}

/** Updates a tracked card's question snapshot without resetting its SM-2 schedule. */
export function syncSrsQuestion(question: Question): void {
  const current = srsStore.getState();
  let changed = false;
  const next = current.map((card) => {
    if (card.id !== question.id) return card;
    changed = true;
    return { ...card, question };
  });
  if (changed) setCards(next);
}

function isCardForVideo(card: SrsCard, videoId: string): boolean {
  if (card.question.place?.videoId === videoId) return true;
  if (!card.id.startsWith("song-")) return false;
  const colon = card.id.indexOf(":");
  if (colon < 0) return false;
  const rest = card.id.slice(colon + 1);
  return rest === videoId || rest.startsWith(`${videoId}:`);
}

/** Removes every spaced-repetition card referencing a deleted library video. */
export function removeSrsCardsForVideo(videoId: string): void {
  const current = srsStore.getState();
  const next = current.filter((card) => !isCardForVideo(card, videoId));
  if (next.length !== current.length) setCards(next);
}

/** Clears every tracked spaced-repetition card. */
export function clearSrs(): void {
  setCards([]);
}
