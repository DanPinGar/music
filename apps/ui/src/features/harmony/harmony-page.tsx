import { ApiRequestError, expectData, type Video } from "@segno/api-client";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { XIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useApi } from "@/api/api-context";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { keyInfo, keyName } from "@/features/library/musical-keys";
import { SheetMusicFrame, SheetMusicSource } from "@/features/library/sheet-music";
import { cn } from "@/lib/utils";
import { HarmonyView } from "./harmony-view";

const LAST_KEY = "segno.harmony.last";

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
 * The analysis tab: the songs of the library on one side and, on the other, the harmonic
 * analysis of the one chosen, with its score beside it on demand.
 */
export function HarmonyPage({ videoId }: { videoId?: string }) {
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

  // Without a song in the address, open the last one read.
  useEffect(() => {
    if (videoId || !videos.isSuccess) return;
    const song = defaultSong(songs);
    if (song) {
      void navigate({ to: "/harmony/$videoId", params: { videoId: song.id }, replace: true });
    }
  }, [videoId, videos.isSuccess, songs, navigate]);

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
          {video && !video.has_harmony && (
            <Card data-testid="harmony-missing">
              <CardHeader>
                <CardTitle>{video.title}</CardTitle>
                <CardDescription>{t("harmony.noneYet")}</CardDescription>
              </CardHeader>
            </Card>
          )}
          {video && harmony.isPending && video.has_harmony && (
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
          {video && harmony.data && (
            <HarmonyView
              video={video}
              harmony={harmony.data}
              onOpenScore={(page) => setScorePage(page)}
            />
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
