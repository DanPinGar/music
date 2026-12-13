import { Link } from "@tanstack/react-router";
import { MinusIcon, PlusIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { pick } from "@/features/theory/text";
import { cn } from "@/lib/utils";
import { byYear, musicianOfSong, periodOfSong, type SongMeta } from "./match";
import { MusicianAvatar } from "./musician-avatar";
import { MUSICIANS, type Musician } from "./musicians";
import { PERIOD_STYLES, PERIODS, type Period } from "./periods";

export const AXIS_START = 1650;
export const AXIS_END = 1990;
const MAJOR_TICKS = [1650, 1700, 1750, 1800, 1850, 1900, 1950, 1990] as const;
const ZOOM_LEVELS = [1, 1.45, 2] as const;

export interface Span {
  readonly start: number;
  readonly end: number;
}

export interface Packed<T> {
  readonly item: T;
  readonly start: number;
  readonly end: number;
  readonly lane: number;
}

/**
 * Greedily assigns horizontal spans `[start, end]` (in percentage 0–100) to non-overlapping
 * lanes separated by at least `gap` percent. Exported for tests.
 */
export function packLanes<T>(
  items: readonly (Span & { readonly item: T })[],
  gap = 1,
): { readonly placed: Packed<T>[]; readonly lanes: number } {
  const sorted = [...items].sort((a, b) => a.start - b.start || a.end - b.end);
  const laneEnds: number[] = [];
  const placed: Packed<T>[] = [];
  for (const entry of sorted) {
    let lane = laneEnds.findIndex((end) => end + gap <= entry.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(entry.end);
    } else {
      laneEnds[lane] = entry.end;
    }
    placed.push({ item: entry.item, start: entry.start, end: entry.end, lane });
  }
  return { placed, lanes: Math.max(laneEnds.length, 1) };
}

function yearPct(year: number, minYear: number, maxYear: number): number {
  const clamped = Math.min(Math.max(year, minYear), maxYear);
  return ((clamped - minYear) / (maxYear - minYear)) * 100;
}

/**
 * Interactive chronological timeline: eras across the top, musician lifespans with circular
 * portraits in the middle, a year axis, and every dated song of the user's library pinned at
 * its exact year below.
 */
export function HistoryTimeline({ songs }: { songs: readonly SongMeta[] }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const [zoomIndex, setZoomIndex] = useState(0);
  const zoom = ZOOM_LEVELS[zoomIndex] ?? 1;

  const datedSongs = useMemo(
    () =>
      byYear(
        songs.filter((song): song is SongMeta & { year: number } => song.year != null),
        language,
      ),
    [songs, language],
  );

  // Stretch the axis if the user owns a song outside 1650–1990.
  const minYear = useMemo(() => {
    const earliest = datedSongs[0]?.year;
    return earliest != null && earliest < AXIS_START
      ? Math.floor((earliest - 10) / 50) * 50
      : AXIS_START;
  }, [datedSongs]);
  const maxYear = useMemo(() => {
    const latest = datedSongs.at(-1)?.year;
    return latest != null && latest > AXIS_END - 5 ? Math.ceil((latest + 15) / 10) * 10 : AXIS_END;
  }, [datedSongs]);

  const ticks = useMemo(() => {
    const values: number[] = [];
    for (let y = Math.ceil(minYear / 50) * 50; y <= maxYear; y += 50) values.push(y);
    if (!values.includes(maxYear) && maxYear - (values.at(-1) ?? 0) >= 25) values.push(maxYear);
    return values.length > 0 ? values : [...MAJOR_TICKS];
  }, [minYear, maxYear]);

  // Pack era bars.
  const eraLayout = useMemo(() => {
    const spans = PERIODS.map((period) => ({
      item: period,
      start: yearPct(period.startYear, minYear, maxYear),
      end: yearPct(period.endYear ?? maxYear, minYear, maxYear),
    }));
    return packLanes(spans, 0.8);
  }, [minYear, maxYear]);

  // Pack musicians: keep at least enough width for the portrait + short name.
  const musicianLayout = useMemo(() => {
    const minSpanPct = 13 / zoom;
    const spans = MUSICIANS.map((musician) => {
      const start = yearPct(musician.born, minYear, maxYear);
      const rawEnd = yearPct(musician.died, minYear, maxYear);
      const end = Math.min(100, Math.max(rawEnd, start + minSpanPct));
      return { item: musician, start, end };
    });
    return packLanes(spans, 1.2 / zoom);
  }, [minYear, maxYear, zoom]);

  // Pack dated songs below the axis, anchoring chips left or right so they stay inside the axis.
  const songLayout = useMemo(() => {
    const chipWidthPct = 17 / zoom;
    const spans = datedSongs.map((song) => {
      const anchor = yearPct(song.year, minYear, maxYear);
      const alignRight = anchor > 100 - chipWidthPct - 2;
      const start = alignRight ? Math.max(0, anchor - chipWidthPct) : anchor;
      const end = alignRight ? anchor : Math.min(100, anchor + chipWidthPct);
      return {
        item: {
          song,
          anchor,
          alignRight,
          musician: musicianOfSong(song),
          period: periodOfSong(song),
        },
        start,
        end,
      };
    });
    return packLanes(spans, 0.8 / zoom);
  }, [datedSongs, minYear, maxYear, zoom]);

  const ERA_ROW_H = 30;
  const MUSICIAN_ROW_H = 44;
  const SONG_ROW_H = 32;

  return (
    <section
      className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
      data-testid="history-timeline"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-heading text-base font-semibold">{t("history.timelineTitle")}</h2>
          <p className="text-xs text-muted-foreground">{t("history.timelineHint")}</p>
        </div>
        <div className="flex items-center gap-1 text-xs">
          <Button
            variant="outline"
            size="icon-xs"
            disabled={zoomIndex === 0}
            onClick={() => setZoomIndex((z) => Math.max(0, z - 1))}
            aria-label={t("history.zoomOut")}
            title={t("history.zoomOut")}
            data-testid="timeline-zoom-out"
          >
            <MinusIcon className="size-3.5" />
          </Button>
          <span className="w-11 text-center text-muted-foreground tabular-nums">
            {Math.round(zoom * 100)} %
          </span>
          <Button
            variant="outline"
            size="icon-xs"
            disabled={zoomIndex === ZOOM_LEVELS.length - 1}
            onClick={() => setZoomIndex((z) => Math.min(ZOOM_LEVELS.length - 1, z + 1))}
            aria-label={t("history.zoomIn")}
            title={t("history.zoomIn")}
            data-testid="timeline-zoom-in"
          >
            <PlusIcon className="size-3.5" />
          </Button>
        </div>
      </header>

      <div className="overflow-x-auto pb-1">
        <div
          className="relative flex flex-col gap-2 px-2"
          style={{ minWidth: `${Math.round(920 * zoom)}px` }}
        >
          {/* Faint vertical century/half-century gridlines across all bands */}
          <div className="pointer-events-none absolute inset-y-0 right-2 left-2">
            {ticks.map((year) => (
              <div
                key={year}
                className="absolute top-0 bottom-0 border-l border-border/40"
                style={{ left: `${yearPct(year, minYear, maxYear)}%` }}
              />
            ))}
          </div>

          {/* Band 1: Historical periods */}
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              {t("history.periods")}
            </span>
            <div className="relative" style={{ height: `${eraLayout.lanes * ERA_ROW_H}px` }}>
              {eraLayout.placed.map(({ item: period, start, end, lane }) => (
                <EraBar
                  key={period.id}
                  period={period}
                  left={start}
                  width={Math.max(end - start, 3)}
                  top={lane * ERA_ROW_H}
                />
              ))}
            </div>
          </div>

          {/* Band 2: Musicians with portraits and lifespans */}
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              {t("history.musicians")}
            </span>
            <div
              className="relative"
              style={{ height: `${musicianLayout.lanes * MUSICIAN_ROW_H}px` }}
            >
              {musicianLayout.placed.map(({ item: musician, start, lane }) => {
                const rawEnd = yearPct(musician.died, minYear, maxYear);
                return (
                  <MusicianBar
                    key={musician.id}
                    musician={musician}
                    left={start}
                    lifespanWidth={Math.max(rawEnd - start, 2)}
                    top={lane * MUSICIAN_ROW_H}
                  />
                );
              })}
            </div>
          </div>

          {/* Central year axis */}
          <div className="relative my-0.5 h-6 border-y border-border/80 bg-muted/20">
            {ticks.map((year) => {
              const pct = yearPct(year, minYear, maxYear);
              const align =
                pct <= 2 ? "translate-x-0" : pct >= 98 ? "-translate-x-full" : "-translate-x-1/2";
              return (
                <span
                  key={year}
                  className={cn(
                    "absolute top-1/2 -translate-y-1/2 text-[11px] font-medium text-muted-foreground tabular-nums",
                    align,
                  )}
                  style={{ left: `${pct}%` }}
                >
                  {year}
                </span>
              );
            })}
            {/* Pin dots right on the axis for each dated song */}
            {datedSongs.map((song) => {
              const period = periodOfSong(song);
              const dot = period ? PERIOD_STYLES[period.id].dot : "bg-sky-400";
              return (
                <span
                  key={song.id}
                  className={cn(
                    "pointer-events-none absolute -bottom-1 size-2 -translate-x-1/2 rounded-full ring-2 ring-card",
                    dot,
                  )}
                  style={{ left: `${yearPct(song.year, minYear, maxYear)}%` }}
                />
              );
            })}
          </div>

          {/* Band 3: Dated library songs placed at their exact publication/recording year */}
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              {t("theory.inSongs")}
              {datedSongs.length > 0 && ` · ${datedSongs.length}`}
            </span>
            {datedSongs.length === 0 ? (
              <p className="py-1 text-xs text-muted-foreground">{t("history.timelineNoSongs")}</p>
            ) : (
              <div
                className="relative"
                style={{ height: `${songLayout.lanes * SONG_ROW_H + 4}px` }}
              >
                {songLayout.placed.map(({ item, lane }) => {
                  const { song, anchor, alignRight, musician, period } = item;
                  const accent = period
                    ? PERIOD_STYLES[period.id].badge
                    : "border-border bg-muted/50 text-foreground";
                  const top = lane * SONG_ROW_H + 4;
                  return (
                    <div key={song.id}>
                      {/* Vertical stem linking the song chip up to its exact year on the axis */}
                      <span
                        className="pointer-events-none absolute top-0 border-l border-dashed border-muted-foreground/35"
                        style={{ left: `${anchor}%`, height: `${top + 10}px` }}
                      />
                      <Link
                        to={song.has_harmony ? "/harmony/$videoId" : "/videos/$videoId"}
                        params={{ videoId: song.id }}
                        title={[song.title, song.artist, song.year, song.style]
                          .filter(Boolean)
                          .join(" · ")}
                        className={cn(
                          "absolute flex max-w-44 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs transition-colors hover:brightness-125",
                          accent,
                          alignRight && "-translate-x-full",
                        )}
                        style={{ left: `${anchor}%`, top: `${top}px` }}
                        data-testid="timeline-song"
                        data-video-id={song.id}
                        data-year={song.year}
                      >
                        {musician && <MusicianAvatar musician={musician} size="xxs" ring={false} />}
                        <span className="shrink-0 font-semibold tabular-nums">{song.year}</span>
                        <span className="min-w-0 truncate">{song.title}</span>
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function EraBar({
  period,
  left,
  width,
  top,
}: {
  period: Period;
  left: number;
  width: number;
  top: number;
}) {
  const { i18n } = useTranslation();
  const language = i18n.language;
  const accent = PERIOD_STYLES[period.id];
  return (
    <Link
      to="/history/$period"
      params={{ period: period.id }}
      title={`${pick(period.title, language)} (${pick(period.dates, language)})`}
      className={cn(
        "absolute flex h-6 items-center gap-1.5 overflow-hidden rounded-md border px-2 text-xs font-medium transition-colors",
        accent.bar,
      )}
      style={{ left: `${left}%`, width: `${width}%`, top: `${top}px` }}
      data-testid="timeline-period"
      data-period={period.id}
    >
      <span className="truncate">{pick(period.title, language)}</span>
      {width >= 18 && (
        <span className="hidden shrink-0 text-[10px] opacity-75 tabular-nums sm:inline">
          {pick(period.dates, language)}
        </span>
      )}
    </Link>
  );
}

function MusicianBar({
  musician,
  left,
  lifespanWidth,
  top,
}: {
  musician: Musician;
  left: number;
  lifespanWidth: number;
  top: number;
}) {
  const { i18n } = useTranslation();
  const fullName = pick(musician.name, i18n.language);
  const accent = PERIOD_STYLES[musician.period];
  return (
    <Link
      to="/history/$period"
      params={{ period: musician.period }}
      search={{ musician: musician.id }}
      title={`${fullName} (${musician.born}–${musician.died})`}
      className="group absolute flex h-9 items-center"
      style={{ left: `${left}%`, minWidth: `${lifespanWidth}%`, top: `${top}px` }}
      data-testid="timeline-musician"
      data-musician={musician.id}
    >
      {/* Lifespan bar spanning exact born → died years */}
      <span
        className={cn(
          "pointer-events-none absolute top-1/2 left-3.5 h-2 -translate-y-1/2 rounded-full border transition-colors",
          accent.bar,
        )}
        style={{ width: "calc(100% - 14px)" }}
      />
      {/* Circular portrait pinned at birth year + compact label */}
      <span className="relative z-10 flex items-center gap-1.5 rounded-full bg-card/90 py-0.5 pr-2 pl-0.5 ring-1 ring-border/70 transition-colors group-hover:ring-sky-400/70">
        <MusicianAvatar musician={musician} size="sm" />
        <span className="flex flex-col leading-tight">
          <span className="text-xs font-medium whitespace-nowrap text-foreground">
            {musician.shortName}
          </span>
          <span className="text-[10px] whitespace-nowrap text-muted-foreground tabular-nums">
            {musician.born}–{musician.died}
          </span>
        </span>
      </span>
    </Link>
  );
}
