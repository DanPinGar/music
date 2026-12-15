/**
 * Matches songs from the user's library to the periods, styles and musicians of the History tab,
 * using their `movement`, `style` and `artist` fields (ignoring case, accents and punctuation).
 */

import { folded } from "@/features/theory/text";
import { MUSICIANS, type Musician } from "./musicians";
import { allStyles, PERIODS, type Period, type PeriodId, type StyleEntry } from "./periods";

/** Minimal song fields needed to connect library videos with History and Exams. */
export interface SongMeta {
  readonly id: string;
  readonly title: string;
  readonly artist?: string | null;
  readonly year?: number | null;
  readonly movement?: string | null;
  readonly style?: string | null;
  readonly has_harmony?: boolean;
}

/** Normalised for matching: no accents, lowercase, punctuation collapsed to single spaces. */
export function normaliseName(text: string): string {
  return folded(text)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

interface Candidate<T> {
  readonly item: T;
  readonly alias: string;
}

function buildIndex<T>(
  items: readonly T[],
  aliasesOf: (item: T) => readonly string[],
): readonly Candidate<T>[] {
  const seen = new Set<string>();
  const entries: Candidate<T>[] = [];
  for (const item of items) {
    for (const raw of aliasesOf(item)) {
      const alias = normaliseName(raw);
      if (!alias || seen.has(alias)) continue;
      seen.add(alias);
      entries.push({ item, alias });
    }
  }
  // Longest first so "c p e bach" always beats "bach" when matching inside a longer string.
  return entries.sort((a, b) => b.alias.length - a.alias.length);
}

let periodIndex: readonly Candidate<Period>[] | null = null;
let styleIndex: readonly Candidate<StyleEntry>[] | null = null;
let musicianIndex: readonly Candidate<Musician>[] | null = null;

function getPeriodIndex(): readonly Candidate<Period>[] {
  periodIndex ??= buildIndex(PERIODS, (period) => [
    period.title.es,
    period.title.en,
    ...period.aliases,
  ]);
  return periodIndex;
}

function getStyleIndex(): readonly Candidate<StyleEntry>[] {
  styleIndex ??= buildIndex(allStyles(), (style) => [
    style.title.es,
    style.title.en,
    ...style.aliases,
  ]);
  return styleIndex;
}

function getMusicianIndex(): readonly Candidate<Musician>[] {
  musicianIndex ??= buildIndex(MUSICIANS, (musician) => [
    musician.name.es,
    musician.name.en,
    ...musician.aliases,
  ]);
  return musicianIndex;
}

function matchFrom<T>(
  text: string | null | undefined,
  index: readonly Candidate<T>[],
  prefer?: (item: T) => boolean,
): T | undefined {
  if (!text) return undefined;
  const target = normaliseName(text);
  if (!target) return undefined;
  // Exact alias match first (preferring `prefer` when given).
  if (prefer) {
    const preferred = index.find((entry) => entry.alias === target && prefer(entry.item));
    if (preferred) return preferred.item;
  }
  const exact = index.find((entry) => entry.alias === target);
  if (exact) return exact.item;
  // Whole-word containment (longest alias wins).
  const padded = ` ${target} `;
  if (prefer) {
    const preferred = index.find(
      (entry) => padded.includes(` ${entry.alias} `) && prefer(entry.item),
    );
    if (preferred) return preferred.item;
  }
  return index.find((entry) => padded.includes(` ${entry.alias} `))?.item;
}

export function matchPeriod(movement: string | null | undefined): Period | undefined {
  return matchFrom(movement, getPeriodIndex());
}

export function matchStyle(
  style: string | null | undefined,
  period?: PeriodId,
): StyleEntry | undefined {
  return matchFrom(
    style,
    getStyleIndex(),
    period ? (candidate) => candidate.period === period : undefined,
  );
}

export function matchMusician(artist: string | null | undefined): Musician | undefined {
  return matchFrom(artist, getMusicianIndex());
}

/** The period a song belongs to: its explicit movement, else its style's or musician's period. */
export function periodOfSong(song: SongMeta): Period | undefined {
  const fromMovement = matchPeriod(song.movement);
  if (fromMovement) return fromMovement;
  const fromStyle = matchStyle(song.style);
  if (fromStyle) return PERIODS.find((period) => period.id === fromStyle.period);
  const fromMusician = matchMusician(song.artist);
  if (fromMusician) return PERIODS.find((period) => period.id === fromMusician.period);
  return undefined;
}

export function styleOfSong(song: SongMeta): StyleEntry | undefined {
  const period = matchPeriod(song.movement);
  return matchStyle(song.style, period?.id);
}

export function musicianOfSong(song: SongMeta): Musician | undefined {
  return matchMusician(song.artist);
}

/** Songs sorted chronologically (oldest first, undated last, then by title). */
export function byYear<T extends SongMeta>(songs: readonly T[], language: string): T[] {
  return [...songs].sort(
    (a, b) =>
      (a.year ?? Number.POSITIVE_INFINITY) - (b.year ?? Number.POSITIVE_INFINITY) ||
      a.title.localeCompare(b.title, language, { sensitivity: "base" }),
  );
}

/** Songs of the library grouped by matched period, style and musician. */
export interface LibraryHistory {
  readonly byPeriod: ReadonlyMap<PeriodId, readonly SongMeta[]>;
  readonly byStyle: ReadonlyMap<string, readonly SongMeta[]>;
  readonly byMusician: ReadonlyMap<string, readonly SongMeta[]>;
}

function pushTo<K>(map: Map<K, SongMeta[]>, key: K, song: SongMeta): void {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(song);
}

export function groupLibrarySongs(songs: readonly SongMeta[], language: string): LibraryHistory {
  const ordered = byYear(songs, language);
  const byPeriod = new Map<PeriodId, SongMeta[]>();
  const byStyle = new Map<string, SongMeta[]>();
  const byMusician = new Map<string, SongMeta[]>();
  for (const song of ordered) {
    const period = periodOfSong(song);
    if (period) pushTo(byPeriod, period.id, song);
    const style = styleOfSong(song);
    if (style) pushTo(byStyle, style.id, song);
    const musician = musicianOfSong(song);
    if (musician) pushTo(byMusician, musician.id, song);
  }
  return { byPeriod, byStyle, byMusician };
}
