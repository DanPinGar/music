import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BookAIcon,
  BookOpenIcon,
  ClockIcon,
  GraduationCapIcon,
  ListMusicIcon,
  PlayIcon,
  SearchIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useApi } from "@/api/api-context";
import { CollapsibleSidebar } from "@/components/tab-sidebar";
import { termById } from "@/features/glossary/terms";
import { sectionOfTopic, topicById } from "@/features/theory/content";
import { folded, pick } from "@/features/theory/text";
import { TheoryText } from "@/features/theory/theory-text";
import { videosQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { HistoryTimeline } from "./history-timeline";
import { groupLibrarySongs, type LibraryHistory, type SongMeta } from "./match";
import { MusicianAvatar } from "./musician-avatar";
import { MUSICIANS, type Musician, musicianById, musiciansOfPeriod } from "./musicians";
import {
  allStyles,
  PERIOD_STYLES,
  PERIODS,
  type Period,
  periodById,
  type StyleEntry,
  styleById,
} from "./periods";

/** What the address can ask of the History tab: a specific style or musician to focus. */
export interface HistorySearch {
  readonly style?: string;
  readonly musician?: string;
}

type SearchHit =
  | { readonly kind: "period"; readonly period: Period }
  | { readonly kind: "style"; readonly period: Period; readonly style: StyleEntry }
  | { readonly kind: "musician"; readonly period: Period; readonly musician: Musician };

interface StaticHistorySearch {
  readonly periods: ReadonlyMap<string, string>;
  readonly styles: ReadonlyMap<string, string>;
  readonly musicians: ReadonlyMap<string, string>;
}

let staticHistorySearchCache: StaticHistorySearch | null = null;

/** Lazily folds all static History text once so typing in search never re-normalizes Markdown. */
function staticHistorySearch(): StaticHistorySearch {
  if (staticHistorySearchCache) return staticHistorySearchCache;
  const periods = new Map<string, string>();
  const styles = new Map<string, string>();
  const musicians = new Map<string, string>();
  for (const candidate of PERIODS) {
    periods.set(
      candidate.id,
      folded(
        [
          candidate.title.es,
          candidate.title.en,
          candidate.dates.es,
          candidate.dates.en,
          candidate.summary.es,
          candidate.summary.en,
          candidate.context.es,
          candidate.context.en,
          ...candidate.aliases,
        ].join(" "),
      ),
    );
    for (const style of candidate.styles) {
      styles.set(
        style.id,
        folded(
          [
            style.title.es,
            style.title.en,
            style.short.es,
            style.short.en,
            style.body.es,
            style.body.en,
            ...style.aliases,
          ].join(" "),
        ),
      );
    }
  }
  for (const musician of MUSICIANS) {
    musicians.set(
      musician.id,
      folded(
        [
          musician.name.es,
          musician.name.en,
          String(musician.born),
          String(musician.died),
          musician.origin.es,
          musician.origin.en,
          musician.short.es,
          musician.short.en,
          musician.bio.es,
          musician.bio.en,
          ...musician.aliases,
          ...musician.works.flatMap((work) => [work.es, work.en]),
        ].join(" "),
      ),
    );
  }
  staticHistorySearchCache = { periods, styles, musicians };
  return staticHistorySearchCache;
}

function foldSongBuckets<K extends string>(
  buckets: ReadonlyMap<K, readonly SongMeta[]>,
): Map<K, string> {
  const result = new Map<K, string>();
  for (const [key, songs] of buckets) {
    if (songs.length > 0) result.set(key, folded(songs.map((song) => song.title).join(" ")));
  }
  return result;
}

/**
 * The History tab: opens on an initial index and interactive chronological timeline showing
 * periods, musician portraits and dated songs from the user's library, and opens each period's
 * full historical context, styles and musician biographies.
 */
export function HistoryPage({
  periodId,
  styleId,
  musicianId,
}: {
  periodId?: string;
  styleId?: string;
  musicianId?: string;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const api = useApi();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const scroller = useRef<HTMLDivElement>(null);

  const videos = useQuery(videosQuery(api));
  const allVideos = videos.data ?? [];
  const library = useMemo(() => groupLibrarySongs(allVideos, language), [allVideos, language]);
  const foldedSongs = useMemo(
    () => ({
      byPeriod: foldSongBuckets(library.byPeriod),
      byStyle: foldSongBuckets(library.byStyle),
      byMusician: foldSongBuckets(library.byMusician),
    }),
    [library],
  );

  const period = periodId ? periodById(periodId) : undefined;
  // A direct link to `/history?musician=…` or `/history?style=…` redirects to its owning period.
  const ownerFromSearch =
    !periodId && (musicianId || styleId)
      ? ((musicianId ? periodById(musicianById(musicianId)?.period ?? "") : undefined) ??
        (styleId ? periodById(styleById(styleId)?.period ?? "") : undefined))
      : undefined;

  useEffect(() => {
    if (ownerFromSearch) {
      void navigate({
        to: "/history/$period",
        params: { period: ownerFromSearch.id },
        search: {
          ...(styleId && { style: styleId }),
          ...(musicianId && { musician: musicianId }),
        },
        replace: true,
      });
    } else if (periodId && !period) {
      void navigate({ to: "/history", replace: true });
    }
  }, [ownerFromSearch, periodId, period, styleId, musicianId, navigate]);

  // Scroll to the requested musician or style card, or to the top on view change.
  useEffect(() => {
    if (!period) {
      scroller.current?.scrollTo({ top: 0 });
      return;
    }
    const elementId = musicianId ? `musician-${musicianId}` : styleId ? `style-${styleId}` : null;
    const target = elementId ? document.getElementById(elementId) : null;
    if (target) target.scrollIntoView({ block: "start" });
    else scroller.current?.scrollTo({ top: 0 });
  }, [period, styleId, musicianId]);

  const found = useMemo((): SearchHit[] | null => {
    const words = folded(query).split(/\s+/).filter(Boolean);
    if (words.length === 0) return null;
    const index = staticHistorySearch();
    const hits: SearchHit[] = [];
    for (const candidate of PERIODS) {
      const basePeriod = index.periods.get(candidate.id) ?? "";
      const periodSongText = foldedSongs.byPeriod.get(candidate.id);
      const periodText = periodSongText ? `${basePeriod} ${periodSongText}` : basePeriod;
      if (words.every((word) => periodText.includes(word))) {
        hits.push({ kind: "period", period: candidate });
      }
      for (const style of candidate.styles) {
        const baseStyle = index.styles.get(style.id) ?? "";
        const styleSongText = foldedSongs.byStyle.get(style.id);
        const styleText = styleSongText ? `${baseStyle} ${styleSongText}` : baseStyle;
        if (words.every((word) => styleText.includes(word))) {
          hits.push({ kind: "style", period: candidate, style });
        }
      }
    }
    for (const musician of MUSICIANS) {
      const owner = periodById(musician.period);
      if (!owner) continue;
      const baseMusician = index.musicians.get(musician.id) ?? "";
      const musicianSongText = foldedSongs.byMusician.get(musician.id);
      const text = musicianSongText ? `${baseMusician} ${musicianSongText}` : baseMusician;
      if (words.every((word) => text.includes(word))) {
        hits.push({ kind: "musician", period: owner, musician });
      }
    }
    return hits;
  }, [query, foldedSongs]);

  const index = period ? PERIODS.indexOf(period) : -1;
  const previous = period ? PERIODS[index - 1] : undefined;
  const next = period ? PERIODS[index + 1] : undefined;
  const periodMusicians = period ? musiciansOfPeriod(period.id) : [];

  return (
    <div className="flex h-full min-h-0" data-testid="history-page">
      <CollapsibleSidebar
        id="history"
        label={t("history.periods")}
        title={t("history.title")}
        subtitle={t("history.subtitle")}
      >
        <label className="mx-1 mb-1.5 flex items-center gap-2 rounded-lg border border-input bg-background/50 px-2.5 py-1.5 text-sm transition-colors focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-ring/45">
          <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setQuery("");
            }}
            placeholder={t("history.search")}
            aria-label={t("history.search")}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
            data-testid="history-search"
          />
        </label>

        {found ? (
          found.length === 0 ? (
            <p className="px-2 text-sm text-muted-foreground">{t("history.noMatches")}</p>
          ) : (
            found.map((hit) => {
              if (hit.kind === "period") {
                return (
                  <Link
                    key={`p:${hit.period.id}`}
                    to="/history/$period"
                    params={{ period: hit.period.id }}
                    className="flex flex-col rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted"
                    data-testid="history-found"
                    data-period={hit.period.id}
                  >
                    <span className="truncate font-medium">{pick(hit.period.title, language)}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {pick(hit.period.dates, language)}
                    </span>
                  </Link>
                );
              }
              if (hit.kind === "style") {
                return (
                  <Link
                    key={`s:${hit.style.id}`}
                    to="/history/$period"
                    params={{ period: hit.period.id }}
                    search={{ style: hit.style.id }}
                    className="flex flex-col rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted"
                    data-testid="history-found"
                    data-style={hit.style.id}
                  >
                    <span className="truncate font-medium">{pick(hit.style.title, language)}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {pick(hit.period.title, language)}
                    </span>
                  </Link>
                );
              }
              return (
                <Link
                  key={`m:${hit.musician.id}`}
                  to="/history/$period"
                  params={{ period: hit.period.id }}
                  search={{ musician: hit.musician.id }}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted"
                  data-testid="history-found"
                  data-musician={hit.musician.id}
                >
                  <MusicianAvatar musician={hit.musician} size="xs" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">
                      {pick(hit.musician.name, language)}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {hit.musician.born}–{hit.musician.died} · {pick(hit.period.title, language)}
                    </span>
                  </span>
                </Link>
              );
            })
          )
        ) : (
          <>
            <Link
              to="/history"
              aria-current={!period ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-all hover:bg-sidebar-accent/70",
                !period && "bg-primary/14 text-primary ring-1 ring-primary/25",
              )}
              data-testid="history-index-link"
            >
              <ClockIcon
                className={cn(
                  "size-3.5 shrink-0",
                  !period ? "text-primary" : "text-muted-foreground",
                )}
              />
              <span className="truncate">{t("history.indexLink")}</span>
            </Link>

            <h2 className="px-2 pt-2 pb-0.5 text-xs font-medium text-muted-foreground">
              {t("history.periods")}
            </h2>
            {PERIODS.map((candidate) => {
              const songCount = library.byPeriod.get(candidate.id)?.length ?? 0;
              const active = candidate === period && !musicianId;
              const accent = PERIOD_STYLES[candidate.id];
              return (
                <Link
                  key={candidate.id}
                  to="/history/$period"
                  params={{ period: candidate.id }}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex flex-col rounded-lg px-2.5 py-1.5 text-sm transition-all hover:bg-sidebar-accent/70",
                    active && "bg-primary/14 text-primary ring-1 ring-primary/25",
                  )}
                  data-testid="history-period-link"
                  data-period={candidate.id}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className={cn("size-2 shrink-0 rounded-full", accent.dot)} />
                      <span className="truncate font-medium">
                        {pick(candidate.title, language)}
                      </span>
                    </span>
                    {songCount > 0 && (
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {songCount}
                      </span>
                    )}
                  </span>
                  <span className="truncate pl-3.5 text-xs text-muted-foreground tabular-nums">
                    {pick(candidate.dates, language)}
                  </span>
                </Link>
              );
            })}

            <h2 className="px-2 pt-2.5 pb-0.5 text-xs font-medium text-muted-foreground">
              {t("history.musicians")}
            </h2>
            {MUSICIANS.map((musician) => {
              const active = musician.id === musicianId;
              return (
                <Link
                  key={musician.id}
                  to="/history/$period"
                  params={{ period: musician.period }}
                  search={{ musician: musician.id }}
                  onClick={() => {
                    if (active) {
                      requestAnimationFrame(() =>
                        document
                          .getElementById(`musician-${musician.id}`)
                          ?.scrollIntoView({ block: "start" }),
                      );
                    }
                  }}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-sm transition-all hover:bg-sidebar-accent/70",
                    active && "bg-primary/14 font-medium text-primary ring-1 ring-primary/25",
                  )}
                  data-testid="history-musician-link"
                  data-musician={musician.id}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <MusicianAvatar musician={musician} size="xs" />
                    <span className="truncate">{pick(musician.name, language)}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {musician.born}
                  </span>
                </Link>
              );
            })}
          </>
        )}

        <Link
          to="/exams"
          className="mt-auto flex items-center gap-2 rounded-md px-2 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <GraduationCapIcon className="size-4" />
          {t("theory.examsLink")}
        </Link>
      </CollapsibleSidebar>

      <div ref={scroller} className="min-w-0 flex-1 overflow-y-auto">
        {period ? (
          <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-4">
            <Link
              to="/history"
              className="flex w-fit items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
              data-testid="history-back-index"
            >
              <ArrowLeftIcon className="size-3.5" />
              {t("history.backToIndex")}
            </Link>

            <header
              className="flex flex-col gap-2"
              data-testid="history-period"
              data-period={period.id}
            >
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className={cn("size-2 rounded-full", PERIOD_STYLES[period.id].dot)} />
                {t("history.periodOf", {
                  number: index + 1,
                  count: PERIODS.length,
                  dates: pick(period.dates, language),
                })}
              </span>
              <h2 className="font-heading text-2xl font-semibold">
                {pick(period.title, language)}
              </h2>
              <p className="max-w-4xl text-sm text-muted-foreground">
                {pick(period.summary, language)}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {period.styles.map((style) => (
                  <Link
                    key={style.id}
                    to="/history/$period"
                    params={{ period: period.id }}
                    search={{ style: style.id }}
                    className="rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    {pick(style.title, language)}
                  </Link>
                ))}
                {periodMusicians.map((musician) => (
                  <Link
                    key={musician.id}
                    to="/history/$period"
                    params={{ period: period.id }}
                    search={{ musician: musician.id }}
                    className="flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/5 py-0.5 pr-2.5 pl-1 text-xs text-foreground transition-colors hover:bg-primary/10"
                  >
                    <MusicianAvatar musician={musician} size="xxs" ring={false} />
                    {pick(musician.name, language)}
                  </Link>
                ))}
              </div>
            </header>

            <PeriodContextCard period={period} songs={library.byPeriod.get(period.id) ?? []} />

            {period.styles.length > 0 && (
              <div className="flex flex-col gap-3">
                <h3 className="font-heading text-sm font-semibold text-muted-foreground">
                  {t("history.stylesHeading")}
                </h3>
                {period.styles.map((style) => (
                  <StyleCard
                    key={style.id}
                    style={style}
                    current={style.id === styleId}
                    songs={library.byStyle.get(style.id) ?? []}
                  />
                ))}
              </div>
            )}

            {periodMusicians.length > 0 && (
              <div className="flex flex-col gap-3">
                <h3 className="font-heading text-sm font-semibold text-muted-foreground">
                  {t("history.musiciansHeading")}
                </h3>
                {periodMusicians.map((musician) => (
                  <MusicianCard
                    key={musician.id}
                    musician={musician}
                    current={musician.id === musicianId}
                    songs={library.byMusician.get(musician.id) ?? []}
                  />
                ))}
              </div>
            )}

            <footer className="flex items-center gap-2 border-t pt-4 text-sm">
              {previous && <PeriodStep period={previous} direction="previous" />}
              {next && <PeriodStep period={next} direction="next" />}
            </footer>
          </div>
        ) : (
          <HistoryIndex songs={allVideos} library={library} />
        )}
      </div>
    </div>
  );
}

/**
 * Initial landing view of the History tab: the interactive chronological timeline with periods,
 * musician portraits and dated songs, followed by the index of periods/styles and the index of
 * musicians.
 */
function HistoryIndex({ songs, library }: { songs: readonly SongMeta[]; library: LibraryHistory }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const styleCount = allStyles().length;

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-4" data-testid="history-index">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-heading text-2xl font-semibold">{t("history.indexTitle")}</h2>
          <p className="text-sm text-muted-foreground">{t("history.subtitle")}</p>
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {t("history.overviewCounts", {
            periods: PERIODS.length,
            styles: styleCount,
            musicians: MUSICIANS.length,
          })}
        </span>
      </header>

      <HistoryTimeline songs={songs} />

      <section className="flex flex-col gap-2.5" data-testid="history-periods-index">
        <h3 className="font-heading text-sm font-semibold text-muted-foreground">
          {t("history.periodsIndex")}
        </h3>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {PERIODS.map((candidate) => {
            const accent = PERIOD_STYLES[candidate.id];
            const periodSongs = library.byPeriod.get(candidate.id) ?? [];
            const musicians = musiciansOfPeriod(candidate.id);
            return (
              <article
                key={candidate.id}
                className="flex flex-col gap-2.5 rounded-xl bg-card p-4 ring-1 ring-foreground/10 transition-colors hover:ring-foreground/25"
                data-testid="history-index-period"
                data-period={candidate.id}
              >
                <div className="flex items-start justify-between gap-2">
                  <Link
                    to="/history/$period"
                    params={{ period: candidate.id }}
                    className="group flex flex-col gap-0.5"
                  >
                    <span className="flex items-center gap-2">
                      <span className={cn("size-2.5 shrink-0 rounded-full", accent.dot)} />
                      <span className="font-heading text-base font-semibold group-hover:underline">
                        {pick(candidate.title, language)}
                      </span>
                    </span>
                    <span className="pl-4.5 text-xs text-muted-foreground tabular-nums">
                      {pick(candidate.dates, language)}
                    </span>
                  </Link>
                  {periodSongs.length > 0 && (
                    <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground tabular-nums">
                      {t("history.songCount", { count: periodSongs.length })}
                    </span>
                  )}
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {pick(candidate.summary, language)}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {candidate.styles.map((style) => (
                    <Link
                      key={style.id}
                      to="/history/$period"
                      params={{ period: candidate.id }}
                      search={{ style: style.id }}
                      className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      {pick(style.title, language)}
                    </Link>
                  ))}
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-2 border-t pt-2.5">
                  {musicians.map((musician) => (
                    <Link
                      key={musician.id}
                      to="/history/$period"
                      params={{ period: candidate.id }}
                      search={{ musician: musician.id }}
                      className="flex items-center gap-1.5 rounded-full py-0.5 pr-2 pl-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <MusicianAvatar musician={musician} size="xs" />
                      <span>{musician.shortName}</span>
                    </Link>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col gap-2.5" data-testid="history-musicians-index">
        <h3 className="font-heading text-sm font-semibold text-muted-foreground">
          {t("history.musiciansIndex")}
        </h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MUSICIANS.map((musician) => {
            const owner = periodById(musician.period);
            const accent = PERIOD_STYLES[musician.period];
            const musicianSongs = library.byMusician.get(musician.id) ?? [];
            return (
              <Link
                key={musician.id}
                to="/history/$period"
                params={{ period: musician.period }}
                search={{ musician: musician.id }}
                className="group flex items-start gap-3 rounded-xl bg-card p-3.5 ring-1 ring-foreground/10 transition-colors hover:bg-muted/30 hover:ring-foreground/25"
                data-testid="history-index-musician"
                data-musician={musician.id}
              >
                <MusicianAvatar musician={musician} size="lg" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-heading text-sm font-semibold group-hover:underline">
                      {pick(musician.name, language)}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {musician.born}–{musician.died}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {owner && (
                      <span
                        className={cn("rounded-full border px-2 py-0.5 text-[11px]", accent.badge)}
                      >
                        {pick(owner.title, language)}
                      </span>
                    )}
                    {musicianSongs.length > 0 && (
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {t("history.songCount", { count: musicianSongs.length })}
                      </span>
                    )}
                  </div>
                  <TheoryText
                    text={`${pick(musician.short, language)}.`}
                    inline
                    terms={false}
                    className="line-clamp-2 text-xs text-muted-foreground"
                  />
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function PeriodContextCard({ period, songs }: { period: Period; songs: readonly SongMeta[] }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const topics = (period.topics ?? []).flatMap((id) => {
    const topic = topicById(id);
    const section = sectionOfTopic(id);
    return topic && section ? [{ topic, section }] : [];
  });
  return (
    <section
      className="flex flex-col gap-3.5 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
      data-testid="history-context"
    >
      <h3 className="font-heading text-lg font-semibold">{t("history.context")}</h3>
      <TheoryText text={pick(period.context, language)} className="max-w-4xl" />
      <div className="flex flex-col gap-1.5">
        <h4 className="text-xs font-medium text-muted-foreground">{t("history.traits")}</h4>
        <ul className="flex flex-wrap gap-1.5">
          {period.traits.map((trait) => (
            <li
              key={trait.en}
              className="rounded-md bg-muted/60 px-2.5 py-1 text-xs text-foreground/90"
            >
              {pick(trait, language)}
            </li>
          ))}
        </ul>
      </div>
      {topics.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          {topics.map(({ topic, section }) => (
            <Link
              key={topic.id}
              to="/theory/$section"
              params={{ section: section.id }}
              search={{ topic: topic.id }}
              className="flex items-center gap-1.5 text-sky-300 hover:underline"
              data-testid="history-theory-link"
              data-topic={topic.id}
            >
              <BookOpenIcon className="size-3.5" />
              {t("glossary.inTheory", { topic: pick(topic.title, language) })}
            </Link>
          ))}
        </div>
      )}
      <SongList songs={songs} />
    </section>
  );
}

function StyleCard({
  style,
  current,
  songs,
}: {
  style: StyleEntry;
  current: boolean;
  songs: readonly SongMeta[];
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const term = style.term ? termById(style.term) : undefined;
  const topic = style.topic ? topicById(style.topic) : undefined;
  const topicSection = style.topic ? sectionOfTopic(style.topic) : undefined;
  return (
    <article
      id={`style-${style.id}`}
      className={cn(
        "flex scroll-mt-4 flex-col gap-2.5 rounded-xl bg-card p-4 ring-1 ring-foreground/10",
        current && "ring-2 ring-sky-400/50",
      )}
      data-testid="history-style"
      data-style={style.id}
      data-current={current || undefined}
    >
      <header className="flex flex-wrap items-baseline gap-x-2">
        <h4 className="font-heading text-lg font-semibold">{pick(style.title, language)}</h4>
      </header>
      <p className="max-w-4xl text-sm">{pick(style.short, language)}.</p>
      <TheoryText
        text={pick(style.body, language)}
        skipTerm={style.term}
        className="max-w-4xl text-muted-foreground"
      />
      {(term || (topic && topicSection)) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          {term && (
            <Link
              to="/glossary"
              search={{ term: term.id }}
              className="flex items-center gap-1.5 text-sky-300 hover:underline"
              data-testid="history-glossary-link"
              data-term={term.id}
            >
              <BookAIcon className="size-3.5" />
              {t("history.inGlossary", { term: pick(term.title, language) })}
            </Link>
          )}
          {topic && topicSection && (
            <Link
              to="/theory/$section"
              params={{ section: topicSection.id }}
              search={{ topic: topic.id }}
              className="flex items-center gap-1.5 text-sky-300 hover:underline"
              data-testid="history-theory-link"
              data-topic={topic.id}
            >
              <BookOpenIcon className="size-3.5" />
              {t("glossary.inTheory", { topic: pick(topic.title, language) })}
            </Link>
          )}
        </div>
      )}
      <SongList songs={songs} />
    </article>
  );
}

function MusicianCard({
  musician,
  current,
  songs,
}: {
  musician: Musician;
  current: boolean;
  songs: readonly SongMeta[];
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const linkedStyles = musician.styles
    .map((id) => styleById(id))
    .filter((style): style is StyleEntry => style !== undefined);
  return (
    <article
      id={`musician-${musician.id}`}
      className={cn(
        "flex scroll-mt-4 flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10",
        current && "ring-2 ring-sky-400/50",
      )}
      data-testid="history-musician"
      data-musician={musician.id}
      data-current={current || undefined}
    >
      <div className="flex flex-col gap-4 sm:flex-row">
        <MusicianAvatar musician={musician} size="portrait" className="self-start" />
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h4 className="font-heading text-lg font-semibold">{pick(musician.name, language)}</h4>
            <span className="text-xs text-muted-foreground tabular-nums">
              {musician.born}–{musician.died} · {pick(musician.origin, language)}
            </span>
          </header>
          <TheoryText
            text={`${pick(musician.short, language)}.`}
            inline
            terms={false}
            className="max-w-4xl text-sm"
          />
          {linkedStyles.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {linkedStyles.map((style) => (
                <Link
                  key={style.id}
                  to="/history/$period"
                  params={{ period: style.period }}
                  search={{ style: style.id }}
                  className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {pick(style.title, language)}
                </Link>
              ))}
            </div>
          )}
          <TheoryText
            text={pick(musician.bio, language)}
            className="max-w-4xl text-muted-foreground"
          />
        </div>
      </div>
      {musician.works.length > 0 && (
        <div className="flex flex-col gap-1 border-t pt-2.5">
          <h5 className="text-xs font-medium text-muted-foreground">{t("history.works")}</h5>
          <ul className="list-disc pl-5 text-xs text-muted-foreground">
            {musician.works.map((work) => (
              <li key={work.en}>{pick(work, language)}</li>
            ))}
          </ul>
        </div>
      )}
      <SongList songs={songs} />
    </article>
  );
}

/** Songs of the user's library matching a period, style or musician, linking to analysis or player. */
function SongList({ songs }: { songs: readonly SongMeta[] }) {
  const { t } = useTranslation();
  if (songs.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 border-t pt-2.5" data-testid="history-songs">
      <h5 className="text-xs font-medium text-muted-foreground">
        {t("theory.inSongs")} · {songs.length}
      </h5>
      <ul className="flex flex-col">
        {songs.map((song) => (
          <li
            key={song.id}
            className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded px-1.5 py-1 text-sm transition-colors hover:bg-muted"
            data-testid="history-song"
            data-video-id={song.id}
          >
            <Link
              to={song.has_harmony ? "/harmony/$videoId" : "/videos/$videoId"}
              params={{ videoId: song.id }}
              className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2"
            >
              <span className="font-medium">{song.title}</span>
              <span className="text-xs text-muted-foreground">
                {[song.artist, song.year?.toString(), song.style].filter(Boolean).join(" · ")}
              </span>
            </Link>
            <div className="flex shrink-0 items-center gap-1">
              {song.has_harmony && (
                <Link
                  to="/harmony/$videoId"
                  params={{ videoId: song.id }}
                  title={t("harmony.open")}
                  aria-label={t("harmony.open")}
                  className="rounded p-1 text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                >
                  <ListMusicIcon className="size-3.5" />
                </Link>
              )}
              <Link
                to="/videos/$videoId"
                params={{ videoId: song.id }}
                title={t("harmony.openPlayer")}
                aria-label={t("harmony.openPlayer")}
                className="rounded p-1 text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
              >
                <PlayIcon className="size-3.5" />
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PeriodStep({ period, direction }: { period: Period; direction: "previous" | "next" }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const Icon = direction === "previous" ? ArrowLeftIcon : ArrowRightIcon;
  return (
    <Link
      to="/history/$period"
      params={{ period: period.id }}
      className={cn(
        "flex items-center gap-2 rounded-md px-3 py-2 transition-colors hover:bg-muted",
        direction === "next" && "ml-auto flex-row-reverse text-right",
      )}
      data-testid={`history-${direction}`}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex flex-col">
        <span className="text-xs text-muted-foreground">{t(`theory.${direction}`)}</span>
        <span className="font-medium">
          {pick(period.title, language)}{" "}
          <span className="font-normal text-muted-foreground">
            ({pick(period.dates, language)})
          </span>
        </span>
      </span>
    </Link>
  );
}
