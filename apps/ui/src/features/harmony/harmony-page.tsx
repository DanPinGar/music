import { ApiRequestError, expectData, type Harmony, type Video } from "@segno/api-client";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { FileMusicIcon, LandmarkIcon, PlayIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useApi } from "@/api/api-context";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { musicianOfSong, periodOfSong, styleOfSong } from "@/features/history/match";
import { videoName } from "@/features/library/library-filters";
import { keyInfo, keyName } from "@/features/library/musical-keys";
import { SheetMusicFrame, SheetMusicSource } from "@/features/library/sheet-music";
import { SongKey } from "@/features/library/song-key";
import { cn } from "@/lib/utils";
import { HarmonyView } from "./harmony-view";
import { ScalesView } from "./scales-view";

const LAST_KEY = "segno.harmony.last";
const VIEW_KEY = "segno.harmony.view";

type View = "harmony" | "scales";
const VIEWS: readonly View[] = ["harmony", "scales"];

/** What the address can ask of the tab: a view, and a bar of a section to show. */
export interface HarmonySearch {
  readonly view?: View;
  readonly section?: number;
  readonly bar?: number;
}

function storedView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "scales" ? "scales" : "harmony";
  } catch {
    return "harmony";
  }
}

function storeView(view: View): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // Storage unavailable: the tab opens on the harmony next time.
  }
}

function lastSong(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

function rememberSong(id: string): void {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    // Storage unavailable: the tab opens on the first song next time.
  }
}

/** The song the tab opens on: the last one read, or the first with an analysis. */
function defaultSong(videos: readonly Video[]): Video | undefined {
  const last = lastSong();
  return (
    videos.find((video) => video.id === last) ??
    videos.find((video) => video.has_harmony) ??
    videos[0]
  );
}

function byTitle(videos: readonly Video[], language: string): Video[] {
  return [...videos].sort(
    (a, b) =>
      Number(b.has_harmony) - Number(a.has_harmony) ||
      a.title.localeCompare(b.title, language, { sensitivity: "base" }),
  );
}

/**
 * The analysis tab: the songs of the library on one side and, on the other, the one chosen:
 * its harmonic analysis, or the scales of its keys with Hanon's fingering, with its score
 * beside them on demand.
 */
export function HarmonyPage({
  videoId,
  search = {},
}: {
  videoId?: string;
  search?: HarmonySearch;
}) {
  const { t, i18n } = useTranslation();
  const api = useApi();
  const navigate = useNavigate();
  const videos = useQuery({
    queryKey: ["videos"],
    queryFn: async () => expectData(await api.GET("/videos")),
    staleTime: 0,
  });
  const songs = useMemo(
    () => byTitle(videos.data ?? [], i18n.language),
    [videos.data, i18n.language],
  );
  const video = songs.find((song) => song.id === videoId);
  const [scorePage, setScorePage] = useState<number | null>(null);
  const [view, setView] = useState(storedView);
  const choose = (next: View) => {
    setView(next);
    storeView(next);
  };

  // Without a song in the address, open the last one read.
  useEffect(() => {
    if (videoId || !videos.isSuccess) return;
    const song = defaultSong(songs);
    if (song) {
      void navigate({
        to: "/harmony/$videoId",
        params: { videoId: song.id },
        search: (current) => current,
        replace: true,
      });
    }
  }, [videoId, videos.isSuccess, songs, navigate]);

  // A link to the scales, or to a bar of the analysis, opens its view.
  const asked = search.section !== undefined ? "harmony" : search.view;
  useEffect(() => {
    if (asked) {
      setView(asked);
      storeView(asked);
    }
  }, [asked]);
  const focus =
    search.section !== undefined && search.bar !== undefined
      ? { section: search.section, bar: search.bar }
      : null;

  useEffect(() => {
    if (videoId) rememberSong(videoId);
    setScorePage(null);
  }, [videoId]);

  const harmony = useQuery({
    queryKey: ["harmony", videoId],
    enabled: video?.has_harmony === true,
    queryFn: async () => {
      if (!videoId) return null;
      const result = await api.GET("/videos/{id}/harmony", {
        params: { path: { id: videoId } },
      });
      if (result.response.status === 404) return null;
      return expectData(result);
    },
  });

  return (
    <div className="flex h-full min-h-0" data-testid="harmony-page">
      <nav
        className="flex w-64 shrink-0 flex-col gap-1 overflow-y-auto border-r p-3"
        aria-label={t("harmony.songs")}
      >
        <h1 className="px-2 pb-1 font-heading text-lg font-semibold">{t("harmony.title")}</h1>
        <p className="px-2 pb-2 text-xs text-muted-foreground">{t("harmony.subtitle")}</p>
        {videos.isPending && (
          <p className="px-2 text-sm text-muted-foreground">{t("common.loading")}</p>
        )}
        {videos.isSuccess && songs.length === 0 && (
          <p className="px-2 text-sm text-muted-foreground">{t("harmony.noSongs")}</p>
        )}
        {songs.map((song) => (
          <SongLink key={song.id} song={song} current={song.id === videoId} />
        ))}
      </nav>

      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl p-6">
          {videos.isError && (
            <Card>
              <CardHeader>
                <CardTitle>{t("library.error")}</CardTitle>
                <CardDescription>{videos.error.message}</CardDescription>
              </CardHeader>
            </Card>
          )}
          {video && (
            <div className="flex flex-col gap-5">
              <SongHeader
                video={video}
                harmony={harmony.data ?? null}
                onOpenScore={(page) => setScorePage(page)}
              />
              <div className="flex gap-1 border-b" role="tablist">
                {VIEWS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={view === id}
                    className={cn(
                      "-mb-px border-b-2 border-transparent px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground",
                      view === id && "border-primary text-foreground",
                    )}
                    onClick={() => choose(id)}
                    data-testid="harmony-tab"
                    data-tab={id}
                  >
                    {t(`harmony.tab.${id}`)}
                  </button>
                ))}
              </div>
              {view === "scales" ? (
                <ScalesView video={video} harmony={harmony.data ?? null} />
              ) : (
                <>
                  {!video.has_harmony && (
                    <p className="text-sm text-muted-foreground" data-testid="harmony-missing">
                      {t("harmony.noneYet")}
                    </p>
                  )}
                  {harmony.isPending && video.has_harmony && (
                    <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
                  )}
                  {harmony.isError && (
                    <Card>
                      <CardHeader>
                        <CardTitle>{t("harmony.error")}</CardTitle>
                        <CardDescription>
                          {harmony.error instanceof ApiRequestError
                            ? harmony.error.message
                            : String(harmony.error)}
                        </CardDescription>
                      </CardHeader>
                    </Card>
                  )}
                  {harmony.data && (
                    <HarmonyView
                      video={video}
                      harmony={harmony.data}
                      focus={focus}
                      onOpenScore={(page) => setScorePage(page)}
                    />
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {video?.has_sheet_music && scorePage !== null && (
        <aside
          className="flex w-[42%] max-w-3xl min-w-80 shrink-0 flex-col border-l"
          data-testid="harmony-score-pane"
        >
          <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
            <SheetMusicSource video={video} className="flex-1" />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("sheetMusic.close")}
              onClick={() => setScorePage(null)}
              data-testid="harmony-score-close"
            >
              <XIcon />
            </Button>
          </div>
          {/* A new frame per page: the PDF viewer reads the page only when it loads. */}
          <SheetMusicFrame key={scorePage} video={video} page={scorePage} className="flex-1" />
        </aside>
      )}
    </div>
  );
}

/** The song's title, key and time signature, and the way to its score and to the player. */
function SongHeader({
  video,
  harmony,
  onOpenScore,
}: {
  video: Video;
  harmony: Harmony | null;
  onOpenScore: (page: number) => void;
}) {
  const { t } = useTranslation();
  const period = periodOfSong(video);
  const musician = musicianOfSong(video);
  const style = styleOfSong(video);
  return (
    <header className="flex flex-col gap-2">
      <h2 className="font-heading text-xl font-semibold">{videoName(video)}</h2>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <SongKey video={video} className="max-w-[32rem]" />
        {harmony?.time_signature && (
          <span className="text-muted-foreground">
            {t("harmony.timeSignature", { value: harmony.time_signature })}
          </span>
        )}
        <div className="ml-auto flex gap-1.5">
          {period && (
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={
                <Link
                  to="/history/$period"
                  params={{ period: period.id }}
                  search={{
                    ...(musician && musician.period === period.id
                      ? { musician: musician.id }
                      : style && style.period === period.id
                        ? { style: style.id }
                        : {}),
                  }}
                />
              }
              data-testid="harmony-history-link"
            >
              <LandmarkIcon />
              {t("nav.history")}
            </Button>
          )}
          {video.has_sheet_music && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onOpenScore(harmony?.sections[0]?.page ?? 1)}
              data-testid="harmony-score-open"
            >
              <FileMusicIcon />
              {t("harmony.score")}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={<Link to="/videos/$videoId" params={{ videoId: video.id }} />}
          >
            <PlayIcon />
            {t("harmony.openPlayer")}
          </Button>
        </div>
      </div>
    </header>
  );
}

function SongLink({ song, current }: { song: Video; current: boolean }) {
  const { t, i18n } = useTranslation();
  const info = keyInfo(song.key);
  return (
    <Link
      to="/harmony/$videoId"
      params={{ videoId: song.id }}
      aria-current={current ? "page" : undefined}
      className={cn(
        "flex flex-col rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted",
        current && "bg-muted",
        !song.has_harmony && "text-muted-foreground",
      )}
      data-testid="harmony-song"
      data-video-id={song.id}
      data-analysed={song.has_harmony}
    >
      <span className="truncate font-medium">{song.title}</span>
      <span className="truncate text-xs text-muted-foreground">
        {[song.artist, info ? keyName(info, i18n.language) : null].filter(Boolean).join(" · ")}
        {!song.has_harmony && ` · ${t("harmony.none")}`}
      </span>
    </Link>
  );
}
